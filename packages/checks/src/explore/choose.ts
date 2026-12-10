import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { ElementDefinition } from "../pack/schema.js";
import type { Candidate } from "../report/explore-file.js";
import { resolveElement } from "../run/resolve.js";
import type { StaleWhy } from "../run/types.js";
import type { Handle, Surface } from "../surface/surface.js";
import { containsAny } from "../text/fold.js";
import type { CandidateDraft } from "./candidates.js";

/** Why a candidate lost: the report's list of reasons (explore-file.ts). */
type Why = NonNullable<Candidate["why"]>;

/** The most characters of a candidate's text the report keeps (data-model, Candidate). */
const TEXT_MAX = 80;
const ORDER_RANK: Record<CandidateDraft["order"], number> = { role: 0, after: 1, css: 2 };

/** What the choice of one element needs: the live page, the element's rule, its drafts and the photo budget. */
export interface ChooseInput {
  readonly surface: Surface;
  readonly elementId: string;
  readonly definition: ElementDefinition;
  /** The page's number in the exploration, and its map name. */
  readonly page: { readonly n: number; readonly name: string };
  /** The drafts in order: role, then after, then css, then page order. */
  readonly drafts: readonly CandidateDraft[];
  /** Where photos are saved; null takes no photos (tests). */
  readonly saver: ScreenshotSaver | null;
  /** How many photos this element may still take (three per element in all). */
  readonly photosLeft: number;
  /** Gives "c1", "c2", … across the whole exploration. */
  readonly nextId: () => string;
}

export interface ChooseResult {
  /** The one candidate chosen; null when there is none or when two are tied. */
  readonly chosen: Candidate | null;
  /** True when the best candidates are equally good: neither is chosen and both are listed. */
  readonly tie: boolean;
  /** Every draft, in the order given, with its verdict. */
  readonly candidates: Candidate[];
  /** How many photos were taken. */
  readonly photosTaken: number;
}

/** One draft through the choice: its id, why it lost before the order (null for a survivor), and its handle. */
interface Row {
  readonly draft: CandidateDraft;
  readonly id: string;
  readonly lost: Why | null;
  /** The element's handle on the live page; only meaningful for a survivor. */
  readonly handle: Handle;
  verdict: Candidate["verdict"];
  why: Why | null;
  photo: string | null;
}

/** The resolver's stale reasons, as a candidate's reason. */
function staleWhy(why: StaleWhy): Why {
  switch (why) {
    case "element_not_found":
      return "element_not_found";
    case "element_ambiguous":
      return "element_ambiguous";
    case "guard_failed":
    case "unreadable_value":
      return "wrong_kind";
  }
}

/** A look-alike is rejected without being resolved; any other draft is resolved on the live page. */
async function judge(
  input: ChooseInput,
  draft: CandidateDraft,
): Promise<{ lost: Why | null; handle: Handle }> {
  if (draft.lookAlike) return { lost: "look_alike", handle: null };
  const resolved = await resolveElement(
    input.surface,
    { page: input.page.name, find: draft.find },
    input.definition,
  );
  if (resolved.state === "ok") return { lost: null, handle: resolved.handle };
  if (resolved.state === "stale") return { lost: staleWhy(resolved.why), handle: null };
  // Absent, not mapped or blocked: no element could be read for the draft, the same as not found.
  return { lost: "element_not_found", handle: null };
}

/** Orders survivors by the find's order, then by page order. */
function byOrderThenPage(a: Row, b: Row): number {
  return ORDER_RANK[a.draft.order] - ORDER_RANK[b.draft.order] || a.draft.index - b.draft.index;
}

/** The hints a candidate carries: its order, and for a look-alike the label_none word it matched. */
function hintsOf(draft: CandidateDraft, definition: ElementDefinition): string[] {
  const hints = [`order ${draft.order}`];
  if (draft.lookAlike) {
    const words = definition.label_none ?? [];
    const word = words.find((candidate) => containsAny(draft.text, [candidate])) ?? words[0];
    if (word !== undefined) hints.push(`label_none ${word}`);
  }
  return hints;
}

/** A photo of the element, or null when the surface cannot take one: a photo never changes a verdict. */
async function takePhoto(
  surface: Surface,
  handle: Handle,
  saver: ScreenshotSaver,
): Promise<string | null> {
  try {
    return await surface.photo(handle, saver);
  } catch {
    return null;
  }
}

/**
 * Picks at most one candidate for an element on the live page (FR-014, FR-015, research 8). Each draft is resolved
 * with resolveElement, except a look-alike, which is rejected unresolved. The survivors are ranked by order, then page
 * order; survivors that share the best order are tied, so none is chosen. Photos go to the chosen or tied survivors
 * first, then to the other survivors, while the budget allows.
 */
export async function chooseCandidate(input: ChooseInput): Promise<ChooseResult> {
  const rows: Row[] = [];
  for (const draft of input.drafts) {
    const { lost, handle } = await judge(input, draft);
    rows.push({
      draft,
      id: input.nextId(),
      lost,
      handle,
      verdict: "rejected",
      why: lost,
      photo: null,
    });
  }

  const survivors = rows.filter((row) => row.lost === null).sort(byOrderThenPage);
  const top = survivors[0];
  const leaders =
    top === undefined ? [] : survivors.filter((row) => row.draft.order === top.draft.order);
  const tie = leaders.length > 1;
  for (const row of survivors) {
    if (leaders.includes(row)) {
      row.verdict = tie ? "tie" : "chosen";
      row.why = null;
    } else {
      row.verdict = "rejected";
      row.why = "lower_order";
    }
  }

  let photosTaken = 0;
  if (input.saver !== null) {
    for (const row of survivors) {
      if (photosTaken >= input.photosLeft) break;
      const photo = await takePhoto(input.surface, row.handle, input.saver);
      if (photo !== null) {
        row.photo = photo;
        photosTaken += 1;
      }
    }
  }

  const candidates = rows.map(
    (row): Candidate => ({
      id: row.id,
      page: input.page.n,
      page_name: input.page.name,
      find: row.draft.find,
      order: row.draft.order,
      text: row.draft.text.slice(0, TEXT_MAX),
      photo: row.photo,
      hints: hintsOf(row.draft, input.definition),
      verdict: row.verdict,
      why: row.verdict === "rejected" ? row.why : null,
    }),
  );
  return {
    chosen: candidates.find((candidate) => candidate.verdict === "chosen") ?? null,
    tie,
    candidates,
    photosTaken,
  };
}
