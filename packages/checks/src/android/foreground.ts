import { type Adb, AdbError, type Foreground, type StartResult } from "./types.js";

/**
 * The foreground guard: which package holds the focus after an input, and how to get back to the app when it does
 * not. Specified in `specs/003-android-app-testing/research.md` section 7, with the recorded facts in `spike.md`
 * (facts 5 and 13) and invariants S3 and S4 of `contracts/surface-and-adb.md`.
 *
 * Unknown is never "fine": when the focus cannot be read, nothing is pressed and the verdict says so.
 */

/** What the foreground says about the app. `departed` and `crashed` both name the package that has the focus. */
export type ForegroundVerdict =
  | { readonly state: "app" }
  | { readonly state: "departed"; readonly package: string }
  | { readonly state: "crashed"; readonly package: string | null }
  | { readonly state: "unknown" };

/** The text scanned is capped, so a huge or hostile dump costs bounded time. */
const SCAN_LIMIT = 2_000_000;

const CURRENT_FOCUS = /^[ \t]*mCurrentFocus=(.*)$/mu;
const FOCUSED_APP = /^[ \t]*mFocusedApp=(.*)$/mu;
const WINDOW_TOKEN = /^Window\{[^\s}]+\s+u\d+\s+([^\s}]+)\}/u;
const ACTIVITY_TOKEN = /^ActivityRecord\{[^\s}]+\s+u\d+\s+([^\s}]+)/u;
/** A token without a `/` is a package only when it has at least one dot (`StatusBar` is a window, not a package). */
const DOTTED_PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/u;
/** The part before a `/` is a package whether or not it has a dot. */
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/u;

/** The package of a window or activity token: the text before the `/`, or the whole token when it is a dotted name. */
function packageFromToken(token: string): string | null {
  const slash = token.indexOf("/");
  if (slash !== -1) {
    const pkg = token.slice(0, slash);
    return PACKAGE.test(pkg) ? pkg : null;
  }
  return DOTTED_PACKAGE.test(token) ? token : null;
}

function packageOfWindow(rest: string): string | null {
  const token = WINDOW_TOKEN.exec(rest)?.[1];
  return token === undefined ? null : packageFromToken(token);
}

function packageOfActivity(rest: string): string | null {
  const token = ACTIVITY_TOKEN.exec(rest)?.[1];
  return token === undefined ? null : packageFromToken(token);
}

/**
 * Reads the focused package and the focused app from the text of `dumpsys window displays`: the first
 * `mCurrentFocus=` line and the first `mFocusedApp=` line. Anything it cannot read is null. It never throws.
 */
export function parseForeground(windowsText: string): Foreground {
  const text = windowsText.length > SCAN_LIMIT ? windowsText.slice(0, SCAN_LIMIT) : windowsText;
  const focus = CURRENT_FOCUS.exec(text)?.[1];
  const focused = FOCUSED_APP.exec(text)?.[1];
  return {
    package: focus === undefined ? null : packageOfWindow(focus),
    focusedApp: focused === undefined ? null : packageOfActivity(focused),
  };
}

/**
 * Judges one reading. The focused package decides; `running` (the app's process, `pidof`) only tells a departure
 * from a crash when another package has the focus. A focus that cannot be read is `unknown`, even when the focused
 * app says the app is in front.
 */
export function judgeForeground(
  fg: Foreground,
  app: string,
  running: boolean | null,
): ForegroundVerdict {
  if (fg.package === null) return { state: "unknown" };
  if (fg.package === app) return { state: "app" };
  if (running === true) return { state: "departed", package: fg.package };
  if (running === false) return { state: "crashed", package: fg.package };
  return { state: "unknown" };
}

/**
 * Reads the device once and judges it. `processRunning` is asked only when another package has the focus, so a
 * healthy check costs one call. An `AdbError` from the window dump is `unknown`; one from `processRunning` counts as
 * `null`.
 */
export async function checkForeground(
  adb: Pick<Adb, "windows" | "processRunning">,
  app: string,
): Promise<ForegroundVerdict> {
  let text: string;
  try {
    text = await adb.windows();
  } catch (error) {
    if (error instanceof AdbError) return { state: "unknown" };
    throw error;
  }
  const fg = parseForeground(text);
  if (fg.package === null || fg.package === app) return judgeForeground(fg, app, null);
  let running: boolean | null;
  try {
    running = await adb.processRunning(app);
  } catch (error) {
    if (error instanceof AdbError) running = null;
    else throw error;
  }
  return judgeForeground(fg, app, running);
}

const BACK_ATTEMPTS = 3;

const defaultWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Brings the app back to the front after a departure or a crash, and reports which of the three outcomes happened.
 * Back is pressed only after a departure, at most three times, checking after each press. A crash or an unknown focus
 * skips Back and restarts the app by deep link, which names the package. Nothing else is ever called.
 */
export async function recover(
  adb: Pick<Adb, "back" | "windows" | "processRunning" | "openDeepLink">,
  app: string,
  restartLink: string | null,
  wait: (ms: number) => Promise<void> = defaultWait,
): Promise<"returned" | "restarted" | "failed"> {
  const first = await checkForeground(adb, app);
  if (first.state === "app") return "returned";
  if (first.state === "departed") {
    for (let attempt = 0; attempt < BACK_ATTEMPTS; attempt += 1) {
      try {
        await adb.back();
      } catch (error) {
        if (error instanceof AdbError) break;
        throw error;
      }
      await wait(500);
      const verdict = await checkForeground(adb, app);
      if (verdict.state === "app") return "returned";
      if (verdict.state === "crashed" || verdict.state === "unknown") break;
    }
  }
  return restart(adb, app, restartLink, wait);
}

async function restart(
  adb: Pick<Adb, "windows" | "processRunning" | "openDeepLink">,
  app: string,
  restartLink: string | null,
  wait: (ms: number) => Promise<void>,
): Promise<"restarted" | "failed"> {
  if (restartLink === null) return "failed";
  let started: StartResult;
  try {
    started = await adb.openDeepLink(restartLink, app);
  } catch (error) {
    if (error instanceof AdbError) return "failed";
    throw error;
  }
  if (!started.ok) return "failed";
  await wait(1500);
  const verdict = await checkForeground(adb, app);
  return verdict.state === "app" ? "restarted" : "failed";
}
