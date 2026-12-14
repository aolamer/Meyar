import type { SiteScope } from "../safety/scope.js";

/** Why a page could not be read without a browser. */
export type FetchFailure = "blocked_by_safety" | "page_not_reached";

export type Fetched =
  | { readonly ok: true; readonly url: string; readonly html: string }
  | { readonly ok: false; readonly why: FetchFailure };

export interface FetchOptions {
  readonly scope: SiteScope;
  /** Names the tool in the request, never the project under test. */
  readonly userAgent: string;
  /** When the whole run must have ended. */
  readonly deadline: number;
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
}

const DEFAULT_MAX_BYTES = 2_000_000;
const DEFAULT_MAX_REDIRECTS = 5;
const REQUEST_MS = 10_000;

/**
 * Reads one page of the store with a plain GET. It follows redirects by hand so that every address,
 * not only the first, must be inside the store's own site; it sends no cookie and no body; it reads
 * at most `maxBytes` and only a page that says it is HTML.
 */
export async function fetchStaticPage(start: URL, options: FetchOptions): Promise<Fetched> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  let url = start;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!options.scope.allows(url)) return { ok: false, why: "blocked_by_safety" };
    const remaining = options.deadline - Date.now();
    if (remaining <= 0) return { ok: false, why: "page_not_reached" };
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { accept: "text/html", "user-agent": options.userAgent },
        signal: AbortSignal.timeout(Math.min(REQUEST_MS, remaining)),
      });
    } catch {
      return { ok: false, why: "page_not_reached" };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (location === null) return { ok: false, why: "page_not_reached" };
      try {
        url = new URL(location, url);
      } catch {
        return { ok: false, why: "page_not_reached" };
      }
      continue;
    }
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !/^text\/html\b|^application\/xhtml\+xml\b/iu.test(type)) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, why: "page_not_reached" };
    }
    const html = await readCapped(response, maxBytes);
    return html === null
      ? { ok: false, why: "page_not_reached" }
      : { ok: true, url: url.href, html };
  }
  return { ok: false, why: "page_not_reached" };
}

/** The body as text, or null when it is longer than the cap: a page that large is not read. */
async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

export interface TextFetchOptions {
  readonly scope: SiteScope;
  /** Names the tool in the request, never the project under test. */
  readonly userAgent: string;
  /** When the whole run must have ended. */
  readonly deadline: number;
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  /**
   * Asked before every request of the chain, the first and each redirect, with the address about to be
   * asked for; false ends the fetch as `blocked_by_safety` and nothing is sent. Absent, only the scope
   * decides, as before. A research visit passes its public-address policy here (spec 009).
   */
  readonly admit?: (url: URL) => Promise<boolean>;
  /**
   * Sends one request of the chain. Absent, the runtime's own `fetch`. A research visit passes its egress point's, so
   * that the file is read over a connection to an address the policy checked (spec 011).
   */
  readonly request?: (url: URL, init: RequestInit) => Promise<Response>;
}

/**
 * The answer of a text GET: the status and, for a 2xx text answer only, the text; or why there is
 * none. `plain` is false for a 2xx answer that said it was something other than text (a store's
 * catch-all page, for instance), whose body is not read.
 */
export type FetchedText =
  | { readonly ok: true; readonly status: number; readonly text: string; readonly plain: boolean }
  | { readonly ok: false; readonly why: FetchFailure };

const TEXT_MAX_BYTES = 512 * 1024;
const TEXT_TIMEOUT_MS = 10_000;

/**
 * Reads one plain-text file of the store, such as its robots file, with a plain GET. Like
 * `fetchStaticPage` it follows redirects by hand, each address inside the store's scope; it sends no
 * cookie. Only a 2xx answer that says it is text (or says nothing) is read, at most `maxBytes`; any
 * other status is returned with no text.
 */
export async function fetchText(start: URL, options: TextFetchOptions): Promise<FetchedText> {
  const maxBytes = options.maxBytes ?? TEXT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? TEXT_TIMEOUT_MS;
  let url = start;
  for (let hop = 0; hop <= DEFAULT_MAX_REDIRECTS; hop += 1) {
    if (!options.scope.allows(url)) return { ok: false, why: "blocked_by_safety" };
    if (options.admit !== undefined && !(await options.admit(url))) {
      return { ok: false, why: "blocked_by_safety" };
    }
    const remaining = options.deadline - Date.now();
    if (remaining <= 0) return { ok: false, why: "page_not_reached" };
    let response: Response;
    try {
      response = await (options.request ?? fetch)(url, {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { accept: "text/plain", "user-agent": options.userAgent },
        signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
      });
    } catch {
      return { ok: false, why: "page_not_reached" };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (location === null) return { ok: false, why: "page_not_reached" };
      try {
        url = new URL(location, url);
      } catch {
        return { ok: false, why: "page_not_reached" };
      }
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: true, status: response.status, text: "", plain: true };
    }
    const type = response.headers.get("content-type");
    if (type !== null && !/^text\/plain\b/iu.test(type)) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: true, status: response.status, text: "", plain: false };
    }
    const text = await readCapped(response, maxBytes);
    return text === null
      ? { ok: false, why: "page_not_reached" }
      : { ok: true, status: response.status, text, plain: true };
  }
  return { ok: false, why: "page_not_reached" };
}
