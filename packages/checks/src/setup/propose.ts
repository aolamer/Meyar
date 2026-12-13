/*
 * `meyar setup propose` (spec 010, research 8, FR-017 to FR-022): every pick and every explorer line checked on the live
 * store by code. It presses nothing but approved entry steps, types nothing and walks no journey. It writes the photos
 * into the folder it is given and returns the proposal: the caller writes the proposal file.
 */

import { ScreenshotSaver } from "../browser/screenshot.js";
import { EntryActor } from "../entry/act.js";
import { type Find, FindSchema, isAbsent, type MapElement, type MeyarMap } from "../map/schema.js";
import type { ElementDefinition } from "../pack/schema.js";
import type { Exploration, Candidate as ExploredCandidate } from "../report/explore-file.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import type { WebSurface } from "../surface/web.js";
import { containsAny } from "../text/fold.js";
import { type Probed, photoOf, probeElement, samePlace, staleCode } from "./check-line.js";
import type { Picks } from "./picks.js";
import {
  type ElementLine,
  type LineCode,
  makeProposal,
  type SetupLine,
  type SetupProposal,
  storeText,
} from "./proposal.js";
import {
  type Address,
  addressOf,
  type Ctx,
  type Job,
  pageNameOf,
  type ReadOk,
  type ReadResult,
  type SetupInput,
  sleep,
  startSession,
  urlOf,
  type Visit,
} from "./propose-context.js";
import { entryLine } from "./propose-entry.js";
import { pageLines, slotPaths, wordLines } from "./propose-pages.js";

export type { SetupInput } from "./propose-context.js";

/** The pause between two page loads on a host that is not local (the explorer's rule). */
const LOAD_PAUSE_MS = 1_000;

const OTHERS_MAX = 5;

const MINUTE_MS = 60_000;

/** One way an element was proposed: its find, the page it is checked on, and who proposed it. */
interface Candidate {
  readonly key: string;
  readonly find: Find;
  readonly page: string;
  /** The explorer's page number of the candidate, or null for a pick. */
  readonly candidatePage: number | null;
  readonly text: string;
  readonly origin: "agent" | "explorer";
  readonly reason: string | null;
  readonly hints: readonly string[];
}

interface ElementPlan {
  readonly id: string;
  readonly definition: ElementDefinition | undefined;
  readonly mapped: MapElement | undefined;
  readonly primary: Candidate | null;
  /** The explorer's chosen find when it differs from the pick, then the other finds the explorer kept. */
  readonly others: readonly Candidate[];
  /** The explorer's chosen find as it is, or null. */
  readonly chosen: Candidate | null;
}

function isLocal(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "[::1]" || /^127\./u.test(url.hostname);
}

/** A find's key: its fields in one order, so the same find is the same key whatever order it was written in. */
function findKey(find: Find): string {
  return JSON.stringify(Object.entries(find).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function visitFor(ctx: Ctx, url: URL): Visit {
  const known = ctx.visits.get(url.href);
  if (known !== undefined) return known;
  const made: Visit = { url, elements: [], pages: [] };
  ctx.visits.set(url.href, made);
  return made;
}

/** Queues one element probe on the page its address names; a page that cannot be opened settles it now. */
function queueJob(ctx: Ctx, address: Address, job: Job): void {
  if (address.kind !== "url") {
    ctx.reads.set(job.key, {
      kind: "fail",
      code: address.kind === "journey" ? "page_needs_journey" : "page_not_known",
    });
    return;
  }
  if (!ctx.scope.allows(address.url)) {
    ctx.reads.set(job.key, { kind: "fail", code: "page_not_opened" });
    return;
  }
  visitFor(ctx, address.url).elements.push(job);
}

/** Converts an explorer candidate into an element candidate, when its find is a web find. */
function fromExplorer(key: string, candidate: ExploredCandidate): Candidate | null {
  const parsed = FindSchema.safeParse(candidate.find);
  if (!parsed.success) return null;
  return {
    key,
    find: parsed.data,
    page: candidate.page_name,
    candidatePage: candidate.page,
    text: candidate.text,
    origin: "explorer",
    reason: null,
    hints: candidate.hints,
  };
}

/** Plans the lines of one id: the primary find (the pick, else the explorer's chosen), and the others. */
function planElement(ctx: Ctx, id: string): ElementPlan {
  const found = ctx.exploration?.elements.find((element) => element.element === id);
  const chosen = found?.chosen ? fromExplorer(`c:${id}`, found.chosen) : null;
  const pick = ctx.picks.elements.find((element) => element.id === id);
  let primary: Candidate | null = null;
  if (pick !== undefined) {
    primary = {
      key: `p:${id}`,
      find: pick.find,
      page: pick.page,
      candidatePage: null,
      text: "",
      origin: "agent",
      reason: pick.reason,
      hints: [],
    };
  } else if (chosen !== null) {
    primary = chosen;
  }
  const others: Candidate[] = [];
  const differs = (find: Find): boolean =>
    primary === null || findKey(primary.find) !== findKey(find);
  if (pick !== undefined && chosen !== null && differs(chosen.find)) others.push(chosen);
  (found?.others ?? []).forEach((other, index) => {
    if (other.verdict === "rejected") return;
    const made = fromExplorer(`o:${id}:${index}`, other);
    if (made === null || !differs(made.find)) return;
    if (others.some((kept) => findKey(kept.find) === findKey(made.find))) return;
    others.push(made);
  });
  return {
    id,
    definition: ctx.input.pack.elements.get(id),
    mapped: ctx.map?.elements[id],
    primary,
    others: others.slice(0, OTHERS_MAX + 1),
    chosen,
  };
}

/** Queues every probe of the elements: the primary, the others, and the map's own entry. */
function queueElements(ctx: Ctx, plans: readonly ElementPlan[]): void {
  for (const plan of plans) {
    const { definition, mapped, primary } = plan;
    if (definition === undefined) continue;
    if (primary !== null) {
      const address = addressOf(ctx, primary.page, primary.candidatePage);
      const job: Job = {
        key: primary.key,
        page: primary.page,
        find: primary.find,
        definition,
        photo: true,
        forMap: false,
      };
      if (address.kind === "journey" && primary.origin === "explorer") {
        ctx.reads.set(primary.key, { kind: "fail", code: "not_checked_live", usual: true });
      } else {
        queueJob(ctx, address, job);
      }
    }
    for (const other of plan.others) {
      const address = addressOf(ctx, other.page, other.candidatePage);
      if (address.kind === "journey") {
        ctx.reads.set(other.key, { kind: "fail", code: "not_checked_live", usual: true });
        continue;
      }
      queueJob(ctx, address, {
        key: other.key,
        page: other.page,
        find: other.find,
        definition,
        photo: false,
        forMap: false,
      });
    }
    if (mapped !== undefined && !isAbsent(mapped)) {
      const address = addressOf(ctx, mapped.page, null);
      queueJob(ctx, address, {
        key: `m:${plan.id}`,
        page: mapped.page,
        find: mapped.find,
        definition,
        photo: false,
        forMap: true,
      });
    }
  }
}

/** Queues the page reads: each slot's path, and the map's path for the slot when it differs. */
function queuePages(ctx: Ctx): void {
  for (const [name, { path }] of slotPaths(ctx)) {
    queuePage(ctx, `page:${name}`, name, path);
    const mapPath = ctx.map?.slots?.[name];
    if (mapPath !== undefined && mapPath !== path) queuePage(ctx, `mpage:${name}`, name, mapPath);
  }
}

function queuePage(ctx: Ctx, key: string, name: string, value: string): void {
  const address = urlOf(ctx, value);
  if (address.kind !== "url" || !ctx.scope.allows(address.url)) {
    ctx.pageReads.set(key, { kind: "fail", code: "page_not_opened" });
    return;
  }
  visitFor(ctx, address.url).pages.push({ key, name });
}

/** Why a probe found nothing. What is missing while something covers the page may only be hidden by it. */
async function notFoundCode(
  surface: WebSurface,
  job: Job,
  why: Parameters<typeof staleCode>[4],
  covered: boolean,
): Promise<LineCode> {
  if (covered && why === "element_not_found") return "page_covered";
  if (job.forMap) return "map_stale";
  return staleCode(surface, job.page, job.find, job.definition, why);
}

/** Records what one probe on the open page found, with a photo of it when one is wanted. */
async function readElements(
  ctx: Ctx,
  surface: WebSurface,
  href: string,
  jobs: readonly Job[],
  covered: boolean,
): Promise<void> {
  const probes: Array<{ job: Job; probed: Probed }> = [];
  for (const job of jobs) {
    probes.push({ job, probed: await probeElement(surface, job.page, job.find, job.definition) });
  }
  const photos = new Map<string, string | null>();
  for (const { job, probed } of probes) {
    if (job.photo) photos.set(job.key, await photoOf(surface, probed.resolved, ctx.saver));
  }
  for (const { job, probed } of probes) {
    const { resolved } = probed;
    if (resolved.state === "ok") {
      ctx.reads.set(job.key, {
        kind: "ok",
        href,
        raw: resolved.text,
        value: resolved.value,
        point: probed.point,
        photo: photos.get(job.key) ?? null,
      });
    } else if (resolved.state === "stale") {
      ctx.reads.set(job.key, {
        kind: "fail",
        code: await notFoundCode(surface, job, resolved.why, covered),
      });
    } else if (resolved.state === "blocked") {
      ctx.reads.set(job.key, { kind: "fail", code: covered ? "page_covered" : "not_checked_live" });
    } else {
      ctx.reads.set(job.key, { kind: "fail", code: "map_stale" });
    }
  }
}

/**
 * Opens every queued address one after another in one session, with a pause between two loads on a host that is not
 * local, and reads what each page holds. Stops at the time cap: what is not reached stays unread.
 */
async function runVisits(ctx: Ctx, surface: WebSurface): Promise<void> {
  const actor = new EntryActor({
    surface,
    steps: ctx.input.entrySteps,
    scenario: null,
    language: ctx.input.profile.languages[0] ?? null,
    consentWords: [],
    mayPress: true,
    waitForAny: true,
    deadline: () => ctx.deadline,
  });
  let loads = 0;
  for (const [href, visit] of ctx.visits) {
    if (Date.now() >= ctx.deadline) break;
    if (loads > 0 && !isLocal(visit.url)) await sleep(LOAD_PAUSE_MS);
    loads += 1;
    const opened = await surface.open(href);
    // The payment reading comes before any step may act, as the runner's own visit does.
    if (opened === "opened") await surface.checkSafety();
    if (opened !== "opened") {
      for (const job of visit.elements)
        ctx.reads.set(job.key, { kind: "fail", code: "page_not_opened" });
      for (const job of visit.pages)
        ctx.pageReads.set(job.key, { kind: "fail", code: "page_not_opened" });
      continue;
    }
    const first = loads === 1;
    await actor.clearPage({ page: pageNameOf(ctx, href), step: null, firstPage: first });
    const cover = surface.cover === undefined ? null : await surface.cover();
    const safety = await surface.checkSafety();
    if (safety.wall !== null) {
      for (const job of visit.elements)
        ctx.reads.set(job.key, { kind: "fail", code: "not_checked_live" });
      for (const job of visit.pages)
        ctx.pageReads.set(job.key, { kind: "opened", title: "", photo: null, walled: true });
      continue;
    }
    await readElements(ctx, surface, href, visit.elements, cover !== null);
    for (const job of visit.pages) {
      const read = await surface.readForExplore();
      const photo = await surface.screenPicture(ctx.saver);
      ctx.pageReads.set(job.key, { kind: "opened", title: read.title, photo, walled: false });
    }
  }
}

/** The codes a found element is not certain with (research 8, step 4): none when it is certain. */
function certainCodes(ctx: Ctx, plan: ElementPlan, primary: Candidate, read: ReadOk): LineCode[] {
  const codes: LineCode[] = [];
  const labelWords = plan.definition?.label_any ?? [];
  // A resolved element with a label_any carries one of its words in the label or the text (resolve.ts guardFailure).
  if (labelWords.length === 0) {
    const hints = plan.chosen?.hints ?? primary.hints;
    if (hints.length === 0 || !containsAny(read.raw, [...hints])) codes.push("no_expected_word");
  }
  for (const other of plan.others) {
    if (other.key === `c:${plan.id}`) continue;
    const found = ctx.reads.get(other.key);
    if (found?.kind === "ok" && !samePlace(found, read)) codes.push("several_candidates");
  }
  const chosenDiffers = plan.chosen !== null && findKey(plan.chosen.find) !== findKey(primary.find);
  if (chosenDiffers && primary.origin === "agent") {
    const found = ctx.reads.get(`c:${plan.id}`);
    if (found?.kind !== "ok" || !samePlace(found, read)) codes.push("explorer_disagrees");
  }
  if (plan.definition?.type === "count" && read.value === 0) codes.push("counts_zero");
  return [...new Set(codes)];
}

/** One element line. Only the explorer's and the agent's lines carry the other finds; a developer's line carries none. */
function elementLine(
  plan: ElementPlan,
  candidate: {
    readonly origin: "agent" | "explorer" | "developer";
    readonly page: string;
    readonly find: Find;
    readonly reason: string | null;
  },
  state: ElementLine["state"],
  codes: readonly LineCode[],
  text: string,
  photo: string | null,
  others: readonly Candidate[] = plan.others,
): ElementLine {
  return {
    kind: "element",
    id: plan.id,
    page: candidate.page,
    find: candidate.find,
    others: others
      .slice(0, OTHERS_MAX)
      .map((other) => ({ find: other.find, text: storeText(other.text) })),
    origin: candidate.origin,
    state,
    certain: codes.length === 0,
    codes: [...codes],
    reason: candidate.reason,
    photo,
    text,
  };
}

/** The lines of one element id: its primary line, and the map's own entry when nothing of the explorer's replaces it. */
function elementLines(ctx: Ctx, plan: ElementPlan): ElementLine[] {
  const { mapped, primary, definition } = plan;
  if (definition === undefined) {
    if (primary === null) return [];
    return [elementLine(plan, primary, "refused", ["unknown_element"], "", null)];
  }
  if (mapped !== undefined && isAbsent(mapped)) {
    if (primary === null) return [];
    return [elementLine(plan, primary, "refused", ["marked_absent"], "", null)];
  }
  const entry = mapped !== undefined && !isAbsent(mapped) ? mapped : undefined;
  const entryRead = entry === undefined ? undefined : ctx.reads.get(`m:${plan.id}`);
  const lines: ElementLine[] = [];
  let mapSame = false;
  let developerLine = primary === null;
  if (primary !== null) {
    mapSame =
      entry !== undefined &&
      entry.page === primary.page &&
      findKey(entry.find) === findKey(primary.find);
    const read = ctx.reads.get(primary.key);
    const mapLive = entryRead?.kind === "ok";
    if (read?.kind === "ok") {
      const codes = certainCodes(ctx, plan, primary, read);
      if (entry === undefined || mapSame) {
        lines.push(
          elementLine(
            plan,
            primary,
            mapSame ? "same" : "new",
            codes,
            storeText(read.raw),
            read.photo,
          ),
        );
      } else if (primary.origin === "explorer" && mapLive) {
        developerLine = true;
      } else {
        const stale: LineCode[] = mapLive ? codes : [...codes, "map_stale"];
        lines.push(elementLine(plan, primary, "differs", stale, storeText(read.raw), read.photo));
      }
    } else {
      const code: LineCode = read?.kind === "fail" ? read.code : "not_checked_live";
      const usual = read?.kind === "fail" && read.usual === true;
      const state =
        usual && entry !== undefined ? (mapSame ? "same" : "differs") : usual ? "new" : "not_found";
      lines.push(elementLine(plan, primary, state, [code], "", null));
    }
  }
  if (developerLine && entry !== undefined && !mapSame && entryRead !== undefined) {
    const kept = developerEntry(plan, entry, entryRead);
    if (kept !== null) lines.push(kept);
  }
  return lines;
}

/** The map's own entry as a developer line: `same` when it still works, `not_found` when it does not, else left out. */
function developerEntry(
  plan: ElementPlan,
  entry: { readonly page: string; readonly find: Find },
  read: ReadResult,
): ElementLine | null {
  const origin = "developer" as const;
  const base = { origin, page: entry.page, find: entry.find, reason: null };
  const none: readonly Candidate[] = [];
  if (read.kind === "ok")
    return elementLine(plan, base, "same", [], storeText(read.raw), null, none);
  if (read.code === "page_not_known" || read.code === "page_needs_journey") return null;
  return elementLine(plan, base, "not_found", [read.code], "", null, none);
}

/** Every element id any source names, in the order the sources name them. */
function elementIds(picks: Picks, exploration: Exploration | null, map: MeyarMap | null): string[] {
  const ids = [
    ...picks.elements.map((pick) => pick.id),
    ...(exploration?.elements.map((element) => element.element) ?? []),
    ...Object.keys(map?.elements ?? {}),
  ];
  return [...new Set(ids)];
}

/**
 * The proposal for one store: every pick and every explorer line checked on the live store, with a photo of each found
 * element and page, and each entry pick checked without being pressed. Nothing is written but the photos in `outDir`.
 */
export async function proposeSetup(input: SetupInput): Promise<SetupProposal> {
  let store: URL;
  try {
    store = new URL(input.storeUrl);
  } catch {
    throw new RunError("invalid_options", "The store address is not a valid address");
  }
  const made = (input.now ?? (() => new Date()))().toISOString();
  const picks: Picks = input.picks ?? { elements: [], slots: [], entry: [] };
  const ctx: Ctx = {
    input,
    store,
    scope: createSiteScope(store.origin),
    saver: new ScreenshotSaver(input.outDir),
    deadline: Date.now() + input.maxMinutes * MINUTE_MS,
    picks,
    map: input.map,
    exploration: input.exploration,
    visits: new Map(),
    reads: new Map(),
    pageReads: new Map(),
  };
  const plans = elementIds(picks, input.exploration, input.map).map((id) => planElement(ctx, id));
  queueElements(ctx, plans);
  queuePages(ctx);
  if (ctx.visits.size > 0) {
    const surface = await startSession(input, store);
    try {
      await runVisits(ctx, surface);
    } finally {
      await surface.close();
    }
  }
  const lines: SetupLine[] = [];
  for (const plan of plans) lines.push(...elementLines(ctx, plan));
  lines.push(...pageLines(ctx), ...wordLines(ctx));
  for (const pick of picks.entry) lines.push(await entryLine(ctx, pick));
  return makeProposal(input.storeUrl, made, lines);
}
