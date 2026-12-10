import { LANGUAGE_CODE } from "../profile.js";
import { PAGE_KINDS, type PageKind } from "../report/explore-file.js";
import type { ContentHint, ExploreHints, PageHint } from "./hints.js";

/** Facts gathered from an opened page, used to classify it without touching the browser. */
export interface PageFacts {
  readonly address: string;
  readonly startAddress: string;
  readonly language: string | null;
  readonly found: ReadonlySet<string>;
  readonly prices: number;
  readonly passwordField: boolean;
  /** The types the page declares about itself (schema.org JSON-LD types and `og:type`), in lower case. */
  readonly declares: ReadonlySet<string>;
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function pathnameOf(address: string): string | null {
  const parsed = parseUrl(address);
  if (parsed !== null) return parsed.pathname;
  if (address.startsWith("/")) {
    try {
      return new URL(address, "http://placeholder.invalid").pathname;
    } catch {
      return null;
    }
  }
  return null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function segmentsOf(pathname: string): string[] {
  return pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => safeDecode(segment).toLowerCase());
}

function normalisedPathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/u, "");
  return trimmed === "" ? "/" : trimmed;
}

function isSameAddress(address: string, startAddress: string): boolean {
  const parsed = parseUrl(address);
  const start = parseUrl(startAddress);
  if (parsed === null || start === null) return false;
  return (
    parsed.origin === start.origin &&
    normalisedPathname(parsed.pathname) === normalisedPathname(start.pathname)
  );
}

function pathMatches(addressSegments: readonly string[], hintPath: string): boolean {
  const hintPathname = pathnameOf(hintPath);
  if (hintPathname === null) return false;
  const hintSegments = segmentsOf(hintPathname);
  if (hintSegments.length === 0) return addressSegments.length === 0;
  if (hintSegments.length > addressSegments.length) return false;
  const limit = addressSegments.length - hintSegments.length;
  for (let start = 0; start <= limit; start += 1) {
    let allMatch = true;
    for (let offset = 0; offset < hintSegments.length; offset += 1) {
      if (addressSegments[start + offset] !== hintSegments[offset]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

function firstMatchingPath(
  addressSegments: readonly string[],
  patterns: readonly string[],
): string | null {
  for (const pattern of patterns) {
    if (pathMatches(addressSegments, pattern)) return pattern;
  }
  return null;
}

function matchPageHint(
  facts: PageFacts,
  addressSegments: readonly string[] | null,
  hint: PageHint | undefined,
): string[] | null {
  if (hint === undefined) return null;
  const matched: string[] = [];

  if (hint.paths.length > 0) {
    if (addressSegments === null) return null;
    const pathMatch = firstMatchingPath(addressSegments, hint.paths);
    if (pathMatch === null) return null;
    matched.push(`path ${pathMatch}`);
  }

  for (const elementId of hint.has) {
    if (!facts.found.has(elementId)) return null;
    matched.push(`has ${elementId}`);
  }

  if (hint.minPrices !== null) {
    if (facts.prices < hint.minPrices) return null;
    matched.push(`${hint.minPrices}+ prices`);
  }

  // Words are not used in pass 1; a kind with no active hints never holds by itself.
  return matched.length > 0 ? matched : null;
}

/** The content hints of a kind, all holding, for a page whose address matched none of the kinds' paths. */
function matchContent(facts: PageFacts, hint: ContentHint | null): string[] | null {
  if (hint === null) return null;
  if (hint.declaresNone.some((type) => facts.declares.has(type))) return null;
  const matched: string[] = [BY_CONTENT];
  if (hint.declares.length > 0) {
    const declared = hint.declares.find((type) => facts.declares.has(type));
    if (declared === undefined) return null;
    matched.push(`declares ${declared}`);
  }
  for (const elementId of hint.has) {
    if (!facts.found.has(elementId)) return null;
    matched.push(`has ${elementId}`);
  }
  if (hint.minPrices !== null) {
    if (facts.prices < hint.minPrices) return null;
    matched.push(`${hint.minPrices}+ prices`);
  }
  return matched;
}

function matchHome(
  facts: PageFacts,
  addressSegments: readonly string[] | null,
  hint: PageHint | undefined,
): string[] | null {
  const matched: string[] = [];
  if (isSameAddress(facts.address, facts.startAddress)) {
    matched.push("start address");
  }
  const langRoot = isLanguageRoot(facts.address, facts.startAddress);
  if (langRoot !== null) {
    matched.push(`language root /${langRoot}`);
  }
  const hintMatches = matchPageHint(facts, addressSegments, hint);
  if (hintMatches !== null) {
    matched.push(...hintMatches);
  }
  return matched.length > 0 ? matched : null;
}

/** Returns the two-letter language code when address is a language root on the same origin. */
export function isLanguageRoot(address: string, startAddress: string): string | null {
  const parsed = parseUrl(address);
  const start = parseUrl(startAddress);
  if (parsed === null || start === null) return null;
  if (parsed.origin !== start.origin) return null;
  const segments = segmentsOf(parsed.pathname);
  if (segments.length !== 1) return null;
  const code = segments[0];
  if (code === undefined || !LANGUAGE_CODE.test(code)) return null;
  return code;
}

/** The first hint of a page read as a kind by its contents, not its address. */
export const BY_CONTENT = "by content";

/** A last path segment that is an id: up to three letters, then digits (`p842274539`, `c20256172`, `12345`). */
const ID_SEGMENT = /^([a-z]{0,3})\d{3,}$/iu;

/**
 * The shape of an address, for addresses that share one with the next page of the same kind. When the last segment is
 * an id, the shape is how many segments there are, whether the first is a language code, and the id's letters (`3
 * lang p#` for `/ar/<name>/p842274539`). Otherwise it is the parent path and a star (`/{lang}/brands/*` for
 * `/ar/brands/<name>`), when the parent is more than a language root. Any language code gives the same shape: the
 * same page in another language is the same kind. Null for any other address. A page read as a kind by its contents teaches the explorer its
 * shape, so the next address of that shape counts against the kind's limit before it is opened (W1: the store's
 * products, categories and brands match none of the pack's paths).
 */
export function addressShape(address: string): string | null {
  const parsed = parseUrl(address);
  if (parsed === null) return null;
  const segments = segmentsOf(parsed.pathname).map((segment) => segment.toLowerCase());
  const last = segments.at(-1);
  if (last === undefined) return null;
  const first = segments[0] ?? "";
  const hasLanguage = segments.length > 1 && LANGUAGE_CODE.test(first);
  const id = ID_SEGMENT.exec(last);
  if (id !== null) return `${segments.length} ${hasLanguage ? "lang" : "-"} ${id[1] ?? ""}#`;
  const parent = segments.slice(0, -1);
  if (parent.length <= (hasLanguage ? 1 : 0)) return null;
  if (hasLanguage) parent[0] = "{lang}";
  return `/${parent.join("/")}/*`;
}

/** Returns whether address matches a page kind by address patterns alone, before opening. */
export function looksLikeKind(address: string, kind: PageKind, hints: ExploreHints): boolean {
  if (kind === "other") return false;
  const hint = hints.pages[kind];
  if (hint === undefined || hint.paths.length === 0) return false;
  const pathname = pathnameOf(address);
  if (pathname === null) return false;
  return firstMatchingPath(segmentsOf(pathname), hint.paths) !== null;
}

/**
 * Classifies a page into one kind in fixed priority order and lists the hints that matched. A kind's hints must all
 * hold, its address patterns among them. A page that no kind holds by those is tried a second time, in the same order,
 * against each kind's content hints alone (`by_content`): what the page declares itself to be, the elements it holds and
 * its prices. A store whose addresses the pack does not know is still classified (W1).
 */
export function classifyPage(
  facts: PageFacts,
  hints: ExploreHints,
): { kind: PageKind; hints: string[] } {
  const pathname = pathnameOf(facts.address);
  const segments = pathname === null ? null : segmentsOf(pathname);

  if (facts.passwordField) {
    const signInMatches = matchPageHint(facts, segments, hints.pages.sign_in);
    return {
      kind: "sign_in",
      hints: signInMatches === null ? ["password field"] : ["password field", ...signInMatches],
    };
  }

  for (const kind of PAGE_KINDS) {
    if (kind === "other") break;
    if (kind === "home") {
      const homeMatches = matchHome(facts, segments, hints.pages.home);
      if (homeMatches !== null) return { kind: "home", hints: homeMatches };
      continue;
    }
    const matched = matchPageHint(facts, segments, hints.pages[kind]);
    if (matched !== null) return { kind, hints: matched };
  }

  for (const kind of PAGE_KINDS) {
    if (kind === "other") break;
    if (kind === "home") continue;
    const matched = matchContent(facts, hints.pages[kind]?.byContent ?? null);
    if (matched !== null) return { kind, hints: matched };
  }

  return { kind: "other", hints: [] };
}
