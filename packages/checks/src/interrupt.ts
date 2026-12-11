/** The part of `process` this module listens on, so a test can give it an event emitter of its own. */
export interface SignalSource {
  on(signal: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(signal: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

/**
 * Stops what a run switched on when it is interrupted: the iOS helper, and the app debug log's settings on Android and
 * iOS (spec 008). Stops the helper when the run is interrupted (Ctrl+C or a terminate signal). Without it a killed Meyar leaves the
 * helper installed in the Simulator and listening on the loopback address until its own time limit. `stop` runs once, the
 * process then exits with the usual code of the signal (130, 143), and the returned function takes the listeners away
 * when the run ends by itself. A failure of `stop` is swallowed: the exit must not wait on it.
 */
export function stopOnInterrupt(
  stop: () => Promise<void>,
  exit: (code: number) => void = (code) => process.exit(code),
  source: SignalSource = process,
): () => void {
  let stopping = false;
  const on = (code: number) => () => {
    if (stopping) return;
    stopping = true;
    stop()
      .catch(() => undefined)
      .finally(() => exit(code));
  };
  const interrupt = on(130);
  const terminate = on(143);
  source.on("SIGINT", interrupt);
  source.on("SIGTERM", terminate);
  return () => {
    source.off("SIGINT", interrupt);
    source.off("SIGTERM", terminate);
  };
}
