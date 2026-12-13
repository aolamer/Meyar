// One order written from a child process, so the tests can race several processes at one list. A child that ends
// straight after the call is the crash case: nothing is pressed and nothing is marked.
// Usage: `plain <dir> <id>` writes with no limits; `limited <dir> <id> <day> <totalMinor> <ordersPerDay>` writes under the
// day's limits. Prints the answer as JSON.
import { type OrderFacts, writeWithinLimits, writeWritten } from "../src/orders/list.js";

const [mode, dir, id, day, total, ordersPerDay] = process.argv.slice(2);
if (mode === undefined || dir === undefined || id === undefined) {
  throw new Error("usage: plain <dir> <id> | limited <dir> <id> <day> <totalMinor> <ordersPerDay>");
}

const facts: OrderFacts = {
  id,
  host: "shop.example.test",
  day: day ?? "2026-12-13",
  journey: "buy-coffee",
  method: "store_credit",
  total: Number(total ?? 0),
  currency: "SAR",
};

const answer =
  mode === "plain"
    ? writeWritten(dir, facts)
    : writeWithinLimits(dir, facts, {
        per_order: 1000,
        per_day: 100000,
        orders_per_day: Number(ordersPerDay ?? 1),
      });

process.stdout.write(JSON.stringify(answer));
