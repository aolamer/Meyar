import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseNightMode } from "../src/android/adb.js";
import { confirmEmulator, parseDevices, readEnvironment } from "../src/android/device.js";
import { hasArea, parseDump } from "../src/android/dump.js";
import { parseForeground } from "../src/android/foreground.js";
import { pngSize } from "../src/android/shot.js";
import { createFakeDevice } from "./support/fake-adb.js";
import { RECORDED_DIR, readRecorded } from "./support/recorded.js";
import { loadGraph } from "./support/screens.js";

/**
 * The files the spike recorded on a real emulator (`specs/003-android-app-testing/spike.md`) run through the real
 * parsers. The emulator job records them again; when a new Android release changes a format, a parser here fails
 * and the change never passes silently.
 */

function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

const recorded = filesUnder(RECORDED_DIR).map((file) =>
  path.relative(RECORDED_DIR, file).split(path.sep).join("/"),
);

/** What `Adb.dump()` hands the parser: the XML up to the last closing tag, without the success line after it. */
function xmlOf(text: string): string {
  const end = text.lastIndexOf("</hierarchy>");
  return end === -1 ? text : text.slice(0, end + "</hierarchy>".length);
}

describe("recorded dumps", () => {
  const dumps = recorded.filter(
    (file) =>
      file.endsWith(".txt") &&
      /dump/u.test(path.basename(file)) &&
      readRecorded(file).includes("<hierarchy"),
  );

  it("finds the recorded dumps", () => {
    expect(dumps.length).toBeGreaterThanOrEqual(15);
  });

  it.each(dumps)("%s parses with the real parser", (file) => {
    const snapshot = parseDump(xmlOf(readRecorded(file)), 1, 0);
    expect(snapshot.nodes.length).toBeGreaterThan(0);
    // The root window has a package. Real dumps hold nodes whose bounds are inverted or flat (a scrolled-away row):
    // they have no area, so nothing can be found by position at them, and every bound is a whole number.
    expect(snapshot.activePackage).not.toBeNull();
    for (const node of snapshot.nodes) {
      const { left, top, right, bottom } = node.bounds;
      expect([left, top, right, bottom].every(Number.isInteger)).toBe(true);
      expect(hasArea(node.bounds)).toBe(right > left && bottom > top);
    }
  });

  it("keeps the order and the parent of every node consistent", () => {
    const snapshot = parseDump(xmlOf(readRecorded("03-tags/dump.txt")), 1, 0);
    snapshot.nodes.forEach((node, index) => {
      expect(node.order).toBe(index);
      if (node.parent !== null) {
        expect(snapshot.nodes[node.parent]?.children).toContain(node.order);
      }
    });
  });
});

describe("recorded window text", () => {
  const windows = recorded.filter((file) => file.endsWith("window-displays.txt"));

  it("finds the recorded window texts", () => {
    expect(windows.length).toBeGreaterThanOrEqual(5);
  });

  it.each(windows)("%s names a focused package", (file) => {
    const foreground = parseForeground(readRecorded(file));
    expect(foreground.package).not.toBeNull();
    expect(foreground.focusedApp).not.toBeNull();
  });

  it("reads the three windows the spike told apart", () => {
    expect(parseForeground(readRecorded("05-foreground/main-window-displays.txt")).package).toBe(
      "com.google.android.apps.nexuslauncher",
    );
    expect(
      parseForeground(readRecorded("05-foreground/permission-window-displays.txt")).package,
    ).toBe("com.google.android.permissioncontroller");
    expect(
      parseForeground(readRecorded("05-foreground/settings-window-displays.txt")).package,
    ).toBe("com.android.settings");
  });
});

describe("recorded device lines and readings", () => {
  it("parses the recorded `adb devices -l` as one emulator", () => {
    const lines = parseDevices(readRecorded("00-preflight/adb-devices-l.txt"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ serial: "emulator-5554", state: "device" });
  });

  it("confirms the recorded emulator through the real check", async () => {
    const properties = JSON.parse(readRecorded("00-preflight/properties.json")) as Record<
      string,
      string
    >;
    const confirmed = await confirmEmulator({
      property: async (name) => properties[name] ?? null,
    });
    expect(confirmed).toBe(true);
  });

  it("reads the recorded environment through the real reader", async () => {
    const size = /(\d+)x(\d+)/u.exec(readRecorded("00-preflight/wm-size.txt"));
    const properties = JSON.parse(readRecorded("00-preflight/properties.json")) as Record<
      string,
      string
    >;
    const env = await readEnvironment(
      {
        property: async (name) => properties[name] ?? null,
        displaySize: async () =>
          size === null ? null : { width: Number(size[1]), height: Number(size[2]) },
        setting: async () => "1.0",
        packageInfo: async () => readRecorded("12-package/dumpsys-package.txt"),
      },
      "dev.meyar.demo.store",
      "emulator-5554",
    );
    expect(env).toMatchObject({
      serial: "emulator-5554",
      androidRelease: "16",
      sdk: "36",
      screen: { width: 1080, height: 2400 },
      appVersionName: "1.0",
    });
  });
});

describe("the fake device speaks the recorded format", () => {
  it("answers `devices` and the window text in the shapes the recording shows", async () => {
    const fake = createFakeDevice(
      loadGraph(path.join(import.meta.dirname, "fixtures/android/mini")),
    );
    const lines = await fake.adb.devices();
    expect(lines.every((line) => line.state === "device")).toBe(true);
    const windows = await fake.adb.windows();
    expect(parseForeground(windows).package).toBe("dev.meyar.demo.store");
  });

  it("has every recorded folder it should", () => {
    for (const folder of ["00-preflight", "03-tags", "05-foreground", "13-crash"]) {
      expect(existsSync(path.join(RECORDED_DIR, folder))).toBe(true);
    }
  });
});

describe("the night mode the emulator printed (spec 004, T009)", () => {
  it("reads the words `cmd uimode night` prints, and nothing else", () => {
    expect(parseNightMode("Night mode: yes\n")).toBe("yes");
    expect(parseNightMode("Night mode: no\n")).toBe("no");
    expect(parseNightMode("Night mode: auto\n")).toBe("auto");
    expect(parseNightMode("Night mode: custom_schedule\n")).toBe("auto");
    expect(parseNightMode("Unknown command: night\n")).toBeNull();
    expect(parseNightMode("")).toBeNull();
  });

  // Fact 14 was recorded by the emulator job (run 47799370460, API 36): the words the device prints in each state.
  const outputOf = (name: string): string => {
    const text = readRecorded(`14-night-mode/${name}`);
    const exit = /^exit (\d+)\n/u.exec(text);
    expect(exit, name).not.toBeNull();
    expect(exit?.[1], name).toBe("0");
    return text.slice(exit?.[0].length ?? 0);
  };

  it.each([
    ["original", "no"],
    ["after-yes", "yes"],
    ["after-no", "no"],
    ["after-auto", "auto"],
  ] as const)("reads the recorded %s state as %s with the real parser", (label, word) => {
    expect(parseNightMode(outputOf(`read-${label}.txt`))).toBe(word);
  });

  it("recorded the stored setting for each state, and put the emulator back as it found it", () => {
    // `settings get secure ui_night_mode`: 0 follows the hour, 1 is light, 2 is dark.
    expect(outputOf("setting-original.txt").trim()).toBe("1");
    expect(outputOf("setting-after-yes.txt").trim()).toBe("2");
    expect(outputOf("setting-after-no.txt").trim()).toBe("1");
    expect(outputOf("setting-after-auto.txt").trim()).toBe("0");
    expect(parseNightMode(outputOf("restore.txt"))).toBe(
      parseNightMode(outputOf("read-original.txt")),
    );
  });

  it("took the plain capture at the size of the display", () => {
    const size = /(\d+)x(\d+)/u.exec(readRecorded("14-night-mode/wm-size.txt"));
    const png = readFileSync(path.join(RECORDED_DIR, "14-night-mode", "plain-screen.png"));
    expect(pngSize(png)).toEqual({ width: Number(size?.[1]), height: Number(size?.[2]) });
  });
});
