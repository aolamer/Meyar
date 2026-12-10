import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseAppearance,
  parseAppInfo,
  parseAppleLanguages,
  parseContentSize,
  parseSimctlDevices,
} from "../src/ios/device.js";
import { createHelperClient } from "../src/ios/helper-client.js";
import { IosSnapshotSource, screenOf } from "../src/ios/source.js";
import { adaptSnapshot, type TreeContext } from "../src/ios/tree.js";
import { IOS_RECORDED_DIR, legs, outputWith, recordedOutputs } from "./support/ios-recorded.js";

/**
 * The files the spike recorded on a real Simulator (`specs/005-ios-app-testing/spike.md`) run through the real readers.
 * Each checked folder holds an `expected.json` with the value the reader must give. The Simulator job records again;
 * a format that changes in a new Xcode or iOS fails here and never passes silently.
 */

/** The folders whose check does not run to the end on the recording, so there is nothing to read (spike.md section 1). */
const GAPS: Readonly<Record<string, string>> = {
  "09-apple-pay-sheet": "the helper did not see the payment sheet (F9): spike.md section 1",
  "10-system-links": "no app's link left the app on this Simulator (F10): spike.md section 1",
  "11-alert-app-state": "no permission alert was observed (F11): spike.md section 1",
  "12-leave-field":
    "the typing ran past the recorder's wait, so the next call got 503 (F12): spike.md section 1",
  "18-sheet-process-probe":
    "the helper was gone after the departure checks that ran before it, so nothing was read (F18): spike.md section 4",
  "19-permission-alert-wait":
    "the helper was gone after the departure checks that ran before it, so nothing was read (F19): spike.md section 4",
};

/** The folders with no check yet. Open work: a check is added with its `expected.json`, then the folder leaves this list. */
const UNCHECKED: readonly string[] = [
  "01-simctl-help",
  "03-screenshot",
  "04-loopback-reach",
  "05-runner-start-and-relaunch",
  "07-swiftui-container-frame",
  "15-request-timing",
  "16-runner-identifier-and-removal",
  "17-device-types-and-points",
  "20-keyboard-leave",
  "21-app-leave-buttons",
];

/** The folders that have a check and an `expected.json`. */
const CHECKED: readonly string[] = [
  "02-devices-and-bootstatus",
  "06-app-version",
  "08-label-and-value-rtl",
  "13-snapshot-depth-and-time",
  "14-readings",
];

/** The bundle identifier of the demo app, as the recording names it. */
const APP = "dev.meyar.demo.store";

/** The context the snapshot is read against: the screen of the recording, scale 3, the app in front. */
const CONTEXT: TreeContext = { id: 1, takenAt: 0, scale: 3, bundleId: APP, foreground: true };

function expectedOf(leg: string, folder: string): Record<string, unknown> {
  const file = path.join(IOS_RECORDED_DIR, leg, folder, "expected.json");
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
}

function classCounts(nodes: readonly { readonly className: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const node of nodes) counts[node.className] = (counts[node.className] ?? 0) + 1;
  return counts;
}

/** The body of a recorded HTTP answer: the output of the command that names the route. */
const httpBody = outputWith;

/** Serves recorded bodies on loopback, keyed by route, so the real client reads them. */
function serve(
  bodies: Readonly<Record<string, string>>,
): Promise<{ port: number; server: Server }> {
  const server = createServer((request, response) => {
    const body = bodies[request.url ?? ""];
    response.statusCode = body === undefined ? 404 : 200;
    response.setHeader("content-type", "application/json");
    response.end(body ?? "");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ port: (server.address() as AddressInfo).port, server });
    });
  });
}

for (const leg of legs()) {
  describe(`recorded Simulator answers: ${leg}`, () => {
    const folders = readdirSync(path.join(IOS_RECORDED_DIR, leg), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    it("every folder is checked, a named gap, or open work; each check has its expected.json", () => {
      const known = new Set([...Object.keys(GAPS), ...UNCHECKED, ...CHECKED]);
      expect(folders.filter((folder) => !known.has(folder))).toEqual([]);
      for (const folder of CHECKED) {
        expect(existsSync(path.join(IOS_RECORDED_DIR, leg, folder, "expected.json")), folder).toBe(
          true,
        );
      }
    });

    it("02: the device listing has the booted iPhone 17 and no other booted device", () => {
      const outputs = recordedOutputs(`${leg}/02-devices-and-bootstatus/stdout.txt`);
      const devices = parseSimctlDevices(outputWith(outputs, "simctl list devices -j"));
      expect(devices.filter((device) => device.booted)).toEqual(
        expectedOf(leg, "02-devices-and-bootstatus").booted,
      );
    });

    it("06: the app's information, read from the old-style property list", () => {
      const outputs = recordedOutputs(`${leg}/06-app-version/stdout.txt`);
      const info = parseAppInfo(outputWith(outputs, "simctl appinfo"), APP);
      const expected = expectedOf(leg, "06-app-version");
      expect(info).toEqual({
        installed: expected.installed,
        version: expected.version,
        build: expected.build,
      });
    });

    it("14: the text size, the appearance and the language, each from its own command", () => {
      const outputs = recordedOutputs(`${leg}/14-readings/stdout.txt`);
      const expected = expectedOf(leg, "14-readings");
      expect(parseContentSize(outputWith(outputs, "content_size"))).toBe(expected.contentSize);
      expect(parseAppearance(outputWith(outputs, "appearance"))).toBe(expected.appearance);
      expect(parseAppleLanguages(outputWith(outputs, "AppleLanguages"))).toBe(expected.language);
    });

    it("13: the snapshot file adapts: every element is kept, the root is the app, the clipped label is whole", () => {
      const file = readFileSync(
        path.join(IOS_RECORDED_DIR, leg, "13-snapshot-depth-and-time", "snapshot.json"),
        "utf8",
      );
      const snapshot = adaptSnapshot(JSON.parse(file) as unknown, CONTEXT);
      const expected = expectedOf(leg, "13-snapshot-depth-and-time");
      expect(snapshot.nodes).toHaveLength(Number(expected.nodeCount));
      expect(snapshot.nodes[0]?.className).toBe(expected.rootClass);
      expect(snapshot.activePackage).toBe(expected.activePackage);
      expect(classCounts(snapshot.nodes)).toEqual(expected.classCounts);
      // A line cut by its frame keeps its whole text: the element is narrower, the label is not shortened (F13).
      expect(snapshot.nodes.some((node) => node.text === expected.clippedLabel)).toBe(true);
    });

    it("08: the state answer and the snapshot answer, read through the real client and adapter", async () => {
      const outputs = recordedOutputs(`${leg}/08-label-and-value-rtl/stdout.txt`);
      const expected = expectedOf(leg, "08-label-and-value-rtl");
      const { port, server } = await serve({
        "/state": httpBody(outputs, "GET /state"),
        "/snapshot": httpBody(outputs, "GET /snapshot"),
      });
      try {
        const client = createHelperClient({ port, token: "a".repeat(32) });
        // `springboard` is a spike-only field of the answer: it is ignored, not an error.
        expect(await client.state()).toEqual(expected.state);
        const snapshot = adaptSnapshot(await client.snapshot(), CONTEXT);
        expect(snapshot.nodes).toHaveLength(Number(expected.nodeCount));
        expect(snapshot.activePackage).toBe(expected.activePackage);
        expect(classCounts(snapshot.nodes)).toEqual(expected.classCounts);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("08: the screen is the application's frame, whatever size the helper's own reading gives (F17)", async () => {
      const outputs = recordedOutputs(`${leg}/08-label-and-value-rtl/stdout.txt`);
      const { port, server } = await serve({
        "/state": httpBody(outputs, "GET /state"),
        "/snapshot": httpBody(outputs, "GET /snapshot"),
      });
      try {
        const client = createHelperClient({ port, token: "a".repeat(32) });
        const state = await client.state();
        const answer = await client.snapshot();
        const source = new IosSnapshotSource(
          { state: () => client.state(), snapshot: () => client.snapshot() },
          APP,
          { now: () => 0, sleep: async () => undefined },
        );
        const snapshot = await source.take();
        const screen = source.recordOf(snapshot.id)?.screen;
        // Both legs: the iPhone 17 is 402 x 874 points at scale 3. Leg A's own reading said 320 x 480.
        expect(screen).toEqual({ width: 402, height: 874, scale: 3 });
        expect(screenOf(state, answer.elements)).toEqual(screen);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("08: a visible, enabled element with no `hittable` is kept as enabled, not as unhittable (F13)", () => {
      const outputs = recordedOutputs(`${leg}/08-label-and-value-rtl/stdout.txt`);
      const body = JSON.parse(httpBody(outputs, "GET /snapshot")) as unknown;
      const snapshot = adaptSnapshot(body, CONTEXT);
      const buttons = snapshot.nodes.filter((node) => node.className === "android.widget.Button");
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) expect(button.enabled).toBe(true);
    });

    for (const [folder, reason] of Object.entries(GAPS)) {
      it.skip(`${folder}: ${reason}`, () => undefined);
    }
  });
}

/**
 * The screens of the demo app, as `record-screens.test.ts` recorded them, against the reading code (T104): the real
 * adapter takes every recorded tree, and the reading of each screen is the one the recorder noted.
 */
describe("recorded Simulator answers: the demo app's screens", () => {
  const SCREENS = path.join(IOS_RECORDED_DIR, "screens");
  const graph = JSON.parse(readFileSync(path.join(SCREENS, "graph.json"), "utf8")) as {
    start: string;
    screens: Record<
      string,
      {
        snapshot: string;
        state: { app: string; modal: string; screen: { scale: number } };
        transitions: { to: string }[];
      }
    >;
  };

  it("adapts the tree of every screen the helper could read, keeping every element", () => {
    for (const [name, screen] of Object.entries(graph.screens)) {
      if (screen.state.modal !== "none" || screen.state.app !== "foreground") continue;
      const raw = JSON.parse(readFileSync(path.join(SCREENS, screen.snapshot), "utf8")) as {
        elements: unknown[];
      };
      if (raw.elements.length === 0) continue;
      const adapted = adaptSnapshot(raw, { ...CONTEXT, scale: screen.state.screen.scale });
      expect(adapted.nodes, name).toHaveLength(raw.elements.length);
      expect(adapted.activePackage, name).toBe(APP);
    }
  });

  it("starts at the screen the app opens on, and every link and tap of the graph names a screen of it", () => {
    expect(graph.screens[graph.start]).toBeDefined();
    for (const [name, screen] of Object.entries(graph.screens)) {
      for (const transition of screen.transitions) {
        expect(graph.screens[transition.to], `${name} -> ${transition.to}`).toBeDefined();
      }
    }
  });
});
