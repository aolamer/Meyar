import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "./json.js";
import type { CheckResult } from "./model.js";

export const EVIDENCE_FOLDER = "evidence";

/** Screenshot files, keyed by their report-relative path (for example "evidence/checkout-1.jpg"). */
export type EvidenceFiles = ReadonlyMap<string, Uint8Array>;

const EVIDENCE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u;

/** True for "evidence/<name>" with a plain file name: no folders, no traversal, forward slashes. */
export function isEvidencePath(file: string): boolean {
  const prefix = `${EVIDENCE_FOLDER}/`;
  return file.startsWith(prefix) && EVIDENCE_NAME.test(file.slice(prefix.length));
}

/** Saves a screenshot in the evidence folder and returns the path the report should use. */
export async function saveScreenshot(
  outDir: string,
  fileName: string,
  bytes: Uint8Array,
): Promise<string> {
  if (!EVIDENCE_NAME.test(fileName)) {
    throw new Error("A screenshot needs a plain file name");
  }
  await writeFileAtomic(path.join(outDir, EVIDENCE_FOLDER, fileName), bytes);
  return `${EVIDENCE_FOLDER}/${fileName}`;
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

/**
 * Reads the screenshot files that the results name. A file that is not in the
 * folder is left out, so its image can be shown as missing. A path outside the
 * evidence folder is refused.
 */
export async function loadEvidenceFiles(
  outDir: string,
  results: readonly CheckResult[],
): Promise<Map<string, Uint8Array>> {
  const names = new Set<string>();
  for (const result of results) {
    for (const evidence of result.evidence) {
      if (evidence.file !== undefined) names.add(evidence.file);
    }
  }

  const files = new Map<string, Uint8Array>();
  for (const file of names) {
    if (!isEvidencePath(file)) {
      throw new Error("An evidence file is outside the evidence folder");
    }
    try {
      files.set(file, await fs.promises.readFile(path.join(outDir, ...file.split("/"))));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  return files;
}
