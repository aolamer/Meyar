import fs from "node:fs";
import path from "node:path";
import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { Contact } from "../config/schema.js";
import type { EntryRecord } from "../entry/act.js";
import type { EntryPlan } from "../entry/plan.js";
import type { MapElement, MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { type JourneyWalk, type PageFound, REASON_CODES } from "../report/explore-file.js";
import { type PathRecorder, pictureSize } from "../run/path.js";
import { runScenario } from "../run/runner.js";
import { approvalStatus, isRunnable, type Scenario } from "../run/scenario.js";
import type { StepRecord } from "../run/types.js";
import { chooseCandidate } from "./choose.js";
import type { ExploreHints } from "./hints.js";
import {
  draftsOn,
  type ElementState,
  type ExploreSurface,
  type LookCover,
  PHOTOS_PER_ELEMENT,
} from "./look.js";

/** The presses of a walk, counted by verb from its step records (research 12). */
export interface Presses {
  open: number;
  search: number;
  sort: number;
  add_to_cart: number;
  checkout: number;
  fill_contact: number;
}

export const NO_PRESSES: Presses = {
  open: 0,
  search: 0,
  sort: 0,
  add_to_cart: 0,
  checkout: 0,
  fill_contact: 0,
};

export interface WalkInput {
  /** Opens a fresh surface for one journey; the walk closes it. */
  readonly open: () => Promise<ExploreSurface>;
  /** The web journeys of the scenarios file; only the approved ones are walked. */
  readonly scenarios: readonly Scenario[];
  readonly pack: LoadedPack;
  readonly hints: ExploreHints;
  /** The accepted map, or an empty one. Its entries win over a candidate found in the walk. */
  readonly map: MeyarMap;
  readonly cartAllowed: boolean;
  readonly contact: Contact | null;
  readonly storeUrl: URL;
  readonly deadline: number;
  readonly lookFor: ReadonlySet<string>;
  /** The elements' states after looking around; the walk adds to them. */
  readonly states: Map<string, ElementState>;
  /** The number the next page found is given (the pages looked at come first). */
  readonly firstPage: number;
  readonly nextId: () => string;
  readonly screenSaver: ScreenshotSaver | null;
  readonly photoSaver: ScreenshotSaver | null;
  readonly recorder: PathRecorder | null;
  readonly evidenceDir: string | null;
  /** The runner; the run's own by default. A test may stand in for it and call `afterPage` itself. */
  readonly runScenario?: typeof runScenario;
  /** The project's entry steps, passed to every walk as the run gets them (spec 010). Absent: no plan. */
  readonly entry?: EntryPlan;
}

export interface Walked {
  readonly walks: JourneyWalk[];
  readonly presses: Presses;
  readonly pages: PageFound[];
  /** The step page names reached, so an element on one of them is looked for, not "not reached". */
  readonly reached: Set<string>;
  readonly timedOut: boolean;
  /** The entry steps the walks took, in order (spec 010); empty without a plan. */
  readonly entry: readonly EntryRecord[];
  /**
   * The covers the walks met, each with the number of its step's page (spec 010). A cover with no page, or with a page no
   * walk page named, has no number to be found by, so it is not kept.
   */
  readonly covers: readonly LookCover[];
}

const PRESS_VERBS = new Set<string>(Object.keys(NO_PRESSES));

type ReasonCode = (typeof REASON_CODES)[number];

/** The kind of page a step page name stands for, for the report; the journey says which page it is (research 12). */
export function kindOfStepPage(name: string): PageFound["kind"] {
  if (name === "home" || name === "product" || name === "category" || name === "cart") return name;
  if (name === "search" || name.startsWith("results")) return "search";
  if (name === "sorted") return "category";
  if (name.startsWith("checkout")) return "checkout";
  return "other";
}

function reasonOf(step: StepRecord): ReasonCode {
  const reason = step.reason;
  return reason !== null && (REASON_CODES as readonly string[]).includes(reason)
    ? (reason as ReasonCode)
    : "step_failed";
}

function walkRecord(
  scenario: Scenario,
  whyNot: JourneyWalk["why_not"],
  steps: StepRecord[] = [],
  usedProposed: string[] = [],
): JourneyWalk {
  const stopped = steps.find((step) => step.outcome !== "done" && step.outcome !== "skipped");
  return {
    journey: scenario.id,
    walked: whyNot === null,
    why_not: whyNot,
    steps,
    stopped_at: stopped === undefined ? null : { step: stopped.index, reason: reasonOf(stopped) },
    used_proposed: usedProposed,
  };
}

async function sizeOf(dir: string | null, picture: string | null) {
  if (dir === null || picture === null) return null;
  try {
    return pictureSize(await fs.promises.readFile(path.join(dir, ...picture.split("/"))));
  } catch {
    return null;
  }
}

/**
 * The second pass (research 12): each approved web journey once, through the run's own runner, so every press passes the
 * same gates as a run. After each page a journey reaches, the elements whose explore.yaml page is that step's page are
 * looked for and chosen. The map the runner reads is live: the accepted map plus the elements chosen so far, so a later
 * step can use an element just found (FR-025). A tie or a missing element leaves it out, and the walk stops there.
 */
export async function walkApproved(input: WalkInput): Promise<Walked> {
  const live: MeyarMap = {
    ...input.map,
    elements: { ...input.map.elements },
  };
  /** Elements the live map holds from this exploration rather than from the accepted map. */
  const proposed = new Set<string>();
  const addChosen = (): void => {
    for (const [id, state] of input.states) {
      if (state.decided !== "proposed" || state.chosen === null) continue;
      if (input.map.elements[id] !== undefined) continue;
      const element: MapElement = { page: state.chosen.page_name, find: state.chosen.find };
      live.elements[id] = element;
      proposed.add(id);
    }
  };
  const walks: JourneyWalk[] = [];
  const presses: Presses = { ...NO_PRESSES };
  const pages: PageFound[] = [];
  const reached = new Set<string>();
  const entry: EntryRecord[] = [];
  const covers: LookCover[] = [];
  let timedOut = false;

  for (const scenario of input.scenarios) {
    // Only `meyar orders run` takes a journey with an order step (spec 010, O-S1).
    if (!isRunnable(scenario)) {
      walks.push(walkRecord(scenario, "places_order"));
      continue;
    }
    if (approvalStatus(scenario) !== "approved") {
      walks.push(walkRecord(scenario, "not_approved"));
      continue;
    }
    const verbs = new Set(scenario.steps.map((step) => step.verb));
    if (verbs.has("add_to_cart") && !input.cartAllowed) {
      walks.push(walkRecord(scenario, "cart_not_allowed"));
      continue;
    }
    if (verbs.has("fill_contact") && input.contact === null) {
      walks.push(walkRecord(scenario, "no_contact"));
      continue;
    }
    if (Date.now() >= input.deadline) {
      timedOut = true;
      walks.push(walkRecord(scenario, "time_cap"));
      continue;
    }
    addChosen();
    input.recorder?.beginScenario(scenario.id);
    const surface = await input.open();
    /** The number of the walk's last page with each step page name, for the covers the journey met. */
    const numberOf = new Map<string, number>();
    try {
      const afterPage = async (page: string): Promise<void> => {
        reached.add(page);
        const read = await surface.readForExplore();
        const screen =
          input.screenSaver === null ? null : await surface.screenPicture(input.screenSaver);
        input.recorder?.screen(page, screen, await sizeOf(input.evidenceDir, screen));
        const n = input.firstPage + pages.length;
        numberOf.set(page, n);
        pages.push({
          n,
          address: read.address.slice(0, 2048),
          kind: kindOfStepPage(page),
          language: read.language.trim() === "" ? "und" : read.language.trim().slice(0, 35),
          hints: [`journey ${scenario.id}`, `step page ${page}`],
          title: read.title.replace(/\s+/gu, " ").trim().slice(0, 80),
          screen,
          wall: null,
        });
        const outline = await surface.outline();
        for (const [id, hint] of input.hints.elements) {
          if (hint.page !== page || !input.lookFor.has(id)) continue;
          const state = input.states.get(id);
          const definition = input.pack.elements.get(id);
          if (state === undefined || definition === undefined || state.decided !== null) continue;
          const drafts = draftsOn(id, definition, input.hints, outline, read);
          if (drafts.length === 0) {
            state.lookedOn.push(n);
            continue;
          }
          const choice = await chooseCandidate({
            surface,
            elementId: id,
            definition,
            page: { n, name: page },
            drafts,
            saver: input.photoSaver,
            photosLeft: PHOTOS_PER_ELEMENT - state.photos,
            nextId: input.nextId,
          });
          state.photos += choice.photosTaken;
          state.others.push(
            ...choice.candidates.filter((candidate) => candidate !== choice.chosen),
          );
          if (choice.chosen !== null) {
            state.decided = "proposed";
            state.chosen = choice.chosen;
            if (input.map.elements[id] === undefined) {
              live.elements[id] = { page: choice.chosen.page_name, find: choice.chosen.find };
              proposed.add(id);
            }
          } else if (choice.tie) {
            state.decided = "tie";
          } else {
            state.lookedOn.push(n);
          }
        }
      };
      const run = input.runScenario ?? runScenario;
      const outcome = await run({
        surface,
        scenario,
        pack: input.pack,
        map: live,
        needsByPage: new Map(),
        storeUrl: input.storeUrl,
        deadline: input.deadline,
        contact: input.contact,
        afterPage,
        ...(input.recorder === null ? {} : { path: input.recorder }),
        ...(input.entry === undefined ? {} : { entry: input.entry }),
      });
      entry.push(...outcome.entry);
      for (const cover of outcome.covers) {
        const n = cover.page === null ? undefined : numberOf.get(cover.page);
        if (n !== undefined) covers.push({ ...cover, n });
      }
      for (const step of outcome.steps) {
        if (step.outcome === "done" && PRESS_VERBS.has(step.verb)) {
          presses[step.verb as keyof Presses] += 1;
        }
        if (step.outcome === "time_cap") timedOut = true;
      }
      const stepPages = new Set(
        scenario.steps.flatMap((step) => (step.page === null ? [] : [step.page])),
      );
      if (verbs.has("checkout")) stepPages.add("checkout");
      const used = [...proposed].filter((id) => {
        const element = live.elements[id];
        return element !== undefined && stepPages.has(element.page);
      });
      walks.push(walkRecord(scenario, null, outcome.steps, used.sort()));
    } finally {
      await surface.close();
    }
  }
  return { walks, presses, pages, reached, timedOut, entry, covers };
}
