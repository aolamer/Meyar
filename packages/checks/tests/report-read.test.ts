import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDisclosureFile, parseFindingsFile } from "../src/report/ai-files.js";
import { ReportReadError, readReportFolder, reportFilePath } from "../src/report/read.js";

const GOLDEN = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);

/** A minimal report that the reader accepts; older reports carry more, which is fine. */
function minimalReport(): string {
  return `${JSON.stringify({
    reportVersion: "1.0",
    generatedAt: "2026-12-07T05:40:00.000Z",
    results: [],
    counts: { passed: 0, failed: 0, skipped: 0 },
  })}\n`;
}

function pathRecordText(): string {
  return `${JSON.stringify(
    {
      version: "1.0",
      platform: "web",
      startedAt: "2026-12-07T05:40:00.000Z",
      screens: [
        {
          id: "s1",
          scenario: "product-to-checkout",
          page: "product",
          picture: "evidence/screen-1.jpg",
          size: { width: 1280, height: 720 },
          contactTyped: false,
        },
      ],
      presses: [
        {
          screen: "s1",
          step: 0,
          verb: "add_to_cart",
          element: "cart.add",
          x: 0.81,
          y: 0.64,
          outcome: "done",
        },
      ],
    },
    null,
    2,
  )}\n`;
}

function findingsText(): string {
  return JSON.stringify({
    version: "1.0",
    model: { interface: "chat", name: "llava:13b", where: "local" },
    label: { ar: "رأي من الذكاء الاصطناعي", en: "Advisory AI opinion" },
    findings: [
      {
        id: "f1",
        picture: "evidence/screen-1.jpg",
        pictureSha256: "abc",
        category: "cut_off_or_overlap",
        region: { x: 0.1, y: 0.62, w: 0.7, h: 0.06 },
        note: "The delivery fee line looks cut off at the right edge.",
        relatesTo: null,
        extra: "ignored",
      },
    ],
    reportedNothing: ["evidence/screen-2.jpg"],
    dismissedLeftOut: 1,
  });
}

function disclosureText(): string {
  return JSON.stringify({
    version: "1.0",
    layerVersion: "0.1.0",
    askedAt: "2026-12-07T06:02:11.000Z",
    model: { interface: "chat", name: "llava:13b", where: "local", host: "127.0.0.1:11434" },
    sent: { count: 1, bytes: 1024, files: [{ file: "evidence/screen-1.jpg", sha256: "abc" }] },
    notSent: [{ file: "evidence/screen-9.jpg", why: "too_large" }],
    capReached: null,
    answersUnusable: 0,
    instructionsSha256: "def",
  });
}

function makeFolder(): string {
  return mkdtempSync(path.join(tmpdir(), "report-read-"));
}

describe("readReportFolder", () => {
  it("reads a folder with everything", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), minimalReport());
    writeFileSync(path.join(dir, "path.json"), pathRecordText());
    mkdirSync(path.join(dir, "ai"));
    writeFileSync(path.join(dir, "ai", "findings.json"), findingsText());
    writeFileSync(path.join(dir, "ai", "disclosure.json"), disclosureText());
    mkdirSync(path.join(dir, "evidence"));
    writeFileSync(path.join(dir, "evidence", "screen-1.jpg"), "x");

    const folder = await readReportFolder(dir);
    expect(folder.dir).toBe(dir);
    expect(folder.report.reportVersion).toBe("1.0");
    expect(folder.path?.screens[0]?.id).toBe("s1");
    expect(folder.findings?.findings[0]?.category).toBe("cut_off_or_overlap");
    expect(folder.disclosure?.sent.count).toBe(1);
    expect(folder.evidence).toEqual(["evidence/screen-1.jpg"]);
    expect(folder.missing).toEqual([]);
  });

  it("opens an old folder with only report.json and lists the three optional files as missing", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), minimalReport());
    const folder = await readReportFolder(dir);
    expect(folder.path).toBeNull();
    expect(folder.findings).toBeNull();
    expect(folder.disclosure).toBeNull();
    expect(folder.evidence).toEqual([]);
    expect(folder.missing).toEqual(["path.json", "ai/findings.json", "ai/disclosure.json"]);
  });

  it("reads a real golden report from the repository", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), readFileSync(GOLDEN, "utf8"));
    const folder = await readReportFolder(dir);
    expect(Array.isArray(folder.report.results)).toBe(true);
  });

  it("treats a corrupt path.json as null and lists it as missing", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), minimalReport());
    writeFileSync(path.join(dir, "path.json"), "{ corrupt");
    const folder = await readReportFolder(dir);
    expect(folder.path).toBeNull();
    expect(folder.missing).toContain("path.json");
  });

  it("treats a findings file with a category outside the list as null", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), minimalReport());
    mkdirSync(path.join(dir, "ai"));
    writeFileSync(
      path.join(dir, "ai", "findings.json"),
      findingsText().replace("cut_off_or_overlap", "looks_bad"),
    );
    const folder = await readReportFolder(dir);
    expect(folder.findings).toBeNull();
    expect(folder.missing).toContain("ai/findings.json");
  });

  it("throws ReportReadError with no file contents when report.json is missing", async () => {
    const dir = makeFolder();
    const error = await readReportFolder(dir).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ReportReadError);
    expect((error as Error).message).not.toMatch(/reportVersion|results/u);
  });

  it("throws ReportReadError when report.json is not a report", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), JSON.stringify({ results: "none" }));
    await expect(readReportFolder(dir)).rejects.toBeInstanceOf(ReportReadError);
  });

  it("throws ReportReadError when report.json is not JSON", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), "<html>");
    await expect(readReportFolder(dir)).rejects.toBeInstanceOf(ReportReadError);
  });

  it("lists evidence files sorted, files only, and only evidence names", async () => {
    const dir = makeFolder();
    writeFileSync(path.join(dir, "report.json"), minimalReport());
    mkdirSync(path.join(dir, "evidence", "nested"), { recursive: true });
    writeFileSync(path.join(dir, "evidence", "screen-10.jpg"), "x");
    writeFileSync(path.join(dir, "evidence", "screen-2.jpg"), "x");
    writeFileSync(path.join(dir, "evidence", "screen-1.png"), "x");
    writeFileSync(path.join(dir, "evidence", "bad name.jpg"), "x");
    const folder = await readReportFolder(dir);
    expect(folder.evidence).toEqual([
      "evidence/screen-1.png",
      "evidence/screen-10.jpg",
      "evidence/screen-2.jpg",
    ]);
  });
});

describe("reportFilePath", () => {
  const dir = path.join(tmpdir(), "report-folder");

  it("accepts evidence names and the fixed files", () => {
    expect(reportFilePath(dir, "evidence/screen-1.jpg")).toBe(
      path.join(dir, "evidence", "screen-1.jpg"),
    );
    expect(reportFilePath(dir, "ai/findings.json")).toBe(path.join(dir, "ai", "findings.json"));
    expect(reportFilePath(dir, "ai/disclosure.json")).toBe(path.join(dir, "ai", "disclosure.json"));
    expect(reportFilePath(dir, "path.json")).toBe(path.join(dir, "path.json"));
    expect(reportFilePath(dir, "report.json")).toBe(path.join(dir, "report.json"));
  });

  it("refuses traversal, absolute paths, backslashes, NUL and other files", () => {
    expect(reportFilePath(dir, "../report.json")).toBeNull();
    expect(reportFilePath(dir, "%2e%2e/report.json")).toBeNull();
    expect(reportFilePath(dir, "/etc/passwd")).toBeNull();
    expect(reportFilePath(dir, "evidence\\..\\report.json")).toBeNull();
    expect(reportFilePath(dir, "evidence/../report.json")).toBeNull();
    expect(reportFilePath(dir, "evidence/sub/x.jpg")).toBeNull();
    expect(reportFilePath(dir, "evidence/x.jpg\0.txt")).toBeNull();
    expect(reportFilePath(dir, "report.junit.xml")).toBeNull();
    expect(reportFilePath(dir, "evidence/")).toBeNull();
  });
});

describe("AI file parsers", () => {
  it("parse the findings and disclosure files and return null for bad input", () => {
    expect(parseFindingsFile(findingsText())?.findings).toHaveLength(1);
    expect(parseDisclosureFile(disclosureText())?.notSent[0]?.why).toBe("too_large");
    expect(parseFindingsFile("not json")).toBeNull();
    expect(parseDisclosureFile("{}")).toBeNull();
  });

  it("refuses a region outside 0 to 1 and a note over 240 characters", () => {
    const bad = JSON.parse(findingsText()) as { findings: Array<Record<string, unknown>> };
    const first = bad.findings[0];
    if (!first) throw new Error("the fixture has a finding");
    first.region = { x: 1.2, y: 0, w: 0.1, h: 0.1 };
    expect(parseFindingsFile(JSON.stringify(bad))).toBeNull();
    first.region = null;
    first.note = "x".repeat(241);
    expect(parseFindingsFile(JSON.stringify(bad))).toBeNull();
    first.note = "x".repeat(240);
    expect(parseFindingsFile(JSON.stringify(bad))).not.toBeNull();
  });
});
