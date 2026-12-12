// Copies what a published `meyar` carries from the repository into this package: the rule packs, the
// agent skills (which live in the Claude Code plugin folder), the paste-mode instruction files and the iOS helper's
// source (which `meyar` builds on the developer's Mac), and the README and the license npm shows on the package's page.
// Run before the build and before packing; the copies are not committed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carriedFromHelper, neverCopied } from "./helper-files.mjs";
import { writePackageDocs } from "./package-docs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(here, "..", "..", "..");
const pack = path.resolve(here, "..");

// A skill that only the Claude Code plugin may carry (it needs a reader with no command or write tool): never packed.
const pluginOnly = ["ai-review"];

const copies = [
  ["packs", "packs"],
  [path.join("plugins", "meyar", "skills"), "skills"],
  ["agents", "agents"],
  ["helper-ios", "helper-ios"],
];

// With names as arguments (`node copy-assets.mjs helper-ios`), only those targets are copied. A test that needs one of
// them uses this, so that it does not delete and copy the others while another test is reading them.
const only = new Set(process.argv.slice(2));

for (const [from, to] of copies) {
  if (only.size > 0 && !only.has(to)) continue;
  const source = path.join(repository, from);
  // Inside a published package there is nothing to copy from, and the copies are already here.
  if (!fs.existsSync(source)) continue;
  const target = path.join(pack, to);
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, {
    recursive: true,
    filter: (file) => {
      const relative = path.relative(source, file);
      if (pluginOnly.includes(relative.split(path.sep)[0] ?? "")) return false;
      if (neverCopied(relative)) return false;
      // The helper's folder holds only its Swift, its project and its notes; anything else is left out.
      return from === "helper-ios"
        ? carriedFromHelper(relative, fs.statSync(file).isDirectory())
        : true;
    },
  });
}

// The README and the license, written as their own target (`docs`), with the README's links made absolute.
if (only.size === 0 || only.has("docs")) writePackageDocs(repository, pack);
