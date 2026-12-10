import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelClient } from "../src/ai/client/client.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { writeReports } from "../src/report/write.js";
import { parsePathRecord } from "../src/run/path.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { type FakeModel, recorded, silent } from "./support/fake-model.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/*
 * SC-010: the AI layer reads an iOS report. The run is the real contact journey on the fake Simulator
 * (ios-contact-guard.test.ts): its screens reached after the contact details were typed are marked contactTyped in the path
 * record. The layer sends only the pictures the run saved before any contact detail was typed, to the model the developer named,
 * writes the disclosure, and changes no result, score or exit status. With the layer off nothing is sent and no key is read.
 * The model is the recorded answer set (fake-model.ts); no live model is ever called.
 */

const JOURNEY = path.join(IOS_FIXTURES, "journey");
const CONTACT = path.join(IOS_FIXTURES, "report", "contact");
const CONTACT_JOURNEY = "contact-checkout";
const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const KEY_NAME = "MEYAR_TEST_KEY";
const KEY = "sk-test-SECRET-IOS-123";

const config = loadConfig(path.join(JOURNEY, "meyar.config.yaml"));
const ios = iosOf(config);
if (ios === null || ios.app === undefined || ios.backend === undefined) {
  throw new Error("the journey config has no complete ios block");
}
const APP = ios.app;
const BACKEND = {
  url: ios.backend.url ?? "",
  confirmedNotProduction: ios.backend.confirmed_not_production ?? "",
};
const URL_SCHEMES = ios.url_schemes ?? [];
const pack = loadPack(PACK);
const map: MeyarMap = loadMap(path.join(CONTACT, "meyar.map.json"));
const journey: readonly Scenario[] = loadApprovedScenarios(
  path.join(CONTACT, "meyar.scenarios.yaml"),
  "ios",
).filter((scenario) => scenario.id === CONTACT_JOURNEY);
const profile = profileOf(config);

const LOCAL_CHAT = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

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
let run: string;
let report: RunReport;
let savedKey: string | undefined;

const sha = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");

/** One run of the contact journey over the fake Simulator with its report written beside the evidence. */
async function writeContactRun(dir: string): Promise<RunReport> {
  fs.mkdirSync(dir, { recursive: true });
  const sim = new FakeSim(loadIosGraph(CONTACT));
  const result = await runChecks({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      urlSchemes: URL_SCHEMES,
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => sim,
    },
    pack,
    map,
    scenarios: journey,
    profile,
    contact: { phone: "0512345678", address: { building_number: "7391" } },
    version: "test",
    evidenceDir: dir,
  });
  await writeReports(dir, result, null);
  return result;
}

/** A config file under the temporary root with the given block (or none). */
function configFile(block: string): string {
  const file = path.join(root, "meyar.config.yaml");
  fs.writeFileSync(file, `languages: [en]\n${block}`);
  return file;
}

/** Runs `ai review` over the run folder with the given settings and model; the probe counts client makings. */
async function review(
  config: string,
  model: FakeModel | null,
  probe = { made: 0 },
  extra: readonly string[] = [],
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const deps: MainDeps = {
    makeAiClient: (_settings, readKey) => {
      probe.made += 1;
      if (model === null) throw new Error("the layer must not make a client");
      const client: ModelClient = {
        interface: "chat",
        ask(request) {
          readKey();
          return model.ask(request);
        },
      };
      return client;
    },
  };
  const code = await main(
    [
      "ai",
      "review",
      run,
      "--config",
      config,
      "--dismissed",
      path.join(root, "meyar.dismissed.yaml"),
      ...extra,
    ],
    io,
    deps,
  );
  return { code, out, err };
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ai-ios-"));
  run = path.join(root, "run");
  savedKey = process.env[KEY_NAME];
  delete process.env[KEY_NAME];
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (savedKey === undefined) delete process.env[KEY_NAME];
  else process.env[KEY_NAME] = savedKey;
});

describe("the AI layer on an iOS run", { timeout: 60_000 }, () => {
  it("sends every screen picture the run saved, each taken before any contact detail was typed", async () => {
    report = await writeContactRun(run);
    const pathRecord = parsePathRecord(fs.readFileSync(path.join(run, "path.json"), "utf8"));
    expect(pathRecord?.platform).toBe("ios");
    // The contact journey types on its checkout screen, which was reached and photographed before the first fill.
    expect((pathRecord?.screens ?? []).some((screen) => screen.contactTyped)).toBe(false);

    const model = silent();
    const probe = { made: 0 };
    const result = await review(configFile(LOCAL_CHAT), model, probe);
    expect(result.code).toBe(0);
    expect(probe.made).toBe(1);

    const disclosure = readJson(path.join(run, "ai", "disclosure.json"));
    const sent = disclosure.sent as { count: number; files: { file: string; sha256: string }[] };
    expect(model.calls).toHaveLength(sent.count);
    for (const screen of pathRecord?.screens ?? []) {
      if (screen.picture === null) continue;
      expect(sent.files.map((item) => item.file)).toContain(screen.picture);
    }
    // Each sent file's hash is the hash of the picture the run saved, byte for byte.
    for (const item of sent.files) {
      expect(sha(fs.readFileSync(path.join(run, item.file)))).toBe(item.sha256);
    }
  });

  it("keeps out of the model every screen the run marked as reached after a contact detail was typed", async () => {
    report = await writeContactRun(run);
    // The run marks a screen reached while a contact value is in a field; the layer must honour that mark for an iOS report.
    const pathFile = path.join(run, "path.json");
    const pathRecord = parsePathRecord(fs.readFileSync(pathFile, "utf8"));
    const last = pathRecord?.screens.at(-1);
    if (pathRecord === null || last === undefined || last.picture === null) {
      throw new Error("the contact run has no screen with a picture");
    }
    const marked = {
      ...pathRecord,
      screens: pathRecord.screens.map((screen) =>
        screen.id === last.id ? { ...screen, contactTyped: true } : screen,
      ),
    };
    fs.writeFileSync(pathFile, JSON.stringify(marked, null, 2));

    const model = silent();
    const result = await review(configFile(LOCAL_CHAT), model);
    expect(result.code).toBe(0);
    const disclosure = readJson(path.join(run, "ai", "disclosure.json"));
    const sent = disclosure.sent as { files: { file: string }[] };
    const notSent = disclosure.notSent as { file: string; why: string }[];
    expect(sent.files.map((item) => item.file)).not.toContain(last.picture);
    expect(notSent).toContainEqual({ file: last.picture, why: "contact_typed" });
    expect(model.calls).toHaveLength(sent.files.length);
  });

  it("names the model the developer named in the disclosure, and says what it saw", async () => {
    report = await writeContactRun(run);
    await review(configFile(LOCAL_CHAT), silent());
    const disclosure = readJson(path.join(run, "ai", "disclosure.json"));
    expect(disclosure.model).toMatchObject({
      interface: "chat",
      name: "llava:13b",
      where: "local",
      host: "127.0.0.1:11434",
    });
    expect(disclosure.sent).toMatchObject({ count: expect.any(Number) });
    expect((disclosure.sent as { count: number }).count).toBeGreaterThan(0);
  });

  it("changes no result, score or exit status of the run, whatever the model answers", async () => {
    report = await writeContactRun(run);
    const reportBefore = fs.readFileSync(path.join(run, "report.json"), "utf8");
    const pathBefore = fs.readFileSync(path.join(run, "path.json"), "utf8");

    const flagged = recorded(Array.from({ length: 20 }, () => CUT_OFF));
    const result = await review(configFile(LOCAL_CHAT), flagged);

    expect(result.code).toBe(0);
    expect(fs.readFileSync(path.join(run, "report.json"), "utf8")).toBe(reportBefore);
    expect(fs.readFileSync(path.join(run, "path.json"), "utf8")).toBe(pathBefore);
    const written = JSON.parse(reportBefore) as RunReport;
    expect(written.results).toEqual(report.results);
    expect(written.score).toBe(report.score);
    expect(fs.existsSync(path.join(run, "ai", "findings.json"))).toBe(true);
  });

  it("with the layer off, sends nothing, makes no client and reads no key", async () => {
    report = await writeContactRun(run);
    process.env[KEY_NAME] = KEY;
    const probe = { made: 0 };
    const model = recorded([CUT_OFF]);
    const result = await review(configFile(""), null, probe);
    expect(result.code).toBe(2);
    expect(result.err).toContain("The AI layer is off.");
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
    expect(fs.existsSync(path.join(run, "ai"))).toBe(false);
  });

  it("with the layer off and no key variable set, still runs with no credential", async () => {
    report = await writeContactRun(run);
    delete process.env[KEY_NAME];
    const probe = { made: 0 };
    const result = await review(configFile(""), null, probe);
    expect(result.err).not.toContain(KEY);
    expect(probe.made).toBe(0);
  });
});
