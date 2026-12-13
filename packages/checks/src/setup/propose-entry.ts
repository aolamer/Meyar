/*
 * The entry lines of `meyar setup propose` (spec 010, research 7): an entry pick is checked in a fresh session and never pressed.
 */
import type { Cover } from "../entry/cover.js";
import { type EntryStep, entryHash, entryStatus } from "../entry/load.js";
import { entryPressAllowed } from "../entry/safety.js";
import type { Find } from "../map/schema.js";
import type { Handle, Surface } from "../surface/surface.js";
import type { WebSurface } from "../surface/web.js";
import { containsAny } from "../text/fold.js";
import type { EntryPick } from "./picks.js";
import { type EntryLine, type LineCode, storeText } from "./proposal.js";
import { addressOf, type Ctx, sleep, startSession } from "./propose-context.js";

/** How long an entry pick waits for its cover to open. */
const COVER_WAIT_MS = 3_000;

const POLL_MS = 100;

/** The entry step as the entry file has it: no approval, and no empty value or language. */
function fileForm(step: EntryStep): EntryLine["step"] {
  return {
    id: step.id,
    kind: step.kind,
    ...(step.value === null ? {} : { value: step.value }),
    ...(step.language === null ? {} : { language: step.language }),
    pages: step.pages === "any" ? "any" : [...step.pages],
    expect: step.expect,
    do: [...step.do],
  };
}

/** The state of an entry pick against the approved steps of the file: same id and content is same, same id else differs. */
function entryState(ctx: Ctx, step: EntryStep): EntryLine["state"] {
  const known = ctx.input.entrySteps.find((item) => item.id === step.id);
  if (known === undefined) return "new";
  if (entryHash(known) !== entryHash(step)) return "differs";
  return entryStatus(known) === "approved" ? "same" : "new";
}

/** The elements of a surface inside its cover, that match a find. */
async function insideCover(surface: Surface, find: Find, cover: Cover | null): Promise<Handle[]> {
  if (cover === null) return [];
  const result = await surface.candidates(
    { page: "any", find },
    { label: find.after !== undefined },
  );
  if (result.state !== "ok") return [];
  const handles: Handle[] = [];
  for (const [index, item] of result.items.entries()) {
    if (!item.visible) continue;
    if (find.after !== undefined && !containsAny(item.label, [find.after])) continue;
    const handle = result.handleOf(index);
    if ((await surface.insideCover?.(handle)) === true) handles.push(handle);
  }
  return handles;
}

/** The page an entry step is checked on: the first of its pages that has an address; `any` is the store's address. */
function entryTarget(
  ctx: Ctx,
  step: EntryStep,
): { readonly url: URL } | { readonly code: LineCode } {
  if (step.pages === "any") return { url: ctx.store };
  let journey = false;
  for (const name of step.pages) {
    const address = addressOf(ctx, name, null);
    if (address.kind === "url") return { url: address.url };
    if (address.kind === "journey") journey = true;
  }
  return { code: journey ? "page_needs_journey" : "page_not_known" };
}

/**
 * One entry pick, in a fresh session: its cover, its first action's control and the gate's answer on it. The step is never
 * pressed; the photo shows the control with its outline.
 */
export async function entryLine(ctx: Ctx, pick: EntryPick): Promise<EntryLine> {
  const { step } = pick;
  const base = {
    kind: "entry" as const,
    id: step.id,
    step: fileForm(step),
    origin: "agent" as const,
    certain: false,
    reason: pick.reason,
    photo: null as string | null,
    text: "",
  };
  const notFound = (code: LineCode): EntryLine => ({ ...base, state: "not_found", codes: [code] });
  const target = entryTarget(ctx, step);
  if (!("url" in target)) return notFound(target.code);
  if (!ctx.scope.allows(target.url)) return notFound("page_not_opened");
  if (Date.now() >= ctx.deadline) return notFound("not_checked_live");
  const surface = await startSession(ctx.input, ctx.store);
  try {
    if ((await surface.open(target.url.href)) !== "opened") return notFound("page_not_opened");
    const cover = await waitForCover(surface);
    if (cover === null) return notFound("nothing_covers");
    if ((await insideCover(surface, step.expect, cover)).length === 0)
      return notFound("nothing_matches");
    const action = step.do[0];
    if (action === undefined) return notFound("nothing_matches");
    const find = "press" in action ? action.press : action.choose.find;
    const option = "choose" in action ? action.choose.option : null;
    const found = await insideCover(surface, find, cover);
    if (found.length === 0) return notFound("nothing_matches");
    if (found.length > 1) return notFound("not_one_match");
    const [handle] = found;
    if (handle === undefined) return notFound("nothing_matches");
    const facts = await surface.facts(handle);
    if (facts === null) return notFound("nothing_matches");
    const decision = entryPressAllowed({
      step: { kind: step.kind },
      action: option === null ? "press" : "choose",
      option,
      facts,
      insideCover: true,
      consentWords: [],
      coverText: cover.text,
      phase: surface.phaseController.current,
      scope: surface.scope,
    });
    const photo = await surface.photo(handle, ctx.saver);
    const text = storeText(facts.name !== "" ? facts.name : facts.visibleText);
    if (!decision.allowed) {
      return { ...base, state: "refused", codes: [decision.reason], photo, text };
    }
    const codes: LineCode[] = ["entry_step"];
    if (step.do.length > 1) codes.push("later_action_not_seen");
    return { ...base, state: entryState(ctx, step), codes, photo, text };
  } finally {
    await surface.close();
  }
}

async function waitForCover(surface: WebSurface): Promise<Cover | null> {
  const end = Date.now() + COVER_WAIT_MS;
  for (;;) {
    const cover = surface.cover === undefined ? null : await surface.cover();
    if (cover !== null) return cover;
    if (Date.now() >= end) return null;
    await sleep(POLL_MS);
  }
}
