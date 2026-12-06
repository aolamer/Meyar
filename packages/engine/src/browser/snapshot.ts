import type { Page } from "playwright";

/** The largest snapshot returned in one part, in characters. */
export const SNAPSHOT_SIZE_CAP = 12000;

const TRUNCATED_NOTICE = "[snapshot truncated: showing the main region; ask for the next part]";

/** Replaces contact details and other secrets in a snapshot before it leaves the engine. */
export type Redactor = (text: string) => string;

export interface SnapshotOptions {
  readonly redact?: Redactor;
  /** Maximum characters of one part; defaults to SNAPSHOT_SIZE_CAP. */
  readonly maxChars?: number;
  /** Zero-based part of the snapshot. Part 0 is cut to the main region when over the cap. */
  readonly part?: number;
}

export interface SnapshotResult {
  readonly text: string;
  readonly part: number;
  readonly hasMore: boolean;
}

function indentOf(line: string): number {
  const match = /^ */.exec(line);
  return match === null ? 0 : match[0].length;
}

/** The lines of the page's main region in the snapshot, or null when there is none. */
function mainRegion(snapshot: string): string | null {
  const lines = snapshot.split("\n");
  const start = lines.findIndex((line) => /^\s*- main\b/.test(line));
  if (start === -1) return null;
  const indent = indentOf(lines[start] ?? "");
  const section = [lines[start] ?? ""];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      section.push(line);
      continue;
    }
    if (indentOf(line) <= indent) break;
    section.push(line);
  }
  const text = section.join("\n").trimEnd();
  return text.trim() === "" ? null : text;
}

/**
 * The accessibility snapshot of the page, in the AI mode that names every
 * element with a ref. The redaction hook runs over the whole text. Over the
 * size cap, part 0 is cut to the main region and says so; the caller asks for
 * the following parts, which continue through the full snapshot.
 */
export async function pageSnapshot(
  page: Page,
  options: SnapshotOptions = {},
): Promise<SnapshotResult> {
  const maxChars = options.maxChars ?? SNAPSHOT_SIZE_CAP;
  const redact = options.redact ?? ((text: string) => text);
  const part = Math.max(0, options.part ?? 0);
  const full = redact(await page.ariaSnapshot({ mode: "ai" }));

  if (part === 0 && full.length <= maxChars) {
    return { text: full, part: 0, hasMore: false };
  }
  if (part === 0) {
    const main = mainRegion(full);
    if (main !== null && main.length <= maxChars) {
      return { text: `${TRUNCATED_NOTICE}\n${main}`, part: 0, hasMore: true };
    }
    return { text: `${TRUNCATED_NOTICE}\n${full.slice(0, maxChars)}`, part: 0, hasMore: true };
  }
  const start = maxChars * part;
  if (start >= full.length) {
    return { text: "", part, hasMore: false };
  }
  const end = start + maxChars;
  return { text: full.slice(start, end), part, hasMore: end < full.length };
}
