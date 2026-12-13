import os from "node:os";

/**
 * Why the browser did not start, and what to do about it (spec 010, FR-042). One cause for each message: up to 0.3.2 every
 * cause said that Chromium may not be installed, also on a machine where it was and a system library was missing.
 */

export const SANDBOX_UNAVAILABLE =
  "The Chromium sandbox could not start. Run the scan inside the container image " +
  "mcr.microsoft.com/playwright:v1.65.2-noble as the non-root user pwuser, started with " +
  "--init --ipc=host and --security-opt seccomp=docker/seccomp_profile.json (research.md R8), " +
  "or pass sandbox:false (--no-sandbox) explicitly. The browser is never restarted without the sandbox.";

const NO_PAGE = "so no page was visited.";
const MAX_REASON = 200;
const MAX_LIBRARIES = 10;
const LIBRARY = /\blib[\w+-]+(?:\.[\w+-]+)*?\.so(?:\.\d+)*/gu;
const MISSING_LIBRARIES =
  /error while loading shared libraries|Host system is missing dependencies/u;
// Playwright's own line about a closed browser says nothing: the browser's first line on its error output does.
const BROWSER_LINE = /^(?:\s*- )?\[pid=\d+\]\[err\]\s*(.+)$/mu;
// biome-ignore lint/suspicious/noControlCharactersInRegex: the call log carries terminal colours.
const COLOURS = /\u001B\[[0-9;]*m/gu;

/** The path of any home folder, so that a message pasted into an issue names nobody. */
function withoutHome(text: string, home: string): string {
  const cut = home.length > 1 ? text.replaceAll(home, "~") : text;
  return cut.replace(/(?:\/home|\/Users|[A-Za-z]:\\Users)[\\/][^\\/\s:]+/gu, "~");
}

/**
 * @param version The Playwright this copy of Meyar runs: another version installs a browser that this one does not find.
 */
export function startErrorMessage(
  error: unknown,
  options: { readonly sandbox: boolean; readonly version: string; readonly home?: string },
): string {
  const text = String(error instanceof Error ? error.message : error).replace(COLOURS, "");
  const playwright = `npx playwright@${options.version}`;
  if (/Executable doesn't exist/iu.test(text)) {
    return `Chromium is not installed, ${NO_PAGE} Run this once in a terminal: ${playwright} install chromium`;
  }
  if (MISSING_LIBRARIES.test(text)) {
    const names = [...new Set(text.match(LIBRARY) ?? [])];
    const more = names.length > MAX_LIBRARIES ? ` and ${names.length - MAX_LIBRARIES} more` : "";
    const which = names.length === 0 ? "" : `: ${names.slice(0, MAX_LIBRARIES).join(", ")}${more}`;
    return `Chromium is installed, but this machine lacks system libraries it needs${which}, ${NO_PAGE} Run this once in a terminal (it asks for an administrator): ${playwright} install-deps chromium`;
  }
  if (options.sandbox && /sandbox/iu.test(text)) return SANDBOX_UNAVAILABLE;
  const line = BROWSER_LINE.exec(text)?.[1] ?? text.split("\n").find((part) => part.trim() !== "");
  const reason = withoutHome(line ?? "", options.home ?? os.homedir()).trim();
  return `The browser failed to start, ${NO_PAGE}${reason === "" ? "" : ` It said: ${reason.slice(0, MAX_REASON)}`}`;
}
