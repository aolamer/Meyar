import fs from "node:fs";
import path from "node:path";

/**
 * A host as a safe file name: lower-case, only `a-z0-9.-`; every other character (a port's colon,
 * IPv6 brackets, any non-ASCII letter) becomes `_`, so a folder name can never climb out of `base`
 * with a `/` or hide a path separator. Runs of dots collapse into one `_` and the name never starts
 * with a dot, so it cannot disappear as a dot file.
 */
function safeHostName(host: string): string {
  const lowered = host.toLowerCase();
  const kept = lowered.replace(/[^a-z0-9.-]/gu, "_");
  const collapsed = kept.replace(/\.{2,}/gu, "_");
  return collapsed.replace(/^\./u, "_");
}

/** The visit folder's name: the host made safe, then the date (`YYYY-MM-DD`). */
export function folderNameOf(host: string, date: string): string {
  return `${safeHostName(host)}-${date}`;
}

/**
 * The visit folder under `base`: `<base>/<host>-<date>`, or `-2`, `-3`... when it exists. Creates it
 * (recursive). Never overwrites. Returns the absolute path.
 */
export function createVisitFolder(base: string, host: string, date: string): string {
  const name = folderNameOf(host, date);
  fs.mkdirSync(base, { recursive: true });
  let candidate = path.join(base, name);
  // Creating the leaf without `recursive` is the existence check: an EEXIST means the name is
  // already someone else's, so the visit takes the next suffix instead of writing into that folder.
  for (let suffix = 2; ; suffix += 1) {
    try {
      fs.mkdirSync(candidate);
      return path.resolve(candidate);
    } catch (error) {
      if (!isTaken(error)) throw error;
      candidate = path.join(base, `${name}-${suffix}`);
    }
  }
}

function isTaken(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST";
}

/**
 * Writes `<dir>/.gitignore` containing exactly `*\n` when the file does not exist. Returns true when
 * it wrote it; an existing file's content is left alone.
 */
export function ensureIgnored(dir: string): boolean {
  const file = path.join(dir, ".gitignore");
  if (fs.existsSync(file)) return false;
  fs.writeFileSync(file, "*\n", "utf8");
  return true;
}
