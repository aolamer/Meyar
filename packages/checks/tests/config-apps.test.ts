import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/load.js";
import { FileError } from "../src/files.js";

/**
 * The `apps` block and `confirmed_production` of contract production-runs.md section 1: they parse, a bad
 * value is refused, and a config without them parses exactly as before.
 */

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-config-apps-"));
  created.push(dir);
  return dir;
}
function write(name: string, text: string): string {
  const file = path.join(scratch(), name);
  fs.writeFileSync(file, text);
  return file;
}

const BASE = `version: 1
mode: builder
countries: [SA]
`;

describe("the apps block", () => {
  it("reads production as read_only or full", () => {
    for (const level of ["read_only", "full"]) {
      const config = loadConfig(write("a.yaml", `${BASE}apps:\n  production: ${level}\n`));
      expect(config.apps).toEqual({ production: level });
    }
  });

  it("defaults production to none when the key is absent", () => {
    const config = loadConfig(write("a.yaml", `${BASE}apps: {}\n`));
    expect(config.apps).toEqual({ production: "none" });
  });

  it("stays absent on a config without the block", () => {
    const config = loadConfig(write("a.yaml", BASE));
    expect(config.apps).toBeUndefined();
  });

  it("refuses a value that is not one of the three words", () => {
    expect(() => loadConfig(write("a.yaml", `${BASE}apps:\n  production: everything\n`))).toThrow(
      FileError,
    );
    expect(() => loadConfig(write("b.yaml", `${BASE}apps:\n  production: read-only\n`))).toThrow(
      /read_only/u,
    );
  });

  it("refuses an unknown key inside the block", () => {
    expect(() => loadConfig(write("a.yaml", `${BASE}apps:\n  sneaky: 1\n`))).toThrow(/sneaky/u);
  });
});

describe("confirmed_production", () => {
  it("parses on the android and ios backends like confirmed_not_production does", () => {
    const android = loadConfig(
      write(
        "a.yaml",
        `${BASE}android:\n  app: dev.meyar.demo.store\n  backend:\n    url: http://10.0.2.2:4100\n    confirmed_production: 2026-12-08\n`,
      ),
    );
    expect(android.android?.backend).toEqual({
      url: "http://10.0.2.2:4100",
      confirmed_production: "2026-12-08",
    });
    const ios = loadConfig(
      write(
        "b.yaml",
        `${BASE}ios:\n  app: dev.meyar.demo.store\n  backend:\n    url: http://127.0.0.1:4100\n    confirmed_production: 2026-12-08\n`,
      ),
    );
    expect(ios.ios?.backend).toEqual({
      url: "http://127.0.0.1:4100",
      confirmed_production: "2026-12-08",
    });
  });

  it("refuses a value that is not a date", () => {
    expect(() =>
      loadConfig(
        write(
          "a.yaml",
          `${BASE}android:\n  backend:\n    url: http://10.0.2.2:4100\n    confirmed_production: tomorrow\n`,
        ),
      ),
    ).toThrow(/a date such as/u);
  });

  it("keeps parsing a backend that names only confirmed_not_production", () => {
    const config = loadConfig(
      write(
        "a.yaml",
        `${BASE}android:\n  app: dev.meyar.demo.store\n  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n`,
      ),
    );
    expect(config.android?.backend?.confirmed_production).toBeUndefined();
  });
});
