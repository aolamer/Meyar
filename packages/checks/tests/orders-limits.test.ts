import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  listIsSound,
  markPlaced,
  type OrderFacts,
  openOrders,
  readOrders,
  roomToday,
  settleById,
  settleByNumber,
  writeWithinLimits,
  writeWritten,
} from "../src/orders/list.js";
import { ORDERS_LOCK_FILE, withOrdersLock } from "../src/orders/lock.js";

/* Everything runs in a temporary folder; the user's configuration folder is never touched. */

const run = promisify(execFile);
const WORKER = path.join(import.meta.dirname, "orders-limits-worker.ts");
const TODAY = "2026-12-13";
const YESTERDAY = "2026-12-12";
const TOMORROW = "2026-12-14";

const BASE: OrderFacts = {
  id: "ord-1",
  host: "shop.example.test",
  day: TODAY,
  journey: "buy-coffee",
  method: "store_credit",
  total: 4500,
  currency: "SAR",
};

function facts(overrides: Partial<OrderFacts>): OrderFacts {
  return { ...BASE, ...overrides };
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "orders-limits-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function ordersFile(folder: string = dir): string {
  return path.join(folder, "orders.json");
}

function lockFile(folder: string = dir): string {
  return path.join(folder, ORDERS_LOCK_FILE);
}

/** One child process writes one order under the day's limits, and prints its answer. */
async function limitedChild(
  folder: string,
  id: string,
  ordersPerDay: number,
): Promise<{ ok: boolean }> {
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", WORKER, "limited", folder, id, TODAY, "100", String(ordersPerDay)],
    { cwd: path.resolve(import.meta.dirname, "..") },
  );
  return JSON.parse(stdout) as { ok: boolean };
}

async function plainChild(folder: string, id: string): Promise<{ ok: boolean }> {
  const { stdout } = await run(process.execPath, ["--import", "tsx", WORKER, "plain", folder, id], {
    cwd: path.resolve(import.meta.dirname, ".."),
  });
  return JSON.parse(stdout) as { ok: boolean };
}

describe("the per-order limit", () => {
  it("allows a total equal to the limit and refuses one halala above", () => {
    const limits = { per_order: 50, per_day: 1000, orders_per_day: 9 };
    expect(writeWithinLimits(dir, facts({ id: "a", total: 5000 }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "b", total: 5001 }), limits)).toMatchObject({
      ok: false,
      reason: "limit",
      stop: "above_order",
    });
  });

  it("takes 5.1 riyals exactly, though 5.1 times 100 is not exact", () => {
    const limits = { per_order: 5.1, per_day: 100, orders_per_day: 9 };
    expect(writeWithinLimits(dir, facts({ id: "a", total: 510 }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "b", total: 511 }), limits)).toMatchObject({
      stop: "above_order",
    });
  });
});

describe("the day's sum and count", () => {
  it("allows a day's sum equal to the limit and refuses one halala above", () => {
    const limits = { per_order: 100, per_day: 100, orders_per_day: 9 };
    expect(writeWithinLimits(dir, facts({ id: "a", total: 6000 }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "b", total: 4000 }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "c", total: 1 }), limits)).toMatchObject({
      stop: "above_day",
    });
  });

  it("takes 19.99 riyals exactly as the day's limit", () => {
    const limits = { per_order: 19.99, per_day: 19.99, orders_per_day: 9 };
    expect(writeWithinLimits(dir, facts({ id: "a", total: 1999 }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "b", total: 1 }), limits)).toMatchObject({
      stop: "above_day",
    });
  });

  it("counts orders up to orders_per_day, and writes nothing for the one above", () => {
    const limits = { per_order: 100, per_day: 10000, orders_per_day: 2 };
    expect(writeWithinLimits(dir, facts({ id: "a" }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "b" }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "c" }), limits)).toMatchObject({
      stop: "too_many",
    });
    expect(readOrders(dir).orders.map((order) => order.id)).toEqual(["a", "b"]);
  });

  it("does not count orders of another host", () => {
    const limits = { per_order: 100, per_day: 10000, orders_per_day: 1 };
    expect(writeWithinLimits(dir, facts({ id: "a" }), limits)).toEqual({ ok: true });
    expect(writeWithinLimits(dir, facts({ id: "b", host: "uat.example.test" }), limits)).toEqual({
      ok: true,
    });
    expect(writeWithinLimits(dir, facts({ id: "c" }), limits)).toMatchObject({ stop: "too_many" });
  });

  it("counts unknown, written and settled orders alike", () => {
    const limits = { per_order: 100, per_day: 10000, orders_per_day: 2 };
    writeWritten(dir, facts({ id: "a" }));
    writeWritten(dir, facts({ id: "b" }));
    settleById(dir, "b");
    expect(writeWithinLimits(dir, facts({ id: "c" }), limits)).toMatchObject({
      stop: "too_many",
    });
  });
});

describe("the clock", () => {
  it("refuses while an earlier order of the host is open, and names the commands to settle it", () => {
    writeWritten(dir, facts({ id: "y", day: YESTERDAY }));
    markPlaced(dir, "y", "100123");
    const answer = writeWithinLimits(dir, facts({ id: "a" }), {
      per_order: 100,
      per_day: 10000,
      orders_per_day: 9,
    });
    expect(answer).toMatchObject({ ok: false, reason: "limit", stop: "open_order" });
    expect(answer).toMatchObject({ message: expect.stringContaining("meyar orders list") });
    expect(answer).toMatchObject({ message: expect.stringContaining("meyar orders settle") });
  });

  it("allows an order once the earlier one is settled", () => {
    writeWritten(dir, facts({ id: "y", day: YESTERDAY }));
    markPlaced(dir, "y", "100123");
    settleByNumber(dir, "100123");
    expect(
      writeWithinLimits(dir, facts({ id: "a" }), {
        per_order: 100,
        per_day: 1000,
        orders_per_day: 9,
      }),
    ).toEqual({ ok: true });
  });

  it("does not hold back for an open order of another host", () => {
    writeWritten(dir, facts({ id: "y", day: YESTERDAY, host: "uat.example.test" }));
    expect(
      writeWithinLimits(dir, facts({ id: "a" }), {
        per_order: 100,
        per_day: 1000,
        orders_per_day: 9,
      }),
    ).toEqual({ ok: true });
  });

  it("refuses when the list holds a record from tomorrow: the clock was turned back", () => {
    writeWritten(dir, facts({ id: "t", day: TOMORROW }));
    expect(
      writeWithinLimits(dir, facts({ id: "a" }), {
        per_order: 100,
        per_day: 1000,
        orders_per_day: 9,
      }),
    ).toMatchObject({ stop: "day_ahead" });
  });
});

describe("the other limits", () => {
  it("refuses a currency other than SAR", () => {
    expect(
      writeWithinLimits(dir, facts({ currency: "USD" }), {
        per_order: 100,
        per_day: 1000,
        orders_per_day: 9,
      }),
    ).toMatchObject({ ok: false, reason: "limit", stop: "wrong_currency" });
  });

  it("refuses a refused order without changing one byte of the file", () => {
    writeWritten(dir, facts({ id: "a" }));
    const before = readFileSync(ordersFile());
    writeWithinLimits(dir, facts({ id: "b", total: 999999 }), {
      per_order: 100,
      per_day: 1000,
      orders_per_day: 9,
    });
    expect(readFileSync(ordersFile())).toEqual(before);
  });

  it("refuses a damaged list before any limit is looked at", () => {
    writeWritten(dir, facts({ id: "a" }));
    const parsed = JSON.parse(readFileSync(ordersFile(), "utf8")) as {
      orders: Array<Record<string, unknown>>;
    };
    parsed.orders[0] = { ...parsed.orders[0], total: 1 };
    writeFileSync(ordersFile(), JSON.stringify(parsed));
    expect(
      writeWithinLimits(dir, facts({ id: "b", currency: "USD" }), {
        per_order: 100,
        per_day: 1000,
        orders_per_day: 9,
      }),
    ).toMatchObject({ ok: false, reason: "damaged" });
  });
});

describe("the day's room at the start of a run", () => {
  it("reports the day's count and sum for the host, and writes nothing", () => {
    writeWritten(dir, facts({ id: "a", total: 1000 }));
    writeWritten(dir, facts({ id: "b", total: 2500 }));
    writeWritten(dir, facts({ id: "c", total: 1000, host: "uat.example.test" }));
    const before = readFileSync(ordersFile());
    expect(
      roomToday(dir, "shop.example.test", TODAY, {
        per_order: 100,
        per_day: 100,
        orders_per_day: 9,
      }),
    ).toEqual({
      ok: true,
      orders: 2,
      minor: 3500,
    });
    expect(readFileSync(ordersFile())).toEqual(before);
  });

  it("refuses when the day's count is already at orders_per_day", () => {
    writeWritten(dir, facts({ id: "a" }));
    expect(
      roomToday(dir, "shop.example.test", TODAY, {
        per_order: 100,
        per_day: 100,
        orders_per_day: 1,
      }),
    ).toMatchObject({
      ok: false,
      reason: "limit",
      stop: "too_many",
    });
  });

  it("refuses when an earlier order of the host is open", () => {
    writeWritten(dir, facts({ id: "y", day: YESTERDAY }));
    expect(
      roomToday(dir, "shop.example.test", TODAY, {
        per_order: 100,
        per_day: 100,
        orders_per_day: 9,
      }),
    ).toMatchObject({
      ok: false,
      stop: "open_order",
    });
  });
});

describe("open orders", () => {
  it("lists the unsettled ones, oldest first, and leaves out settled and other hosts", () => {
    writeWritten(dir, facts({ id: "new", day: TODAY }));
    writeWritten(dir, facts({ id: "old", day: YESTERDAY }));
    writeWritten(dir, facts({ id: "done", day: YESTERDAY }));
    settleById(dir, "done");
    writeWritten(dir, facts({ id: "other", day: YESTERDAY, host: "uat.example.test" }));
    const list = readOrders(dir);
    expect(openOrders(list).map((order) => order.id)).toEqual(["old", "other", "new"]);
    expect(openOrders(list, "shop.example.test").map((order) => order.id)).toEqual(["old", "new"]);
  });
});

describe("the two processes and a crash", () => {
  it("lets exactly one of two processes write the last order the day allows, every time", async () => {
    for (let round = 0; round < 3; round++) {
      const folder = path.join(dir, `round-${round}`);
      mkdirSync(folder);
      const answers = await Promise.all([
        limitedChild(folder, "left", 1),
        limitedChild(folder, "right", 1),
      ]);
      expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
      expect(readOrders(folder).orders).toHaveLength(1);
    }
  }, 30_000);

  it("loses no order when several processes each add one sandbox order", async () => {
    const ids = ["s1", "s2", "s3", "s4", "s5", "s6"];
    const answers = await Promise.all(ids.map((id) => plainChild(dir, id)));
    expect(answers.every((answer) => answer.ok)).toBe(true);
    const list = readOrders(dir);
    expect(listIsSound(list)).toBe(true);
    expect(list.orders.map((order) => order.id).sort()).toEqual(ids);
  }, 30_000);

  it("counts an order whose process ended right after writing it", async () => {
    expect(await limitedChild(dir, "crashed", 1)).toEqual({ ok: true });
    expect(
      writeWithinLimits(dir, facts({ id: "after" }), {
        per_order: 1000,
        per_day: 100000,
        orders_per_day: 1,
      }),
    ).toMatchObject({ stop: "too_many" });
  }, 30_000);
});

describe("the lock", () => {
  it("runs the work, returns its value and removes the lock", () => {
    expect(withOrdersLock(dir, () => 7)).toEqual({ ok: true, value: 7 });
    expect(existsSync(lockFile())).toBe(false);
  });

  it("removes the lock when the work throws, and the error reaches the caller", () => {
    expect(() =>
      withOrdersLock(dir, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(existsSync(lockFile())).toBe(false);
    expect(withOrdersLock(dir, () => 1)).toEqual({ ok: true, value: 1 });
  });

  it("waits, then gives up on a lock that is held, however old it is, and never takes it over", () => {
    writeFileSync(lockFile(), "1");
    utimesSync(lockFile(), new Date("2000-01-01"), new Date("2000-01-01"));
    expect(withOrdersLock(dir, () => 1, 50)).toEqual({ ok: false });
    expect(existsSync(lockFile())).toBe(true);
  });

  it("refuses a list change after the wait when a lock was left behind, names the file, and changes nothing", () => {
    writeWritten(dir, facts({ id: "a" }));
    const before = readFileSync(ordersFile());
    writeFileSync(lockFile(), "1");
    const answer = writeWithinLimits(dir, facts({ id: "b" }), {
      per_order: 100,
      per_day: 1000,
      orders_per_day: 9,
    });
    expect(answer).toMatchObject({ ok: false, reason: "locked" });
    expect(answer).toMatchObject({ message: expect.stringContaining(ORDERS_LOCK_FILE) });
    expect(readFileSync(ordersFile())).toEqual(before);
    expect(readOrders(dir).orders).toHaveLength(1);
  }, 15_000);
});
