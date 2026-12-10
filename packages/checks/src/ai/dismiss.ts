import fs from "node:fs";
import path from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { FINDING_CATEGORIES, parseFindingsFile } from "../report/ai-files.js";
import { writeFileAtomic } from "../report/files.js";
import type { Dismissal } from "./findings.js";

export interface DismissedFile {
  readonly dismissals: readonly Dismissal[];
}

const INVALID = "the dismissals file is not valid";
const PICTURE_HASH = /^sha256:([0-9a-f]{64})$/u;

const EntrySchema = z.object({
  picture: z.string().regex(PICTURE_HASH),
  category: z.enum(FINDING_CATEGORIES),
  on: z.string(),
});

const DismissedSchema = z.object({
  version: z.literal(1),
  dismissed: z.array(EntrySchema),
});

interface StoredEntry {
  readonly pictureSha256: string;
  readonly category: Dismissal["category"];
  readonly on: string;
}

/** The entries of a dismissals file, keeping the date of each; throws the fixed message for any other shape. */
function parseEntries(text: string): StoredEntry[] {
  let value: unknown;
  try {
    value = parse(text);
  } catch {
    // The parser's own message can quote the file, so it is not passed on.
    throw new Error(INVALID);
  }
  const parsed = DismissedSchema.safeParse(value);
  if (!parsed.success) throw new Error(INVALID);
  return parsed.data.dismissed.map((entry) => ({
    pictureSha256: entry.picture.slice("sha256:".length),
    category: entry.category,
    on: entry.on,
  }));
}

/** Reads `meyar.dismissed.yaml`-shaped text; throws the fixed message when it is not of the shape. */
export function parseDismissed(text: string): readonly Dismissal[] {
  return parseEntries(text).map((entry) => ({
    pictureSha256: entry.pictureSha256,
    category: entry.category,
  }));
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.promises.readFile(file, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/** The dismissals in a file, or [] when the file does not exist. */
export async function readDismissedFile(file: string): Promise<readonly Dismissal[]> {
  const text = await readText(file);
  return text === null ? [] : parseDismissed(text);
}

/** Adds a dismissal to the file unless the same picture and category are already there. */
export async function addDismissal(
  file: string,
  entry: Dismissal,
  today: string,
): Promise<{ added: boolean }> {
  const text = await readText(file);
  const stored = text === null ? [] : parseEntries(text);
  const duplicate = stored.some(
    (other) => other.pictureSha256 === entry.pictureSha256 && other.category === entry.category,
  );
  if (duplicate) return { added: false };
  const next: StoredEntry[] = [
    ...stored,
    { pictureSha256: entry.pictureSha256, category: entry.category, on: today },
  ];
  const body = {
    version: 1,
    dismissed: next.map((item) => ({
      picture: `sha256:${item.pictureSha256}`,
      category: item.category,
      on: item.on,
    })),
  };
  await writeFileAtomic(file, stringify(body));
  return { added: true };
}

/** Dismisses the picture and category of the finding `findingId` in `<dir>/ai/findings.json`. */
export async function dismissFinding(
  dir: string,
  findingId: string,
  dismissedFile: string,
  today: string,
): Promise<
  { ok: true; added: boolean } | { ok: false; reason: "no_findings" | "no_such_finding" }
> {
  const text = await readText(path.join(dir, "ai", "findings.json"));
  const findings = text === null ? null : parseFindingsFile(text);
  if (findings === null) return { ok: false, reason: "no_findings" };
  const found = findings.findings.find((finding) => finding.id === findingId);
  if (found === undefined) return { ok: false, reason: "no_such_finding" };
  const { added } = await addDismissal(
    dismissedFile,
    { pictureSha256: found.pictureSha256, category: found.category },
    today,
  );
  return { ok: true, added };
}
