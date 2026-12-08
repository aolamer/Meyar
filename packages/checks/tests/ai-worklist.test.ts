import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelClient } from "../src/ai/client/client.js";
import { instructionsSha256, reviewInstructions } from "../src/ai/instructions.js";
import { reviewReport } from "../src/ai/review.js";
import type { AiSettings } from "../src/ai/types.js";
import { planWorklist, writeWorklist } from "../src/ai/worklist.js";
import { parseWorklistFile } from "../src/report/ai-files.js";
import { type CaseFolder, readCases } from "./support/ai-cases.js";

/** The same settings as the agent route, with the interface the only difference the chat plan is compared with. */
const AGENT: AiSettings = {
  enabled: true,
  interface: "agent",
  model: "claude-code",
  where: "hosted",
  baseUrl: null,
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};
const CHAT: AiSettings = { ...AGENT, interface: "chat" };

/** A client for a dry run: a dry run calls no model, so any call is a failure. */
const NEVER_CALLED: ModelClient = {
  interface: "chat",
  async ask() {
    throw new Error("a dry run must not call the model");
  },
};

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-worklist-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A copy of a case folder under the test's temporary root. */
function copyCase(source: string, name = "run"): string {
  const dest = path.join(root, name);
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

/** Every file under `dir` with the sha256 of its bytes, keyed by the path relative to `dir`. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const hash = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
        out.set(path.relative(dir, full), hash);
      }
    }
  };
  walk(dir);
  return out;
}

function caseFolders(): CaseFolder[] {
  return readCases();
}

describe("planWorklist: the same pictures as the chat route's dry run, for every case", () => {
  for (const caseFolder of caseFolders()) {
    it(`lists what the chat route would send for ${caseFolder.id}, and the same left out`, async () => {
      const dir = copyCase(caseFolder.dir);
      const chat = await reviewReport({
        reportDir: dir,
        settings: CHAT,
        client: NEVER_CALLED,
        dismissed: [],
        dryRun: true,
        layerVersion: "0.1.0",
      });
      const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
      if (chat.kind !== "dry_run") throw new Error(`expected a dry run, got ${chat.kind}`);
      if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);

      const { worklist } = plan;
      expect(worklist.pictures).toEqual(
        chat.planned.map((picture) => ({
          file: picture.file,
          sha256: picture.sha256,
          bytes: picture.bytes,
        })),
      );
      expect(worklist.notListed).toEqual(chat.notSent);
      expect(worklist.model).toEqual({ interface: "agent", name: "claude-code", where: "hosted" });
      expect(worklist.version).toBe("1.0");
      expect(worklist.layerVersion).toBe("0.1.0");
    });

    it(`writes a worklist for ${caseFolder.id} that parses back to the same object`, async () => {
      const dir = copyCase(caseFolder.dir);
      const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
      if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
      await writeWorklist(dir, plan.worklist);
      const text = fs.readFileSync(path.join(dir, "ai", "worklist.json"), "utf8");
      expect(text.endsWith("\n")).toBe(true);
      const parsed = parseWorklistFile(text);
      expect(parsed).not.toBeNull();
      expect(parsed).toEqual(plan.worklist);
    });
  }
});

describe("planWorklist: the fields of the file", () => {
  it("carries the instructions text and their sha256, and the answer schema", async () => {
    const dir = copyCase(caseFolders()[0]?.dir as string);
    const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
    expect(plan.worklist.instructions.text).toBe(reviewInstructions("en"));
    expect(plan.worklist.instructions.sha256).toBe(instructionsSha256("en"));
    expect(plan.worklist.answerSchema).toHaveProperty("required", ["nothing_wrong", "findings"]);
  });

  it("takes preparedAt from the clock the caller gives", async () => {
    const dir = copyCase(caseFolders()[0]?.dir as string);
    const plan = await planWorklist({
      reportDir: dir,
      settings: AGENT,
      layerVersion: "0.1.0",
      now: () => Date.UTC(2026, 11, 8, 4, 30),
    });
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
    expect(plan.worklist.preparedAt).toBe("2026-12-08T04:30:00.000Z");
  });
});

describe("planWorklist: the reasons a picture is left out", () => {
  it("lists a picture taken after a contact detail was typed under notListed, never under pictures", async () => {
    const webClean = caseFolders().find((item) => item.id === "web-clean");
    if (webClean === undefined) throw new Error("the web-clean case is missing");
    const dir = copyCase(webClean.dir);
    const pathFile = path.join(dir, "path.json");
    const record = JSON.parse(fs.readFileSync(pathFile, "utf8")) as {
      screens: { picture: string | null; contactTyped: boolean }[];
    };
    const first = record.screens[0];
    if (first === undefined || first.picture === null) throw new Error("no first picture");
    const typed = first.picture;
    first.contactTyped = true;
    fs.writeFileSync(pathFile, JSON.stringify(record, null, 2));

    const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
    expect(plan.worklist.notListed).toContainEqual({ file: typed, why: "contact_typed" });
    expect(plan.worklist.pictures.map((picture) => picture.file)).not.toContain(typed);
  });

  it("gives capReached images and lists the rest as cap when the cap is one picture", async () => {
    const webClean = caseFolders().find((item) => item.id === "web-clean");
    if (webClean === undefined) throw new Error("the web-clean case is missing");
    const dir = copyCase(webClean.dir);
    const full = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
    const capped = await planWorklist({
      reportDir: dir,
      settings: AGENT,
      layerVersion: "0.1.0",
      maxImages: 1,
    });
    if (full.kind !== "planned" || capped.kind !== "planned") throw new Error("expected plans");
    expect(full.worklist.capReached).toBeNull();
    expect(capped.worklist.capReached).toBe("images");
    expect(capped.worklist.pictures).toHaveLength(1);
    expect(capped.worklist.pictures[0]).toEqual(full.worklist.pictures[0]);
    expect(capped.worklist.notListed.length).toBeGreaterThan(0);
    for (const item of capped.worklist.notListed) expect(item.why).toBe("cap");
  });

  it("returns the stop of reviewReport for a folder that is not a report", async () => {
    const plan = await planWorklist({
      reportDir: path.join(root, "missing"),
      settings: AGENT,
      layerVersion: "0.1.0",
    });
    expect(plan).toEqual({
      kind: "stopped",
      why: "not_a_report",
      message: "The folder is not a report: report.json is missing or cannot be read.",
    });
  });
});

describe("writeWorklist: writes ai/worklist.json and nothing else", () => {
  it("leaves the folder as it was except for ai/worklist.json, and planning writes nothing", async () => {
    const webClean = caseFolders().find((item) => item.id === "web-clean");
    if (webClean === undefined) throw new Error("the web-clean case is missing");
    const dir = copyCase(webClean.dir);
    const before = snapshot(dir);

    const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
    expect(snapshot(dir)).toEqual(before);
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);

    await writeWorklist(dir, plan.worklist);
    const after = snapshot(dir);
    const added = [...after.keys()].filter((key) => !before.has(key));
    expect(added).toEqual([path.join("ai", "worklist.json")]);
    for (const [key, hash] of before) expect(after.get(key)).toBe(hash);
  });
});
