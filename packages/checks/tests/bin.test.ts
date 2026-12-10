import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const BUILT = path.resolve(import.meta.dirname, "..", "dist", "cli", "main.js");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// `npm test` builds first, so in the gate this always runs.
describe.skipIf(!fs.existsSync(BUILT))("the built command", () => {
  it("runs when started through a link, the way npm starts a package's command", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-bin-"));
    created.push(dir);
    const link = path.join(dir, "meyar");
    try {
      fs.symlinkSync(BUILT, link);
    } catch {
      return; // links need a privilege on some Windows setups; npm uses a shim there
    }
    const out = execFileSync(process.execPath, [link, "--version"], { encoding: "utf8" });
    expect(out).toMatch(/^meyar \d+\.\d+\.\d+/u);
    expect(execFileSync(process.execPath, [BUILT, "--version"], { encoding: "utf8" })).toBe(out);
  });

  it("answers --help and a wrong command the same way through a link", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-bin-"));
    created.push(dir);
    const link = path.join(dir, "meyar");
    try {
      fs.symlinkSync(BUILT, link);
    } catch {
      return;
    }
    expect(execFileSync(process.execPath, [link, "--help"], { encoding: "utf8" })).toMatch(
      /Usage:/u,
    );
    expect(() => execFileSync(process.execPath, [link, "nonsense"], { stdio: "pipe" })).toThrow();
  });
});
