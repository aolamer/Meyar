import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CONFIRMATION_LAPSE_DAYS,
  type ConfirmationState,
  checkConfirmation,
  confirmInTerminal,
  defaultStateDir,
  siteOf,
  type TerminalIo,
  writeConfirmationForTests,
} from "../src/research/confirmation.js";

/*
 * Everything runs in temporary directories; the real user configuration directory is never touched.
 * The confirmations are written by writeConfirmationForTests or by confirmInTerminal with an
 * injected prompt, and the tampering tests edit the state file directly.
 */

const NOW = new Date("2026-12-12T09:30:00Z");
const DAY = "2026-12-12";
const UNTIL = "2027-01-11";
const VERSION = "0.2.0";
// With tldts the registrable domain of shop.example.test is example.test, so that is the site.
const SITE = "example.test";

describe("the remembered confirmation", () => {
  let scratch: string;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), "meyar-confirm-"));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  function state(): ConfirmationState {
    return { dir: mkdtempSync(path.join(scratch, "state-")) };
  }

  function keyFile(s: ConfirmationState): string {
    return path.join(s.dir, "research.key");
  }

  function recordsFile(s: ConfirmationState): string {
    return path.join(s.dir, "research-confirmations.json");
  }

  /** Overwrites the state file's single record, as an editor of the file would. */
  function editRecord(
    s: ConfirmationState,
    change: (record: Record<string, unknown>) => void,
  ): void {
    const file = JSON.parse(readFileSync(recordsFile(s), "utf8")) as {
      version: number;
      records: Array<Record<string, unknown>>;
    };
    const record = file.records[0];
    if (record === undefined) throw new Error("the state file holds no record");
    change(record);
    writeFileSync(recordsFile(s), JSON.stringify(file));
  }

  function confirmed(): ConfirmationState {
    const s = state();
    writeConfirmationForTests(SITE, NOW, s, VERSION);
    return s;
  }

  function fakeIo(tty: { stdin?: boolean; stdout?: boolean }): { io: TerminalIo; lines: string[] } {
    const lines: string[] = [];
    return {
      lines,
      io: {
        stdin: { isTTY: tty.stdin ?? true },
        stdout: {
          isTTY: tty.stdout ?? true,
          write: (text: string) => {
            lines.push(text);
            return true;
          },
        },
      },
    };
  }

  it("a confirmation written once reads back valid", () => {
    const s = confirmed();
    expect(checkConfirmation(SITE, NOW, s)).toEqual({
      valid: true,
      site: SITE,
      date: DAY,
      validUntil: UNTIL,
    });
  });

  it("the three sibling hosts are one site; another registrable domain is none", () => {
    const s = confirmed();
    for (const host of ["www.shop.example.test", "shop.example.test", "blog.shop.example.test"]) {
      expect(checkConfirmation(host, NOW, s).valid, host).toBe(true);
    }
    // other.example.test would fold into example.test as well; a different registrable domain does not.
    expect(checkConfirmation("www.otherexample.test", NOW, s)).toEqual({
      valid: false,
      reason: "none",
    });
  });

  it("two hosts under a shared platform suffix are two sites", () => {
    const s = state();
    writeConfirmationForTests("a.myshopify.com", NOW, s, VERSION);
    expect(checkConfirmation("a.myshopify.com", NOW, s).valid).toBe(true);
    expect(checkConfirmation("b.myshopify.com", NOW, s)).toEqual({ valid: false, reason: "none" });
  });

  it("siteOf folds the hosts of one site and refuses names with no site", () => {
    expect(siteOf("WWW.Shop.Example.Test.")).toBe("example.test");
    expect(siteOf("a.myshopify.com")).toBe("a.myshopify.com");
    expect(siteOf("192.168.1.1")).toBeNull();
    expect(siteOf("localhost")).toBeNull();
  });

  it("a changed date no longer verifies", () => {
    const s = confirmed();
    editRecord(s, (record) => {
      record.date = "2027-01-01";
    });
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "bad_mac" });
  });

  it("a changed site is not the confirmed record any more", () => {
    const s = confirmed();
    editRecord(s, (record) => {
      record.site = "other.example.test";
    });
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "none" });
  });

  it("a flipped hex digit of the mac no longer verifies", () => {
    const s = confirmed();
    editRecord(s, (record) => {
      const mac = record.mac;
      if (typeof mac !== "string") throw new Error("the mac is not a string");
      const head = mac.slice(0, 1);
      record.mac = `${head === "0" ? "1" : "0"}${mac.slice(1)}`;
    });
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "bad_mac" });
  });

  it("a deleted key is no key", () => {
    const s = confirmed();
    rmSync(keyFile(s));
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "no_key" });
  });

  it("thirty days after the confirmation it holds, thirty-one days after it has lapsed", () => {
    const s = confirmed();
    expect(CONFIRMATION_LAPSE_DAYS).toBe(30);
    expect(checkConfirmation(SITE, new Date("2027-01-11T23:59:00Z"), s).valid).toBe(true);
    expect(checkConfirmation(SITE, new Date("2027-01-12T00:00:00Z"), s)).toEqual({
      valid: false,
      reason: "lapsed",
    });
  });

  it("a custom lapse gives its own valid day", () => {
    const s = confirmed();
    expect(checkConfirmation(SITE, new Date("2026-12-22T12:00:00Z"), s, 10)).toEqual({
      valid: true,
      site: SITE,
      date: DAY,
      validUntil: "2026-12-22",
    });
    expect(checkConfirmation(SITE, new Date("2026-12-23T12:00:00Z"), s, 10)).toEqual({
      valid: false,
      reason: "lapsed",
    });
  });

  it("an unreadable or malformed state file is no confirmation, never a throw", () => {
    const s = state();
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "none" });
    writeFileSync(recordsFile(s), "{not json");
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "none" });
    writeFileSync(
      recordsFile(s),
      JSON.stringify({
        version: 1,
        records: [{ site: SITE, date: DAY, tool_version: VERSION, mac: 7 }],
      }),
    );
    expect(checkConfirmation(SITE, NOW, s)).toEqual({ valid: false, reason: "none" });
  });

  it.skipIf(process.platform === "win32")(
    "the directory and both files are private to the user",
    () => {
      const s = { dir: path.join(scratch, "config", "meyar") };
      writeConfirmationForTests(SITE, NOW, s, VERSION);
      expect(statSync(s.dir).mode & 0o777).toBe(0o700);
      expect(statSync(keyFile(s)).mode & 0o777).toBe(0o600);
      expect(statSync(recordsFile(s)).mode & 0o777).toBe(0o600);
    },
  );

  it("the state directory follows the platform", () => {
    expect(defaultStateDir({}, "linux", "/home/u")).toBe("/home/u/.config/meyar");
    expect(defaultStateDir({ XDG_CONFIG_HOME: "/xdg" }, "linux", "/home/u")).toBe("/xdg/meyar");
    expect(defaultStateDir({ XDG_CONFIG_HOME: "" }, "linux", "/home/u")).toBe(
      "/home/u/.config/meyar",
    );
    expect(defaultStateDir({}, "darwin", "/Users/u")).toBe("/Users/u/.config/meyar");
    expect(
      defaultStateDir({ APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, "win32", "C:\\Users\\u"),
    ).toBe("C:\\Users\\u\\AppData\\Roaming\\meyar");
  });

  it("a person who types the site's domain, in any case with spaces around it, confirms", async () => {
    const s = state();
    const { io, lines } = fakeIo({});
    const result = await confirmInTerminal("www.shop.example.test", io, {
      now: NOW,
      state: s,
      version: VERSION,
      lang: "en",
      prompt: async () => "  EXAMPLE.TEST ",
    });
    expect(result).toEqual({ ok: true, site: SITE, validUntil: UNTIL });
    expect(checkConfirmation("blog.shop.example.test", NOW, s).valid).toBe(true);
    const record = JSON.parse(readFileSync(recordsFile(s), "utf8")) as {
      records: Array<{ tool_version: string }>;
    };
    expect(record.records[0]?.tool_version).toBe(VERSION);
    const said = lines.join("");
    expect(said).toContain("responsible");
    expect(said).toContain(SITE);
    expect(said).toContain("30 days");
    expect(said).toContain(UNTIL);
  });

  it("the statement comes in the asked language", async () => {
    const s = state();
    const { io, lines } = fakeIo({});
    const result = await confirmInTerminal(SITE, io, {
      now: NOW,
      state: s,
      version: VERSION,
      lang: "ar",
      prompt: async () => SITE,
    });
    expect(result.ok).toBe(true);
    const said = lines.join("");
    expect(said).toContain(`الموقع: ${SITE}`);
    expect(said).toContain("يسري حتى");
  });

  it("a wrong line and an empty line write nothing", async () => {
    for (const answer of ["other.example.test", "", "   "]) {
      const s = state();
      const { io } = fakeIo({});
      const result = await confirmInTerminal(SITE, io, {
        now: NOW,
        state: s,
        version: VERSION,
        lang: "en",
        prompt: async () => answer,
      });
      expect(result, answer).toEqual({ ok: false, reason: "mismatch" });
      expect(existsSync(recordsFile(s)), answer).toBe(false);
      expect(existsSync(keyFile(s)), answer).toBe(false);
    }
  });

  it("a non-TTY stdin is refused before anything is printed, asked or written", async () => {
    const s = state();
    const { io, lines } = fakeIo({ stdin: false });
    let asked = false;
    const result = await confirmInTerminal(SITE, io, {
      now: NOW,
      state: s,
      version: VERSION,
      lang: "en",
      prompt: async () => {
        asked = true;
        return SITE;
      },
    });
    expect(result).toEqual({ ok: false, reason: "not_a_terminal" });
    expect(lines).toEqual([]);
    expect(asked).toBe(false);
    expect(existsSync(recordsFile(s))).toBe(false);
    expect(existsSync(keyFile(s))).toBe(false);
  });

  it("a non-TTY stdout is refused before anything is printed, asked or written", async () => {
    const s = state();
    const { io, lines } = fakeIo({ stdout: false });
    const result = await confirmInTerminal(SITE, io, {
      now: NOW,
      state: s,
      version: VERSION,
      lang: "en",
      prompt: async () => SITE,
    });
    expect(result).toEqual({ ok: false, reason: "not_a_terminal" });
    expect(lines).toEqual([]);
    expect(existsSync(recordsFile(s))).toBe(false);
    expect(existsSync(keyFile(s))).toBe(false);
  });

  it("an address with no site is refused", async () => {
    const { io, lines } = fakeIo({});
    const result = await confirmInTerminal("192.168.1.1", io, {
      now: NOW,
      state: state(),
      version: VERSION,
      lang: "en",
      prompt: async () => SITE,
    });
    expect(result).toEqual({ ok: false, reason: "no_site" });
    expect(lines).toEqual([]);
  });

  it("no file under src other than research/confirmation.ts names the state files or the test writer", () => {
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const forbidden = ["writeConfirmationForTests", "research-confirmations.json", "research.key"];
    for (const found of readdirSync(src, { recursive: true })) {
      const entry = String(found);
      const relative = entry.split("\\").join("/");
      if (relative === "research/confirmation.ts") continue;
      const full = path.join(src, entry);
      if (!statSync(full).isFile()) continue;
      const text = readFileSync(full, "utf8");
      for (const word of forbidden) {
        expect(text.includes(word), `${relative} names ${word}`).toBe(false);
      }
    }
  });
});
