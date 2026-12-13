import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  listIsSound,
  markPlaced,
  markUnknown,
  type OrderFacts,
  readOrders,
  settleById,
  settleByNumber,
  writeWritten,
} from "../src/orders/list.js";

/* Everything runs in a temporary folder; the user's configuration folder is never touched. */

const FACTS: OrderFacts = {
  id: "ord-1",
  host: "shop.example.test",
  day: "2026-12-13",
  journey: "buy-coffee",
  method: "store_credit",
  total: 4500,
  currency: "SAR",
};

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "orders-list-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function ordersFile(): string {
  return path.join(dir, "orders.json");
}

function rawRecords(): Array<Record<string, unknown>> {
  const parsed = JSON.parse(readFileSync(ordersFile(), "utf8")) as {
    orders: Array<Record<string, unknown>>;
  };
  return parsed.orders;
}

describe("reading the list", () => {
  it("is sound and empty when no order has been written", () => {
    const list = readOrders(dir);
    expect(listIsSound(list)).toBe(true);
    expect(list.orders).toEqual([]);
  });

  it("says the list is damaged, not empty, when the file was removed and its key is still there", () => {
    writeWritten(dir, FACTS);
    rmSync(ordersFile());
    expect(readOrders(dir)).toEqual({ readable: false, orders: [] });
    expect(writeWritten(dir, { ...FACTS, id: "ord-2" })).toMatchObject({
      ok: false,
      reason: "damaged",
    });
  });

  it("shows a record written down and not yet pressed as unknown, never as placed", () => {
    expect(writeWritten(dir, FACTS)).toEqual({ ok: true });
    const list = readOrders(dir);
    expect(listIsSound(list)).toBe(true);
    expect(list.orders).toEqual([
      { damaged: false, ...FACTS, order_number: null, state: "unknown" },
    ]);
  });

  it("stores the written state, not the view, so a crash after the write is visible", () => {
    writeWritten(dir, FACTS);
    expect(rawRecords()[0]?.state).toBe("written");
  });

  it("stores nothing but the listed fields", () => {
    writeWritten(dir, FACTS);
    expect(Object.keys(rawRecords()[0] ?? {}).sort()).toEqual([
      "currency",
      "day",
      "host",
      "id",
      "journey",
      "mac",
      "method",
      "order_number",
      "state",
      "total",
    ]);
  });

  it("says the list is damaged, not empty, when the file is there and cannot be read", () => {
    mkdirSync(ordersFile());
    const list = readOrders(dir);
    expect(listIsSound(list)).toBe(false);
    expect(list.orders).toEqual([]);
  });

  it("says the list is damaged when the file is not JSON", () => {
    writeFileSync(ordersFile(), "{ not json");
    expect(listIsSound(readOrders(dir))).toBe(false);
  });
});

describe("the order's states", () => {
  it("moves from written to placed with its number, and a placed order keeps its number", () => {
    writeWritten(dir, FACTS);
    expect(markPlaced(dir, "ord-1", "100123")).toEqual({ ok: true });
    const [record] = readOrders(dir).orders;
    expect(record).toMatchObject({ damaged: false, state: "placed", order_number: "100123" });
    expect(markPlaced(dir, "ord-1", "100123")).toEqual({ ok: true });
  });

  it("refuses a second number for a placed order", () => {
    writeWritten(dir, FACTS);
    markPlaced(dir, "ord-1", "100123");
    expect(markPlaced(dir, "ord-1", "100999")).toMatchObject({ ok: false, reason: "backwards" });
  });

  it("moves from written to unknown, and from unknown to placed when the number arrives later", () => {
    writeWritten(dir, FACTS);
    expect(markUnknown(dir, "ord-1")).toEqual({ ok: true });
    expect(readOrders(dir).orders[0]).toMatchObject({ state: "unknown" });
    expect(markPlaced(dir, "ord-1", "100123")).toEqual({ ok: true });
  });

  it("never moves a placed order back to unknown", () => {
    writeWritten(dir, FACTS);
    markPlaced(dir, "ord-1", "100123");
    expect(markUnknown(dir, "ord-1")).toMatchObject({ ok: false, reason: "backwards" });
  });

  it("settles by the number, and a settled order stays settled", () => {
    writeWritten(dir, FACTS);
    markPlaced(dir, "ord-1", "100123");
    expect(settleByNumber(dir, "100123")).toEqual({ ok: true });
    expect(readOrders(dir).orders[0]).toMatchObject({ state: "settled" });
    expect(settleByNumber(dir, "100123")).toEqual({ ok: true });
    expect(markPlaced(dir, "ord-1", "100123")).toMatchObject({ ok: false, reason: "backwards" });
    expect(markUnknown(dir, "ord-1")).toMatchObject({ ok: false, reason: "backwards" });
  });

  it("settles by the id, for an order that was never pressed", () => {
    writeWritten(dir, FACTS);
    expect(settleById(dir, "ord-1")).toEqual({ ok: true });
    expect(readOrders(dir).orders[0]).toMatchObject({ state: "settled", order_number: null });
  });

  it("refuses a number that no order has, and an id that is not on the list", () => {
    writeWritten(dir, FACTS);
    expect(settleByNumber(dir, "555")).toMatchObject({ ok: false, reason: "unknown_number" });
    expect(settleById(dir, "nope")).toMatchObject({ ok: false, reason: "unknown_id" });
    expect(markPlaced(dir, "nope", "1")).toMatchObject({ ok: false, reason: "unknown_id" });
  });

  it("refuses a number already held by another order", () => {
    writeWritten(dir, FACTS);
    writeWritten(dir, { ...FACTS, id: "ord-2" });
    markPlaced(dir, "ord-1", "100123");
    expect(markPlaced(dir, "ord-2", "100123")).toMatchObject({ ok: false, reason: "number_taken" });
  });

  it("takes the same number on two stores, and settles it by the store or by the id", () => {
    writeWritten(dir, FACTS);
    writeWritten(dir, { ...FACTS, id: "ord-2", host: "uat.example.test" });
    expect(markPlaced(dir, "ord-1", "100123")).toEqual({ ok: true });
    expect(markPlaced(dir, "ord-2", "100123")).toEqual({ ok: true });
    expect(settleByNumber(dir, "100123")).toMatchObject({ ok: false, reason: "ambiguous_number" });
    expect(settleByNumber(dir, "100123", "uat.example.test")).toEqual({ ok: true });
    expect(readOrders(dir).orders).toMatchObject([{ state: "placed" }, { state: "settled" }]);
  });

  it("refuses a second record with the same id", () => {
    writeWritten(dir, FACTS);
    expect(writeWritten(dir, FACTS)).toMatchObject({ ok: false, reason: "duplicate_id" });
  });
});

describe("what a record may hold", () => {
  it("refuses a host with a port, a path, a capital letter or a space", () => {
    for (const host of ["Shop.example.test", "shop.example.test:8080", "a/b.test", "a b.test"]) {
      expect(writeWritten(dir, { ...FACTS, host }), host).toMatchObject({
        ok: false,
        reason: "bad_facts",
      });
    }
  });

  it("refuses a journey id that is not lower-case words with hyphens", () => {
    expect(writeWritten(dir, { ...FACTS, journey: "Buy Coffee" })).toMatchObject({
      ok: false,
      reason: "bad_facts",
    });
  });

  it("refuses a day that is not a real day, a negative total and a currency that is not three capitals", () => {
    expect(writeWritten(dir, { ...FACTS, day: "2026-1-3" })).toMatchObject({ reason: "bad_facts" });
    expect(writeWritten(dir, { ...FACTS, total: -1 })).toMatchObject({ reason: "bad_facts" });
    expect(writeWritten(dir, { ...FACTS, total: 1.5 })).toMatchObject({ reason: "bad_facts" });
    expect(writeWritten(dir, { ...FACTS, currency: "sar" })).toMatchObject({ reason: "bad_facts" });
  });

  it("refuses a method with a space or a capital, which could be free text", () => {
    expect(writeWritten(dir, { ...FACTS, method: "Store Credit" })).toMatchObject({
      reason: "bad_facts",
    });
  });

  it("writes nothing when a record is refused", () => {
    expect(writeWritten(dir, { ...FACTS, host: "Bad" })).toMatchObject({ ok: false });
    expect(() => readFileSync(ordersFile())).toThrow();
  });
});

describe("damage", () => {
  it("gives a record with a wrong signature as damaged, not dropped", () => {
    writeWritten(dir, FACTS);
    const parsed = JSON.parse(readFileSync(ordersFile(), "utf8")) as {
      orders: Array<Record<string, unknown>>;
    };
    parsed.orders[0] = { ...parsed.orders[0], total: 1 };
    writeFileSync(ordersFile(), JSON.stringify(parsed));
    const list = readOrders(dir);
    expect(listIsSound(list)).toBe(false);
    expect(list.orders).toEqual([{ damaged: true, id: "ord-1", reason: "bad_mac" }]);
  });

  it("refuses every change to a list that is damaged, so the caller stops", () => {
    writeWritten(dir, FACTS);
    const parsed = JSON.parse(readFileSync(ordersFile(), "utf8")) as {
      orders: Array<Record<string, unknown>>;
    };
    parsed.orders[0] = { ...parsed.orders[0], state: "placed", order_number: "1" };
    writeFileSync(ordersFile(), JSON.stringify(parsed));
    expect(writeWritten(dir, { ...FACTS, id: "ord-2" })).toMatchObject({
      ok: false,
      reason: "damaged",
    });
    expect(markPlaced(dir, "ord-1", "2")).toMatchObject({ ok: false, reason: "damaged" });
    expect(settleById(dir, "ord-1")).toMatchObject({ ok: false, reason: "damaged" });
  });

  it("gives a record that is not an object as damaged with no id", () => {
    writeFileSync(ordersFile(), JSON.stringify({ version: 1, orders: ["x"] }));
    expect(readOrders(dir).orders).toEqual([{ damaged: true, id: null, reason: "malformed" }]);
  });

  it("gives a list with another version as unreadable", () => {
    writeFileSync(ordersFile(), JSON.stringify({ version: 2, orders: [] }));
    expect(listIsSound(readOrders(dir))).toBe(false);
  });
});

describe("two records", () => {
  it("give different signed text when only their ids differ", () => {
    writeWritten(dir, FACTS);
    writeWritten(dir, { ...FACTS, id: "ord-2" });
    const [first, second] = rawRecords();
    expect(first?.mac).not.toBe(second?.mac);
  });

  it("write the list in a single file with no temporary file left beside it", () => {
    writeWritten(dir, FACTS);
    markPlaced(dir, "ord-1", "100123");
    expect(() => readFileSync(`${ordersFile()}.tmp`)).toThrow();
    expect(readOrders(dir).orders).toHaveLength(1);
  });
});

describe("the method and the journey id take what the rest of Meyar takes", () => {
  it("takes a method with a digit, such as pay_in_4, as the config takes it", () => {
    expect(writeWritten(dir, { ...FACTS, method: "pay_in_4" })).toEqual({ ok: true });
  });

  it("takes every journey id the scenario rule takes, including one longer than 64 characters", () => {
    expect(writeWritten(dir, { ...FACTS, journey: "buy_coffee-2" })).toEqual({ ok: true });
    expect(writeWritten(dir, { ...FACTS, id: "ord-2", journey: "a".repeat(80) })).toEqual({
      ok: true,
    });
  });

  it("refuses a journey id that starts with a digit", () => {
    expect(writeWritten(dir, { ...FACTS, journey: "2buy" })).toMatchObject({
      ok: false,
      reason: "bad_facts",
    });
  });
});
