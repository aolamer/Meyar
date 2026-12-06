import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../../..");

/** The folder of the files the spike recorded on a real emulator (specs/003-android-app-testing/spike.md). */
export const RECORDED_DIR = path.join(ROOT, "fixtures", "demo-app", "recorded");

/** Reads one recorded file as text, by its path under `fixtures/demo-app/recorded/`, e.g. `03-tags/dump.txt`. */
export function readRecorded(relative: string): string {
  return readFileSync(path.join(RECORDED_DIR, relative), "utf8");
}
