import { ADVISORY_HEADING, ADVISORY_NOT_USED, type Bilingual } from "./text.js";

export const ADVISORY_START = "<!-- meyar:advisory:start -->";
export const ADVISORY_END = "<!-- meyar:advisory:end -->";

/*
 * The texts are fixed strings with no HTML-special characters, so they are written without the
 * escaping html.ts applies; html.ts imports this module, so importing back from it would be a cycle.
 */
function bilingualSpans(text: Bilingual): string {
  return `<span data-l="ar" lang="ar">${text.ar}</span><span data-l="en" lang="en">${text.en}</span>`;
}

/** The whole advisory block for a run where the AI layer was off, markers included. */
export function advisoryNotUsedBlock(): string {
  return `${ADVISORY_START}
<section id="advisory"><h2>${bilingualSpans(ADVISORY_HEADING)}</h2><p>${bilingualSpans(ADVISORY_NOT_USED)}</p></section>
${ADVISORY_END}`;
}

/**
 * Replaces the text between the two markers with `inner`, keeping the markers and changing no other
 * byte. Returns null unless the page has exactly one start marker and one end marker, start first.
 */
export function replaceAdvisoryBlock(html: string, inner: string): string | null {
  const start = html.indexOf(ADVISORY_START);
  const end = html.indexOf(ADVISORY_END);
  if (start === -1 || end === -1 || end < start) return null;
  if (html.indexOf(ADVISORY_START, start + 1) !== -1) return null;
  if (html.indexOf(ADVISORY_END, end + 1) !== -1) return null;
  const head = html.slice(0, start + ADVISORY_START.length);
  const tail = html.slice(end);
  return `${head}\n${inner}\n${tail}`;
}
