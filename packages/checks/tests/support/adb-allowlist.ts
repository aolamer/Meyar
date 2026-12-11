import { ALLOWED_PROPERTIES, ALLOWED_SETTINGS, DEBUG_PROPERTIES } from "../../src/android/types.js";

/**
 * The allowlist of `adb` argument lists, written from `specs/003-android-app-testing/research.md` section 6. A test
 * sends every call the sink can make through a stub and asserts that each argument list matches one of these
 * patterns; the forbidden lists of the test must match none. The patterns test the arguments joined by one space.
 */

const SERIAL = "-s emulator-\\d+";
const PACKAGE = "[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+";
const DEEP_LINK = "\\S+";

function escapeText(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function alternation(values: readonly string[]): string {
  return values.map(escapeText).join("|");
}

const SETTING_PAIRS = ALLOWED_SETTINGS.map((entry) => `${entry.namespace} ${entry.name}`);

export const ALLOWED_PATTERNS: readonly { name: string; pattern: RegExp }[] = [
  { name: "devices -l", pattern: /^devices -l$/u },
  {
    name: "dump",
    pattern: new RegExp(`^${SERIAL} exec-out uiautomator dump /dev/tty$`, "u"),
  },
  { name: "screenshot", pattern: new RegExp(`^${SERIAL} exec-out screencap -p$`, "u") },
  { name: "tap", pattern: new RegExp(`^${SERIAL} shell input tap \\d+ \\d+$`, "u") },
  {
    name: "type digits",
    pattern: new RegExp(`^${SERIAL} shell input text [0-9+]{1,20}$`, "u"),
  },
  {
    name: "key (tab, back, move end, delete)",
    pattern: new RegExp(
      `^${SERIAL} shell input keyevent (?:KEYCODE_MOVE_END|KEYCODE_DEL|KEYCODE_TAB|KEYCODE_BACK)$`,
      "u",
    ),
  },
  {
    name: "swipe",
    pattern: new RegExp(`^${SERIAL} shell input swipe \\d+ \\d+ \\d+ \\d+ 300$`, "u"),
  },
  {
    name: "deep link start",
    pattern: new RegExp(
      `^${SERIAL} shell am start -W -a android\\.intent\\.action\\.VIEW -d ${DEEP_LINK} ${PACKAGE}$`,
      "u",
    ),
  },
  {
    name: "force-stop",
    pattern: new RegExp(`^${SERIAL} shell am force-stop ${PACKAGE}$`, "u"),
  },
  { name: "pidof", pattern: new RegExp(`^${SERIAL} shell pidof ${PACKAGE}$`, "u") },
  {
    name: "getprop (allowed names)",
    pattern: new RegExp(`^${SERIAL} shell getprop (?:${alternation(ALLOWED_PROPERTIES)})$`, "u"),
  },
  {
    name: "getprop (debug names, read only)",
    pattern: new RegExp(`^${SERIAL} shell getprop (?:${alternation(DEBUG_PROPERTIES)})$`, "u"),
  },
  {
    // The analytics property takes the package, `.none.` or an empty value (`''`, the restore of an empty value).
    name: "setprop debug.firebase.analytics.app (package, .none., or empty)",
    pattern: new RegExp(
      `^${SERIAL} shell setprop ${escapeText("debug.firebase.analytics.app")} (?:''|\\.none\\.|${PACKAGE})$`,
      "u",
    ),
  },
  {
    // The two tags take letters only, at most 16, or an empty value (`''`).
    name: "setprop log tags (letters, at most 16, or empty)",
    pattern: new RegExp(
      `^${SERIAL} shell setprop (?:${escapeText("log.tag.FA")}|${escapeText("log.tag.FA-SVC")}) (?:''|[A-Za-z]{1,16})$`,
      "u",
    ),
  },
  { name: "logcat -c (clear the log)", pattern: new RegExp(`^${SERIAL} logcat -c$`, "u") },
  {
    name: "logcat stream for one process",
    pattern: new RegExp(`^${SERIAL} logcat -v epoch --pid \\d+ -s FA FA-SVC$`, "u"),
  },
  { name: "wm size", pattern: new RegExp(`^${SERIAL} shell wm size$`, "u") },
  {
    name: "settings get (allowed pairs)",
    pattern: new RegExp(`^${SERIAL} shell settings get (?:${alternation(SETTING_PAIRS)})$`, "u"),
  },
  {
    name: "cmd uimode night (read, with no argument)",
    pattern: new RegExp(`^${SERIAL} shell cmd uimode night$`, "u"),
  },
  {
    name: "dumpsys window displays",
    pattern: new RegExp(`^${SERIAL} shell dumpsys window displays$`, "u"),
  },
  {
    name: "dumpsys package",
    pattern: new RegExp(`^${SERIAL} shell dumpsys package ${PACKAGE}$`, "u"),
  },
  {
    name: "pm list packages",
    pattern: new RegExp(`^${SERIAL} shell pm list packages ${PACKAGE}$`, "u"),
  },
];

/** True when the argument list, joined by one space, matches one allowed call. */
export function isAllowed(args: readonly string[]): boolean {
  const joined = args.join(" ");
  return ALLOWED_PATTERNS.some((entry) => entry.pattern.test(joined));
}
