import * as fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LiveOrders } from "../src/config/orders.js";
import {
  allowInTerminal,
  askBeforeRun,
  checkPermission,
  liveHash,
  PERMISSION_DAYS,
  PERMISSION_FILE,
  PERMISSION_KEY_FILE,
  permissionText,
  type TerminalIo,
} from "../src/orders/permission.js";
import { RunError } from "../src/scan/errors.js";

/*
 * Everything runs in a temporary folder that stands for the user's configuration folder. No test door exists in src/:
 * a test passes a prompt and a terminal that says it is one, the same way a person would answer.
 */

const NOW = new Date("2026-12-12T09:30:00Z");
const DAY = "2026-12-12";
const UNTIL = "2027-01-11";
const HOST = "shop.example.test";
const OTHER_HOST = "other.example.test";
const ENV_USER = "MEYAR_UAT_USER";
const ENV_PASSWORD = "MEYAR_UAT_PASSWORD";

const LIVE: LiveOrders = {
  address: `https://${HOST}`,
  handover: ["cod"],
  automatic: ["store_credit"],
  account: { user: ENV_USER, password: ENV_PASSWORD },
  products: ["/product/meyar-test"],
  limits: { per_order: 5, per_day: 20, orders_per_day: 2 },
};

function terminal(stdinTty = true, stdoutTty = true): { io: TerminalIo; written: string[] } {
  const written: string[] = [];
  const io: TerminalIo = {
    stdin: { isTTY: stdinTty },
    stdout: {
      isTTY: stdoutTty,
      write: (text: string) => {
        written.push(text);
        return true;
      },
    },
  };
  return { io, written };
}

describe("the permission for automatic orders on a live store", () => {
  let dir: string;
  let asked: string[];

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "meyar-permission-"));
    asked = [];
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function deps(answer: string, now: Date = NOW) {
    return {
      now,
      dir,
      version: "0.3.3",
      lang: "en" as const,
      prompt: async (question: string) => {
        asked.push(question);
        return answer;
      },
    };
  }

  function recordsText(): string {
    return fs.readFileSync(path.join(dir, PERMISSION_FILE), "utf8");
  }

  async function allow(live: LiveOrders = LIVE, answer = HOST, now: Date = NOW) {
    return allowInTerminal(live, terminal().io, deps(answer, now));
  }

  it("keeps its files under its own names, and states the 30 days", () => {
    expect(PERMISSION_FILE).toBe("orders-permission.json");
    expect(PERMISSION_KEY_FILE).toBe("orders-permission.key");
    expect(PERMISSION_KEY_FILE).not.toBe("orders.key");
    expect(PERMISSION_DAYS).toBe(30);
  });

  it("is given in a terminal, and then checks as valid on the day it was given", async () => {
    const result = await allow();
    expect(result).toEqual({ ok: true, host: HOST, validUntil: UNTIL });
    expect(checkPermission(LIVE, NOW, dir)).toEqual({
      valid: true,
      host: HOST,
      date: DAY,
      validUntil: UNTIL,
    });
  });

  it("refuses a pipe on either side before anything is printed, asked or written", async () => {
    for (const [stdinTty, stdoutTty] of [
      [false, false],
      [true, false],
      [false, true],
    ] as const) {
      const { io, written } = terminal(stdinTty, stdoutTty);
      const result = await allowInTerminal(LIVE, io, deps(HOST));
      expect(result).toEqual({ ok: false, reason: "not_a_terminal" });
      expect(written).toEqual([]);
    }
    expect(asked).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("refuses when no automatic method is named, and writes nothing", async () => {
    const handoverOnly: LiveOrders = { ...LIVE, automatic: [] };
    expect(await allow(handoverOnly)).toEqual({ ok: false, reason: "nothing_automatic" });
    expect(asked).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("treats yes, y and an empty line as a mismatch that writes nothing", async () => {
    for (const answer of ["yes", "y", ""]) {
      expect(await allow(LIVE, answer)).toEqual({ ok: false, reason: "mismatch" });
    }
    expect(fs.existsSync(path.join(dir, PERMISSION_FILE))).toBe(false);
  });

  it("accepts the host typed with spaces and capitals", async () => {
    const result = await allow(LIVE, "  Shop.Example.TEST \n");
    expect(result.ok).toBe(true);
  });

  it("shows the limits and the names of the variables, never their values", async () => {
    const before = { user: process.env[ENV_USER], password: process.env[ENV_PASSWORD] };
    process.env[ENV_USER] = "planted-user-value-7731";
    process.env[ENV_PASSWORD] = "planted-password-value-9142";
    try {
      const { io, written } = terminal();
      await allowInTerminal(LIVE, io, deps(HOST));
      const printed = written.join("\n");
      expect(printed).toContain(ENV_USER);
      expect(printed).toContain(ENV_PASSWORD);
      expect(printed).toContain("/product/meyar-test");
      expect(printed).toContain("5");
      expect(printed).not.toContain("planted-");
      for (const file of fs.readdirSync(dir)) {
        expect(fs.readFileSync(path.join(dir, file), "utf8")).not.toContain("planted-");
      }
    } finally {
      restoreEnv(ENV_USER, before.user);
      restoreEnv(ENV_PASSWORD, before.password);
    }
  });

  it("names the refusal none before any permission is given", () => {
    expect(checkPermission(LIVE, NOW, dir)).toEqual({ valid: false, reason: "none" });
  });

  it("refuses with no_key when the key file is gone", async () => {
    await allow();
    fs.rmSync(path.join(dir, PERMISSION_KEY_FILE));
    expect(checkPermission(LIVE, NOW, dir)).toEqual({ valid: false, reason: "no_key" });
  });

  it("refuses with bad_mac when a record is edited by hand: its date, its hash, or its host", async () => {
    await allow();
    const editions: Array<(record: Record<string, string>) => void> = [
      (record) => {
        record.date = "2026-12-11";
      },
      (record) => {
        record.hash = "0".repeat(64);
      },
    ];
    for (const edit of editions) {
      const original = recordsText();
      const parsed = JSON.parse(original) as { records: Record<string, string>[] };
      const [record] = parsed.records;
      if (record === undefined) throw new Error("the test record is missing");
      edit(record);
      fs.writeFileSync(path.join(dir, PERMISSION_FILE), JSON.stringify(parsed));
      expect(checkPermission(LIVE, NOW, dir)).toEqual({ valid: false, reason: "bad_mac" });
      fs.writeFileSync(path.join(dir, PERMISSION_FILE), original);
    }
  });

  it("refuses a record whose host was changed by hand, since it no longer names this store", async () => {
    await allow();
    const parsed = JSON.parse(recordsText()) as { records: Record<string, string>[] };
    const [record] = parsed.records;
    if (record === undefined) throw new Error("the test record is missing");
    record.host = OTHER_HOST;
    fs.writeFileSync(path.join(dir, PERMISSION_FILE), JSON.stringify(parsed));
    expect(checkPermission(LIVE, NOW, dir)).toEqual({ valid: false, reason: "none" });
  });

  it("refuses on another machine, where the same record meets another key", async () => {
    await allow();
    const elsewhere = mkdtempSync(path.join(tmpdir(), "meyar-permission-other-"));
    try {
      fs.writeFileSync(path.join(elsewhere, PERMISSION_FILE), recordsText());
      fs.writeFileSync(path.join(elsewhere, PERMISSION_KEY_FILE), "ab".repeat(32));
      expect(checkPermission(LIVE, NOW, elsewhere)).toEqual({ valid: false, reason: "bad_mac" });
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("is void when a limit changes by the smallest step", async () => {
    await allow();
    const changed: LiveOrders[] = [
      { ...LIVE, limits: { per_order: 5.01, per_day: 20, orders_per_day: 2 } },
      { ...LIVE, limits: { per_order: 5, per_day: 20.01, orders_per_day: 2 } },
      { ...LIVE, limits: { per_order: 5, per_day: 20, orders_per_day: 3 } },
      { ...LIVE, products: ["/product/other"] },
      { ...LIVE, account: { user: "MEYAR_OTHER_USER", password: ENV_PASSWORD } },
      { ...LIVE, handover: ["mada"] },
    ];
    for (const live of changed) {
      expect(checkPermission(live, NOW, dir)).toEqual({ valid: false, reason: "limits_changed" });
    }
  });

  it("gives a different hash for each field, and not for the order of the keys", () => {
    const base = liveHash(LIVE);
    const reordered: LiveOrders = {
      limits: LIVE.limits,
      products: LIVE.products,
      account: LIVE.account,
      automatic: LIVE.automatic,
      handover: LIVE.handover,
      address: LIVE.address,
    };
    expect(liveHash(reordered)).toBe(base);
    const variants: LiveOrders[] = [
      { ...LIVE, address: "https://other.example.test" },
      { ...LIVE, handover: ["cod", "mada"] },
      { ...LIVE, automatic: [] },
      { ...LIVE, automatic: ["gift_card", "store_credit"] },
      { ...LIVE, account: undefined },
      { ...LIVE, products: undefined },
      { ...LIVE, products: [] },
      { ...LIVE, limits: undefined },
    ];
    const hashes = new Set(variants.map((live) => liveHash(live)));
    expect(hashes.has(base)).toBe(false);
    expect(hashes.size).toBe(variants.length);
  });

  it("is valid on the thirtieth day and lapsed on the thirty-first", async () => {
    await allow();
    expect(checkPermission(LIVE, new Date("2027-01-11T23:59:00Z"), dir).valid).toBe(true);
    expect(checkPermission(LIVE, new Date("2027-01-12T00:00:00Z"), dir)).toEqual({
      valid: false,
      reason: "lapsed",
    });
  });

  it("is lapsed when its date is later than today", async () => {
    await allow();
    expect(checkPermission(LIVE, new Date("2026-12-11T23:00:00Z"), dir)).toEqual({
      valid: false,
      reason: "lapsed",
    });
  });

  it("is none when the clock gives no time", async () => {
    await allow();
    expect(checkPermission(LIVE, new Date("not a date"), dir)).toEqual({
      valid: false,
      reason: "none",
    });
  });

  it("keeps two hosts apart, and leaves the other host's record as it is", async () => {
    await allow();
    const before = recordFor(HOST);
    const otherLive: LiveOrders = { ...LIVE, address: `https://${OTHER_HOST}` };
    expect((await allow(otherLive, OTHER_HOST)).ok).toBe(true);
    expect(recordFor(HOST)).toEqual(before);
    expect(checkPermission(LIVE, NOW, dir).valid).toBe(true);
    expect(checkPermission(otherLive, NOW, dir).valid).toBe(true);
  });

  function recordFor(host: string): unknown {
    const parsed = JSON.parse(recordsText()) as { records: { host: string }[] };
    return parsed.records.find((entry) => entry.host === host);
  }

  it("refuses a malformed file, and leaves it byte for byte", async () => {
    const malformed = [
      "{ not json",
      JSON.stringify({ version: 2, records: [] }),
      JSON.stringify({ version: 1, records: [], extra: true }),
      JSON.stringify({
        version: 1,
        records: [{ host: HOST, date: DAY, tool_version: "0.3.3", hash: "a".repeat(64) }],
      }),
    ];
    for (const text of malformed) {
      fs.writeFileSync(path.join(dir, PERMISSION_FILE), text);
      expect(checkPermission(LIVE, NOW, dir)).toEqual({ valid: false, reason: "unreadable" });
      const { io, written } = terminal();
      const attempt = allowInTerminal(LIVE, io, deps(HOST));
      await expect(attempt).rejects.toBeInstanceOf(RunError);
      await expect(attempt).rejects.toThrow(PERMISSION_FILE);
      expect(written).toEqual([]);
      expect(asked).toEqual([]);
      expect(fs.readFileSync(path.join(dir, PERMISSION_FILE), "utf8")).toBe(text);
    }
  });

  it("gives the same modes as the research files on Linux", async () => {
    if (process.platform === "win32") return;
    await allow();
    for (const file of [PERMISSION_FILE, PERMISSION_KEY_FILE]) {
      expect(fs.statSync(path.join(dir, file)).mode & 0o777).toBe(0o600);
    }
  });

  it("gives every message of the refusals in both languages, with no em dash", () => {
    const reasons = [
      "unreadable",
      "none",
      "no_key",
      "bad_mac",
      "limits_changed",
      "lapsed",
    ] as const;
    for (const reason of reasons) {
      const text = permissionText(reason);
      expect(text.ar.length).toBeGreaterThan(0);
      expect(text.en.length).toBeGreaterThan(0);
      expect(`${text.ar}${text.en}`).not.toContain("—");
    }
  });
});

describe("the question asked before each run", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "meyar-run-question-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const question = { host: HOST, orders: 3, most: 15 };

  function answerWith(text: string) {
    const asked: string[] = [];
    return {
      asked,
      deps: {
        lang: "en" as const,
        prompt: async (prompt: string) => {
          asked.push(prompt);
          return text;
        },
      },
    };
  }

  it("refuses without a terminal, and asks nothing", async () => {
    const asked: string[] = [];
    const { io, written } = terminal(false, false);
    const answer = await askBeforeRun(question, io, {
      lang: "en",
      prompt: async (prompt: string) => {
        asked.push(prompt);
        return "3";
      },
    });
    expect(answer).toBe(false);
    expect(asked).toEqual([]);
    expect(written).toEqual([]);
  });

  it("is a yes only for exactly the number of orders, in ASCII or Arabic-Indic digits", async () => {
    const yes = ["3", "٣", " 3 "];
    const no = ["4", "03", "", "yes", "2", "٣٣"];
    for (const text of yes) {
      const { io } = terminal();
      expect(await askBeforeRun(question, io, answerWith(text).deps)).toBe(true);
    }
    for (const text of no) {
      const { io } = terminal();
      expect(await askBeforeRun(question, io, answerWith(text).deps)).toBe(false);
    }
  });

  it("is asked on every run and writes nothing", async () => {
    const first = answerWith("3");
    const second = answerWith("3");
    expect(await askBeforeRun(question, terminal().io, first.deps)).toBe(true);
    expect(await askBeforeRun(question, terminal().io, second.deps)).toBe(true);
    expect(first.asked).toHaveLength(1);
    expect(second.asked).toHaveLength(1);
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
