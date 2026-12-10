import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RunError } from "../scan/errors.js";

const PACK_ID = /^[a-z][a-z0-9-]*$/u;

/**
 * The folder that holds the rule packs shipped with Meyar. An installed package carries its own copy,
 * made at build time from the repository's packs/. A checkout of the repository uses packs/ itself, so
 * a copy left over from an earlier build can never hide the current packs. A folder named packs/ in the
 * developer's own project is never used implicitly.
 */
export function bundledPacksDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const packageDir = path.resolve(here, "..", "..");
  const installed = packageDir.split(path.sep).includes("node_modules");
  const candidates = installed
    ? [path.join(packageDir, "packs")]
    : [path.resolve(packageDir, "..", "..", "packs"), path.join(packageDir, "packs")];
  return (
    candidates.find((dir) => fs.existsSync(path.join(dir, "sa-commerce", "pack.yaml"))) ?? null
  );
}

export function bundledPackIds(): string[] {
  const dir = bundledPacksDir();
  if (dir === null) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, "pack.yaml")),
    )
    .map((entry) => entry.name)
    .sort();
}

/**
 * `--pack` names a folder or the id of a pack shipped with Meyar. A folder that holds a pack.yaml
 * wins over an id of the same name.
 */
export function resolvePackReference(reference: string, cwd: string = process.cwd()): string {
  const asFolder = path.resolve(cwd, reference);
  if (fs.existsSync(path.join(asFolder, "pack.yaml"))) return asFolder;
  if (PACK_ID.test(reference)) {
    const dir = bundledPacksDir();
    if (dir !== null && fs.existsSync(path.join(dir, reference, "pack.yaml"))) {
      return path.join(dir, reference);
    }
  }
  const known = bundledPackIds();
  throw new RunError(
    "invalid_options",
    `No rule pack folder was found at the --pack path, and no bundled pack has that id${known.length > 0 ? ` (bundled: ${known.join(", ")})` : ""}`,
  );
}
