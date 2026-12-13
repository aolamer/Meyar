import fs from "node:fs";
import path from "node:path";
import type { ScreenshotSaver } from "../browser/screenshot.js";
import { parseAmount } from "../checks/amounts.js";
import { type CoverRecord, EntryActor, type EntryRecord } from "../entry/act.js";
import type { EntryPlan } from "../entry/plan.js";
import type { OutlineItem } from "../map/inspect.js";
import type { LoadedPack } from "../pack/load.js";
import type { ElementDefinition } from "../pack/schema.js";
import type {
  Candidate,
  ElementResult,
  PageFound,
  SkipReason,
  StoreFinding,
} from "../report/explore-file.js";
import { type PathRecorder, pictureSize } from "../run/path.js";
import { resolveElement } from "../run/resolve.js";
import type { SiteScope } from "../safety/scope.js";
import type { Surface } from "../surface/surface.js";
import type { ExplorePageRead } from "../surface/web.js";
import { followDecision, normalise, variantKey } from "./addresses.js";
import { type CandidateDraft, candidatesFor, repeatedDrafts } from "./candidates.js";
import { chooseCandidate } from "./choose.js";
import {
  addressShape,
  BY_CONTENT,
  classifyPage,
  isLanguageRoot,
  looksLikeKind,
} from "./classify.js";
import { type ExploreHints, PAGE_KINDS, type PageKind } from "./hints.js";
import { nextIndex, type QueueEntry } from "./queue.js";
import type { PageForSlots } from "./slots.js";

/** The surface the explorer reads pages through: a web surface, which also reads links and repeated values. */
export interface ExploreSurface extends Surface {
  readForExplore(): Promise<ExplorePageRead>;
}

/** Photos of one element across the whole exploration (research 21). */
export const PHOTOS_PER_ELEMENT = 3;
/** How many skipped links are listed one by one; the rest are only counted. */
export const SKIPPED_KEPT = 50;
/** Store text in the exploration file is cut to this many characters, as the outline cuts it. */
const STORE_TEXT_MAX = 80;
/** At most this many unnamed controls are reported for one page. */
const UNNAMED_PER_PAGE = 5;

/**
 * Extra rules a caller may add to the crawl. The explorer passes none and gets the behaviour it always had. A research visit
 * (spec 009) passes both, so that every page it opens has been checked and one bot wall does not end it.
 */
export interface LookGuards {
  /**
   * Asked before every page is opened, the start address and the named pages included. A reason skips the address and counts it
   * under that reason; null lets it open. A research visit checks the address is public and that its host's robots file allows it.
   */
  readonly admit?: (address: string) => Promise<"off_site" | "robots" | null>;
  /**
   * How many bot walls end the crawl. The explorer's rule is the first. A bot wall on the first page always ends it. Another page's
   * bot wall is recorded and the crawl goes on until this many have been met.
   */
  readonly botWallLimit?: number;
}

export interface LookOptions {
  readonly surface: ExploreSurface;
  readonly pack: LoadedPack;
  readonly hints: ExploreHints;
  /** The address the developer gave, as normalised; the first page opened after the named ones. */
  readonly start: string;
  readonly scope: SiteScope;
  /** The store's robots file, as read once before the first page. Named pages are exempt. */
  readonly robotsAllows: (pathAndQuery: string) => boolean;
  /** The budget of pages opened. */
  readonly pages: number;
  /** Pages of one kind that are opened (home: one per language). */
  readonly perKind: number;
  /** The developer's named pages, absolute addresses, opened first and in order. */
  readonly first: readonly string[];
  /** Path prefixes never opened. */
  readonly never: readonly string[];
  /** The languages explored; a page in another language is recorded and its links are not followed. */
  readonly languages: readonly string[];
  /** The elements looked for (from the developer's interests); the others are not looked for. */
  readonly lookFor: ReadonlySet<string>;
  readonly deadline: number;
  /** The pause between two page loads. At least one second from the command line; tests set zero. */
  readonly pauseMs: number;
  readonly screenSaver: ScreenshotSaver | null;
  readonly photoSaver: ScreenshotSaver | null;
  /** Records each page opened as a screen of path.json; null records nothing. */
  readonly recorder?: PathRecorder | null;
  /** The folder the savers write into, where a screen's size is read back from. */
  readonly evidenceDir?: string | null;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Extra rules; absent means the explorer's own. */
  readonly guards?: LookGuards;
  /** The project's entry steps (spec 010). Absent in research mode: covers are neither looked for nor acted on. */
  readonly entry?: EntryPlan;
}

/** What is known of one element so far. The first page that gives a chosen or tied candidate decides it. */
export interface ElementState {
  decided: "proposed" | "tie" | null;
  chosen: Candidate | null;
  others: Candidate[];
  lookedOn: number[];
  photos: number;
}

export type StoppedBy = "done" | "budget" | "time_cap" | "wall" | "error";

/** A cover the look pass met, with the number of the page it was on: the exploration file finds the page by it. */
export interface LookCover extends CoverRecord {
  readonly n: number;
}

export interface Looked {
  readonly pages: PageFound[];
  readonly forSlots: PageForSlots[];
  readonly states: Map<string, ElementState>;
  readonly skipped: {
    counts: Partial<Record<SkipReason, number>>;
    first: { address: string; reason: SkipReason }[];
  };
  readonly findings: StoreFinding[];
  readonly stoppedBy: StoppedBy;
  /** How the first page went: a failure or a wall there means nothing can be proposed. */
  readonly firstPage: "opened" | "failed" | "wall";
  readonly wall: PageFound["wall"];
  /** How many candidate ids were given ("c1" to "cN"), so a second pass goes on from N + 1. */
  readonly candidateCount: number;
  /** What the entry steps did on this visit (spec 010); empty without a plan. */
  readonly entry: readonly EntryRecord[];
  /** The covers met on this visit, each with its page's number (spec 010); empty without a plan. */
  readonly covers: readonly LookCover[];
}

function clean(text: string, max: number): string {
  return text.replace(/\s+/gu, " ").trim().slice(0, max);
}

function primaryLanguage(language: string): string {
  return language.toLowerCase().split("-")[0] ?? "";
}

function pathAndQuery(address: string): string {
  const url = new URL(address);
  return `${url.pathname}${url.search}`;
}

/** A named page, as the developer wrote it (a path or an address), made absolute against the start address. */
export function absolute(page: string, start: string): string | null {
  try {
    return normalise(new URL(page, start).href);
  } catch {
    return null;
  }
}

/** Records the page as a screen of the path record, with its picture's size when the picture was saved. */
async function record(options: LookOptions, n: number, screen: string | null): Promise<void> {
  const recorder = options.recorder ?? null;
  if (recorder === null) return;
  let size: { width: number; height: number } | null = null;
  if (screen !== null && options.evidenceDir != null) {
    try {
      size = pictureSize(
        await fs.promises.readFile(path.join(options.evidenceDir, ...screen.split("/"))),
      );
    } catch {
      size = null;
    }
  }
  recorder.screen(`page-${n}`, screen, size);
}

/**
 * The drafts of one element on the page just read: from the outline, and from the repeated values for lists, counts and
 * names in a list. A count is taken from the product cards when the page has them: a link repeated inside each card
 * (its picture and its name) is not a count of the results.
 */
export function draftsOn(
  elementId: string,
  definition: ElementDefinition,
  hints: ExploreHints,
  outline: readonly OutlineItem[],
  read: ExplorePageRead,
): CandidateDraft[] {
  const hint = hints.elements.get(elementId);
  const fromOutline = candidatesFor(elementId, outline, definition, hint);
  const fromRepeated = repeatedDrafts(definition, read.repeated, (address) =>
    looksLikeKind(address, "product", hints),
  );
  if (definition.type === "count" && fromRepeated.length > 0) return fromRepeated;
  return [...fromOutline, ...fromRepeated];
}

/** Controls a customer cannot name: a sort control with no words, which is a finding for the store's developers. */
function unnamedControls(outline: readonly OutlineItem[], page: number): StoreFinding[] {
  return outline
    .filter(
      (item) => (item.role === "button" || item.role === "combobox") && item.text.trim() === "",
    )
    .slice(0, UNNAMED_PER_PAGE)
    .map((item) => ({
      kind: "unnamed_control" as const,
      page,
      text: clean(item.css, STORE_TEXT_MAX),
    }));
}

/**
 * Looking around (research 2 and 6): opens the store's own pages, breadth first, and reads each one. It only opens
 * addresses and reads: it never presses, types or chooses. The developer's named pages come first, then the start
 * address, then links in the order they appear. Every link passes the follow rules (scope, files, action links, the
 * never list, variants, the robots file). Pages of a kind already full are skipped by their address before they are
 * opened. It stops at the budget, the time cap or a bot wall.
 */
export async function lookAround(options: LookOptions): Promise<Looked> {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const { hints, pack, surface } = options;
  options.recorder?.beginScenario("explore");

  const states = new Map<string, ElementState>();
  for (const id of hints.elements.keys()) {
    states.set(id, { decided: null, chosen: null, others: [], lookedOn: [], photos: 0 });
  }
  const pages: PageFound[] = [];
  const forSlots: PageForSlots[] = [];
  const findings: StoreFinding[] = [];
  const counts: Partial<Record<SkipReason, number>> = {};
  const firstSkipped: { address: string; reason: SkipReason }[] = [];
  const skippedSeen = new Set<string>();
  const skip = (address: string, reason: SkipReason): void => {
    const key = `${reason} ${address}`;
    if (skippedSeen.has(key)) return;
    skippedSeen.add(key);
    counts[reason] = (counts[reason] ?? 0) + 1;
    if (firstSkipped.length < SKIPPED_KEPT) {
      firstSkipped.push({ address: address.slice(0, 2048), reason });
    }
  };

  const queue: QueueEntry[] = [];
  const known = new Set<string>();
  const named = new Set<string>();
  const seenVariants = new Set<string>();
  const add = (address: string): void => {
    known.add(address);
    seenVariants.add(variantKey(address, hints.variantParams));
    queue.push({ address, pinned: named.has(address) || address === options.start });
  };
  for (const page of options.first) {
    const address = absolute(page, options.start);
    if (address === null || known.has(address)) continue;
    if (!options.scope.allows(new URL(address))) {
      skip(address, "off_site");
      continue;
    }
    named.add(address);
    add(address);
  }
  if (!known.has(options.start)) add(options.start);

  const kindCounts = new Map<PageKind, number>();
  const homeLanguages = new Set<string>();
  let nextId = 0;
  const candidateId = (): string => {
    nextId += 1;
    return `c${nextId}`;
  };
  let stoppedBy: StoppedBy = "done";
  let firstPage: Looked["firstPage"] = "opened";
  let wallSeen: PageFound["wall"] = null;
  let opened = 0;
  let botWalls = 0;
  /** The final addresses of the pages opened: a queued address, or a redirect, that ends on one is not a new page. */
  const openedAt = new Set<string>();
  /** The kinds with a page opened, and the address shapes opened: what the queue's order is chosen from (research 18). */
  const kindsFound = new Set<PageKind>();
  const shapesOpened = new Set<string>();

  // One actor for the whole visit (spec 010): the act limits are per journey, and the visit is one. Absent without a plan,
  // so no cover is asked for and nothing is pressed.
  const entryActor =
    options.entry === undefined
      ? null
      : new EntryActor({
          surface,
          steps: options.entry.steps,
          scenario: null,
          language: options.entry.language,
          consentWords: [],
          mayPress: true,
          photo: options.entry.photo,
          waitForAny: true,
          deadline: () => options.deadline,
        });
  /** The page number of each cover record the actor has made, in the actor's order. */
  const coverPages: number[] = [];
  /** The kind the address already looks like, or null: `home` for the start address (spec 010, research 5). */
  const pageOfAddress = (address: string): string | null => {
    if (address === options.start) return "home";
    return PAGE_KINDS.find((kind) => looksLikeKind(address, kind, hints)) ?? null;
  };
  /**
   * Handles the covers of a page just opened, before it is read. An approved step that acted is followed by a settle, so the
   * page is read after it. True when the page stays covered: its text is still read, and the visit goes on.
   */
  const clearEntry = async (address: string, page: number, first: boolean): Promise<boolean> => {
    if (entryActor === null) return false;
    const recordsBefore = entryActor.records.length;
    const coversBefore = entryActor.covers.length;
    // Asked first, so that a page that turns out to be the payment locks the phase before an entry step may press.
    await surface.checkSafety();
    const result = await entryActor.clearPage({
      page: pageOfAddress(address),
      step: null,
      firstPage: first,
    });
    for (let index = coversBefore; index < entryActor.covers.length; index += 1) {
      coverPages.push(page);
    }
    if (entryActor.records.slice(recordsBefore).some((record) => record.outcome === "done")) {
      await surface.settle();
    }
    return result === "covered";
  };

  const full = (kind: PageKind, language: string): boolean => {
    if (kind === "home") return homeLanguages.has(language);
    return (kindCounts.get(kind) ?? 0) >= options.perKind;
  };
  /**
   * The address shapes that pages read as a kind by their contents had, and that kind. A shape seen on pages of two
   * kinds is null: it tells nothing.
   */
  const shapes = new Map<string, PageKind | null>();
  const learnShape = (address: string, kind: PageKind): void => {
    const shape = addressShape(address);
    if (shape === null) return;
    const known = shapes.get(shape);
    shapes.set(shape, known === undefined || known === kind ? kind : null);
  };
  /** Before opening: an address that already looks like a kind that is full is not opened. */
  const fullByAddress = (address: string): boolean => {
    const shape = addressShape(address);
    const shaped = shape === null ? undefined : shapes.get(shape);
    return PAGE_KINDS.some(
      (kind) =>
        kind !== "home" &&
        (kindCounts.get(kind) ?? 0) >= options.perKind &&
        (looksLikeKind(address, kind, hints) || shaped === kind),
    );
  };

  /** The language codes the store links as roots (`/en`), seen so far. */
  const rootCodes = new Set<string>();
  const explored = (language: string): boolean =>
    options.languages.length === 0 ||
    options.languages.some((code) => primaryLanguage(code) === primaryLanguage(language));
  /** Under a language root whose language is not explored: only the root itself is opened (research 7). */
  const inForeignLanguage = (address: string): boolean => {
    const segments = new URL(address).pathname.split("/").filter((segment) => segment !== "");
    const code = segments[0]?.toLowerCase();
    return segments.length > 1 && code !== undefined && rootCodes.has(code) && !explored(code);
  };

  while (queue.length > 0) {
    const next = queue.splice(nextIndex(queue, hints, { kindsFound, shapesOpened }), 1)[0];
    if (next === undefined) break;
    const address = next.address;
    // The start address may redirect to a page a link also names (`/` to `/ar`): that page is open already.
    if (openedAt.has(normalise(address))) continue;
    if (opened >= options.pages) {
      stoppedBy = "budget";
      skip(address, "budget");
      for (const rest of queue) skip(rest.address, "budget");
      break;
    }
    if (now() >= options.deadline) {
      stoppedBy = "time_cap";
      skip(address, "time_cap");
      for (const rest of queue) skip(rest.address, "time_cap");
      break;
    }
    if (!named.has(address) && opened > 0 && inForeignLanguage(address)) {
      skip(address, "language");
      continue;
    }
    if (!named.has(address) && opened > 0 && fullByAddress(address)) {
      skip(address, "kind_full");
      continue;
    }
    if (options.guards?.admit !== undefined) {
      const refused = await options.guards.admit(address);
      if (refused !== null) {
        skip(address, refused);
        continue;
      }
    }
    if (opened > 0 && options.pauseMs > 0) await sleep(options.pauseMs);
    const result = await surface.open(address);
    if (result !== "opened") {
      if (opened === 0) {
        firstPage = "failed";
        stoppedBy = "error";
        break;
      }
      if (result === "refused") skip(address, "off_site");
      continue;
    }
    // The page's number is the next one. A redirect that ends on a page already opened adds none, so its covers would name
    // a number that no kept page has; that is rare, and the visit still goes on.
    const covered = await clearEntry(address, opened + 1, opened === 0);
    const safety = await surface.checkSafety();
    const read = await surface.readForExplore();
    const final = normalise(read.address);
    // A redirect that ends on a page already opened adds no page and costs no page of the budget.
    if (openedAt.has(final)) continue;
    openedAt.add(final);
    const shape = addressShape(read.address);
    if (shape !== null) shapesOpened.add(shape);
    opened += 1;
    const n = opened;
    const outline = await surface.outline();
    known.add(final);
    const screen =
      options.screenSaver === null ? null : await surface.screenPicture(options.screenSaver);
    await record(options, n, screen);
    const wall =
      safety.wall === null
        ? null
        : safety.wall === "login" || safety.wall === "otp"
          ? safety.wall
          : "bot";
    const language = read.language.trim() === "" ? "und" : read.language.trim().slice(0, 35);
    const title = clean(read.title, STORE_TEXT_MAX);

    if (wall === "bot") {
      pages.push({
        n,
        address: read.address.slice(0, 2048),
        kind: "other",
        language,
        hints: [],
        title,
        screen,
        wall,
        ...(covered ? { covered: true as const } : {}),
      });
      wallSeen = wall;
      botWalls += 1;
      if (n > 1 && botWalls < (options.guards?.botWallLimit ?? 1)) continue;
      stoppedBy = "wall";
      if (n === 1) firstPage = "wall";
      break;
    }

    // Which elements have a draft here: the kinds that need an element ("has") are told apart by it.
    const drafts = new Map<string, CandidateDraft[]>();
    const draftsOf = (id: string): CandidateDraft[] => {
      const cached = drafts.get(id);
      if (cached !== undefined) return cached;
      const definition = pack.elements.get(id);
      const made = definition === undefined ? [] : draftsOn(id, definition, hints, outline, read);
      drafts.set(id, made);
      return made;
    };
    const found = new Set<string>();
    const hinted = new Set([
      ...hints.elements.keys(),
      ...Object.values(hints.pages).flatMap((hint) => hint?.has ?? []),
    ]);
    for (const id of hinted) {
      if (draftsOf(id).some((draft) => !draft.lookAlike)) found.add(id);
    }
    const prices = read.repeated.values.filter(
      (value) => parseAmount(value.text)?.marked === true,
    ).length;
    const classified =
      wall === "otp"
        ? { kind: "sign_in" as const, hints: ["code wall"] }
        : classifyPage(
            {
              address: read.address,
              startAddress: options.start,
              language,
              found,
              prices,
              passwordField: wall === "login",
              declares: new Set(read.declares),
            },
            hints,
          );
    const kind = classified.kind;
    if (kind !== "other") kindsFound.add(kind);
    const pageLanguage = primaryLanguage(language);
    pages.push({
      n,
      address: read.address.slice(0, 2048),
      kind,
      language,
      hints: classified.hints.map((hint) => hint.slice(0, 200)),
      title,
      screen,
      wall,
      ...(covered ? { covered: true as const } : {}),
    });
    if (wall !== null) wallSeen = wall;

    if (kind !== "other" && classified.hints[0] === BY_CONTENT) learnShape(read.address, kind);
    const isFull = kind !== "other" && full(kind, pageLanguage);
    if (kind === "home") homeLanguages.add(pageLanguage);
    else if (kind !== "other" && !isFull) kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);

    // Candidates for the elements of this kind of page, on the first pages of the kind.
    if (kind !== "other" && !isFull) {
      for (const [id, hint] of hints.elements) {
        if (hint.page !== kind || !options.lookFor.has(id)) continue;
        const state = states.get(id);
        const definition = pack.elements.get(id);
        if (state === undefined || definition === undefined || state.decided !== null) continue;
        const elementDrafts = draftsOf(id);
        if (elementDrafts.length === 0) {
          state.lookedOn.push(n);
          continue;
        }
        const choice = await chooseCandidate({
          surface,
          elementId: id,
          definition,
          page: { n, name: kind },
          drafts: elementDrafts,
          saver: options.photoSaver,
          photosLeft: PHOTOS_PER_ELEMENT - state.photos,
          nextId: candidateId,
        });
        state.photos += choice.photosTaken;
        state.others.push(...choice.candidates.filter((candidate) => candidate !== choice.chosen));
        if (choice.chosen !== null) {
          state.decided = "proposed";
          state.chosen = choice.chosen;
        } else if (choice.tie) {
          state.decided = "tie";
        } else {
          state.lookedOn.push(n);
        }
      }
    }
    if (kind === "category") {
      const sortsFound = ["catalogue.sort_price_asc", "catalogue.sort_price_desc"].every(
        (id) => found.has(id) || draftsOf(id).some((draft) => !draft.lookAlike),
      );
      if (!sortsFound) findings.push(...unnamedControls(outline, n));
    }

    // The facts the slots are chosen from (research 9).
    const addToCart = states.get("product.add_to_cart");
    let addToCartWorks = false;
    if (kind === "product" && addToCart?.chosen != null) {
      const definition = pack.elements.get("product.add_to_cart");
      const here = await resolveElement(
        surface,
        { page: "product", find: addToCart.chosen.find },
        definition,
      );
      addToCartWorks = here.state === "ok";
    }
    const heading = outline.find((item) => item.role === "heading" && item.tag === "h1");
    forSlots.push({
      n,
      address: read.address,
      kind,
      language,
      found,
      prices,
      addToCartEnabled: addToCartWorks,
      needsChoice: kind === "product" && read.unselectedChoice,
      searchInHeader: kind === "home" && found.has("search.input"),
      productName: kind === "product" && heading !== undefined ? heading.text : null,
    });

    // The links of this page. A sign-in page, a page behind a wall, and a page in a language not explored are
    // recorded, and their links are not followed.
    const followLinks =
      kind !== "sign_in" && wall === null && (pageLanguage === "und" || explored(pageLanguage));
    for (const link of read.links) {
      const root = isLanguageRoot(link.address, options.start);
      if (root !== null) rootCodes.add(root.toLowerCase());
    }
    if (!followLinks) continue;
    for (const link of read.links) {
      let target: string;
      try {
        target = normalise(new URL(link.address).href);
      } catch {
        continue;
      }
      if (known.has(target)) continue;
      const decision = followDecision(
        target,
        {
          scope: options.scope,
          variantParams: hints.variantParams,
          never: options.never,
          packActionWords: hints.neverFollow,
          seenVariantKeys: seenVariants,
          robotsAllows: options.robotsAllows,
        },
        link.name,
      );
      if (!decision.follow) {
        known.add(target);
        skip(target, decision.reason);
        continue;
      }
      add(target);
    }
  }

  const covers: LookCover[] = [];
  for (const [index, cover] of (entryActor?.covers ?? []).entries()) {
    const page = coverPages[index];
    if (page !== undefined) covers.push({ ...cover, n: page });
  }

  return {
    pages,
    forSlots,
    states,
    skipped: { counts, first: firstSkipped },
    findings,
    stoppedBy,
    firstPage,
    wall: wallSeen,
    candidateCount: nextId,
    entry: entryActor?.records ?? [],
    covers,
  };
}

/**
 * One result per element of the pack, links excepted (they are read from the served page): proposed, tied, not found
 * on the pages of its kind, not looked for, or not reached when no page of its kind was opened. The page of an element
 * found behind a step (a page a journey reaches) is not reached by looking around.
 */
export function elementResults(
  pack: LoadedPack,
  hints: ExploreHints,
  looked: Pick<Looked, "pages" | "states">,
  lookFor: ReadonlySet<string>,
  notLookedForWhy: (id: string) => "interest" | "cart_not_allowed" = () => "interest",
  stepPagesReached: ReadonlySet<string> = new Set(),
): ElementResult[] {
  const kindsOpened = new Set<string>([
    ...looked.pages.map((page) => page.kind),
    ...stepPagesReached,
  ]);
  const results: ElementResult[] = [];
  for (const [id, definition] of pack.elements) {
    if (definition.type === "link") continue;
    const state = looked.states.get(id);
    const hint = hints.elements.get(id);
    const base = { element: id, chosen: state?.chosen ?? null, others: state?.others ?? [] };
    if (!lookFor.has(id)) {
      results.push({ ...base, status: "not_looked_for", why: notLookedForWhy(id) });
    } else if (state?.decided === "proposed") {
      results.push({ ...base, status: "proposed" });
    } else if (state?.decided === "tie") {
      results.push({ ...base, chosen: null, status: "tie" });
    } else if (
      hint === undefined ||
      !kindsOpened.has(hint.page) ||
      (state?.lookedOn.length ?? 0) === 0
    ) {
      results.push({ ...base, status: "not_reached" });
    } else {
      results.push({
        ...base,
        status: "not_found",
        looked_on: state?.lookedOn ?? [],
        looked_for: [...(definition.label_any ?? []), ...hint.words].map((word) =>
          word.slice(0, 200),
        ),
      });
    }
  }
  return results;
}

/** The pages of one kind that were opened, by number: for the summary. */
export function pagesOfKind(pages: readonly PageFound[], kind: PageKind): number[] {
  return pages.filter((page) => page.kind === kind).map((page) => page.n);
}

/** The kinds the pack's hints know that no page opened was of, in PAGE_KINDS order (spec 010, T039). */
export function kindsNotReached(
  pages: readonly Pick<PageFound, "kind">[],
  hints: ExploreHints,
): PageKind[] {
  const opened = new Set<string>(pages.map((page) => page.kind));
  return PAGE_KINDS.filter((kind) => hints.pages[kind] !== undefined && !opened.has(kind));
}

export { pathAndQuery };
