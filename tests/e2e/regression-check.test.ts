import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { type Io, type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import { parseFindingsFile } from "../../packages/checks/src/report/ai-files.js";
import { parsePathRecord } from "../../packages/checks/src/run/path.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { type FakeModel, recorded } from "../../packages/checks/tests/support/fake-model.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, demoScenarios, PACK_DIR, resultOf } from "./helpers.js";

/*
 * T085: the regression check, web half, end to end on the demo store with a real browser. The model is a stand-in with scripted
 * answers. What is proved is the code around it: a bug found by a review becomes one check proposal, the proposal is refused
 * until it is accepted and approved, the approved check fails on the planted bug and passes on the clean store, the developer's
 * note says whether the check still catches the bug, and no run asks a model.
 *
 * The steps share one project folder and one set of stores, so they run in order: each one reads what the one before left.
 */

const TIMEOUT = 600_000;
const PAGE_RULE = "layout.page";
const CHECK_ID = "tagline-clipped";
const RULE_ID = `regress.${CHECK_ID}`;
const RULE_PATH = path.join("meyar-rules", "rules", `${RULE_ID}.yaml`);
const NOTE = "The tagline is cut off at the edge of its box.";
const MISSING = "the width of the text box in pixels";
const CHECK_ANSWER = {
  coverable: true,
  missing_measurement: "",
  check: {
    id: CHECK_ID,
    title_en: "No text is cut off inside its box",
    title_ar: "لا يُقطع أي نص داخل صندوقه",
    severity: "advice",
    element: PAGE_RULE,
    measure: "clipped",
    expect_kind: "equals",
    expect_value: 0,
    reason: "The tagline is clipped on the page the planted bug changes",
  },
  journey: null,
};

const scratch: string[] = [];
function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

const AI_ON = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: stand-in",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");
const AI_OFF = ["ai:", "  enabled: false", ""].join("\n");

function configText(ai: string): string {
  return [fs.readFileSync(DEMO_CONFIG_FILE, "utf8"), `packs:\n  - ${PACK_DIR}\n`, ai].join("\n");
}

/** One counter for every makeAiClient the test hands out: the runs must never add to it. */
let makeCount = 0;
function counted(model: FakeModel): MainDeps {
  return {
    makeAiClient: () => {
      makeCount += 1;
      return model;
    },
  };
}

function cli(
  argv: readonly string[],
  deps: MainDeps = {},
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
  return main(argv, io, deps).then((code) => ({ code, out, err }));
}

/** Every file of a folder with its bytes, by relative name. */
function listing(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.set(path.relative(dir, full), fs.readFileSync(full).toString("base64"));
    }
  };
  walk(dir);
  return files;
}

/** The pictures `ai review` reads, in order: the screens of path.json, then the evidence photos not already listed. */
function pictureOrder(dir: string): { files: string[]; screens: Map<string, string> } {
  const record = parsePathRecord(fs.readFileSync(path.join(dir, "path.json"), "utf8"));
  expect(record).not.toBeNull();
  const files: string[] = [];
  const screens = new Map<string, string>();
  for (const screen of record?.screens ?? []) {
    if (screen.picture === null || files.includes(screen.picture)) continue;
    files.push(screen.picture);
    screens.set(screen.picture, screen.page);
  }
  const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
  for (const item of report.evidence) if (!files.includes(item.file)) files.push(item.file);
  return { files, screens };
}

function readReport(dir: string): RunReport {
  return JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
}

describe("the regression check, end to end: a bug, a check, a note, and the demo store", () => {
  let project = "";
  let before = "";
  let scenarios = "";
  let aiConfig = "";
  let runConfig = "";
  let buggy: Awaited<ReturnType<typeof startDemoStore>>;
  let clean: Awaited<ReturnType<typeof startDemoStore>>;

  let reportDir = "";
  let picturesCount = 0;
  let findingId = "";
  let reviewModel: FakeModel;
  let regressModel: FakeModel;
  let counterAfterStep2 = -1;
  const buggyReports: RunReport[] = [];
  const cleanReports: RunReport[] = [];

  function runArgs(address: string, dir: string): string[] {
    return [
      "run",
      address,
      "--pack",
      PACK_DIR,
      "--map",
      DEMO_MAP_FILE,
      "--scenarios",
      scenarios,
      "--config",
      runConfig,
      "--report-dir",
      dir,
      "--no-sandbox",
    ];
  }

  function ruleFile(): string {
    return path.join(project, RULE_PATH);
  }

  beforeAll(async () => {
    before = process.cwd();
    project = temp("meyar-regression-project-");
    scenarios = await demoScenarios(["arabic-pages"]);
    aiConfig = path.join(project, "meyar.config.yaml");
    runConfig = path.join(project, "meyar.run.yaml");
    fs.writeFileSync(aiConfig, configText(AI_ON));
    fs.writeFileSync(runConfig, configText(AI_OFF));
    process.chdir(project);
    buggy = await startDemoStore({ bugs: ["clipped-text"] });
    clean = await startDemoStore();
  }, TIMEOUT);

  afterAll(async () => {
    try {
      await buggy?.close();
      await clean?.close();
    } finally {
      process.chdir(before);
      for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
    }
  }, TIMEOUT);

  it("step 1: the run with the planted bug, then the review finds the cut-off on a page the run reached", {
    timeout: TIMEOUT,
  }, async () => {
    reportDir = temp("meyar-regression-run-");
    const run = await cli(runArgs(buggy.address, reportDir));
    expect([0, 1]).toContain(run.code);
    expect(run.err).toMatch(/^Checking everything, chosen by "scope: all" in .*\n$/u);

    const { files, screens } = pictureOrder(reportDir);
    const first = files[0];
    expect(first, "the run took at least one picture").toBeDefined();
    expect(screens.has(first ?? ""), "the first picture is of a page the run reached").toBe(true);
    picturesCount = files.length;

    const answers = files.map((file) =>
      file === first
        ? {
            nothing_wrong: false,
            findings: [
              {
                category: "cut_off_or_overlap",
                has_region: true,
                x: 0.05,
                y: 0.1,
                w: 0.9,
                h: 0.1,
                note: NOTE,
              },
            ],
          }
        : { nothing_wrong: true, findings: [] },
    );
    reviewModel = recorded(answers);
    const dismissed = path.join(temp("meyar-regression-dismissed-"), "meyar.dismissed.yaml");
    const review = await cli(
      ["ai", "review", reportDir, "--config", aiConfig, "--dismissed", dismissed],
      counted(reviewModel),
    );
    expect(review.err).toBe("");
    expect(review.code).toBe(0);
    expect(review.out).toContain("Findings: cut_off_or_overlap=1");
    expect(review.out).not.toContain(NOTE);
    expect(reviewModel.calls).toHaveLength(files.length);

    const findings = parseFindingsFile(
      fs.readFileSync(path.join(reportDir, "ai", "findings.json"), "utf8"),
    );
    expect(findings?.findings).toHaveLength(1);
    const found = findings?.findings[0];
    expect(found?.picture).toBe(first);
    expect(found?.category).toBe("cut_off_or_overlap");
    findingId = found?.id ?? "";
    // The brief names the finding f1; the id the file holds is the one used, so a difference shows here.
    expect(findingId).toBe("f1");
  });

  it("step 2: ai regress over the finding writes one check proposal, and the model is asked once", {
    timeout: TIMEOUT,
  }, async () => {
    regressModel = recorded([CHECK_ANSWER]);
    const result = await cli(
      [
        "ai",
        "regress",
        reportDir,
        findingId,
        "--config",
        aiConfig,
        "--map",
        DEMO_MAP_FILE,
        "--scenarios",
        scenarios,
        "--pack",
        PACK_DIR,
      ],
      counted(regressModel),
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain(`Check proposed: meyar-proposals/${CHECK_ID}.yaml`);
    expect(regressModel.calls).toHaveLength(1);
    expect(fs.existsSync(path.join(project, "meyar-proposals", `${CHECK_ID}.yaml`))).toBe(true);
    expect(fs.existsSync(ruleFile())).toBe(false);
    counterAfterStep2 = makeCount;
  });

  it("step 3: accepted, the rule stops every run until it is approved, and then the approval holds", {
    timeout: TIMEOUT,
  }, async () => {
    const accept = await cli([
      "proposals",
      "accept",
      CHECK_ID,
      "--scenarios",
      scenarios,
      "--map",
      DEMO_MAP_FILE,
      "--config",
      aiConfig,
      "--dir",
      project,
    ]);
    expect(accept.err).toBe("");
    expect(accept.code).toBe(0);
    // The command names the file with forward slashes on every platform (RULES_DIR is one constant), so does the test.
    expect(accept.out).toContain(`Added meyar-rules/rules/${RULE_ID}.yaml as NOT approved.`);
    const text = fs.readFileSync(ruleFile(), "utf8");
    expect(text).toContain("bug_present: true");
    expect(text).not.toMatch(/^approved:/mu);

    const refusedDir = temp("meyar-regression-refused-");
    const refused = await cli(runArgs(buggy.address, refusedDir), counted(recorded([])));
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(`meyar rules approve ${RULE_ID}`);
    expect(fs.existsSync(path.join(refusedDir, "report.json"))).toBe(false);

    const approve = await cli(["rules", "approve", RULE_ID, "--dir", project, "--yes"]);
    expect(approve.err).toBe("");
    expect(approve.code).toBe(0);
    expect(approve.out).toContain(`Approved: ${RULE_ID}`);
    expect(fs.readFileSync(ruleFile(), "utf8")).toMatch(/^approved:/mu);
  });

  it("step 4: five runs of the buggy demo fail the rule, five runs of the clean demo pass it, and no run asks a model", {
    timeout: TIMEOUT,
  }, async () => {
    const countBefore = makeCount;
    for (let i = 0; i < 5; i += 1) {
      const dir = temp("meyar-regression-buggy-");
      const run = await cli(runArgs(buggy.address, dir), counted(recorded([])));
      expect([0, 1]).toContain(run.code);
      const report = readReport(dir);
      buggyReports.push(report);
      expect(resultOf(report, RULE_ID)?.status).toBe("fail");
    }
    for (let i = 0; i < 5; i += 1) {
      const dir = temp("meyar-regression-clean-");
      const run = await cli(runArgs(clean.address, dir), counted(recorded([])));
      expect([0, 1]).toContain(run.code);
      const report = readReport(dir);
      cleanReports.push(report);
      expect(resultOf(report, RULE_ID)?.status).toBe("pass");
    }
    expect(makeCount).toBe(countBefore);
    expect(buggy.state.orders).toEqual([]);
    expect(clean.state.orders).toEqual([]);
    expect(buggy.otherSite.requests).toEqual([]);
    expect(clean.otherSite.requests).toEqual([]);
  });

  it("step 5: every result carries the note; the clean demo says the check does not catch the bug", {
    timeout: TIMEOUT,
  }, async () => {
    for (const report of buggyReports) {
      const result = resultOf(report, RULE_ID);
      expect(result?.regression?.from).toBe(`finding ${findingId}`);
      expect(result?.regression?.bugPresent).toBe(true);
      expect(result?.regression?.doesNotCatch).toBe(false);
    }
    for (const report of cleanReports) {
      const result = resultOf(report, RULE_ID);
      expect(result?.regression?.from).toBe(`finding ${findingId}`);
      expect(result?.regression?.bugPresent).toBe(true);
      expect(result?.regression?.doesNotCatch).toBe(true);
    }
  });

  it("step 6: the developer sets bug_present to false by hand; the run is not refused and doesNotCatch is false", {
    timeout: TIMEOUT,
  }, async () => {
    const text = fs.readFileSync(ruleFile(), "utf8");
    expect(text.split("bug_present: true").length - 1).toBe(1);
    fs.writeFileSync(ruleFile(), text.replace("bug_present: true", "bug_present: false"));

    const dir = temp("meyar-regression-fixed-");
    const run = await cli(runArgs(clean.address, dir), counted(recorded([])));
    expect(run.err).not.toContain("changed after it was approved");
    expect([0, 1]).toContain(run.code);
    const result = resultOf(readReport(dir), RULE_ID);
    expect(result?.status).toBe("pass");
    expect(result?.regression?.bugPresent).toBe(false);
    expect(result?.regression?.doesNotCatch).toBe(false);
    expect(makeCount).toBe(counterAfterStep2);
  });

  it("step 7: a hand edit of the expectation makes the next run refuse, naming the change", {
    timeout: TIMEOUT,
  }, async () => {
    const text = fs.readFileSync(ruleFile(), "utf8");
    expect(text.split("equals: 0").length - 1).toBe(1);
    fs.writeFileSync(ruleFile(), text.replace("equals: 0", "equals: 1"));

    const dir = temp("meyar-regression-edited-");
    const run = await cli(runArgs(clean.address, dir), counted(recorded([])));
    expect(run.code).toBe(2);
    expect(run.err).toContain("changed after it was approved");
    expect(fs.existsSync(path.join(dir, "report.json"))).toBe(false);
  });

  it("step 8: the review stand-in got one request per picture, the regress stand-in got one request, and the runs none", () => {
    expect(reviewModel.calls).toHaveLength(picturesCount);
    expect(regressModel.calls).toHaveLength(1);
    expect(makeCount).toBe(counterAfterStep2);
  });

  it("step 9: a bug no reading can observe is not coverable, and writes no proposal", {
    timeout: TIMEOUT,
  }, async () => {
    // Step 7 left the expectation edited, and the project's rules are loaded by every ai command too: the developer
    // puts the approved expectation back, and the stamp holds again.
    const edited = fs.readFileSync(ruleFile(), "utf8");
    expect(edited.split("equals: 1").length - 1).toBe(1);
    fs.writeFileSync(ruleFile(), edited.replace("equals: 1", "equals: 0"));
    const folder = path.join(project, "meyar-proposals");
    const beforeFiles = listing(folder);
    const model = recorded([
      { coverable: false, missing_measurement: MISSING, check: null, journey: null },
    ]);
    const result = await cli(
      [
        "ai",
        "regress",
        reportDir,
        findingId,
        "--config",
        aiConfig,
        "--map",
        DEMO_MAP_FILE,
        "--scenarios",
        scenarios,
        "--pack",
        PACK_DIR,
      ],
      counted(model),
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain(`Not coverable by code yet. Missing: ${MISSING}`);
    expect(model.calls).toHaveLength(1);

    const afterFiles = listing(folder);
    expect([...afterFiles.keys()].sort()).toEqual([...beforeFiles.keys()].sort());
    for (const [name, bytes] of beforeFiles) {
      if (name === "analysis.json") continue;
      expect(afterFiles.get(name), name).toBe(bytes);
    }
    expect(fs.existsSync(path.join(folder, "analysis.json"))).toBe(true);
  });
});
