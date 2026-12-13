import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  dayAfter,
  ensureStateDir,
  loadOrCreateKey,
  readKey,
  readStateFile,
  sameMac,
  signText,
  utcDay,
  utcMidnight,
  writeStateFile,
  writeStateFileAtomic,
} from "../src/approval/signed-state.js";

/* Everything runs in a temporary folder; no test touches the user's configuration folder. */

const KEY = "test.key";
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "signed-state-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("day arithmetic", () => {
  it("gives the UTC calendar day of a timestamp", () => {
    expect(utcDay(new Date("2026-12-13T23:59:59Z"))).toBe("2026-12-13");
    expect(utcDay(new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-14");
  });

  it("adds whole days across a month and a year", () => {
    expect(dayAfter("2026-12-13", 30)).toBe("2027-01-12");
    expect(dayAfter("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("refuses text that is not a day", () => {
    expect(utcMidnight("2026-1-01")).toBeNull();
    expect(utcMidnight("13/12/2026")).toBeNull();
    expect(utcMidnight("2026-13-01")).toBeNull();
    expect(dayAfter("tomorrow", 1)).toBeNull();
    expect(utcMidnight("2026-12-13")?.toISOString()).toBe("2026-12-13T00:00:00.000Z");
  });
});

describe("the key", () => {
  it("reads nothing from a missing folder or file", () => {
    expect(readKey(path.join(dir, "absent"), KEY)).toBeNull();
    expect(readKey(dir, KEY)).toBeNull();
  });

  it("refuses a key file that is not 64 hex characters", () => {
    writeFileSync(path.join(dir, KEY), "abcd\n");
    expect(readKey(dir, KEY)).toBeNull();
  });

  it("creates one key on the first call, mode 0600, and keeps it on the next", () => {
    const first = loadOrCreateKey(dir, KEY);
    expect(first.length).toBe(32);
    expect(readFileSync(path.join(dir, KEY), "utf8")).toMatch(/^[0-9a-f]{64}$/u);
    if (process.platform !== "win32") {
      expect(statSync(path.join(dir, KEY)).mode & 0o777).toBe(0o600);
    }
    expect(loadOrCreateKey(dir, KEY).equals(first)).toBe(true);
  });
});

describe("signatures", () => {
  it("gives the same mac for the same key and text, and another for another key or text", () => {
    const key = Buffer.alloc(32, 1);
    const mac = signText(key, "a|b");
    expect(mac).toMatch(/^[0-9a-f]{64}$/u);
    expect(signText(key, "a|b")).toBe(mac);
    expect(signText(Buffer.alloc(32, 2), "a|b")).not.toBe(mac);
    expect(signText(key, "a|c")).not.toBe(mac);
  });

  it("compares two macs in constant time and refuses unequal lengths", () => {
    expect(sameMac("abc", "abc")).toBe(true);
    expect(sameMac("abc", "abd")).toBe(false);
    expect(sameMac("abc", "abcd")).toBe(false);
  });
});

describe("state files", () => {
  it("reports a missing file as missing and a folder in its place as unreadable", () => {
    expect(readStateFile(dir, "none.json")).toEqual({ kind: "missing" });
    mkdirSync(path.join(dir, "folder.json"));
    expect(readStateFile(dir, "folder.json")).toEqual({ kind: "unreadable" });
  });

  it("reads back the text of a file that is there", () => {
    writeStateFile(dir, "a.json", "hello\n");
    expect(readStateFile(dir, "a.json")).toEqual({ kind: "text", text: "hello\n" });
  });

  it("makes the folder with mode 0700 when asked", () => {
    const made = path.join(dir, "inner");
    ensureStateDir(made);
    expect(existsSync(made)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(made).mode & 0o777).toBe(0o700);
    }
  });

  it("replaces a file whole and leaves no temporary file beside it", () => {
    writeStateFileAtomic(dir, "list.json", "one");
    writeStateFileAtomic(dir, "list.json", "two");
    expect(readFileSync(path.join(dir, "list.json"), "utf8")).toBe("two");
    expect(existsSync(path.join(dir, "list.json.tmp"))).toBe(false);
  });

  it("keeps the old file whole when the temporary file cannot be written", () => {
    writeStateFileAtomic(dir, "list.json", "old");
    mkdirSync(path.join(dir, "list.json.tmp"));
    expect(() => writeStateFileAtomic(dir, "list.json", "new")).toThrow();
    expect(readFileSync(path.join(dir, "list.json"), "utf8")).toBe("old");
  });
});
