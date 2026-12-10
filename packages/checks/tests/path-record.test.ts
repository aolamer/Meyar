import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import {
  PATH_FILE,
  type PathRecord,
  PathRecorder,
  parsePathRecord,
  pictureSize,
  writePath,
} from "../src/run/path.js";

const STARTED = "2026-12-07T05:40:00.000Z";

/** A recorder that has walked one scenario with two screens and one press on each. */
function walkedRecorder(): PathRecorder {
  const recorder = new PathRecorder("web", STARTED);
  recorder.beginScenario("product-to-checkout");
  recorder.beginStep(0, "open");
  recorder.screen("product", "evidence/screen-1.jpg", { width: 1280, height: 720 });
  recorder.beginStep(1, "add_to_cart");
  recorder.press("cart.add", { x: 0.8125, y: 0.6404 }, "done");
  recorder.beginStep(2, "open");
  recorder.screen("cart", "evidence/screen-2.jpg", { width: 1280, height: 720 });
  recorder.press(null, null, "refused");
  return recorder;
}

describe("path record shape", () => {
  it("writes exactly the contract's keys", () => {
    const record = walkedRecorder().toRecord();
    expect(Object.keys(record).sort()).toEqual([
      "platform",
      "presses",
      "screens",
      "startedAt",
      "version",
    ]);
    expect(record.version).toBe("1.0");
    expect(record.platform).toBe("web");
    expect(record.startedAt).toBe(STARTED);
    expect(Object.keys(record.screens[0] ?? {}).sort()).toEqual(
      ["contactTyped", "id", "page", "picture", "scenario", "size"].sort(),
    );
    expect(Object.keys(record.presses[0] ?? {}).sort()).toEqual(
      ["element", "outcome", "screen", "step", "verb", "x", "y"].sort(),
    );
  });

  it("never carries typed values, page text or URLs, even when given element ids only", () => {
    const text = JSON.stringify(walkedRecorder().toRecord());
    expect(text).not.toMatch(/https?:\/\//u);
    expect(text).not.toMatch(/@/u);
    expect(text).toContain("cart.add");
  });

  it("defaults startedAt to the current time", () => {
    const before = Date.now();
    const record = new PathRecorder("android").toRecord();
    const at = Date.parse(record.startedAt);
    expect(at).toBeGreaterThanOrEqual(before - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("returns a copy from toRecord that does not change the recorder", () => {
    const recorder = walkedRecorder();
    const record = recorder.toRecord();
    record.screens.length = 0;
    record.presses.length = 0;
    expect(recorder.toRecord().screens).toHaveLength(2);
    expect(recorder.toRecord().presses).toHaveLength(2);
  });
});

describe("screen ids and pages", () => {
  it("numbers screens in order across two scenarios", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("first");
    expect(recorder.screen("product", null, null)).toBe("s1");
    expect(recorder.screen("cart", null, null)).toBe("s2");
    recorder.beginScenario("second");
    expect(recorder.screen("product", null, null)).toBe("s3");
    expect(recorder.toRecord().screens.map((screen) => screen.scenario)).toEqual([
      "first",
      "first",
      "second",
    ]);
  });

  it("does not add a screen when the same page is reached again, and makes it current", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("browse");
    recorder.screen("product", "evidence/screen-1.jpg", null);
    recorder.screen("cart", "evidence/screen-2.jpg", null);
    expect(recorder.screen("product", "evidence/screen-3.jpg", null)).toBe("s1");
    recorder.press("product.back", null, "done");
    const record = recorder.toRecord();
    expect(record.screens).toHaveLength(2);
    expect(record.presses[0]?.screen).toBe("s1");
  });

  it("forgets the pages of an earlier scenario, so a page is a new screen again", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("one");
    expect(recorder.screen("product", null, null)).toBe("s1");
    recorder.beginScenario("two");
    expect(recorder.screen("product", null, null)).toBe("s2");
  });

  it("has no current screen until the first screen of a scenario", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("one");
    recorder.press("cart.add", null, "failed");
    expect(recorder.toRecord().presses[0]?.screen).toBeNull();
  });
});

describe("contact typed flag", () => {
  it("turns on after a contact field is filled and off after it is cleared", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("checkout");
    recorder.screen("checkout", null, null);
    recorder.contactFilled();
    recorder.screen("review", null, null);
    recorder.contactCleared();
    recorder.screen("done", null, null);
    expect(recorder.toRecord().screens.map((screen) => screen.contactTyped)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("never goes below zero", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("checkout");
    recorder.contactCleared();
    recorder.contactCleared();
    recorder.screen("checkout", null, null);
    expect(recorder.toRecord().screens[0]?.contactTyped).toBe(false);
    recorder.contactFilled();
    recorder.screen("review", null, null);
    expect(recorder.toRecord().screens[1]?.contactTyped).toBe(true);
  });

  it("resets the typed count when a scenario begins", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("one");
    recorder.contactFilled();
    recorder.beginScenario("two");
    recorder.screen("checkout", null, null);
    expect(recorder.toRecord().screens[0]?.contactTyped).toBe(false);
  });
});

describe("presses", () => {
  it("records the step, the verb and the current screen", () => {
    const press = walkedRecorder().toRecord().presses[0];
    expect(press).toEqual({
      screen: "s1",
      step: 1,
      verb: "add_to_cart",
      element: "cart.add",
      x: 0.813,
      y: 0.64,
      outcome: "done",
    });
  });

  it("gives null x and y when there is no point", () => {
    const press = walkedRecorder().toRecord().presses[1];
    expect(press?.x).toBeNull();
    expect(press?.y).toBeNull();
    expect(press?.element).toBeNull();
    expect(press?.outcome).toBe("refused");
  });

  it("rounds x and y to three decimals", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("round");
    recorder.screen("product", null, null);
    recorder.press("a", { x: 0.1234, y: 0.9996 }, "done");
    const press = recorder.toRecord().presses[0];
    expect(press?.x).toBe(0.123);
    expect(press?.y).toBe(1);
  });
});

describe("writePath", () => {
  it("writes the record as two-space JSON with one trailing newline", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "path-write-"));
    const record = walkedRecorder().toRecord();
    expect(await writePath(dir, record)).toBe(true);
    const text = readFileSync(path.join(dir, PATH_FILE), "utf8");
    expect(text).toBe(`${JSON.stringify(record, null, 2)}\n`);
  });

  it("returns false and throws nothing when the folder cannot be created", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "path-fail-"));
    const blocker = path.join(dir, "blocker");
    writeFileSync(blocker, "not a folder");
    expect(await writePath(path.join(blocker, "inner"), walkedRecorder().toRecord())).toBe(false);
  });
});

describe("parsePathRecord", () => {
  it("round-trips a written record", () => {
    const record: PathRecord = walkedRecorder().toRecord();
    expect(parsePathRecord(JSON.stringify(record, null, 2))).toEqual(record);
  });

  it("returns null for bad JSON", () => {
    expect(parsePathRecord("{ nope")).toBeNull();
  });

  it("returns null for the wrong shape", () => {
    const good = JSON.parse(JSON.stringify(walkedRecorder().toRecord())) as Record<string, unknown>;
    expect(parsePathRecord(JSON.stringify({ ...good, platform: "windows" }))).toBeNull();
    expect(parsePathRecord(JSON.stringify({ ...good, version: "2.0" }))).toBeNull();
    expect(parsePathRecord(JSON.stringify({ ...good, screens: "s1" }))).toBeNull();
    expect(parsePathRecord("[]")).toBeNull();
  });

  it("returns null for a picture name outside the evidence folder", () => {
    const good = JSON.parse(JSON.stringify(walkedRecorder().toRecord())) as {
      screens: Array<Record<string, unknown>>;
    };
    const first = good.screens[0];
    if (!first) throw new Error("the walk has a screen");
    first.picture = "evidence/../report.json";
    expect(parsePathRecord(JSON.stringify(good))).toBeNull();
    first.picture = "/etc/passwd";
    expect(parsePathRecord(JSON.stringify(good))).toBeNull();
  });

  it("accepts a null picture", () => {
    const recorder = new PathRecorder("web", STARTED);
    recorder.beginScenario("one");
    recorder.screen("product", null, null);
    expect(parsePathRecord(JSON.stringify(recorder.toRecord()))).not.toBeNull();
  });
});

describe("pictureSize", () => {
  it("reads the size of a real PNG", () => {
    const image = new PNG({ width: 320, height: 200 });
    const bytes = new Uint8Array(PNG.sync.write(image));
    expect(pictureSize(bytes)).toEqual({ width: 320, height: 200 });
  });

  it("reads the size of a JPEG from its SOF0 segment after an APP0 segment", () => {
    const bytes = new Uint8Array([
      0xff,
      0xd8, // SOI
      0xff,
      0xe0,
      0x00,
      0x10, // APP0, length 16 (including the two length bytes)
      ...new Array<number>(14).fill(0),
      0xff,
      0xc0,
      0x00,
      0x11, // SOF0, length 17
      0x08, // precision
      0x02,
      0xd0, // height 720
      0x05,
      0x00, // width 1280
      0x03,
      0x01,
      0x22,
      0x00,
      0x02,
      0x11,
      0x01,
      0x03,
      0x11,
      0x01,
    ]);
    expect(pictureSize(bytes)).toEqual({ width: 1280, height: 720 });
  });

  it("returns null for garbage and for empty input", () => {
    expect(
      pictureSize(
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]),
      ),
    ).toBeNull();
    expect(pictureSize(new Uint8Array(0))).toBeNull();
  });

  it("returns null for a truncated JPEG", () => {
    expect(pictureSize(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00]))).toBeNull();
  });
});
