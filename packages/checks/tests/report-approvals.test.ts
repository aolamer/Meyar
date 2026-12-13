import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { main } from "../src/cli/main.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { normalizeProfile } from "../src/profile.js";
import { renderHtml } from "../src/report/html.js";
import { readReportFolder } from "../src/report/read.js";
import { APPROVAL_TEXT } from "../src/report/text.js";
import {
  type ApprovalFacts,
  countResults,
  REPORT_VERSION,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";
import { mapFingerprint } from "../src/setup/accept.js";
import { createFakeDevice, expectNoDisallowedCalls } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

const STORE = "http://127.0.0.1:3000";
const NO_PHOTOS = new Map<string, Uint8Array>();
const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const JOURNEY = path.join(import.meta.dirname, "fixtures", "android", "journey");
const JOURNEYS_FILE = path.join(DEMO, "meyar.scenarios.yaml");
const JOURNEY_ID = "product-to-checkout";
const DAY = "2026-12-13";
const WRONG_HASH = `sha256:${"0".repeat(64)}`;

/**
 * The HTML of a report with no approvals field, as the code before spec 010 T060 rendered it. The
 * digest was taken before the change; a report without the field must keep it to the byte.
 */
const BEFORE_APPROVALS_HTML_SHA256 =
  "59344e69062c180283b0921488d954723c9cec8b914f2177f16eaafd574c3cbd";

function report(extra: Partial<RunReport> = {}): RunReport {
  const results: RunReport["results"] = [];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-13T10:30:00.000Z",
    tool: { name: "meyar", version: "0.4.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: STORE,
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "live",
      customerType: "b2c",
      languages: ["ar"],
      paymentMethods: ["card"],
      flags: [],
    }),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

function approvals(extra: Partial<ApprovalFacts> = {}): ApprovalFacts {
  return {
    map: null,
    mapHow: null,
    mapOn: null,
    entry: { chat: 0, terminal: 0 },
    ...extra,
  };
}

const htmlOf = (run: RunReport): string =>
  renderHtml(run, { evidence: NO_PHOTOS, diff: null, signals: null });

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-approvals-"));
  scratch.push(dir);
  return dir;
}

describe("a report without the approvals field (FR-027)", () => {
  it("renders the HTML it always rendered, to the byte", () => {
    const digest = createHash("sha256").update(htmlOf(report())).digest("hex");
    expect(digest).toBe(BEFORE_APPROVALS_HTML_SHA256);
  });

  it("says nothing in the terminal summary", () => {
    expect(formatReport(report(), null)).toBe(formatReport(report({ approvals: undefined }), null));
  });

  it("says nothing when the map was never accepted and no entry step is approved", () => {
    const html = htmlOf(report({ approvals: approvals() }));
    expect(html).not.toContain(APPROVAL_TEXT.cannotCheck.en);
    expect(html).not.toContain(APPROVAL_TEXT.changed.en);
  });
});

describe("the chat approvals in report.html (FR-027)", () => {
  const sentence = "Meyar cannot check who gave that approval.";

  it("names the map alone when only the map was approved in a chat", () => {
    const html = htmlOf(
      report({ approvals: approvals({ map: "accepted", mapHow: "chat", mapOn: DAY }) }),
    );
    expect(html).toContain("The map was approved in an agent&#39;s chat.");
    expect(html).toContain(sentence);
    expect(html).not.toContain("entry step");
  });

  it("names one entry step in the singular", () => {
    const html = htmlOf(report({ approvals: approvals({ entry: { chat: 1, terminal: 0 } }) }));
    expect(html).toContain("1 entry step was approved in an agent&#39;s chat.");
    expect(html).toContain(sentence);
  });

  it("names several entry steps in the plural", () => {
    const html = htmlOf(report({ approvals: approvals({ entry: { chat: 2, terminal: 0 } }) }));
    expect(html).toContain("2 entry steps were approved in an agent&#39;s chat.");
  });

  it("names the map and the steps together", () => {
    const html = htmlOf(
      report({
        approvals: approvals({
          map: "accepted",
          mapHow: "chat",
          mapOn: DAY,
          entry: { chat: 2, terminal: 0 },
        }),
      }),
    );
    expect(html).toContain("The map and 2 entry steps were approved in an agent&#39;s chat.");
    expect(html.split(sentence).length - 1).toBe(1);
  });

  it("says the Arabic sentence too", () => {
    const html = htmlOf(
      report({ approvals: approvals({ map: "accepted", mapHow: "chat", mapOn: DAY }) }),
    );
    expect(html).toContain(APPROVAL_TEXT.chatMap.ar);
    expect(html).toContain(APPROVAL_TEXT.cannotCheck.ar);
  });

  it("says nothing of a chat for an approval given in the terminal", () => {
    const html = htmlOf(
      report({
        approvals: approvals({
          map: "accepted",
          mapHow: "terminal",
          mapOn: DAY,
          entry: { chat: 0, terminal: 3 },
        }),
      }),
    );
    expect(html).not.toContain(sentence);
    expect(html).not.toContain("approved in an agent");
  });

  it("names only the steps when the map was approved in the terminal and the steps in a chat", () => {
    const html = htmlOf(
      report({
        approvals: approvals({
          map: "accepted",
          mapHow: "terminal",
          mapOn: DAY,
          entry: { chat: 1, terminal: 0 },
        }),
      }),
    );
    expect(html).toContain("1 entry step was approved in an agent&#39;s chat.");
    expect(html).not.toContain("The map was approved");
  });
});

describe("a map changed since it was accepted (FR-027)", () => {
  it("says so, and that the run used the map as it is now", () => {
    const html = htmlOf(
      report({ approvals: approvals({ map: "changed", mapHow: "terminal", mapOn: DAY }) }),
    );
    expect(html).toContain(APPROVAL_TEXT.changed.en);
    expect(html).toContain(APPROVAL_TEXT.changed.ar);
    expect(html).not.toContain(APPROVAL_TEXT.cannotCheck.en);
  });

  it("says both the changed map and the chat steps", () => {
    const html = htmlOf(
      report({
        approvals: approvals({
          map: "changed",
          mapHow: "chat",
          mapOn: DAY,
          entry: { chat: 1, terminal: 0 },
        }),
      }),
    );
    expect(html).toContain("The map and 1 entry step were approved in an agent&#39;s chat.");
    expect(html).toContain(APPROVAL_TEXT.changed.en);
  });

  it("still says that a map changed by hand was approved in a chat", () => {
    const html = htmlOf(
      report({ approvals: approvals({ map: "changed", mapHow: "chat", mapOn: DAY }) }),
    );
    expect(html).toContain("The map was approved in an agent&#39;s chat.");
    expect(html).toContain(APPROVAL_TEXT.cannotCheck.en);
    expect(html).toContain(APPROVAL_TEXT.changed.en);
  });
});

describe("the terminal summary on approvals (FR-027)", () => {
  it("has one line for the chat approvals and one for a changed map", () => {
    const text = formatReport(
      report({
        approvals: approvals({
          map: "changed",
          mapHow: "chat",
          mapOn: DAY,
          entry: { chat: 2, terminal: 0 },
        }),
      }),
      null,
    );
    expect(text).toContain(
      `The map and 2 entry steps were approved in an agent's chat. ${APPROVAL_TEXT.cannotCheck.en}`,
    );
    expect(text).toContain(APPROVAL_TEXT.changed.en);
  });

  it("has nothing for an approval given in the terminal", () => {
    const text = formatReport(
      report({
        approvals: approvals({
          map: "accepted",
          mapHow: "terminal",
          mapOn: DAY,
          entry: { chat: 0, terminal: 2 },
        }),
      }),
      null,
    );
    expect(text).not.toContain("agent's chat");
    expect(text).not.toContain(APPROVAL_TEXT.changed.en);
  });
});

describe("reading the approvals back (FR-027)", () => {
  it("reads the field back as it was written", async () => {
    const dir = scratchDir();
    const full = report({
      approvals: approvals({
        map: "accepted",
        mapHow: "chat",
        mapOn: DAY,
        entry: { chat: 1, terminal: 2 },
      }),
    });
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(full));
    const read = await readReportFolder(dir);
    expect(read.report.approvals).toEqual(full.approvals);
  });

  it("refuses a field it does not read", async () => {
    const dir = scratchDir();
    const bad = { ...report(), approvals: { ...approvals(), map: "approved" } };
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(bad));
    await expect(readReportFolder(dir)).rejects.toThrow();
  });
});

describe("the approvals a run through main reports (FR-027)", () => {
  const journeyText = fs.readFileSync(JOURNEYS_FILE, "utf8");

  function journeyOnlyFile(): string {
    const start = journeyText.indexOf(`  - id: ${JOURNEY_ID}\n`);
    if (start < 0) throw new Error(`the demo scenarios have no ${JOURNEY_ID}`);
    const next = journeyText.indexOf("\n  - id: ", start + 1);
    const block = journeyText.slice(start, next < 0 ? undefined : next + 1);
    const file = path.join(scratchDir(), "meyar.scenarios.yaml");
    fs.writeFileSync(file, `version: 1\nscenarios:\n${block}`);
    return file;
  }

  /** The run's report.json, from the Android fake device, with the given map file. */
  async function reportWithMap(map: MeyarMap): Promise<Record<string, unknown>> {
    const dir = scratchDir();
    const mapFile = path.join(dir, "meyar.map.json");
    fs.writeFileSync(mapFile, JSON.stringify(map));
    const reportDir = path.join(dir, "report");
    const device = createFakeDevice(loadGraph(JOURNEY));
    await main(
      [
        "run",
        "--platform",
        "android",
        "--config",
        path.join(DEMO, "meyar.config.yaml"),
        "--map",
        mapFile,
        "--scenarios",
        journeyOnlyFile(),
        "--report-dir",
        reportDir,
      ],
      { out: () => {}, err: () => {} },
      { connect: () => device.adb },
    );
    expectNoDisallowedCalls(device);
    const parsed = JSON.parse(
      fs.readFileSync(path.join(reportDir, "report.json"), "utf8"),
    ) as Record<string, unknown>;
    return parsed;
  }

  const demoMap = loadMap(path.join(DEMO, "meyar.map.json"));

  it("reports an accepted map, approved in a chat", { timeout: 120_000 }, async () => {
    const stamp = { on: DAY, how: "chat" as const, hash: mapFingerprint(demoMap) };
    const parsed = await reportWithMap({ ...demoMap, accepted: stamp });
    expect(parsed.approvals).toEqual({
      map: "accepted",
      mapHow: "chat",
      mapOn: DAY,
      entry: { chat: 0, terminal: 0 },
    });
  });

  it("reports a map changed since it was accepted", { timeout: 120_000 }, async () => {
    const parsed = await reportWithMap({
      ...demoMap,
      accepted: { on: DAY, how: "terminal", hash: WRONG_HASH },
    });
    expect(parsed.approvals).toEqual({
      map: "changed",
      mapHow: "terminal",
      mapOn: DAY,
      entry: { chat: 0, terminal: 0 },
    });
  });

  it("reports nothing for a map never accepted", { timeout: 120_000 }, async () => {
    const parsed = await reportWithMap(demoMap);
    expect(parsed).not.toHaveProperty("approvals");
  });
});
