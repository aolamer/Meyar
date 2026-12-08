// Copies what a published `meyar` carries from the repository into this package: the rule packs, the
// agent skills (which live in the Claude Code plugin folder) and the paste-mode instruction files.
// Run before the build and before packing; the copies are not committed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(here, "..", "..", "..");
const pack = path.resolve(here, "..");

// A skill that only the Claude Code plugin may carry (it needs a reader with no command or write tool): never packed.
const pluginOnly = ["ai-review"];

const copies = [
  ["packs", "packs"],
  [path.join("plugins", "meyar", "skills"), "skills"],
  ["agents", "agents"],
];

for (const [from, to] of copies) {
  const source = path.join(repository, from);
  // Inside a published package there is nothing to copy from, and the copies are already here.
  if (!fs.existsSync(source)) continue;
  const target = path.join(pack, to);
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, {
    recursive: true,
    filter: (file) => !pluginOnly.includes(path.relative(source, file).split(path.sep)[0] ?? ""),
  });
}
