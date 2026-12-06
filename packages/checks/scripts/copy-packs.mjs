// Copies the rule packs of the repository into this package, so that a published `meyar` carries
// them. Run before the build and before packing; the copy is not committed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(here, "..", "..", "..", "packs");
const target = path.resolve(here, "..", "packs");

if (!fs.existsSync(source)) {
  // Inside a published package there is nothing to copy from, and the packs are already here.
  process.exit(0);
}
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true });
