import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parsePathRecord, pictureSize } from "../../../packages/checks/src/run/path.js";
import {
  type Backend,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  simulatorUdid,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The path record of an iOS run on the real Simulator (spec 004, T091, US7): `path.json` beside the report, and one
 * plain picture of each screen the run reached, as the Simulator shows it, with no outline. The pictures are the size
 * of the screen in pixels, so the press points (fractions of the picture) land on the same pixels the dashboard draws
 * them over, and the record holds no typed contact detail and no address. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a
 * booted Simulator with the demo app installed), and nothing on the demo's port.
 */

/** The contact details the demo config supplies: the record may hold none of them. */
const CONTACT_SEARCH = ["512345678", "شارع الملك فهد"] as const;

let backend: Backend;
beforeAll(async () => {
  simulatorUdid();
  backend = await startBackend();
});
afterAll(async () => {
  await backend.close();
});

describe("the path record of an iOS run", () => {
  it("writes path.json with a plain picture of each screen, the size of the screen", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const dir = tempDir("path-record");
    const report = await runDemo({
      backend,
      journeys: ["product-to-checkout", "checkout-contact-forms"],
      evidenceDir: dir,
    });
    expect(report.platform).toBe("ios");

    const text = fs.readFileSync(path.join(dir, "path.json"), "utf8");
    const record = parsePathRecord(text);
    expect(record, "path.json parses").not.toBeNull();
    if (record === null) return;
    expect(record.platform).toBe("ios");
    expect(record.screens.length).toBeGreaterThan(2);

    for (const screen of record.screens) {
      expect(screen.picture, `the picture of ${screen.id}`).toMatch(
        /^evidence\/screen-\d+\.(jpg|png)$/u,
      );
      const file = path.join(dir, screen.picture ?? "");
      const bytes = fs.readFileSync(file);
      expect(bytes.length).toBeGreaterThan(500);
      // The picture is what the Simulator's screen shows: its size is the screen's in pixels, and the record says so.
      expect(screen.size, `the size of ${screen.id}`).not.toBeNull();
      expect(pictureSize(bytes)).toEqual(screen.size);
    }

    // Every press lands inside the picture.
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

    // The record holds no typed contact detail, no address of the test backend and no address of the loopback.
    for (const detail of CONTACT_SEARCH) {
      expect(text, `path.json holds ${detail}`).not.toContain(detail);
    }
    expect(text).not.toContain("127.0.0.1");
    expect(text).not.toContain("http");
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
