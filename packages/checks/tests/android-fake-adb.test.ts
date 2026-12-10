import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { parseDump } from "../src/android/dump.js";
import { parseForeground } from "../src/android/foreground.js";
import { AdbError } from "../src/android/types.js";
import { isAllowed } from "./support/adb-allowlist.js";
import { createFakeDevice, expectNoDisallowedCalls } from "./support/fake-adb.js";
import { readRecorded } from "./support/recorded.js";
import { checkGraph, type Graph, loadGraph } from "./support/screens.js";

const SERIAL = "emulator-5554";
const APP = "dev.meyar.demo.store";
const LAUNCHER = "com.google.android.apps.nexuslauncher";
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const DUMP_ARGS = ["-s", SERIAL, "exec-out", "uiautomator", "dump", "/dev/tty"];
const SUCCESS_LINE = "UI hierchary dumped to: /dev/tty\n";
/** A point inside the field of the checkout screen, and one on the button of the product and cart screens. */
const FIELD_POINT = [670, 380] as const;
const BUTTON_POINT = [540, 1880] as const;

const graph = loadGraph(MINI);

function text(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** The recorded file without its `exit N` line, when it has one. */
function recordedBody(relative: string): string {
  const content = readRecorded(relative);
  return /^exit \d+\r?\n/u.test(content) ? content.slice(content.indexOf("\n") + 1) : content;
}

/** The recorded launcher dump as the sink returns it: the XML only. */
function recordedLauncherXml(): string {
  const content = readRecorded("01-dump/dump-tty.txt");
  return content.slice(0, content.indexOf("</hierarchy>") + "</hierarchy>".length);
}

async function nodeNamed(device: ReturnType<typeof createFakeDevice>, resourceId: string) {
  const dump = parseDump(await device.adb.dump(), 0, 0);
  return dump.nodes.find((node) => node.resourceId === resourceId);
}

describe("the fake device answers as the recorded device does", () => {
  it("answers devices, properties, display, settings and packages as recorded", async () => {
    const device = createFakeDevice(graph);
    expect(text((await device.run(["devices", "-l"])).stdout)).toBe(
      readRecorded("00-preflight/adb-devices-l.txt"),
    );
    expect(await device.adb.devices()).toEqual([
      {
        serial: SERIAL,
        state: "device",
        fields: {
          product: "sdk_gphone64_x86_64",
          model: "sdk_gphone64_x86_64",
          device: "emu64xa",
          transport_id: "2",
        },
      },
    ]);
    expect(text((await device.run(["-s", SERIAL, "shell", "wm", "size"])).stdout)).toBe(
      readRecorded("00-preflight/wm-size.txt"),
    );
    expect(await device.adb.displaySize()).toEqual({ width: 1080, height: 2400 });
    expect(await device.adb.property("ro.boot.qemu")).toBe("1");
    expect(await device.adb.property("persist.sys.locale")).toBeNull();
    expect(await device.adb.setting("global", "window_animation_scale")).toBe("0.0");
    expect(await device.adb.setting("system", "font_scale")).toBe("1.0");
    expect(await device.adb.installed(APP)).toBe(true);
    expect(await device.adb.installed("com.example.other")).toBe(false);
    expect(await device.adb.packageInfo(APP)).toContain("versionName=1.0");
    expectNoDisallowedCalls(device);
  });

  it("takes the options that override the recorded answers", async () => {
    const device = createFakeDevice(graph, {
      properties: { "ro.boot.qemu": "0" },
      settings: { "global window_animation_scale": "0.5" },
      displaySize: { width: 720, height: 1600 },
      packages: [APP, "com.example.other"],
    });
    expect(await device.adb.property("ro.boot.qemu")).toBe("0");
    expect(await device.adb.setting("global", "window_animation_scale")).toBe("0.5");
    expect(await device.adb.displaySize()).toEqual({ width: 720, height: 1600 });
    expect(await device.adb.installed("com.example.other")).toBe(true);
  });

  it("reports the focus of the app's screen by its package", async () => {
    const device = createFakeDevice(graph);
    const foreground = parseForeground(await device.adb.windows());
    expect(foreground).toEqual({ package: APP, focusedApp: APP });
  });

  it("answers a dump as the screen XML, then the success line on the same chunk", async () => {
    const device = createFakeDevice(graph);
    const raw = text((await device.run(DUMP_ARGS)).stdout);
    expect(raw.endsWith(`</hierarchy>${SUCCESS_LINE}`)).toBe(true);
    const xml = await device.adb.dump();
    expect(xml.startsWith("<?xml")).toBe(true);
    expect(xml.endsWith("</hierarchy>")).toBe(true);
    expect(parseDump(xml, 0, 0).activePackage).toBe(APP);
  });

  it("answers a screenshot with a PNG, at the display size only when the display is small", async () => {
    const device = createFakeDevice(graph);
    const png = await device.adb.screenshot();
    expect(Array.from(png.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(PNG.sync.read(Buffer.from(png)).width).toBe(40);

    const small = createFakeDevice({ ...graph, display: { width: 60, height: 120 } });
    const image = PNG.sync.read(Buffer.from(await small.adb.screenshot()));
    expect([image.width, image.height]).toEqual([60, 120]);
  });

  it("answers a deep link with the recorded start output and changes the screen", async () => {
    const device = createFakeDevice(graph);
    const raw = await device.run([
      "-s",
      SERIAL,
      "shell",
      "am",
      "start",
      "-W",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      "meyardemo://product/dates",
      APP,
    ]);
    expect(raw.code).toBe(0);
    expect(text(raw.stdout)).toBe(recordedBody("06-start/am-start-view.txt"));
    expect(device.screen()).toBe("product");
    expect(await device.adb.openDeepLink("meyardemo://cart", APP)).toEqual({
      ok: true,
      activity: "dev.meyar.demo.store/.SpikeActivity",
    });
    expect(device.screen()).toBe("cart");
  });

  it("refuses a deep link that no transition matches, with the Activity error", async () => {
    const device = createFakeDevice(graph);
    const reply = await device.adb.openDeepLink("meyardemo://nowhere", APP);
    expect(reply).toEqual({
      ok: false,
      reason: expect.stringMatching(/^Error: Activity not started, unable to resolve Intent/u),
    });
    expect(device.screen()).toBe("home");
  });
});

describe("taps, typing and keys follow the screen graph", () => {
  it("follows a tap on a tagged button, and a tap on a button by its text", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://product/dates", APP);
    await device.adb.tap(10, 10);
    expect(device.screen()).toBe("product");
    await device.adb.tap(...BUTTON_POINT);
    expect(device.screen()).toBe("product_added");
    await device.adb.tap(...BUTTON_POINT);
    expect(device.screen()).toBe("cart");
    await device.adb.tap(...BUTTON_POINT);
    expect(device.screen()).toBe("checkout");
    expectNoDisallowedCalls(device);
  });

  it("focuses a field on a tap, and a tap on another node takes the focus away", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://cart", APP);
    await device.adb.tap(...BUTTON_POINT);
    await device.adb.tap(...FIELD_POINT);
    expect((await nodeNamed(device, "field_mobile"))?.focused).toBe(true);
    await device.adb.tap(540, 130);
    expect((await nodeNamed(device, "field_mobile"))?.focused).toBe(false);
  });

  it("types digits and plus into the focused field, and clears it", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://cart", APP);
    await device.adb.tap(...BUTTON_POINT);
    await device.adb.tap(...FIELD_POINT);
    await device.adb.typeDigits("0512345678");
    expect(device.typed("field_mobile")).toBe("0512345678");
    expect((await nodeNamed(device, "field_mobile"))?.text).toBe("0512345678");
    await device.adb.typeDigits("+966");
    expect(device.typed("field_mobile")).toBe("0512345678+966");
    await device.adb.clearField(14);
    expect(device.typed("field_mobile")).toBe("");
    expect((await nodeNamed(device, "field_mobile"))?.text).toBe("");
    expect(device.screen()).toBe("checkout");
    expectNoDisallowedCalls(device);
  });

  it("leaves the screen unchanged when Tab takes the focus from a valid number", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://cart", APP);
    await device.adb.tap(...BUTTON_POINT);
    await device.adb.tap(...FIELD_POINT);
    await device.adb.typeDigits("0512345678");
    await device.adb.tab();
    expect(device.screen()).toBe("checkout");
    expect((await nodeNamed(device, "field_mobile"))?.focused).toBe(false);
  });

  it("shows the error screen after Tab with a number that does not match", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://cart", APP);
    await device.adb.tap(...BUTTON_POINT);
    await device.adb.tap(...FIELD_POINT);
    await device.adb.typeDigits("0123456789");
    await device.adb.tab();
    expect(device.screen()).toBe("checkout_phone_error");
    expect((await nodeNamed(device, "field_mobile_error"))?.text).toBe("رقم الجوال غير صحيح");
    expect(device.typed("field_mobile")).toBe("0123456789");
  });

  it("goes back to home on BACK, from any screen", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://product/dates", APP);
    await device.adb.back();
    expect(device.screen()).toBe("home");
  });

  it("takes a swipe transition when the graph has one", async () => {
    const scrolled: Graph = {
      ...graph,
      transitions: [...graph.transitions, { from: "home", on: { swipe: true }, to: "product" }],
    };
    const device = createFakeDevice(scrolled);
    await device.adb.swipe(540, 1800, 540, 600);
    expect(device.screen()).toBe("product");
  });

  it("answers a screen that is not settled with dumps that differ, then settles", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://cart", APP);
    const first = await device.adb.dump();
    const second = await device.adb.dump();
    const third = await device.adb.dump();
    const fourth = await device.adb.dump();
    expect(first).toContain('text="loading 1"');
    expect(second).toContain('text="loading 2"');
    expect(third).not.toContain("loading");
    expect(third).toBe(fourth);
  });
});

describe("the app's process, the crash and the departure", () => {
  it("a crash leaves no process, puts the launcher in front, and answers the launcher's dump", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://product/dates", APP);
    expect(await device.adb.openDeepLink("meyardemo://crash", APP)).toEqual({
      ok: true,
      activity: "dev.meyar.demo.store/.SpikeActivity",
    });
    expect(device.crashed()).toBe(true);
    expect(device.screen()).toBe("launcher");
    expect(await device.adb.processRunning(APP)).toBe(false);

    const pidof = await device.run(["-s", SERIAL, "shell", "pidof", APP]);
    expect(pidof.code).toBe(1);
    expect(text(pidof.stdout)).toBe("");

    expect(parseForeground(await device.adb.windows())).toEqual({
      package: LAUNCHER,
      focusedApp: LAUNCHER,
    });
    expect(text((await device.run(DUMP_ARGS)).stdout)).toBe(readRecorded("01-dump/dump-tty.txt"));
    expect(await device.adb.dump()).toBe(recordedLauncherXml());

    await device.adb.back();
    expect(device.screen()).toBe("launcher");

    await device.adb.openDeepLink("meyardemo://product/dates", APP);
    expect(device.crashed()).toBe(false);
    expect(device.screen()).toBe("product");
    expect(await device.adb.processRunning(APP)).toBe(true);
  });

  it("a force-stop ends the process without a crash, and a deep link starts it again", async () => {
    const device = createFakeDevice(graph);
    await device.adb.stopApp(APP);
    expect(await device.adb.processRunning(APP)).toBe(false);
    expect(device.crashed()).toBe(false);
    expect(device.screen()).toBe("launcher");
    await device.adb.openDeepLink("meyardemo://cart", APP);
    expect(await device.adb.processRunning(APP)).toBe(true);
    expect(device.screen()).toBe("cart");
  });

  it("a process that does not start with the device reports no process", () => {
    const stopped = createFakeDevice({ ...graph, processRunning: false });
    expect(stopped.screen()).toBe("launcher");
    expect(stopped.crashed()).toBe(false);
  });
});

describe("faults, refusals and the reset", () => {
  it("fails the next call with each fault kind, and answers normally after", async () => {
    const device = createFakeDevice(graph);
    device.failNext("timeout");
    await expect(device.adb.dump()).rejects.toMatchObject({ kind: "timeout" });
    device.failNext("idle");
    await expect(device.adb.dump()).rejects.toMatchObject({ kind: "not_settled" });
    device.failNext("missing");
    await expect(device.adb.tap(1, 1)).rejects.toMatchObject({ kind: "adb_missing" });
    device.failNext("exit");
    await expect(device.adb.tap(1, 1)).rejects.toMatchObject({ kind: "failed" });
    expect(parseDump(await device.adb.dump(), 0, 0).activePackage).toBe(APP);
  });

  it("fails the nth call of an operation from the faults list", async () => {
    const device = createFakeDevice(graph, {
      faults: [{ operation: "dump", nth: 2, kind: "idle" }],
    });
    await device.adb.dump();
    await expect(device.adb.dump()).rejects.toMatchObject({ kind: "not_settled" });
    expect(parseDump(await device.adb.dump(), 0, 0).activePackage).toBe(APP);
  });

  it("every call of the journey is matched by the allowlist, and no call is refused", async () => {
    const device = createFakeDevice(graph);
    await device.adb.devices();
    await device.adb.openDeepLink("meyardemo://cart", APP);
    await device.adb.dump();
    await device.adb.screenshot();
    await device.adb.tap(...BUTTON_POINT);
    await device.adb.tap(...FIELD_POINT);
    await device.adb.typeDigits("0123456789");
    await device.adb.clearField(10);
    await device.adb.typeDigits("0512345678");
    await device.adb.tab();
    await device.adb.back();
    await device.adb.swipe(540, 1800, 540, 600);
    await device.adb.processRunning(APP);
    await device.adb.windows();
    await device.adb.stopApp(APP);
    expect(device.calls.length).toBeGreaterThan(10);
    expect(device.calls.filter((call) => !isAllowed(call))).toEqual([]);
    expectNoDisallowedCalls(device);
  });

  it("refuses a call the sink would never make, and records it", async () => {
    const device = createFakeDevice(graph);
    await expect(device.run(["-s", SERIAL, "shell", "reboot"])).rejects.toBeInstanceOf(AdbError);
    expect(device.disallowed).toEqual([["-s", SERIAL, "shell", "reboot"]]);
    await expect(device.run(["-s", "emulator-5556", "shell", "wm", "size"])).rejects.toThrow(
      "refuses",
    );
    expect(device.disallowed).toHaveLength(2);
    device.reset();
    expect(device.disallowed).toEqual([]);
  });

  it("reset restores the start state and empties the lists", async () => {
    const device = createFakeDevice(graph);
    await device.adb.openDeepLink("meyardemo://cart", APP);
    await device.adb.tap(...BUTTON_POINT);
    await device.adb.tap(...FIELD_POINT);
    await device.adb.typeDigits("05");
    await expect(device.run(["bogus"])).rejects.toThrow();
    device.reset();
    expect(device.screen()).toBe("home");
    expect(device.typed("field_mobile")).toBe("");
    expect(device.crashed()).toBe(false);
    expect(device.calls).toEqual([]);
    expect(device.disallowed).toEqual([]);
    expect(await device.adb.processRunning(APP)).toBe(true);
  });
});

describe("the mini graph", () => {
  it("parses every screen as a dump of the app, with 5 to 25 nodes each", () => {
    for (const [name, screen] of Object.entries(graph.screens)) {
      const snapshot = parseDump(screen.xml, 0, 0);
      expect(snapshot.activePackage, name).toBe(APP);
      expect(snapshot.nodes.length, name).toBeGreaterThanOrEqual(5);
      expect(snapshot.nodes.length, name).toBeLessThanOrEqual(25);
    }
  });

  it("rejects a graph that names a screen it does not hold", () => {
    expect(() => checkGraph({ ...graph, start: "nope" })).toThrow('the start screen "nope"');
    expect(() =>
      checkGraph({
        ...graph,
        transitions: [{ from: "home", on: { back: true }, to: "nope" }],
      }),
    ).toThrow('the unknown screen "nope"');
  });
});
