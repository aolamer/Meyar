import type { SiteScope } from "../safety/scope.js";
import { isActionLink } from "../safety/wordlists.js";

export type FollowSkipReason = "off_site" | "file" | "action" | "never" | "variant" | "robots";

export type FollowDecision =
  | { readonly follow: true }
  | { readonly follow: false; readonly reason: FollowSkipReason };

export interface FollowContext {
  readonly scope: SiteScope;
  readonly variantParams: readonly string[];
  readonly never: readonly string[];
  readonly packActionWords: readonly string[];
  readonly seenVariantKeys: ReadonlySet<string>;
  readonly robotsAllows: (path: string) => boolean;
}

const TRACKING_PARAMS = new Set(["fbclid", "gclid", "msclkid", "ref"]);

const DOWNLOAD_EXTENSIONS = new Set([
  "pdf",
  "zip",
  "rar",
  "7z",
  "gz",
  "tar",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "svg",
  "ico",
  "mp4",
  "mp3",
  "webm",
  "csv",
  "xls",
  "xlsx",
  "doc",
  "docx",
  "apk",
  "ipa",
  "dmg",
  "exe",
]);

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

function normaliseParsed(source: URL, dropParams?: ReadonlySet<string>): URL {
  const copy = new URL(source.href);
  copy.hash = "";
  copy.hostname = copy.hostname.toLowerCase();

  const kept: [string, string][] = [];
  for (const [key, value] of copy.searchParams.entries()) {
    if (isTrackingParam(key)) continue;
    if (dropParams?.has(key.toLowerCase())) continue;
    kept.push([key, value]);
  }
  kept.sort(([ka, va], [kb, vb]) => {
    if (ka !== kb) return ka < kb ? -1 : 1;
    if (va !== vb) return va < vb ? -1 : 1;
    return 0;
  });

  copy.search = "";
  for (const [key, value] of kept) {
    copy.searchParams.append(key, value);
  }
  return copy;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isDownloadFile(pathname: string): boolean {
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  const dot = lastSegment.lastIndexOf(".");
  if (dot === -1 || dot === lastSegment.length - 1) return false;
  return DOWNLOAD_EXTENSIONS.has(lastSegment.slice(dot + 1).toLowerCase());
}

function pathSegmentsOf(pathname: string): string[] {
  return pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => safeDecode(segment));
}

function matchesNeverPrefix(pathname: string, never: readonly string[]): boolean {
  const decodedPath = safeDecode(pathname);
  for (const raw of never) {
    if (raw === "") continue;
    const prefixed = raw.startsWith("/") ? raw : `/${raw}`;
    const decodedPrefix = safeDecode(prefixed);
    if (decodedPrefix === "/") return true;
    const clean = decodedPrefix.replace(/\/+$/, "");
    if (clean === "") return true;
    if (decodedPath === clean || decodedPath.startsWith(`${clean}/`)) return true;
  }
  return false;
}

/** Drops fragment and tracking parameters, lower-cases host and sorts remaining parameters. */
export function normalise(url: string): string {
  return normaliseParsed(new URL(url)).href;
}

/** Returns the normalised address with all variant parameters removed. */
export function variantKey(url: string, variantParams: readonly string[]): string {
  const drop = new Set(variantParams.map((param) => param.toLowerCase()));
  return normaliseParsed(new URL(url), drop).href;
}

/** Decides whether the explorer may follow a link, checking safety and dedupe rules in order. */
export function followDecision(url: string, ctx: FollowContext, name = ""): FollowDecision {
  const parsed = parseUrl(url);
  if (parsed === null || !ctx.scope.allows(parsed)) {
    return { follow: false, reason: "off_site" };
  }

  const norm = normaliseParsed(parsed);
  if (isDownloadFile(norm.pathname)) {
    return { follow: false, reason: "file" };
  }

  const actionInput = {
    pathSegments: pathSegmentsOf(norm.pathname),
    paramNames: [...norm.searchParams.keys()],
    name,
  };
  if (isActionLink(actionInput, ctx.packActionWords)) {
    return { follow: false, reason: "action" };
  }

  if (matchesNeverPrefix(norm.pathname, ctx.never)) {
    return { follow: false, reason: "never" };
  }

  const drop = new Set(ctx.variantParams.map((param) => param.toLowerCase()));
  const key = normaliseParsed(norm, drop).href;
  if (ctx.seenVariantKeys.has(key)) {
    return { follow: false, reason: "variant" };
  }

  if (!ctx.robotsAllows(`${norm.pathname}${norm.search}`)) {
    return { follow: false, reason: "robots" };
  }

  return { follow: true };
}
