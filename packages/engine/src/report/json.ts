import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type ScanReport, ScanReportSchema } from "./model.js";

export const REPORT_JSON_FILE = "report.json";

/**
 * Writes a file atomically: the data goes to a temporary file in the same
 * folder, is flushed, and is then renamed over the target. A failed write
 * leaves the previous file, and no temporary file.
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

/**
 * Validates the report against the report schema, then writes report.json in
 * the folder. Returns the path written. Throws, and writes nothing, when the
 * report is invalid.
 */
export async function writeReportJson(folder: string, report: ScanReport): Promise<string> {
  const checked = ScanReportSchema.parse(report);
  const target = path.join(folder, REPORT_JSON_FILE);
  await writeFileAtomic(target, `${JSON.stringify(checked, null, 2)}\n`);
  return target;
}
