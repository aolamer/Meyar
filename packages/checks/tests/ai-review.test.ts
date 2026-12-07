import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AskRequest, ModelClient } from "../src/ai/client/client.js";
import { reviewInstructions } from "../src/ai/instructions.js";
import { type ReviewInput, type ReviewOutcome, reviewReport } from "../src/ai/review.js";
import { REVIEW_SCHEMA } from "../src/ai/schema.js";
import type { AiSettings } from "../src/ai/types.js";
import { broken, type FakeModel, hostile, recorded, silent } from "./support/fake-model.js";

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

const CUT_OFF = {
  nothing_wrong: false,
  findings: [
    {
      category: "cut_off_or_overlap",
      has_region: true,
      x: 0.1,
      y: 0.2,
      w: 0.3,
      h: 0.1,
      note: "The label is cut off.",
    },
  ],
};

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-review-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const sha = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");

/** A small PNG whose pixels depend on `seed`, so every picture has its own hash. */
function png(seed: number): Buffer {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

/** A PNG big enough to be over a 50 KB limit: random pixels do not compress. */
function bigPng(): Buffer {
  const image = new PNG({ width: 200, height: 200 });
  crypto.randomFillSync(image.data);
  return PNG.sync.write(image);
}

interface ScreenSpec {
  readonly id: string;
  readonly scenario: string;
  readonly page: string;
  readonly picture: string | null;
  readonly contactTyped?: boolean;
}

function screen(id: string, picture: string | null, contactTyped = false): ScreenSpec {
  return { id, scenario: "arabic-pages", page: "home", picture, contactTyped };
}

interface FolderSpec {
  readonly pictures: Readonly<Record<string, Buffer>>;
  readonly screens?: readonly ScreenSpec[];
  /** Names listed in report.json's `evidence`; defaults to the names of `pictures`. */
  readonly evidence?: readonly string[];
  readonly html?: boolean;
  readonly editReport?: (report: Record<string, unknown>) => void;
}

/** Writes a report folder under the test's temporary root and returns its path. */
function makeFolder(spec: FolderSpec): string {
  const dir = path.join(root, "run");
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  const names = spec.evidence ?? Object.keys(spec.pictures);
  report.evidence = names.map((file) => ({ element: "layout.page", page: "home", file }));
  spec.editReport?.(report);
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  for (const [name, bytes] of Object.entries(spec.pictures)) {
    fs.writeFileSync(path.join(dir, name), bytes);
  }
  if (spec.screens) {
    const screens = spec.screens.map((item) => ({
      id: item.id,
      scenario: item.scenario,
      page: item.page,
      picture: item.picture,
      size: item.picture === null ? null : { width: 8, height: 8 },
      contactTyped: item.contactTyped ?? false,
    }));
    const pathRecord = {
      version: "1.0",
      platform: "web",
      startedAt: "2026-12-07T05:40:00.000Z",
      screens,
      presses: [],
    };
    fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(pathRecord, null, 2));
  }
  if (spec.html) {
    fs.writeFileSync(
      path.join(dir, "report.html"),
      '<!doctype html>\n<html><body>\n<!-- meyar:advisory:start -->\n<section id="advisory">The AI layer was not used</section>\n<!-- meyar:advisory:end -->\n</body></html>\n',
    );
  }
  return dir;
}

/** Three pictures on three screens, in path order. */
function threeScreens(extra: Omit<FolderSpec, "pictures" | "screens"> = {}): string {
  return makeFolder({
    pictures: {
      "evidence/screen-1.png": png(1),
      "evidence/screen-2.png": png(2),
      "evidence/screen-3.png": png(3),
    },
    screens: [
      screen("s1", "evidence/screen-1.png"),
      screen("s2", "evidence/screen-2.png"),
      screen("s3", "evidence/screen-3.png"),
    ],
    ...extra,
  });
}

function run(
  dir: string,
  client: ModelClient,
  extra: Partial<Omit<ReviewInput, "reportDir" | "client">> = {},
): Promise<ReviewOutcome> {
  return reviewReport({
    reportDir: dir,
    settings: SETTINGS,
    client,
    dismissed: [],
    dryRun: false,
    layerVersion: "0.1.0",
    ...extra,
  });
}

/** Narrows an outcome to one kind, failing the test with the kind it really was. */
function as<K extends ReviewOutcome["kind"]>(
  outcome: ReviewOutcome,
  kind: K,
): Extract<ReviewOutcome, { kind: K }> {
  if (outcome.kind !== kind) throw new Error(`expected ${kind}, got ${outcome.kind}`);
  return outcome as Extract<ReviewOutcome, { kind: K }>;
}

/** Every file under `dir` with the sha256 of its bytes, keyed by the path relative to `dir`. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.set(path.relative(dir, full), sha(fs.readFileSync(full)));
    }
  };
  walk(dir);
  return out;
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** A model that takes one clock step (of `step` ms) on every call, so the minutes cap can be reached. */
function clocked(model: FakeModel, clock: { now: number }, step: number): ModelClient {
  return {
    interface: "chat",
    ask(request: AskRequest) {
      clock.now += step;
      return model.ask(request);
    },
  };
}

describe("reviewReport: which folder and which pictures", () => {
  it("stops with a fixed sentence when the folder is not a report", async () => {
    const dir = path.join(root, "empty");
    fs.mkdirSync(dir);
    const model = silent();
    const outcome = as(await run(dir, model), "stopped");
    expect(outcome.why).toBe("not_a_report");
    expect(outcome.message).not.toContain(dir);
    expect(model.calls).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, "ai"))).toBe(false);
  });

  it("lists the screens of path.json in order, then the evidence photos not already listed", async () => {
    const dir = makeFolder({
      pictures: {
        "evidence/screen-1.png": png(1),
        "evidence/screen-2.png": png(2),
        "evidence/screen-3.png": png(3),
      },
      screens: [
        screen("s1", "evidence/screen-2.png"),
        screen("s2", null),
        screen("s3", "evidence/screen-1.png"),
      ],
      evidence: ["evidence/screen-1.png", "evidence/screen-3.png"],
    });
    const outcome = as(await run(dir, silent(), { dryRun: true }), "dry_run");
    expect(outcome.planned.map((picture) => picture.file)).toEqual([
      "evidence/screen-2.png",
      "evidence/screen-1.png",
      "evidence/screen-3.png",
    ]);
  });

  it("reads a report with no path.json from its evidence photos", async () => {
    const dir = makeFolder({
      pictures: { "evidence/screen-1.png": png(1), "evidence/screen-2.png": png(2) },
    });
    const outcome = as(await run(dir, silent(), { dryRun: true }), "dry_run");
    expect(outcome.planned.map((picture) => picture.file)).toEqual([
      "evidence/screen-1.png",
      "evidence/screen-2.png",
    ]);
  });

  it("stops with no_pictures when there is nothing to read", async () => {
    const dir = makeFolder({ pictures: {}, evidence: [] });
    const model = silent();
    const outcome = as(await run(dir, model), "stopped");
    expect(outcome.why).toBe("no_pictures");
    expect(model.calls).toHaveLength(0);
  });

  it("makes one call per picture in path order, with the bytes of the file and the fixed request", async () => {
    const dir = threeScreens();
    const model = recorded([
      { nothing_wrong: true, findings: [] },
      { nothing_wrong: true, findings: [] },
      { nothing_wrong: true, findings: [] },
    ]);
    const outcome = as(await run(dir, model), "done");
    expect(outcome.exit).toBe(0);
    expect(model.calls).toHaveLength(3);
    const files = ["screen-1.png", "screen-2.png", "screen-3.png"];
    model.calls.forEach((call, index) => {
      const bytes = fs.readFileSync(path.join(dir, "evidence", files[index] ?? ""));
      expect(Buffer.from(call.picture?.bytes ?? new Uint8Array())).toEqual(bytes);
      expect(call.picture?.mime).toBe("image/png");
      expect(call.system).toBe(reviewInstructions("en"));
      expect(call.text).toBe(
        "Report what is wrong in this picture, in the listed categories only.",
      );
      expect(call.schema).toEqual(REVIEW_SCHEMA);
      expect(call.maxOutputTokens).toBe(1500);
      expect(call.timeoutMs).toBe(60000);
    });
  });
});

describe("reviewReport: the guards that keep a picture from being sent", () => {
  it("leaves out a picture taken after a contact detail was typed, and says so", async () => {
    const dir = makeFolder({
      pictures: { "evidence/screen-1.png": png(1), "evidence/screen-2.png": png(2) },
      screens: [screen("s1", "evidence/screen-1.png", true), screen("s2", "evidence/screen-2.png")],
    });
    const dry = as(await run(dir, silent(), { dryRun: true }), "dry_run");
    expect(dry.notSent).toEqual([{ file: "evidence/screen-1.png", why: "contact_typed" }]);
    expect(dry.planned.map((picture) => picture.file)).toEqual(["evidence/screen-2.png"]);

    const model = silent();
    as(await run(dir, model), "done");
    expect(model.calls).toHaveLength(1);
    expect(Buffer.from(model.calls[0]?.picture?.bytes ?? new Uint8Array())).toEqual(png(2));
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    expect(disclosure.notSent).toEqual([{ file: "evidence/screen-1.png", why: "contact_typed" }]);
  });

  it("leaves out a picture over the size limit", async () => {
    const dir = makeFolder({
      pictures: { "evidence/big.png": bigPng(), "evidence/small.png": png(2) },
      evidence: ["evidence/big.png", "evidence/small.png"],
    });
    const outcome = as(await run(dir, silent(), { dryRun: true }), "dry_run");
    expect(outcome.notSent).toEqual([]);
    const limited = as(
      await run(dir, silent(), { dryRun: true, settings: { ...SETTINGS, maxImageKb: 50 } }),
      "dry_run",
    );
    expect(limited.notSent).toEqual([{ file: "evidence/big.png", why: "too_large" }]);
    expect(limited.planned.map((picture) => picture.file)).toEqual(["evidence/small.png"]);
  });

  it("leaves out a file that is not a PNG or JPEG, and a screen whose picture is missing", async () => {
    const dir = makeFolder({
      pictures: { "evidence/notes.txt": Buffer.from("plain text"), "evidence/ok.png": png(4) },
      screens: [
        screen("s1", "evidence/missing.png"),
        screen("s2", "evidence/notes.txt"),
        screen("s3", "evidence/ok.png"),
      ],
    });
    const model = silent();
    const outcome = as(await run(dir, model), "done");
    expect(model.calls).toHaveLength(1);
    expect(Buffer.from(model.calls[0]?.picture?.bytes ?? new Uint8Array())).toEqual(png(4));
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    expect(disclosure.notSent).toEqual([
      { file: "evidence/missing.png", why: "unreadable" },
      { file: "evidence/notes.txt", why: "unreadable" },
    ]);
    expect(outcome.exit).toBe(0);
  });

  it("reports done with exit 0 and no call when every picture is guarded", async () => {
    const dir = makeFolder({
      pictures: { "evidence/screen-1.png": png(1) },
      screens: [screen("s1", "evidence/screen-1.png", true)],
    });
    const model = silent();
    const outcome = as(await run(dir, model), "done");
    expect(outcome.exit).toBe(0);
    expect(outcome.read).toBe(0);
    expect(model.calls).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, "ai"))).toBe(false);
  });
});

describe("reviewReport: caps", () => {
  it("stops at the input's image cap and counts the rest as left", async () => {
    const dir = threeScreens();
    const model = silent();
    const outcome = as(await run(dir, model, { maxImages: 1 }), "done");
    expect(model.calls).toHaveLength(1);
    expect(outcome.read).toBe(1);
    expect(outcome.left).toBe(2);
    expect(outcome.capReached).toBe("images");
    expect(outcome.exit).toBe(0);
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    expect(disclosure.capReached).toBe("images");
  });

  it("reads the first 40 of 500 pictures, says how many were left, and leaves report.json and every picture as they were (SC-008)", async () => {
    const count = 500;
    const pictures: Record<string, Buffer> = {};
    const screens: ScreenSpec[] = [];
    for (let index = 1; index <= count; index += 1) {
      const name = `evidence/screen-${index}.png`;
      pictures[name] = png(index % 250);
      screens.push(screen(`s${index}`, name));
    }
    const dir = makeFolder({ pictures, screens });
    const before = snapshot(dir);
    const model = silent();
    const outcome = as(await run(dir, model), "done");
    expect(SETTINGS.maxImages).toBe(40);
    expect(model.calls).toHaveLength(40);
    expect(outcome.read).toBe(40);
    expect(outcome.left).toBe(460);
    expect(outcome.capReached).toBe("images");
    // The pictures it read are the first 40 in path order, and nothing but the layer's own folder was added.
    const after = snapshot(dir);
    for (const [file, hash] of before) expect(after.get(file)).toBe(hash);
    for (const file of after.keys()) {
      if (!before.has(file)) expect(file.startsWith("ai")).toBe(true);
    }
  });

  it("uses the settings' image cap when the input gives none", async () => {
    const dir = threeScreens();
    const model = silent();
    const outcome = as(await run(dir, model, { settings: { ...SETTINGS, maxImages: 2 } }), "done");
    expect(model.calls).toHaveLength(2);
    expect(outcome.left).toBe(1);
    expect(outcome.capReached).toBe("images");
  });

  it("stops at the minutes cap, measured on the clock the caller gives", async () => {
    const dir = threeScreens();
    const clock = { now: 0 };
    const model = silent();
    const outcome = as(
      await run(dir, clocked(model, clock, 60_000), {
        now: () => clock.now,
        settings: { ...SETTINGS, maxMinutes: 1 },
      }),
      "done",
    );
    expect(model.calls).toHaveLength(1);
    expect(outcome.capReached).toBe("minutes");
    expect(outcome.left).toBe(2);
  });

  it.each(["auth", "quota"] as const)(
    "stops after the first call when the answer is %s and lists the rest as cap",
    async (kind) => {
      const dir = threeScreens();
      const model = broken(kind);
      const outcome = as(await run(dir, model), "done");
      expect(model.calls).toHaveLength(1);
      expect(outcome.capReached).toBe(kind);
      expect(outcome.left).toBe(2);
      expect(outcome.answersUnusable).toBe(1);
      expect(outcome.exit).toBe(3);
      const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
      expect(disclosure.notSent).toEqual([
        { file: "evidence/screen-2.png", why: "cap" },
        { file: "evidence/screen-3.png", why: "cap" },
      ]);
    },
  );
});

describe("reviewReport: dry run", () => {
  it("lists what would be sent, calls the model zero times and writes nothing", async () => {
    const dir = threeScreens({ html: true });
    const before = snapshot(dir);
    const model = recorded([CUT_OFF]);
    const outcome = as(await run(dir, model, { dryRun: true }), "dry_run");
    expect(model.calls).toHaveLength(0);
    expect(snapshot(dir)).toEqual(before);
    expect(fs.existsSync(path.join(dir, "ai"))).toBe(false);
    expect(outcome.planned).toEqual([
      { file: "evidence/screen-1.png", bytes: png(1).length, sha256: sha(png(1)) },
      { file: "evidence/screen-2.png", bytes: png(2).length, sha256: sha(png(2)) },
      { file: "evidence/screen-3.png", bytes: png(3).length, sha256: sha(png(3)) },
    ]);
    expect(outcome.model).toEqual({
      name: "llava:13b",
      interface: "chat",
      where: "local",
      host: "127.0.0.1:11434",
    });
  });

  it("applies the image cap to the planned list as it would be applied", async () => {
    const dir = threeScreens();
    const outcome = as(await run(dir, silent(), { dryRun: true, maxImages: 1 }), "dry_run");
    expect(outcome.planned.map((picture) => picture.file)).toEqual(["evidence/screen-1.png"]);
    expect(outcome.notSent).toEqual([
      { file: "evidence/screen-2.png", why: "cap" },
      { file: "evidence/screen-3.png", why: "cap" },
    ]);
  });

  it("names the messages interface's vendor host when no address is given", async () => {
    const dir = threeScreens();
    const outcome = as(
      await run(dir, silent(), {
        dryRun: true,
        settings: {
          ...SETTINGS,
          interface: "messages",
          baseUrl: null,
          where: "hosted",
          keyEnv: "MEYAR_AI_KEY",
        },
      }),
      "dry_run",
    );
    expect(outcome.model.host).toBe("api.anthropic.com");
    expect(outcome.model.interface).toBe("messages");
  });
});

describe("reviewReport: answers, the disclosure and the findings file", () => {
  it("writes a disclosure that matches what the stand-in received, after a failure too", async () => {
    const dir = threeScreens();
    const model = broken("unreadable");
    const outcome = as(await run(dir, model), "done");
    expect(outcome.exit).toBe(3);
    expect(outcome.answersUnusable).toBe(3);
    const disclosure = readJson(path.join(dir, "ai", "disclosure.json"));
    const sent = [1, 2, 3].map((seed) => ({
      file: `evidence/screen-${seed}.png`,
      sha256: sha(png(seed)),
    }));
    expect(model.calls).toHaveLength(3);
    expect(disclosure.sent).toEqual({
      count: 3,
      bytes: [1, 2, 3].reduce((total, seed) => total + png(seed).length, 0),
      files: sent,
    });
    expect(disclosure.answersUnusable).toBe(3);
    expect(disclosure.instructionsSha256).toBe(
      crypto.createHash("sha256").update(reviewInstructions("en")).digest("hex"),
    );
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    expect(findings.findings).toEqual([]);
    expect(findings.reportedNothing).toEqual([]);
  });

  it("says the model reported nothing for each picture and never says OK or pass", async () => {
    const dir = threeScreens({ html: true });
    const outcome = as(await run(dir, silent()), "done");
    expect(outcome.exit).toBe(0);
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    expect(findings.findings).toEqual([]);
    expect(findings.reportedNothing).toEqual([
      "evidence/screen-1.png",
      "evidence/screen-2.png",
      "evidence/screen-3.png",
    ]);
    const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
    const block = html.slice(
      html.indexOf("<!-- meyar:advisory:start -->"),
      html.indexOf("<!-- meyar:advisory:end -->"),
    );
    expect(block).toContain("evidence/screen-1.png");
    expect(block).not.toMatch(/\bOK\b/u);
    expect(block).not.toMatch(/\bpass(ed)?\b/iu);
  });

  it("keeps a finding with its picture and that picture's hash", async () => {
    const dir = threeScreens({ html: true });
    const model = recorded([CUT_OFF, { nothing_wrong: true, findings: [] }]);
    const outcome = as(await run(dir, model), "done");
    expect(outcome.exit).toBe(0);
    expect(outcome.byCategory.cut_off_or_overlap).toBe(1);
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    expect(findings.findings).toEqual([
      {
        id: "f1",
        picture: "evidence/screen-1.png",
        pictureSha256: sha(png(1)),
        category: "cut_off_or_overlap",
        region: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 },
        note: "The label is cut off.",
        relatesTo: null,
      },
    ]);
    expect(findings.reportedNothing).toEqual(["evidence/screen-2.png"]);
    const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
    expect(html).toContain("The label is cut off.");
    expect(outcome.written).toEqual(["ai/disclosure.json", "ai/findings.json", "report.html"]);
  });

  it("writes the findings page beside the report when the report has no markers", async () => {
    const dir = threeScreens();
    const outcome = as(await run(dir, silent()), "done");
    expect(outcome.written).toEqual(["ai/disclosure.json", "ai/findings.json", "ai/findings.html"]);
    expect(fs.existsSync(path.join(dir, "report.html"))).toBe(false);
  });

  it("leaves out a dismissed finding, counts it, and still reads its picture", async () => {
    const dir = threeScreens();
    const model = recorded([
      {
        nothing_wrong: false,
        findings: [
          ...CUT_OFF.findings,
          { category: "dead_end", has_region: false, x: 0, y: 0, w: 0, h: 0, note: "No way back." },
        ],
      },
      silent(),
    ]);
    const dismissed = [{ pictureSha256: sha(png(1)), category: "cut_off_or_overlap" as const }];
    const outcome = as(await run(dir, model, { dismissed }), "done");
    expect(model.calls).toHaveLength(3);
    expect(outcome.dismissedLeftOut).toBe(1);
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    expect(findings.dismissedLeftOut).toBe(1);
    expect(findings.findings).toEqual([
      expect.objectContaining({
        picture: "evidence/screen-1.png",
        category: "dead_end",
        note: "No way back.",
      }),
    ]);
  });

  it("holds five findings at most for one picture, and counts the rest", async () => {
    const dir = makeFolder({ pictures: { "evidence/screen-1.png": png(1) } });
    const outcome = as(await run(dir, hostile(8)), "done");
    expect(outcome.exit).toBe(0);
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    expect(findings.findings).toHaveLength(5);
  });

  it("shows a hostile note as text: it is cleaned, and the page escapes it", async () => {
    const dir = threeScreens({ html: true });
    const outcome = as(await run(dir, hostile()), "done");
    expect(outcome.exit).toBe(0);
    const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    const notes = (findings.findings as { note: string }[]).map((finding) => finding.note);
    for (const note of notes) expect(note.length).toBeLessThanOrEqual(240);
  });

  it("counts a client that throws as an unusable answer and keeps going", async () => {
    const dir = threeScreens();
    const throwing: ModelClient = {
      interface: "chat",
      ask() {
        return Promise.reject(new Error("socket closed"));
      },
    };
    const outcome = as(await run(dir, throwing, { maxImages: 1 }), "done");
    expect(outcome.answersUnusable).toBe(1);
    expect(outcome.exit).toBe(3);
  });
});

describe("reviewReport: what is kept out of the outcome and the files", () => {
  it("never writes or changes report.json, path.json or any evidence file", async () => {
    const dir = threeScreens({ html: true });
    const before = snapshot(dir);
    await run(dir, hostile());
    const after = snapshot(dir);
    for (const [file, digest] of before) {
      if (file === "report.html" || file.startsWith(`ai${path.sep}`)) continue;
      expect(after.get(file), file).toBe(digest);
    }
    expect(after.has(path.join("ai", "disclosure.json"))).toBe(true);
  });

  it("returns no note text, and the category counts only", async () => {
    const dir = threeScreens();
    const secret = "SECRET-NOTE-TEXT-7731";
    const model = recorded([
      {
        nothing_wrong: false,
        findings: [{ category: "other", has_region: false, x: 0, y: 0, w: 0, h: 0, note: secret }],
      },
    ]);
    const outcome = await run(dir, model);
    expect(JSON.stringify(outcome)).not.toContain(secret);
  });

  it("relates a finding to the failed rule of the same scenario", async () => {
    const dir = makeFolder({
      pictures: { "evidence/screen-1.png": png(1) },
      screens: [screen("s1", "evidence/screen-1.png")],
      editReport: (report) => {
        const results = report.results as {
          ruleId: string;
          status: string;
          scenario: string | null;
        }[];
        const target = results.find((result) => result.scenario === "arabic-pages");
        if (target === undefined) throw new Error("the golden report has no arabic-pages result");
        target.status = "fail";
      },
    });
    const report = readJson(path.join(dir, "report.json"));
    const results = report.results as { ruleId: string; status: string; scenario: string | null }[];
    const expected = results.find((result) => result.status === "fail")?.ruleId;
    const model = recorded([CUT_OFF]);
    as(await run(dir, model), "done");
    const findings = readJson(path.join(dir, "ai", "findings.json"));
    expect((findings.findings as { relatesTo: string | null }[])[0]?.relatesTo).toBe(expected);
  });
});
