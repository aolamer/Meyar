import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AskRequest, ModelClient } from "../src/ai/client/client.js";
import { type ReviewOutcome, reviewReport } from "../src/ai/review.js";
import type { AiSettings } from "../src/ai/types.js";
import { type PathRecord, PathRecorder, writePath } from "../src/run/path.js";
import { silent } from "./support/fake-model.js";

const GOLDEN = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);

const SETTINGS: AiSettings = {
  enabled: true,
  interface: "chat",
  model: "llava:13b",
  where: "local",
  baseUrl: "http://127.0.0.1:11434/v1",
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

/** A value a visitor types into a contact field; the path must never hold it. */
const CONTACT = "0551234567";

const SIZE = { width: 8, height: 8 };

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-contact-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A small PNG whose pixels depend on `seed`, so every picture has its own bytes. */
function png(seed: number): Buffer {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

/** A report folder: report.json from the golden with `evidence` listed, and the pictures by seed. */
function makeReport(
  pictures: Readonly<Record<string, number>>,
  evidence?: readonly string[],
): string {
  const dir = path.join(root, "run");
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  const names = evidence ?? Object.keys(pictures);
  report.evidence = names.map((file) => ({ element: "layout.page", page: "home", file }));
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  for (const [file, seed] of Object.entries(pictures)) {
    fs.writeFileSync(path.join(dir, file), png(seed));
  }
  return dir;
}

/** A path record with one screen per entry, in order, on one scenario. */
function pathOf(
  screens: readonly { picture: string; contactTyped: boolean; page?: string }[],
): PathRecord {
  return {
    version: "1.0",
    platform: "web",
    startedAt: "2026-12-07T05:40:00.000Z",
    screens: screens.map((screen, index) => ({
      id: `s${index + 1}`,
      scenario: "checkout-contact-forms",
      page: screen.page ?? `page-${index + 1}`,
      picture: screen.picture,
      size: SIZE,
      contactTyped: screen.contactTyped,
    })),
    presses: [],
  };
}

async function writeRecord(dir: string, record: PathRecord): Promise<void> {
  expect(await writePath(dir, record)).toBe(true);
}

function run(
  dir: string,
  client: ModelClient,
  extra: { dryRun?: boolean } = {},
): Promise<ReviewOutcome> {
  return reviewReport({
    reportDir: dir,
    settings: SETTINGS,
    client,
    dismissed: [],
    dryRun: extra.dryRun ?? false,
    layerVersion: "0.1.0",
  });
}

function as<K extends ReviewOutcome["kind"]>(
  outcome: ReviewOutcome,
  kind: K,
): Extract<ReviewOutcome, { kind: K }> {
  if (outcome.kind !== kind) throw new Error(`expected ${kind}, got ${outcome.kind}`);
  return outcome as Extract<ReviewOutcome, { kind: K }>;
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** The bytes of each request's picture, in order. */
function sentBytes(client: { readonly calls: readonly AskRequest[] }): Buffer[] {
  return client.calls.map((call) => Buffer.from(call.picture?.bytes ?? new Uint8Array()));
}

describe("contact guard: the screens the layer may read", () => {
  it("never passes a picture taken after a contact detail was typed, and lists it as not sent", async () => {
    const dir = makeReport({ "evidence/screen-1.png": 1, "evidence/screen-2.png": 2 });
    await writeRecord(
      dir,
      pathOf([
        { picture: "evidence/screen-1.png", contactTyped: true },
        { picture: "evidence/screen-2.png", contactTyped: false },
      ]),
    );

    const dry = as(await run(dir, silent(), { dryRun: true }), "dry_run");
    expect(dry.notSent).toEqual([{ file: "evidence/screen-1.png", why: "contact_typed" }]);
    expect(dry.planned.map((picture) => picture.file)).toEqual(["evidence/screen-2.png"]);

    const model = silent();
    as(await run(dir, model), "done");
    expect(model.calls).toHaveLength(1);
    for (const bytes of sentBytes(model)) expect(bytes.equals(png(1))).toBe(false);
    expect(sentBytes(model)[0]?.equals(png(2))).toBe(true);
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    expect(disclosure.notSent).toEqual([{ file: "evidence/screen-1.png", why: "contact_typed" }]);
    const sent = disclosure.sent as { files: { file: string }[] };
    expect(sent.files.map((item) => item.file)).toEqual(["evidence/screen-2.png"]);
  });

  it("also leaves out a later picture on the same scenario that is typed too", async () => {
    const dir = makeReport({
      "evidence/screen-1.png": 1,
      "evidence/screen-2.png": 2,
      "evidence/screen-3.png": 3,
    });
    await writeRecord(
      dir,
      pathOf([
        { picture: "evidence/screen-1.png", contactTyped: true },
        { picture: "evidence/screen-2.png", contactTyped: true },
        { picture: "evidence/screen-3.png", contactTyped: false },
      ]),
    );

    const model = silent();
    const outcome = as(await run(dir, model), "done");
    expect(outcome.read).toBe(1);
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    expect(disclosure.notSent).toEqual([
      { file: "evidence/screen-1.png", why: "contact_typed" },
      { file: "evidence/screen-2.png", why: "contact_typed" },
    ]);
    expect(sentBytes(model)[0]?.equals(png(3))).toBe(true);
  });

  it("sends a picture taken after the contact field was cleared again, as the recorder writes it", async () => {
    const dir = makeReport({
      "evidence/screen-1.png": 1,
      "evidence/screen-2.png": 2,
      "evidence/screen-3.png": 3,
    });
    const recorder = new PathRecorder("web", "2026-12-07T05:40:00.000Z");
    recorder.beginScenario("checkout-contact-forms");
    recorder.screen("page-1", "evidence/screen-1.png", SIZE);
    recorder.contactFilled();
    recorder.screen("page-2", "evidence/screen-2.png", SIZE);
    recorder.contactCleared();
    recorder.screen("page-3", "evidence/screen-3.png", SIZE);
    await writeRecord(dir, recorder.toRecord());

    const model = silent();
    as(await run(dir, model), "done");
    expect(model.calls).toHaveLength(2);
    expect(sentBytes(model)[0]?.equals(png(1))).toBe(true);
    expect(sentBytes(model)[1]?.equals(png(3))).toBe(true);
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    expect(disclosure.notSent).toEqual([{ file: "evidence/screen-2.png", why: "contact_typed" }]);
  });

  it("never writes path.json", async () => {
    const dir = makeReport({ "evidence/screen-1.png": 1, "evidence/screen-2.png": 2 });
    await writeRecord(
      dir,
      pathOf([
        { picture: "evidence/screen-1.png", contactTyped: true },
        { picture: "evidence/screen-2.png", contactTyped: false },
      ]),
    );
    const before = fs.readFileSync(path.join(dir, "path.json"));

    as(await run(dir, silent()), "done");

    expect(fs.readFileSync(path.join(dir, "path.json"))).toEqual(before);
  });
});

describe("contact guard: the path record never holds the typed value", () => {
  it("reports the next screen as typed after a fill, and as clear after a clear", () => {
    const recorder = new PathRecorder("web", "2026-12-07T05:40:00.000Z");
    recorder.beginScenario("checkout-contact-forms");
    recorder.screen("page-1", "evidence/screen-1.png", SIZE);
    recorder.contactFilled();
    recorder.screen("page-2", "evidence/screen-2.png", SIZE);
    recorder.contactCleared();
    recorder.screen("page-3", "evidence/screen-3.png", SIZE);

    const screens = recorder.toRecord().screens;
    expect(screens.map((screen) => screen.contactTyped)).toEqual([false, true, false]);
  });

  it("writes a path record in which the typed value and its digits are absent", async () => {
    const dir = makeReport({ "evidence/screen-1.png": 1, "evidence/screen-2.png": 2 });
    const recorder = new PathRecorder("web", "2026-12-07T05:40:00.000Z");
    recorder.beginScenario("checkout-contact-forms");
    recorder.screen("page-1", "evidence/screen-1.png", SIZE);
    recorder.press("contact-field", { x: 0.5, y: 0.5 }, "done");
    recorder.contactFilled();
    recorder.press("submit", null, "done");
    recorder.screen("page-2", "evidence/screen-2.png", SIZE);
    await writeRecord(dir, recorder.toRecord());

    const text = fs.readFileSync(path.join(dir, "path.json"), "utf8");
    expect(text).not.toContain(CONTACT);
    expect(text).not.toContain(CONTACT.slice(1));
    expect(text.replace(/\D/gu, "")).not.toContain(CONTACT.slice(1));
  });
});

describe("contact guard: the evidence photos", () => {
  it("sends an evidence photo that is not a screen, and not a photo of a typed screen", async () => {
    const dir = makeReport(
      {
        "evidence/screen-1.png": 1,
        "evidence/screen-2.png": 2,
        "evidence/screen-3.png": 3,
      },
      ["evidence/screen-1.png", "evidence/screen-2.png", "evidence/screen-3.png"],
    );
    await writeRecord(
      dir,
      pathOf([
        { picture: "evidence/screen-1.png", contactTyped: true },
        { picture: "evidence/screen-2.png", contactTyped: false },
      ]),
    );

    const model = silent();
    as(await run(dir, model), "done");
    expect(model.calls).toHaveLength(2);
    expect(sentBytes(model)[0]?.equals(png(2))).toBe(true);
    expect(sentBytes(model)[1]?.equals(png(3))).toBe(true);
    for (const bytes of sentBytes(model)) expect(bytes.equals(png(1))).toBe(false);
  });
});
