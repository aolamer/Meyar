// Builds the Claude Desktop extension: meyar.mcpb, a zip with manifest.json at its root and the
// published package, with its production dependencies, under node_modules/@aolamer/meyar.
//
//   npm run build            (once, so the package is compiled)
//   node scripts/build-mcpb.mjs [--out meyar.mcpb]
//
// It packs packages/checks the way `npm publish` would, installs that tarball and its dependencies
// (production only, no install scripts) into a scratch folder, and zips the result. The browser is
// not part of it: Playwright downloads Chromium separately, once (`npx playwright install chromium`).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outIndex = process.argv.indexOf("--out");
const out = path.resolve(
  outIndex > 0 ? (process.argv[outIndex + 1] ?? "meyar.mcpb") : "meyar.mcpb",
);

const { zipFiles } = await import(
  pathToFileURL(path.join(root, "packages", "checks", "dist", "skills", "zip.js")).href
);
// npm runs itself through node when this script is started by `npm run mcpb`, which avoids the Windows
// shell (and its quoting of paths with spaces); started by hand, it falls back to the npm on the path.
const npmCli = process.env.npm_execpath;
const run = (args, cwd) =>
  npmCli && /npm-cli\.c?js$/u.test(npmCli)
    ? execFileSync(process.execPath, [npmCli, ...args], {
        cwd,
        stdio: ["ignore", "pipe", "inherit"],
      })
    : execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", args, {
        cwd,
        stdio: ["ignore", "pipe", "inherit"],
        shell: process.platform === "win32",
      });

const stage = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-mcpb-"));
try {
  const tarball = run(
    ["pack", "--pack-destination", stage, "--silent"],
    path.join(root, "packages", "checks"),
  )
    .toString()
    .trim()
    .split("\n")
    .pop();
  const bundle = path.join(stage, "bundle");
  fs.mkdirSync(bundle);
  fs.writeFileSync(
    path.join(bundle, "package.json"),
    JSON.stringify({ name: "meyar-mcpb", private: true }),
  );
  run(
    [
      "install",
      "--omit=dev",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--no-package-lock",
      path.join(stage, tarball),
    ],
    bundle,
  );
  fs.copyFileSync(path.join(root, "mcpb", "manifest.json"), path.join(bundle, "manifest.json"));
  fs.copyFileSync(path.join(root, "mcpb", "icon.png"), path.join(bundle, "icon.png"));

  const entries = [];
  const walk = (dir, prefix) => {
    for (const entry of fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const name = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      // The bundle holds files only: links (node_modules/.bin) are left out, and nothing is run from them.
      if (entry.isDirectory()) walk(path.join(dir, entry.name), name);
      else if (entry.isFile() && name !== "package.json" && name !== "package-lock.json") {
        entries.push({ name, data: fs.readFileSync(path.join(dir, entry.name)) });
      }
    }
  };
  walk(bundle, "");
  entries.sort((a, b) => (a.name === "manifest.json" ? -1 : b.name === "manifest.json" ? 1 : 0));
  fs.writeFileSync(out, zipFiles(entries));
  console.log(
    `Wrote ${out} (${entries.length} files, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`,
  );
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
