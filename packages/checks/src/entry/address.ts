import type { Scope } from "../surface/surface.js";

/** The first part of a path that names a language, or a language and a country: "en", "ar-sa". */
const LOCALE = /^[a-z]{2}(?:[-_][a-z]{2})?$/iu;

interface PathParts {
  readonly locale: string | null;
  readonly rest: string;
}

function partsOf(url: URL): PathParts {
  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  const [first] = segments;
  if (first === undefined || !LOCALE.test(first)) return { locale: null, rest: segments.join("/") };
  return { locale: first, rest: segments.slice(1).join("/") };
}

function webUrl(address: string): URL | null {
  try {
    const url = new URL(address);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Where to go back to when an entry step moved the shopper: the page they were on, in the language or country the store
 * now shows. Null when they are still on it. A store often answers a choice with its home page, and what a journey
 * reads next would then be the home page under another page's name.
 */
export function addressToReturnTo(before: string, now: string, scope: Scope): string | null {
  const from = webUrl(before);
  if (from === null) return null;
  const to = webUrl(now);
  // An error page or another site: the page itself is opened again.
  if (to === null || !scope.allows(to)) return from.href;
  const old = partsOf(from);
  const current = partsOf(to);
  if (old.rest === current.rest) return null;
  if (current.locale === null) return new URL(`${from.pathname}${from.search}`, to.origin).href;
  return new URL(`/${current.locale}/${old.rest}${from.search}`, to.origin).href;
}
