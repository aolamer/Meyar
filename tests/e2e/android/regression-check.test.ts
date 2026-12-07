import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Io, type MainDeps, main } from "../../../packages/checks/src/cli/main.js";
import { withProjectRules } from "../../../packages/checks/src/pack/overlay.js";
import { parseFindingsFile } from "../../../packages/checks/src/report/ai-files.js";
import { type FakeModel, recorded } from "../../../packages/checks/tests/support/fake-model.js";
import { pictureOrder, runToFolder, runWith } from "./ai-folder.js";
import {
  type Backend,
  DEMO_APP,
  JOURNEY_TIMEOUT_MS,
  PACK_DIR,
  pack,
  REPEATS,
  resultOf,
  runDemo,
  startBackend,
} from "./helpers.js";

/*
 * T090 (FR-053, the Android half; the twin of tests/e2e/regression-check.test.ts): a bug a review found on the demo app
 * becomes one check, the check is refused until it is accepted and approved, and then, with the layer off, it fails on the
 * app with the planted bug and passes on the clean app (five runs each in the `full` mode, one in `quick`), carrying the
 * note of where it came from. The model is a stand-in with scripted answers: what is proved is the code around it. The bug
 * is `ltr-layout`, which the Android surface can measure (the direction of the screen). A bug it cannot measure, text cut
 * off at the edge of its box, is "not coverable by code yet" and writes no proposal (FR-051).
 *
 * The steps share one project folder, so they run in order. Needs `MEYAR_ANDROID=1`, an emulator with the demo app, and
 * nothing on the demo's port.
 */

const CHECK_ID = "screen-reads-rtl";
const RULE_ID = `regress.${CHECK_ID}`;
const MISSING = "the width of the text box in pixels";
const CHECK_ANSWER = {
  coverable: true,
  missing_measurement: "",
  check: {
    id: CHECK_ID,
    title_en: "The app's screen reads right to left",
    title_ar: "تُعرض شاشة التطبيق من اليمين إلى اليسار",
    severity: "advice",
    element: "layout.page",
    measure: "direction",
    expect_kind: "equals",
    expect_value: 1,
    reason: "The screen is laid out left to right in the app with the planted bug",
  },
  journey: { id: "", reason: "", steps: [] },
};
const JOURNEYS = ["arabic-pages"];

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

describe("the regression check on the demo app, end to end on the emulator", () => {
  let project = "";
  let before = "";
  let aiConfig = "";
  let reportDir = "";
  let buggy: Backend;
  let clean: Backend;
  let countAfterRegress = -1;
  const buggyResults: ReturnType<typeof resultOf>[] = [];
  const cleanResults: ReturnType<typeof resultOf>[] = [];

  beforeAll(async () => {
    before = process.cwd();
    project = temp("meyar-regression-android-");
    aiConfig = path.join(project, "meyar.config.yaml");
    fs.writeFileSync(
      aiConfig,
      [fs.readFileSync(path.join(DEMO_APP, "meyar.config.yaml"), "utf8"), AI_ON].join("\n"),
    );
    fs.copyFileSync(path.join(DEMO_APP, "meyar.map.json"), path.join(project, "meyar.map.json"));
    fs.copyFileSync(
      path.join(DEMO_APP, "meyar.scenarios.yaml"),
      path.join(project, "meyar.scenarios.yaml"),
    );
    process.chdir(project);
    buggy = await startBackend({ bugs: ["ltr-layout"] });
    clean = await startBackend({});
  }, JOURNEY_TIMEOUT_MS);

  afterAll(async () => {
    try {
      await buggy?.close();
      await clean?.close();
    } finally {
      process.chdir(before);
      for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
    }
  }, JOURNEY_TIMEOUT_MS);

  it("step 1: the run with the planted bug, then the review finds it on a screen the run reached", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const folder = await runToFolder(buggy, JOURNEYS);
    reportDir = folder.dir;
    const files = pictureOrder(reportDir);
    const first = files[0];
    expect(first, "the run took at least one picture").toBeDefined();
    const answers = files.map((file) =>
      file === first
        ? {
            nothing_wrong: false,
            findings: [
              {
                category: "layout_breaks",
                has_region: true,
                x: 0.05,
                y: 0.05,
                w: 0.9,
                h: 0.9,
                note: "The screen is laid out left to right.",
              },
            ],
          }
        : { nothing_wrong: true, findings: [] },
    );
    const dismissed = path.join(temp("meyar-regression-dismissed-"), "meyar.dismissed.yaml");
    const review = await cli(
      ["ai", "review", reportDir, "--config", aiConfig, "--dismissed", dismissed],
      counted(recorded(answers)),
    );
    expect(review.err).toBe("");
    expect(review.code).toBe(0);
    const findings = parseFindingsFile(
      fs.readFileSync(path.join(reportDir, "ai", "findings.json"), "utf8"),
    );
    expect(findings?.findings).toHaveLength(1);
    expect(findings?.findings[0]?.id).toBe("f1");
  });

  it("step 2: ai regress over the finding of an Android report writes one check proposal for Android", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const model = recorded([CHECK_ANSWER]);
    const result = await cli(
      ["ai", "regress", reportDir, "f1", "--config", aiConfig, "--pack", PACK_DIR],
      counted(model),
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain(`Check proposed: meyar-proposals/${CHECK_ID}.yaml`);
    expect(model.calls).toHaveLength(1);
    countAfterRegress = makeCount;
  });

  it("step 3: accepted, the rule stops a run until it is approved, and then it loads for Android only", () => {
    return (async () => {
      const accept = await cli(["proposals", "accept", CHECK_ID, "--dir", project]);
      expect(accept.err).toBe("");
      expect(accept.code).toBe(0);
      expect(accept.out).toContain(`Added meyar-rules/rules/${RULE_ID}.yaml as NOT approved.`);
      expect(() => withProjectRules(pack, project)).toThrow(/approve/u);
      const approve = await cli(["rules", "approve", RULE_ID, "--dir", project, "--yes"]);
      expect(approve.err).toBe("");
      expect(approve.code).toBe(0);
      const loaded = withProjectRules(pack, project);
      expect(loaded.rules.find((rule) => rule.id === RULE_ID)?.appliesTo.platforms).toEqual([
        "android",
      ]);
    })();
  });

  it("step 4: runs of the app with the bug fail the rule, runs of the clean app pass it, and no run asks a model", {
    timeout: 2 * REPEATS * JOURNEY_TIMEOUT_MS,
  }, async () => {
    const withRule = withProjectRules(pack, project);
    const countBefore = makeCount;
    for (let i = 0; i < REPEATS; i += 1) {
      const report = await runDemo({ backend: buggy, journeys: JOURNEYS, pack: withRule });
      const result = resultOf(report, RULE_ID);
      expect(result.status).toBe("fail");
      buggyResults.push(result);
    }
    for (let i = 0; i < REPEATS; i += 1) {
      const report = await runDemo({ backend: clean, journeys: JOURNEYS, pack: withRule });
      const result = resultOf(report, RULE_ID);
      expect(result.status).toBe("pass");
      cleanResults.push(result);
    }
    expect(makeCount).toBe(countBefore);
    for (const backend of [buggy, clean]) {
      const stats = await backend.stats();
      expect(stats.orders).toBe(0);
      expect(stats.paymentAttempts).toBe(0);
    }
  });

  it("step 5: every result carries the note; the clean app says the check does not catch the bug", () => {
    for (const result of buggyResults) {
      expect(result.regression?.from).toBe("finding f1");
      expect(result.regression?.bugPresent).toBe(true);
      expect(result.regression?.doesNotCatch).toBe(false);
    }
    for (const result of cleanResults) {
      expect(result.regression?.from).toBe("finding f1");
      expect(result.regression?.bugPresent).toBe(true);
      expect(result.regression?.doesNotCatch).toBe(true);
    }
    expect(makeCount).toBe(countAfterRegress);
  });

  it("step 6: cut-off text is not coverable by code on Android, and writes no proposal", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const folder = await runWith({ bugs: ["clipped-label"] }, JOURNEYS);
    const files = pictureOrder(folder.dir);
    const dismissed = path.join(temp("meyar-regression-dismissed-"), "meyar.dismissed.yaml");
    const review = await cli(
      ["ai", "review", folder.dir, "--config", aiConfig, "--dismissed", dismissed],
      counted(
        recorded(
          files.map((_file, index) =>
            index === 0
              ? {
                  nothing_wrong: false,
                  findings: [
                    {
                      category: "cut_off_or_overlap",
                      has_region: true,
                      x: 0.05,
                      y: 0.3,
                      w: 0.3,
                      h: 0.05,
                      note: "The label is cut at its box edge.",
                    },
                  ],
                }
              : { nothing_wrong: true, findings: [] },
          ),
        ),
      ),
    );
    expect(review.code).toBe(0);

    const proposals = path.join(project, "meyar-proposals");
    const beforeFiles = listing(proposals);
    const model = recorded([
      { coverable: false, missing_measurement: MISSING, check: null, journey: null },
    ]);
    const result = await cli(
      ["ai", "regress", folder.dir, "f1", "--config", aiConfig, "--pack", PACK_DIR],
      counted(model),
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain(`Not coverable by code yet. Missing: ${MISSING}`);
    const afterFiles = listing(proposals);
    expect([...afterFiles.keys()].sort()).toEqual([...beforeFiles.keys()].sort());
    for (const [name, bytes] of beforeFiles) {
      if (name === "analysis.json") continue;
      expect(afterFiles.get(name), name).toBe(bytes);
    }
  });
});
