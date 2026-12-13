import { describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { differingFields } from "../src/orders/run.js";
import { normalizeProfile, type Profile, type ProfileInput } from "../src/profile.js";
import { diffReports, parsePreviousReport } from "../src/report/diff.js";
import { esc, renderHtml } from "../src/report/html.js";
import { renderJunit } from "../src/report/junit.js";
import { CANNOT_HOLD_BACK, ORDER_TEXT } from "../src/report/text.js";
import type { JourneyStep, Scenario } from "../src/run/scenario.js";
import {
  countResults,
  type OrderFieldsDiff,
  REPORT_VERSION,
  type ReportOrder,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

// Spec 010 (FR-083, FR-085, contracts/report.md "Order tests"): the Orders section, its comparison with an earlier run, and
// the fields of the journeys that differ only in the payment method. Store text is escaped; no value of a field is written.

const HOSTILE = '<img src=x onerror="alert(1)">';
const NO_PHOTOS = new Map<string, Uint8Array>();

function profileOf(overrides: Partial<ProfileInput>): Profile {
  return normalizeProfile({
    countries: ["SA"],
    mode: "builder",
    stage: "live",
    customerType: "b2c",
    flags: [],
    ...overrides,
  });
}

function report(extra: Partial<RunReport> = {}): RunReport {
  const results: RuleResult[] = [];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-13T10:30:00.000Z",
    tool: { name: "meyar", version: "0.4.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: "http://127.0.0.1:3000",
    profile: profileOf({}),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

function order(extra: Partial<ReportOrder> = {}): ReportOrder {
  return {
    journey: "buy",
    where: "sandbox",
    by: "meyar",
    method: "cash_on_delivery",
    total: 12_500,
    orderNumber: "1001",
    state: "placed",
    why: null,
    message: null,
    ...extra,
  };
}

const htmlOf = (run: RunReport): string =>
  renderHtml(run, { evidence: NO_PHOTOS, diff: null, signals: null });

/** The Orders section of a page: from its heading to the end of the section. */
function ordersOf(html: string): string {
  const start = html.indexOf('<section class="orders">');
  if (start === -1) return "";
  return html.slice(start, html.indexOf("</section>", start) + "</section>".length);
}

describe("the Orders section: each state, in both languages", () => {
  const states: [ReportOrder, string][] = [
    [order({ state: "placed" }), ORDER_TEXT.state.placed.en],
    [
      order({ state: "declined", orderNumber: null, expected: "declined" }),
      ORDER_TEXT.state.declined.en,
    ],
    [
      order({ state: "unknown", orderNumber: null, message: "Look at the list." }),
      ORDER_TEXT.unknownNote.en,
    ],
    [
      order({ state: "not_placed", orderNumber: null, why: "walk_stopped", message: "Stopped." }),
      "walk_stopped",
    ],
  ];

  for (const [item, words] of states) {
    it(`states ${item.state} in both languages`, () => {
      const html = ordersOf(htmlOf(report({ orders: [item] })));
      expect(html).toContain(ORDER_TEXT.state[item.state].ar);
      expect(html).toContain(ORDER_TEXT.state[item.state].en);
      expect(html).toContain(esc(words));
      const text = formatReport(report({ orders: [item] }));
      expect(text).toContain(ORDER_TEXT.heading.en);
      expect(text).toContain(ORDER_TEXT.state[item.state].en);
    });
  }

  it("says the order may exist for an unknown state, and names the settle command", () => {
    const text = formatReport(report({ orders: [order({ state: "unknown", orderNumber: null })] }));
    expect(text).toContain("meyar orders settle");
    expect(text).toContain("store's admin");
  });

  it("names the reason and the message of a not placed order", () => {
    const text = formatReport(
      report({
        orders: [
          order({
            state: "not_placed",
            orderNumber: null,
            why: "walk_stopped",
            message: "Stopped.",
          }),
        ],
      }),
    );
    expect(text).toContain("Why: walk_stopped");
    expect(text).toContain("Stopped.");
  });

  it("gives what Meyar cannot hold back on a placed live order, and not on a sandbox one", () => {
    const live = ordersOf(htmlOf(report({ orders: [order({ where: "live" })] })));
    expect(live).toContain(CANNOT_HOLD_BACK.ar);
    expect(live).toContain(esc(CANNOT_HOLD_BACK.en));
    const sandbox = ordersOf(htmlOf(report({ orders: [order()] })));
    expect(sandbox).not.toContain(esc(CANNOT_HOLD_BACK.en));
  });

  it("marks a person's order as the person's word", () => {
    const html = ordersOf(htmlOf(report({ orders: [order({ by: "person" })] })));
    expect(html).toContain(esc(ORDER_TEXT.byPerson.en));
    expect(html).toContain(esc("placed by the person's word"));
    expect(formatReport(report({ orders: [order({ by: "person" })] }))).toContain(
      "placed by the person's word",
    );
  });

  it("writes the total in riyals, and says it could not be read when it is null", () => {
    const html = ordersOf(htmlOf(report({ orders: [order({ total: 12_500 })] })));
    expect(html).toContain("125.00 SAR");
    const unread = ordersOf(htmlOf(report({ orders: [order({ total: null })] })));
    expect(unread).toContain(esc(ORDER_TEXT.totalUnread.en));
  });
});

describe("escaping of the store's text", () => {
  it("escapes a hostile order number in the page and in no raw form", () => {
    const run = report({ orders: [order({ orderNumber: HOSTILE, journey: HOSTILE })] });
    const html = htmlOf(run);
    const section = ordersOf(html);
    expect(section).not.toContain(HOSTILE);
    expect(section).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain(`<img src=x onerror="alert(1)">`);
  });
});

describe("the fields of journeys that differ only in the payment method", () => {
  const fields: OrderFieldsDiff[] = [
    {
      event: "purchase",
      methods: ["card", "cash_on_delivery"],
      onlyFirst: ["coupon"],
      onlySecond: [],
    },
  ];

  it("says the names one method has and the other lacks, in both languages, with the information note", () => {
    const text = formatReport(
      report({
        orders: [
          order({ method: "card" }),
          order({ journey: "buy-cod", method: "cash_on_delivery" }),
        ],
        orderFields: fields,
      }),
    );
    expect(text).toContain("purchase with card has coupon, and with cash_on_delivery it has not");
    expect(text).toContain(ORDER_TEXT.fieldsNote.en);
    const html = ordersOf(
      htmlOf(report({ orders: [order({ method: "card" })], orderFields: fields })),
    );
    expect(html).toContain(ORDER_TEXT.fieldsNote.ar);
  });

  it("names a difference in both directions, one sentence for each side", () => {
    const text = formatReport(
      report({
        orders: [order()],
        orderFields: [
          {
            event: "purchase",
            methods: ["card", "cash_on_delivery"],
            onlyFirst: ["coupon"],
            onlySecond: ["fee"],
          },
        ],
      }),
    );
    expect(text).toContain("purchase with card has coupon, and with cash_on_delivery it has not");
    expect(text).toContain("purchase with cash_on_delivery has fee, and with card it has not");
  });
});

describe("the comparison with an earlier run", () => {
  const earlier = (extra: Record<string, unknown>) =>
    JSON.stringify({
      reportVersion: "1.0",
      generatedAt: "2026-12-01T10:00:00.000Z",
      platform: "web",
      score: 80,
      pack: { version: "0.1.0" },
      results: [],
      ...extra,
    });

  it("compares a run with orders with an earlier run of the same side, sandbox to sandbox", () => {
    const previous = parsePreviousReport(
      "r.json",
      earlier({ orders: [{ where: "sandbox", by: "meyar" }] }),
    );
    const diff = diffReports(previous, report({ orders: [order()] }));
    expect(diff.notCompared).toBeUndefined();
  });

  it("does not compare a run with orders and an earlier run with none, and says why", () => {
    const previous = parsePreviousReport("r.json", earlier({}));
    const diff = diffReports(previous, report({ orders: [order()] }));
    expect(diff.notCompared).toBe(true);
    expect(diff.notComparedWhy).toBe("orders");
    const html = renderHtml(report({ orders: [order()] }), {
      evidence: NO_PHOTOS,
      diff,
      signals: null,
    });
    expect(html).toContain(ORDER_TEXT.notCompared.side.ar);
    expect(html).toContain(ORDER_TEXT.notCompared.side.en);
    expect(formatReport(report({ orders: [order()] }), diff)).toContain(
      ORDER_TEXT.notCompared.side.en,
    );
  });

  it("does not compare a sandbox run with a live one", () => {
    const previous = parsePreviousReport(
      "r.json",
      earlier({ orders: [{ where: "sandbox", by: "meyar" }] }),
    );
    const diff = diffReports(previous, report({ orders: [order({ where: "live" })] }));
    expect(diff.notCompared).toBe(true);
    expect(diff.notComparedWhy).toBe("orders");
  });

  it("compares nothing when a person placed an order, on either side", () => {
    const previous = parsePreviousReport(
      "r.json",
      earlier({ orders: [{ where: "sandbox", by: "meyar" }] }),
    );
    const diff = diffReports(previous, report({ orders: [order({ by: "person" })] }));
    expect(diff.notCompared).toBe(true);
    expect(diff.notComparedWhy).toBe("person");
    expect(diff.entries).toEqual([]);
    expect(diff.scoreChange).toBeNull();
    expect(diff.notCompared === true && diff.notComparedWhy === "person").toBe(true);
    expect(ORDER_TEXT.notCompared.person.en).toContain("no score");
  });

  it("keeps the platform's own words for another platform", () => {
    const previous = parsePreviousReport("r.json", earlier({ platform: "android" }));
    const diff = diffReports(previous, report());
    expect(diff.notComparedWhy).toBe("platform");
  });
});

describe("a report with no orders is the same as before", () => {
  it("writes no Orders section in the page or the terminal", () => {
    const run = report();
    expect(htmlOf(run)).not.toContain("Orders");
    expect(htmlOf(run)).not.toContain('class="orders"');
    expect(formatReport(run)).not.toContain("Orders");
    expect(renderJunit(run)).not.toContain("meyar.orders");
  });
});

describe("the JUnit cases of an order test", () => {
  it("passes a placed order and an expected decline, and fails the others with their state", () => {
    const xml = renderJunit(
      report({
        orders: [
          order({ journey: "placed-one" }),
          order({
            journey: "declined-as-expected",
            state: "declined",
            orderNumber: null,
            expected: "declined",
          }),
          order({ journey: "declined-unexpected", state: "declined", orderNumber: null }),
          order({ journey: "unknown-one", state: "unknown", orderNumber: null }),
        ],
      }),
    );
    expect(xml).toContain('<testsuite name="meyar.orders" tests="4" failures="2"');
    expect(xml).toContain('name="placed-one sandbox cash_on_delivery"');
    const placedCase = xml.slice(
      xml.indexOf('name="placed-one'),
      xml.indexOf("</testcase>", xml.indexOf('name="placed-one')),
    );
    expect(placedCase).not.toContain("<failure");
    const unexpected = xml.slice(xml.indexOf('name="declined-unexpected'));
    expect(unexpected).toContain(`<failure message="${ORDER_TEXT.state.declined.en}"`);
    expect(xml).toContain('<testsuites name="meyar" tests="4" failures="2"');
  });

  it("escapes a hostile journey id in the JUnit name", () => {
    const xml = renderJunit(report({ orders: [order({ journey: HOSTILE })] }));
    expect(xml).not.toContain(HOSTILE);
    expect(xml).toContain("&lt;img");
  });
});

describe("which journeys are compared by payment method", () => {
  const step = (verb: string, target: string | null, extra: Partial<JourneyStep> = {}) =>
    ({ verb, target, page: null, variant: null, ...extra }) as JourneyStep;
  const journey = (id: string, steps: readonly JourneyStep[]): Scenario => ({
    id,
    title: id,
    from: null,
    steps,
    approval: null,
    platform: "web",
  });
  const buy = (id: string, method: string, product = "/product/a") =>
    journey(id, [step("open", product), step("checkout", null), step("place_order", method)]);
  const placed = (id: string, method: string, names: readonly string[]) =>
    order({ journey: id, method, fields: [{ event: "ga4 purchase", names }] });
  const steps = new Map(["a", "b"].map((id) => [id, { orderStep: 2 }]));

  it("names the fields that one method's event has and the other's lacks", () => {
    expect(
      differingFields(
        [buy("a", "card"), buy("b", "cash_on_delivery")],
        [
          placed("a", "card", ["coupon", "value"]),
          placed("b", "cash_on_delivery", ["fee", "value"]),
        ],
        steps,
      ),
    ).toEqual([
      {
        event: "ga4 purchase",
        methods: ["card", "cash_on_delivery"],
        onlyFirst: ["coupon"],
        onlySecond: ["fee"],
      },
    ]);
  });

  it("compares nothing when another step differs, the fields are the same, or an order was not placed", () => {
    const orders = [placed("a", "card", ["coupon"]), placed("b", "cash_on_delivery", ["fee"])];
    const other = [buy("a", "card"), buy("b", "cash_on_delivery", "/product/b")];
    expect(differingFields(other, orders, steps)).toEqual([]);
    const same = [buy("a", "card"), buy("b", "cash_on_delivery")];
    const alike = [placed("a", "card", ["value"]), placed("b", "cash_on_delivery", ["value"])];
    expect(differingFields(same, alike, steps)).toEqual([]);
    const [first, second] = orders;
    if (first === undefined || second === undefined) throw new Error("two orders");
    expect(differingFields(same, [first, { ...second, state: "unknown" }], steps)).toEqual([]);
  });
});

describe("the words of an order that was not placed, and of an unknown one on a live store", () => {
  it("never says placed of an order that was not", () => {
    const text = formatReport(report({ orders: [order({ state: "not_placed", total: null })] }));
    expect(text).not.toMatch(/(?<!not )placed/u);
  });

  it("says what Meyar cannot hold back when a live order may exist", () => {
    const text = formatReport(report({ orders: [order({ where: "live", state: "unknown" })] }));
    expect(text).toContain(CANNOT_HOLD_BACK.en);
  });
});
