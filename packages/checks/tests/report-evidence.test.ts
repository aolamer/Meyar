import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isEvidencePath, loadEvidenceFiles, saveScreenshot } from "../src/report/evidence.js";
import type { CheckResult } from "../src/report/model.js";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function resultWithFiles(...files: string[]): CheckResult {
  return {
    ruleId: "checkout.vat",
    group: "checkout",
    severity: "blocker",
    status: "fail",
    decidedBy: "code",
    title: { ar: "الضريبة", en: "VAT" },
    summary: { ar: "خطأ.", en: "Wrong." },
    fix: { ar: "أصلحها.", en: "Fix it." },
    evidence: files.map((file) => ({
      type: "screenshot" as const,
      pageUrl: "http://127.0.0.1:8080/checkout",
      label: { ar: "لقطة", en: "Screenshot" },
      file,
    })),
  };
}

describe("isEvidencePath", () => {
  it("accepts a single file name inside the evidence folder", () => {
    expect(isEvidencePath("evidence/checkout-1.jpg")).toBe(true);
  });

  it("refuses other folders, nested paths, traversal and absolute paths", () => {
    expect(isEvidencePath("report.json")).toBe(false);
    expect(isEvidencePath("evidence/../report.json")).toBe(false);
    expect(isEvidencePath("evidence/sub/x.jpg")).toBe(false);
    expect(isEvidencePath("evidence\\x.jpg")).toBe(false);
    expect(isEvidencePath("/etc/passwd")).toBe(false);
    expect(isEvidencePath("evidence/")).toBe(false);
  });
});

describe("evidence files", () => {
  let folder: string;

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "sell-ready-evidence-"));
  });

  afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it("saves a screenshot under evidence/ and returns its report-relative path", async () => {
    const file = await saveScreenshot(folder, "checkout-1.jpg", JPEG_BYTES);
    expect(file).toBe("evidence/checkout-1.jpg");
    expect(fs.readFileSync(path.join(folder, "evidence", "checkout-1.jpg"))).toEqual(
      Buffer.from(JPEG_BYTES),
    );
    expect(fs.readdirSync(path.join(folder, "evidence"))).toEqual(["checkout-1.jpg"]);
  });

  it("refuses a file name that could leave the evidence folder", async () => {
    await expect(saveScreenshot(folder, "../report.json", JPEG_BYTES)).rejects.toThrow();
    await expect(saveScreenshot(folder, "a/b.jpg", JPEG_BYTES)).rejects.toThrow();
    await expect(saveScreenshot(folder, "", JPEG_BYTES)).rejects.toThrow();
    expect(fs.existsSync(path.join(folder, "report.json"))).toBe(false);
  });

  it("loads the bytes of every evidence file the results name, once each", async () => {
    await saveScreenshot(folder, "checkout-1.jpg", JPEG_BYTES);
    const files = await loadEvidenceFiles(folder, [
      resultWithFiles("evidence/checkout-1.jpg", "evidence/checkout-1.jpg"),
    ]);
    expect([...files.keys()]).toEqual(["evidence/checkout-1.jpg"]);
    expect(Array.from(files.get("evidence/checkout-1.jpg") ?? [])).toEqual(Array.from(JPEG_BYTES));
  });

  it("leaves out a named file that is missing from the folder", async () => {
    const files = await loadEvidenceFiles(folder, [resultWithFiles("evidence/gone.jpg")]);
    expect(files.size).toBe(0);
  });

  it("refuses to read a file outside the evidence folder", async () => {
    fs.writeFileSync(path.join(folder, "report.json"), "{}");
    await expect(loadEvidenceFiles(folder, [resultWithFiles("../report.json")])).rejects.toThrow();
  });
});
