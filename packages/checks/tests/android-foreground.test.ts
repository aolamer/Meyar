import { describe, expect, it } from "vitest";
import {
  checkForeground,
  type ForegroundVerdict,
  judgeForeground,
  parseForeground,
  recover,
} from "../src/android/foreground.js";
import { AdbError, type StartResult } from "../src/android/types.js";
import { readRecorded } from "./support/recorded.js";

const APP = "dev.meyar.demo.store";
const LAUNCHER = "com.google.android.apps.nexuslauncher";
const PERMISSION = "com.google.android.permissioncontroller";
const SETTINGS = "com.android.settings";

/** A dump whose focused window and focused app are both `pkg`, shaped like the recorded lines. */
function focusOn(pkg: string): string {
  return [
    "WINDOW MANAGER DISPLAY CONTENTS (dumpsys window displays)",
    `  mCurrentFocus=Window{1a2b3c u0 ${pkg}/${pkg}.MainActivity}`,
    `  mFocusedApp=ActivityRecord{9f8e u0 ${pkg}/.MainActivity t4}`,
    "",
  ].join("\n");
}

const NOTHING = { package: null, focusedApp: null };

describe("parseForeground on the recorded dumps", () => {
  it.each([
    ["05-foreground/main-window-displays.txt", LAUNCHER, LAUNCHER],
    ["05-foreground/permission-window-displays.txt", PERMISSION, PERMISSION],
    ["05-foreground/settings-window-displays.txt", SETTINGS, SETTINGS],
    ["13-crash/crash-window-displays.txt", SETTINGS, SETTINGS],
    ["13-crash/after-back-window-displays.txt", LAUNCHER, LAUNCHER],
  ])("%s", (file, focused, focusedApp) => {
    expect(parseForeground(readRecorded(file))).toEqual({ package: focused, focusedApp });
  });
});

describe("parseForeground on hand-written dumps", () => {
  it("reads the app itself", () => {
    expect(parseForeground(focusOn(APP))).toEqual({ package: APP, focusedApp: APP });
  });

  it("reads a window with a package and no activity", () => {
    const text = `  mCurrentFocus=Window{1a2b3c u0 ${APP}}\n`;
    expect(parseForeground(text)).toEqual({ package: APP, focusedApp: null });
  });

  it("is null for mCurrentFocus=null", () => {
    expect(parseForeground("  mCurrentFocus=null\n")).toEqual({ package: null, focusedApp: null });
  });

  it("is null for a system window that is not a package", () => {
    expect(parseForeground("  mCurrentFocus=Window{x u0 StatusBar}\n").package).toBeNull();
    expect(parseForeground("  mCurrentFocus=Window{x u0 NavigationBar0}\n").package).toBeNull();
    expect(parseForeground("  mCurrentFocus=Window{x u0 PopupWindow:1a2b}\n").package).toBeNull();
    expect(parseForeground("  mCurrentFocus=Window{x u0 NotificationShade}\n").package).toBeNull();
  });

  it("is null when the focus line is absent", () => {
    expect(
      parseForeground(`  mFocusedApp=ActivityRecord{9f8e u0 ${APP}/.MainActivity t4}\n`),
    ).toEqual({
      package: null,
      focusedApp: APP,
    });
  });

  it("takes the first display when there are two", () => {
    const text = `${focusOn(APP)}\n${focusOn(LAUNCHER)}`;
    expect(parseForeground(text)).toEqual({ package: APP, focusedApp: APP });
  });

  it("is null for an empty string", () => {
    expect(parseForeground("")).toEqual(NOTHING);
  });

  it("is null for garbage and never throws", () => {
    expect(parseForeground("\u0000￿{}}}{{{ %%% mCurrentFocus=Window{")).toEqual(NOTHING);
    expect(parseForeground("\u0000\u0001\u0002 random bytes\r\n\t\t")).toEqual(NOTHING);
  });

  it("is null for 3 MB of text with no focus line", () => {
    expect(parseForeground("x".repeat(3_000_000))).toEqual(NOTHING);
    expect(parseForeground("line\n".repeat(600_000))).toEqual(NOTHING);
  });

  it("is null for a 3 MB focus token and does not throw", () => {
    expect(parseForeground(`  mCurrentFocus=Window{${"a".repeat(3_000_000)}`)).toEqual(NOTHING);
  });

  it("ignores a focus line that lies beyond the 2 MB scan cap", () => {
    expect(parseForeground(`${"\n".repeat(2_000_000)}${focusOn(APP)}`)).toEqual(NOTHING);
  });

  it("reads a focus line that lies inside the 2 MB scan cap", () => {
    expect(parseForeground(`${"\n".repeat(1_000)}${focusOn(APP)}`)).toEqual({
      package: APP,
      focusedApp: APP,
    });
  });
});

describe("judgeForeground", () => {
  const app = { package: APP, focusedApp: APP };
  const other = { package: PERMISSION, focusedApp: PERMISSION };
  const unreadable = { package: null, focusedApp: APP };
  const unreadableNoApp = { package: null, focusedApp: null };

  it.each([
    ["the app in front", app, true, { state: "app" }],
    ["the app in front, process reading ignored", app, null, { state: "app" }],
    ["the app in front, no process", app, false, { state: "app" }],
    ["another package, process alive", other, true, { state: "departed", package: PERMISSION }],
    ["another package, no process", other, false, { state: "crashed", package: PERMISSION }],
    ["another package, process unreadable", other, null, { state: "unknown" }],
    ["focus unreadable, process alive", unreadable, true, { state: "unknown" }],
    ["focus unreadable, no process", unreadable, false, { state: "unknown" }],
    ["focus unreadable, process unreadable", unreadable, null, { state: "unknown" }],
    ["nothing readable", unreadableNoApp, true, { state: "unknown" }],
  ] as const)("%s", (_name, fg, running, expected) => {
    expect(judgeForeground(fg, APP, running)).toEqual(expected satisfies ForegroundVerdict);
  });
});

describe("checkForeground", () => {
  /** A stub with a scripted window dump and process answer, and a record of every call made. */
  function device(options: { windows: string | AdbError; running?: boolean | null | AdbError }): {
    adb: { windows(): Promise<string>; processRunning(pkg: string): Promise<boolean | null> };
    calls: string[];
  } {
    const calls: string[] = [];
    return {
      calls,
      adb: {
        windows: async () => {
          calls.push("windows");
          if (options.windows instanceof AdbError) throw options.windows;
          return options.windows;
        },
        processRunning: async () => {
          calls.push("processRunning");
          const answer = options.running ?? null;
          if (answer instanceof AdbError) throw answer;
          return answer;
        },
      },
    };
  }

  it("makes no processRunning call when the app is in front", async () => {
    const { adb, calls } = device({ windows: focusOn(APP) });
    expect(await checkForeground(adb, APP)).toEqual({ state: "app" });
    expect(calls).toEqual(["windows"]);
  });

  it("is departed for a permission dialog while the process lives", async () => {
    const { adb } = device({
      windows: readRecorded("05-foreground/permission-window-displays.txt"),
      running: true,
    });
    expect(await checkForeground(adb, APP)).toEqual({ state: "departed", package: PERMISSION });
  });

  it("is crashed for the launcher when there is no process", async () => {
    const { adb } = device({
      windows: readRecorded("13-crash/after-back-window-displays.txt"),
      running: false,
    });
    expect(await checkForeground(adb, APP)).toEqual({ state: "crashed", package: LAUNCHER });
  });

  it("is unknown when the window dump throws an AdbError", async () => {
    const { adb, calls } = device({ windows: new AdbError("failed", "dumpsys failed") });
    expect(await checkForeground(adb, APP)).toEqual({ state: "unknown" });
    expect(calls).toEqual(["windows"]);
  });

  it("counts a thrown AdbError from processRunning as null, so unknown", async () => {
    const { adb } = device({
      windows: readRecorded("05-foreground/settings-window-displays.txt"),
      running: new AdbError("timeout", "pidof timed out"),
    });
    expect(await checkForeground(adb, APP)).toEqual({ state: "unknown" });
  });

  it("is unknown without asking the process when the focus is unreadable", async () => {
    const { adb, calls } = device({ windows: "mCurrentFocus=null\n", running: true });
    expect(await checkForeground(adb, APP)).toEqual({ state: "unknown" });
    expect(calls).not.toContain("processRunning");
  });
});

describe("recover", () => {
  const LINK = "meyardemo://home";
  const noWait = async (): Promise<void> => {};

  /**
   * A device whose window dumps and process answers are scripted in order; the last answer repeats. Every call is
   * recorded, so a test can assert which operations ran and how often.
   */
  function scripted(script: {
    windows: readonly (string | AdbError)[];
    running?: readonly (boolean | null)[];
    start?: StartResult | AdbError;
  }) {
    const calls: string[] = [];
    let windowsAt = 0;
    let runningAt = 0;
    const pick = <T>(list: readonly T[], at: number): T => {
      const item = list[Math.min(at, list.length - 1)];
      if (item === undefined) throw new Error("an empty script");
      return item;
    };
    const adb = {
      back: async (): Promise<void> => {
        calls.push("back");
      },
      windows: async (): Promise<string> => {
        calls.push("windows");
        const item = pick(script.windows, windowsAt);
        windowsAt += 1;
        if (item instanceof AdbError) throw item;
        return item;
      },
      processRunning: async (_pkg: string): Promise<boolean | null> => {
        calls.push("processRunning");
        const item = pick(script.running ?? [null], runningAt);
        runningAt += 1;
        return item;
      },
      openDeepLink: async (_uri: string, _pkg: string): Promise<StartResult> => {
        calls.push("openDeepLink");
        const item = script.start ?? { ok: true, activity: null };
        if (item instanceof AdbError) throw item;
        return item;
      },
    };
    return { adb, calls };
  }

  const launcher = focusOn(LAUNCHER);
  const app = focusOn(APP);

  it("returns without pressing anything when the app is already in front", async () => {
    const { adb, calls } = scripted({ windows: [app] });
    expect(await recover(adb, APP, LINK, noWait)).toBe("returned");
    expect(calls).toEqual(["windows"]);
  });

  it("returns after one Back when that Back reaches the app", async () => {
    const { adb, calls } = scripted({ windows: [launcher, app], running: [true] });
    expect(await recover(adb, APP, LINK, noWait)).toBe("returned");
    expect(calls.filter((call) => call === "back")).toHaveLength(1);
    expect(calls).not.toContain("openDeepLink");
  });

  it("restarts by deep link after three Backs that fail", async () => {
    const { adb, calls } = scripted({
      windows: [launcher, launcher, launcher, launcher, app],
      running: [true],
    });
    expect(await recover(adb, APP, LINK, noWait)).toBe("restarted");
    expect(calls.filter((call) => call === "back")).toHaveLength(3);
    expect(calls.filter((call) => call === "openDeepLink")).toHaveLength(1);
  });

  it("fails after three Backs when there is no restart link", async () => {
    const { adb, calls } = scripted({ windows: [launcher], running: [true] });
    expect(await recover(adb, APP, null, noWait)).toBe("failed");
    expect(calls.filter((call) => call === "back")).toHaveLength(3);
    expect(calls).not.toContain("openDeepLink");
  });

  it("goes straight to the restart after a crash, with no Back", async () => {
    const { adb, calls } = scripted({ windows: [launcher, app], running: [false] });
    expect(await recover(adb, APP, LINK, noWait)).toBe("restarted");
    expect(calls).not.toContain("back");
    expect(calls).toEqual(["windows", "processRunning", "openDeepLink", "windows"]);
  });

  it("fails after a crash when the start is refused", async () => {
    const { adb, calls } = scripted({
      windows: [launcher],
      running: [false],
      start: { ok: false, reason: "Activity not started" },
    });
    expect(await recover(adb, APP, LINK, noWait)).toBe("failed");
    expect(calls).not.toContain("back");
  });

  it("goes straight to the restart when the focus is unknown", async () => {
    const { adb, calls } = scripted({ windows: ["", app] });
    expect(await recover(adb, APP, LINK, noWait)).toBe("restarted");
    expect(calls).not.toContain("back");
    expect(calls).toEqual(["windows", "openDeepLink", "windows"]);
  });
});
