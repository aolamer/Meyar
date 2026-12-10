import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import type { Contact } from "../src/config/schema.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { promptFor } from "../src/report/prompt.js";
import { writeReports } from "../src/report/write.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/**
 * FR-008: a run that typed the contact details leaves them in no file of its report folder. The run is a real
 * `runChecks` over the fake Simulator, with the `contact-checkout` journey, which types the phone and the building
 * number into the checkout fields (fixtures/ios/report/contact). The report is then written beside the evidence, as the
 * CLI writes it, and every file of that folder is searched. The values are chosen so that no other text holds them.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(IOS_FIXTURES, "journey");
const CONTACT = path.join(IOS_FIXTURES, "report", "contact");
const JOURNEY_ID = "contact-checkout";
/** The subscriber part of the phone: every written form of the number contains it. */
const PHONE_DIGITS = "512345678";
/** The building number: a value that no timestamp, count or id of the run can contain. */
const BUILDING = "7391";
const APP_CONTACT: Contact = { phone: "0512345678", address: { building_number: BUILDING } };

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
).filter((scenario) => scenario.id === JOURNEY_ID);
const profile = profileOf(config);

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(path.join(os.tmpdir(), "meyar-ios-contact-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** Every file under a folder, at any depth. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? filesUnder(file) : [file];
  });
}

/** One run of the contact journey over the fake Simulator, with the contact details, and its report written beside it. */
async function runWithContact(): Promise<{
  readonly sim: FakeSim;
  readonly report: RunReport;
  readonly files: readonly string[];
}> {
  const sim = new FakeSim(loadIosGraph(CONTACT));
  const report = await runChecks({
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
    contact: APP_CONTACT,
    version: "test",
    evidenceDir: folder,
  });
  await writeReports(folder, report, null);
  return { sim, report, files: filesUnder(folder) };
}

// Each typed form waits the Simulator's focus and leave settle, so one run takes several seconds.
describe("a run that typed the contact details", { timeout: 60_000 }, () => {
  it("types the phone and the building number on the fake, so the guard has something to hide", async () => {
    const { sim, report } = await runWithContact();
    const typed = sim.calls
      .filter((call) => call.operation === "typeDigits")
      .map((call) => call.args[0]);
    expect(typed.some((text) => String(text).includes(PHONE_DIGITS))).toBe(true);
    expect(typed).toContain(BUILDING);
    const fill = report.steps.filter((step) => step.verb === "fill_contact");
    expect(fill.map((step) => step.outcome)).toEqual(["done", "done"]);
  });

  it("leaves the phone digits and the building number in no file of the report folder", async () => {
    const { files } = await runWithContact();
    expect(files.map((file) => path.basename(file))).toEqual(
      expect.arrayContaining(["report.json", "report.html", "report.junit.xml"]),
    );
    for (const file of files) {
      const bytes = readFileSync(file);
      expect(bytes.includes(Buffer.from(PHONE_DIGITS, "utf8")), file).toBe(false);
      expect(bytes.includes(Buffer.from(BUILDING, "utf8")), file).toBe(false);
    }
  });

  it("writes evidence pictures of the checkout, and none of them holds the typed values", async () => {
    const { files, report } = await runWithContact();
    expect(report.evidence.length).toBeGreaterThan(0);
    for (const item of report.evidence) {
      expect(files).toContain(path.join(folder, item.file));
    }
    // The folder also holds the plain pictures of the screens the path record names; every picture is searched.
    const pictures = files.filter((file) => file.endsWith(".png"));
    expect(pictures.length).toBeGreaterThanOrEqual(report.evidence.length);
    for (const file of pictures) {
      expect(readFileSync(file).includes(Buffer.from(PHONE_DIGITS, "utf8")), file).toBe(false);
    }
  });

  it("leaves the typed values out of every prompt the report offers", async () => {
    const { report } = await runWithContact();
    for (const result of report.results) {
      const prompt = promptFor(result, report) ?? "";
      expect(prompt).not.toContain(PHONE_DIGITS);
      expect(prompt).not.toContain(BUILDING);
    }
  });

  it("keeps the path record free of the typed values", async () => {
    const { files } = await runWithContact();
    const path_json = files.find((file) => path.basename(file) === "path.json");
    expect(path_json).toBeDefined();
    const text = readFileSync(path_json ?? "", "utf8");
    expect(text).not.toContain(PHONE_DIGITS);
    expect(text).not.toContain(BUILDING);
  });
});
