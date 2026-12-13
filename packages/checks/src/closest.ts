/**
 * The names closest to a mistyped one. Shared by the refusals that name the fix: an unknown rule, journey,
 * page or element. A name is offered only when it is close, so a far-off name gets no hint at all.
 */

/** At most this many names are offered. */
const MAX_CLOSEST = 3;

/**
 * The most edits a close name may be away: a third of the longer name, and never less than two, so a
 * short name still gets a hint for a one-letter slip.
 */
function closeLimit(a: string, b: string): number {
  return Math.max(2, Math.floor(Math.max(a.length, b.length) / 3));
}

/** The names closest to a mistyped one, by edit distance, at most three; only the close ones. */
export function closestNames(name: string, known: readonly string[]): string[] {
  return known
    .map((candidate) => ({ candidate, distance: editDistance(name, candidate) }))
    .filter(({ candidate, distance }) => distance <= closeLimit(name, candidate))
    .sort((a, b) => a.distance - b.distance || a.candidate.localeCompare(b.candidate))
    .slice(0, MAX_CLOSEST)
    .map((item) => item.candidate);
}

/** The Levenshtein distance between two strings: the edits that turn one into the other. */
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitute = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, substitute));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}
