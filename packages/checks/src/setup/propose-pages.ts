/*
 * The page lines of `meyar setup propose` (spec 010, research 8, step 6): each slot opened and photographed against the map.
 */
import { looksLikeKind } from "../explore/classify.js";
import { PAGE_KINDS, type PageKind } from "../explore/hints.js";
import { isStorePath } from "../store-path.js";
import { type LineCode, type PageLine, storeText, type WordLine } from "./proposal.js";
import { type Ctx, explorerPageAt, pageHints, urlOf } from "./propose-context.js";

/** The page slots to read: the picks' and the explorer's store paths; a pick wins a name. */
export function slotPaths(
  ctx: Ctx,
): Map<string, { readonly path: string; readonly origin: "agent" | "explorer" }> {
  const slots = new Map<string, { readonly path: string; readonly origin: "agent" | "explorer" }>();
  for (const [name, path] of Object.entries(ctx.exploration?.slots ?? {})) {
    if (isStorePath(path)) slots.set(name, { path, origin: "explorer" });
  }
  for (const pick of ctx.picks.slots) slots.set(pick.name, { path: pick.path, origin: "agent" });
  return slots;
}

/** Whether a page slot's name is the kind of page its path is (the explorer's reading first, then its hints). */
function kindIsSure(ctx: Ctx, name: string, href: string): boolean {
  const known = explorerPageAt(ctx, href);
  if (known !== undefined) return known.kind === name;
  const hints = pageHints(ctx);
  const isKind = (PAGE_KINDS as readonly string[]).includes(name);
  return hints !== null && isKind && looksLikeKind(href, name as PageKind, hints);
}

/** The page lines: each slot's path, opened and photographed, against the map's slot. */
export function pageLines(ctx: Ctx): PageLine[] {
  const lines: PageLine[] = [];
  for (const [name, { path, origin }] of slotPaths(ctx)) {
    const read = ctx.pageReads.get(`page:${name}`);
    const base = { kind: "page" as const, id: name, path, origin, reason: null };
    if (read?.kind !== "opened") {
      const code: LineCode = read?.kind === "fail" ? read.code : "not_checked_live";
      lines.push({
        ...base,
        state: "not_found",
        certain: false,
        codes: [code],
        photo: null,
        text: "",
      });
      continue;
    }
    const href = urlOf(ctx, path);
    const sure = href.kind === "url" && kindIsSure(ctx, name, href.url.href);
    const codes: LineCode[] = read.walled || !sure ? ["kind_not_sure"] : [];
    const mapPath = ctx.map?.slots?.[name];
    const mapRead = ctx.pageReads.get(`mpage:${name}`);
    const mapLive = mapRead?.kind === "opened" && !mapRead.walled;
    // Two pages can both be right: when the map's own path still works, the explorer's slot gives way to it (FR-022).
    const giveWay = origin === "explorer" && mapPath !== undefined && mapPath !== path;
    if (giveWay && mapRead?.kind === "opened" && mapLive) {
      lines.push({
        kind: "page",
        id: name,
        path: mapPath,
        origin: "developer",
        reason: null,
        state: "same",
        certain: true,
        codes: [],
        photo: mapRead.photo,
        text: storeText(mapRead.title),
      });
      continue;
    }
    let state: PageLine["state"] = "new";
    let stateCodes = codes;
    if (mapPath !== undefined && mapPath === path) state = "same";
    else if (mapPath !== undefined) {
      state = "differs";
      stateCodes = mapLive ? codes : [...codes, "map_stale"];
    }
    lines.push({
      ...base,
      state,
      certain: stateCodes.length === 0,
      codes: stateCodes,
      photo: read.photo,
      text: storeText(read.title),
    });
  }
  return lines;
}

/**
 * The word lines: each slot the explorer filled with a word it read on the store, such as the word to search for. Without
 * them the journeys that need the word cannot be proposed. The map's own word stays (FR-020).
 */
export function wordLines(ctx: Ctx): WordLine[] {
  const picked = new Set(ctx.picks.slots.map((pick) => pick.name));
  return Object.entries(ctx.exploration?.slots ?? {})
    .filter(([name, word]) => !isStorePath(word) && !picked.has(name) && storeText(word) !== "")
    .map(([name, found]) => {
      const own = ctx.map?.slots?.[name];
      const word = storeText(own ?? found);
      return {
        kind: "word",
        id: name,
        word,
        origin: own === undefined ? "explorer" : "developer",
        state: own === undefined ? "new" : "same",
        certain: true,
        codes: [],
        reason: null,
        photo: null,
        text: word,
      };
    });
}
