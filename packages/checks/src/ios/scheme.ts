/**
 * Pure validation of the links the iOS sink may open and of the schemes the app may declare.
 * The sink refuses a bad link before any process starts (contracts/surface-and-simulator.md,
 * "Validation inside the sink"), and a map slot may only use a scheme the app declared in
 * `ios.url_schemes` (contracts/map-ios.md section 2, contracts/config-and-cli.md). Nothing here
 * touches a process, a file or the network, so the real sink and the fake can both call it.
 */

export const REFUSED_SCHEMES: readonly string[] = [
  "http",
  "https",
  "tel",
  "sms",
  "mailto",
  "facetime",
  "itms-apps",
  "itms-services",
  "maps",
  "prefs",
  "app-settings",
  "shortcuts",
  "file",
  "javascript",
  "data",
  // The system's own schemes that leave the app (the web in Safari, the stores, the dialler and messages, Settings, the
  // media apps). A scheme an app registers itself is the developer's own statement in `ios.url_schemes`; these never are.
  "x-safari-http",
  "x-safari-https",
  "itms",
  "itms-appss",
  "itms-books",
  "itms-bookss",
  "itms-messages",
  "itms-messagess",
  "itms-watch",
  "itms-watchs",
  "itunes",
  "shoebox",
  "telprompt",
  "facetime-audio",
  "message",
  "app-prefs",
  "calshow",
  "music",
  "musics",
  "videos",
  "podcast",
  "podcasts",
];

// The source string is fixed by the contract ("Validation inside the sink"); the test compares it.
// The control range is the point of the pattern: a link holding a control character must not match.
// biome-ignore lint/suspicious/noControlCharactersInRegex: the range \x00-\x1f is what rejects links holding control characters
export const LINK_PATTERN: RegExp = /^[a-z][a-z0-9+.-]*:\/\/[^\s\x00-\x1f]{1,280}$/u;

export const SCHEME_NAME_PATTERN: RegExp = /^[a-z][a-z0-9+.-]*$/u;

export type LinkRefusalReason = "malformed" | "refused_scheme" | "undeclared_scheme";

export type LinkCheck =
  | { readonly ok: true; readonly scheme: string }
  | { readonly ok: false; readonly reason: LinkRefusalReason; readonly scheme: string | null };

// The scheme is cut off the raw link first so it can be lowercased; LINK_PATTERN alone would
// reject a scheme spelled in capitals before validateLink could normalise it.
const SCHEME_HEAD = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//u;

export function validateLink(url: string, declared: readonly string[]): LinkCheck {
  const head = SCHEME_HEAD.exec(url);
  const raw = head === null ? undefined : head[1];
  if (raw === undefined) {
    // Nothing before a `://` reads as a scheme, so there is none to report.
    return { ok: false, reason: "malformed", scheme: null };
  }
  // Lowercasing is length-preserving on this ASCII alphabet, so slicing by the raw length is safe.
  const scheme = raw.toLowerCase();
  const normalized = scheme + url.slice(raw.length);
  if (!LINK_PATTERN.test(normalized)) {
    return { ok: false, reason: "malformed", scheme };
  }
  // A refused scheme stays refused even when the app declares it: the declaration cannot make
  // the Simulator open a universal link, the dialler or a settings page.
  if (REFUSED_SCHEMES.includes(scheme)) {
    return { ok: false, reason: "refused_scheme", scheme };
  }
  if (!declared.includes(scheme)) {
    return { ok: false, reason: "undeclared_scheme", scheme };
  }
  return { ok: true, scheme };
}

export function validateSchemeName(
  name: string,
): { readonly ok: true } | { readonly ok: false; readonly reason: "malformed" | "refused_scheme" } {
  if (!SCHEME_NAME_PATTERN.test(name)) return { ok: false, reason: "malformed" };
  if (REFUSED_SCHEMES.includes(name)) return { ok: false, reason: "refused_scheme" };
  return { ok: true };
}
