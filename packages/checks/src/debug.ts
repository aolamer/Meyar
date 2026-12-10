/**
 * A developer's aid, never part of a report: with `MEYAR_DEBUG=1` a few decisions of a run go to the error output, so a
 * proof on a device can say why a step failed or a list was judged whole. Nothing here reaches a report or a result.
 */
export function debugLog(message: string, error?: unknown): void {
  if (process.env.MEYAR_DEBUG !== "1") return;
  const why = error instanceof Error ? `: ${error.message}` : "";
  console.error(`[meyar:debug] ${message}${why}`);
}
