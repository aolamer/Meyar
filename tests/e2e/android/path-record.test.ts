import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parsePathRecord, pictureSize } from "../../../packages/checks/src/run/path.js";
import {
  type Backend,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The path record of an Android run on the real emulator (spec 004, T026): `path.json` beside the report, and one plain
 * picture of each screen the run reached, as the emulator shows it, with no outline. The pictures are the size of the
 * display, so the press points (fractions of the picture) land on the same pixels the dashboard draws them over.
 * Needs `MEYAR_ANDROID=1`, an emulator with the demo app, and nothing on the demo's port.
 */

let serial = "";
let backend: Backend;
beforeAll(async () => {
  serial = await emulatorSerial();
  backend = await startBackend();
});
afterAll(async () => {
  await backend.close();
});

/** `adb shell wm size` prints `Physical size: 1080x2400` (and an `Override size` line when one was set). */
function displaySize(): { width: number; height: number } {
  const text = execFileSync("adb", ["-s", serial, "shell", "wm", "size"], {
    encoding: "utf8",
    timeout: 30_000,
  });
  const match = /(?:Override|Physical) size:\s*(\d+)x(\d+)/u.exec(
    text.split("\n").reverse().join("\n"),
  );
  if (match === null) throw new Error(`wm size printed no size: ${text}`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

describe("the path record of an Android run", () => {
  it("writes path.json with a plain picture of each screen, the size of the display", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const dir = tempDir("path-record");
    const report = await runDemo({
      backend,
      journeys: ["product-to-checkout"],
      evidenceDir: dir,
    });
    expect(report.platform).toBe("android");

    const record = parsePathRecord(fs.readFileSync(path.join(dir, "path.json"), "utf8"));
    expect(record, "path.json parses").not.toBeNull();
    if (record === null) return;
    expect(record.platform).toBe("android");
    expect(record.screens.length).toBeGreaterThan(2);

    const display = displaySize();
    for (const screen of record.screens) {
      expect(screen.picture, `the picture of ${screen.id}`).toMatch(
        /^evidence\/screen-\d+\.(jpg|png)$/u,
      );
      const file = path.join(dir, screen.picture ?? "");
      const bytes = fs.readFileSync(file);
      expect(bytes.length).toBeGreaterThan(500);
      // The picture is what the emulator's display shows: its size is the display's, and the record says so.
      expect(pictureSize(bytes)).toEqual(display);
      expect(screen.size).toEqual(display);
    }

    // Every press lands inside the picture, and the record holds no typed value and no address.
    for (const press of record.presses) {
      if (press.x !== null) {
        expect(press.x).toBeGreaterThanOrEqual(0);
        expect(press.x).toBeLessThanOrEqual(1);
      }
      if (press.y !== null) {
        expect(press.y).toBeGreaterThanOrEqual(0);
        expect(press.y).toBeLessThanOrEqual(1);
      }
    }
    const text = fs.readFileSync(path.join(dir, "path.json"), "utf8");
    expect(text).not.toContain("10.0.2.2");
    expect(text).not.toContain("http");
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
