import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const EVIDENCE_FOLDER = "evidence";

const EVIDENCE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u;

/** True for "evidence/<name>" with a plain file name: no folders, no traversal, forward slashes. */
export function isEvidencePath(file: string): boolean {
  const prefix = `${EVIDENCE_FOLDER}/`;
  return file.startsWith(prefix) && EVIDENCE_NAME.test(file.slice(prefix.length));
}

/**
 * Writes a file atomically: the data goes to a temporary file in the same folder, is flushed, and
 * is then renamed over the target. A failed write leaves the previous file, and no temporary file.
 */
export async function writeFileAtomic(target: string, data: string | Uint8Array): Promise<void> {
  const folder = path.dirname(target);
  await fs.promises.mkdir(folder, { recursive: true });
  const temporary = path.join(folder, `.${path.basename(target)}.${randomUUID()}.tmp`);
  try {
    const handle = await fs.promises.open(temporary, "wx");
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.promises.rename(temporary, target);
  } catch (error) {
    await fs.promises.rm(temporary, { force: true });
    throw error;
  }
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

/** The bytes of an evidence file, or null if it is missing. A path outside the folder is refused. */
export async function readEvidence(outDir: string, file: string): Promise<Uint8Array | null> {
  if (!isEvidencePath(file)) throw new Error("An evidence file is outside the evidence folder");
  try {
    return await fs.promises.readFile(path.join(outDir, ...file.split("/")));
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}
