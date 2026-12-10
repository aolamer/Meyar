import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../../..");

/** The folder of the files the spike recorded on a real Simulator (specs/005-ios-app-testing/spike.md). */
export const IOS_RECORDED_DIR = path.join(ROOT, "fixtures", "demo-ios-app", "recorded");

/** One command of a recording and what it printed, as the recorder wrote it to `stdout.txt`. */
export interface RecordedOutput {
  readonly command: string;
  readonly output: string;
}

/** The legs of the recording: one folder per Xcode and iOS pair, e.g. `xcode-27.2` (`screens/` is not a leg). */
export function legs(): string[] {
  return readdirSync(IOS_RECORDED_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^xcode-/u.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Reads a recorded file by its path under `fixtures/demo-ios-app/recorded/`. The recorder writes each command as a line
 * `$ <command>` followed by what the command printed; an HTTP check writes its request the same way. This splits the
 * file at those lines, so each command has its own output and the `$` lines are never read as output.
 */
export function recordedOutputs(relative: string): RecordedOutput[] {
  const text = readFileSync(path.join(IOS_RECORDED_DIR, relative), "utf8");
  const outputs: { command: string; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("$ ")) {
      outputs.push({ command: line.slice(2), lines: [] });
      continue;
    }
    const current = outputs[outputs.length - 1];
    if (current === undefined) continue;
    current.lines.push(line);
  }
  return outputs.map(({ command, lines }) => ({
    command,
    output: lines.join("\n").replace(/\n+$/u, ""),
  }));
}

/**
 * The output of a recorded file that holds one command, with its `$` line and any `HTTP` header line removed. A file
 * that holds more than one command is refused: read it with `recordedOutputs` and pick the command.
 */
export function recordedBody(relative: string): string {
  const outputs = recordedOutputs(relative);
  if (outputs.length !== 1) {
    throw new Error(`${relative} holds ${outputs.length} commands; pick one with recordedOutputs`);
  }
  return (outputs[0]?.output ?? "")
    .split("\n")
    .filter((line) => !/^HTTP\s/u.test(line))
    .join("\n");
}

/** The output of the first recorded command whose text contains `text`. */
export function outputWith(outputs: readonly RecordedOutput[], text: string): string {
  const found = outputs.find((entry) => entry.command.includes(text));
  if (found === undefined) throw new Error(`no recorded command contains ${text}`);
  return found.output;
}
