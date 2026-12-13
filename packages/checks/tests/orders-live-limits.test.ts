import { describe, expect, it } from "vitest";
import type { LimitsOrders, LiveOrders } from "../src/config/orders.js";
import {
  isAutomatic,
  liveLimit,
  mostCost,
  ProductNames,
  productPath,
} from "../src/orders/limits.js";
import type { OrderReading } from "../src/orders/place.js";

/* Pure checks: nothing here opens a page, presses a control or writes a file. */

const LIMITS: LimitsOrders = { per_order: 100, per_day: 500, orders_per_day: 3 };

const LIVE: LiveOrders = {
  address: "https://shop.example.test",
  handover: ["cash_on_delivery"],
  automatic: ["store_credit"],
  account: { user: "meyar-user", password: "meyar-pass" },
  products: ["/product/coffee", "/product/tea"],
  limits: LIMITS,
};

/** The two products the journey opened, each with one heading. */
function opened(
  headings: readonly [string, string][] = [
    ["/product/coffee", "Coffee Beans"],
    ["/product/tea", "Tea Set"],
  ],
): ProductNames {
  const names = new ProductNames(LIVE.products ?? []);
  for (const [path, heading] of headings) names.seen(path, heading);
  return names;
}

/** A good reading: store credit, 45 SAR, the account shown, one line per product with quantity one. */
const GOOD: OrderReading = {
  method: "store_credit",
  halalas: 4500,
  lines: ["coffee beans x 1", "tea set x 1"],
  accountShown: true,
};

function check(
  reading: Partial<OrderReading>,
  names: ProductNames = opened(),
  live = LIVE,
): string | null {
  return liveLimit({ live, names })({ ...GOOD, ...reading });
}

describe("the method", () => {
  it("is automatic only when the code allows it and the file names it", () => {
    expect(isAutomatic("store_credit", LIVE)).toBe(true);
    expect(isAutomatic("gift_card", LIVE)).toBe(false);
  });

  it("is not widened by a file that names card, even when the config check is skipped", () => {
    // A hand-made object, as if the config's own check had been bypassed.
    const hand = { ...LIVE, automatic: ["card"] } as LiveOrders;
    expect(isAutomatic("card", hand)).toBe(false);
    expect(check({ method: "card" }, opened(), hand)).not.toBeNull();
  });

  it("refuses another method on a live store that lists store_credit only", () => {
    expect(check({ method: "gift_card" })).not.toBeNull();
    expect(check({ method: "store_credit" })).toBeNull();
  });
});

describe("the account", () => {
  it("refuses when the page does not show the account's e-mail, and says what the store must do", () => {
    const message = check({ accountShown: false });
    expect(message).toContain("e-mail");
    expect(message).toContain("payment step");
  });
});

describe("the per-order limit, by one halala", () => {
  it("allows a total equal to per_order and refuses one halala above", () => {
    expect(check({ halalas: 10000 })).toBeNull();
    expect(check({ halalas: 10001 })).not.toBeNull();
  });

  it("allows one halala and refuses zero", () => {
    expect(check({ halalas: 1 })).toBeNull();
    expect(check({ halalas: 0 })).not.toBeNull();
  });
});

describe("the lines, by one unit", () => {
  it("refuses when no line could be read", () => {
    expect(check({ lines: null })).not.toBeNull();
    expect(check({ lines: [] })).not.toBeNull();
  });

  it("refuses when the journey opened no product of the list", () => {
    expect(check({}, new ProductNames(LIVE.products ?? []))).not.toBeNull();
  });

  it("refuses a product with no name, and one with two names", () => {
    expect(
      check(
        {},
        opened([
          ["/product/coffee", "Coffee Beans"],
          ["/product/tea", ""],
        ]),
      ),
    ).not.toBeNull();
    const twoNames = opened([
      ["/product/coffee", "Coffee Beans"],
      ["/product/tea", "Tea Set"],
    ]);
    twoNames.seen("/product/tea", "Green Tea");
    expect(check({}, twoNames)).not.toBeNull();
  });

  it("refuses one more product on the page than the journey opened", () => {
    expect(check({ lines: ["coffee beans x 1", "tea set x 1", "tea set x 1"] })).not.toBeNull();
    expect(
      check({ lines: ["coffee beans x 1", "tea set x 1", "coffee beans x 1"] }),
    ).not.toBeNull();
  });

  it("refuses one product fewer on the page than the journey opened", () => {
    expect(check({ lines: ["coffee beans x 1"] })).not.toBeNull();
  });

  it("refuses a line that fits no opened product", () => {
    expect(check({ lines: ["cocoa x 1", "tea set x 1"] })).not.toBeNull();
  });

  it("refuses a quantity of two, and only a quantity of one passes", () => {
    expect(check({ lines: ["coffee beans x 2", "tea set x 1"] })).not.toBeNull();
    expect(check({ lines: ["coffee beans x 1", "tea set x 1"] })).toBeNull();
  });

  it("refuses a line with two quantities", () => {
    expect(check({ lines: ["coffee beans x 1 x 2", "tea set x 1"] })).not.toBeNull();
  });

  it("reads the quantity beside the name, never a number that belongs to the name", () => {
    const names = opened([
      ["/product/coffee", "Coffee 1"],
      ["/product/tea", "Tea Set"],
    ]);
    expect(check({ lines: ["coffee 1 x 3", "tea set x 1"] }, names)).not.toBeNull();
    expect(check({ lines: ["coffee 1 x 1", "tea set x 1"] }, names)).toBeNull();
    // A number on both sides of the sign, outside the name: nobody can tell which one is the quantity.
    expect(check({ lines: ["coffee 1 1 x 3", "tea set x 1"] }, names)).not.toBeNull();
  });

  it("fits a name written with Arabic-Indic digits, which the lines write as Latin ones", () => {
    const names = opened([
      ["/product/coffee", "قهوة ٢٥٠"],
      ["/product/tea", "Tea Set"],
    ]);
    expect(check({ lines: ["قهوه 250 الكميه 1", "tea set x 1"] }, names)).toBeNull();
  });

  it("reads an Arabic-Indic quantity of one as one, and of two as two", () => {
    expect(check({ lines: ["coffee beans x ١", "tea set x 1"] })).toBeNull();
    expect(check({ lines: ["coffee beans x ٢", "tea set x 1"] })).not.toBeNull();
  });

  it("refuses a quantity it cannot read, such as a bare number", () => {
    expect(check({ lines: ["coffee beans 1", "tea set x 1"] })).not.toBeNull();
  });

  it("matches a name at word boundaries only", () => {
    const names = opened([
      ["/product/coffee", "Tea"],
      ["/product/tea", "Set"],
    ]);
    expect(check({ lines: ["steatite x 1", "set x 1"] }, names)).not.toBeNull();
    expect(check({ lines: ["tea x 1", "set x 1"] }, names)).toBeNull();
  });

  it("refuses a name inside another opened product's name", () => {
    const names = opened([
      ["/product/coffee", "Coffee"],
      ["/product/tea", "Iced Coffee"],
    ]);
    expect(check({ lines: ["coffee x 1", "iced coffee x 1"] }, names)).not.toBeNull();
  });

  it("refuses two opened products that share one name", () => {
    const names = opened([
      ["/product/coffee", "Coffee Beans"],
      ["/product/tea", "Coffee Beans"],
    ]);
    expect(check({ lines: ["coffee beans x 1", "coffee beans x 1"] }, names)).not.toBeNull();
  });
});

describe("the messages", () => {
  it("gives each refusal its own message, and holds no line, name or e-mail address", () => {
    const names = opened();
    const cases: readonly Partial<OrderReading>[] = [
      { lines: null },
      { lines: ["cocoa x 1", "tea set x 1"] },
      { lines: ["coffee beans x 2", "tea set x 1"] },
      { lines: ["coffee beans x 1"] },
      { accountShown: false },
      { halalas: 0 },
      { halalas: 10001 },
      { method: "card" },
    ];
    const messages = cases.map((reading) => check(reading, names));
    for (const message of messages) {
      expect(message).not.toBeNull();
      expect(message).not.toMatch(/coffee|tea|cocoa|@/iu);
    }
    expect(new Set(messages).size).toBe(messages.length);
  });
});

describe("every field of a good reading", () => {
  it("is refused when any one field is changed to a bad value (property over generated readings)", () => {
    const badValues: { readonly [K in keyof OrderReading]: readonly OrderReading[K][] } = {
      method: ["card", "gift_card", "", "STORE_CREDIT", "mada"],
      halalas: [0, -1, 10001, 50000],
      lines: [
        null,
        [],
        ["coffee beans x 1"],
        ["coffee beans x 1", "tea set x 1", "tea set x 1"],
        ["coffee beans x 2", "tea set x 1"],
        ["cocoa x 1", "tea set x 1"],
      ],
      accountShown: [false],
    };
    for (const field of Object.keys(badValues) as (keyof OrderReading)[]) {
      for (const value of badValues[field]) {
        expect(
          check({ [field]: value } as Partial<OrderReading>),
          `${field}=${String(value)}`,
        ).not.toBeNull();
      }
    }
  });
});

describe("the products", () => {
  it("compares a path without its query, its fragment or its trailing slash", () => {
    expect(productPath("/product/coffee/?ref=1#top")).toBe("/product/coffee");
    const names = new ProductNames(["/product/coffee"]);
    names.seen("/product/coffee/?ref=1#top", "Coffee Beans");
    expect(names.opened()).toEqual([{ path: "/product/coffee", name: "coffee beans" }]);
  });

  it("ignores a page whose path is not on the list", () => {
    const names = new ProductNames(["/product/coffee"]);
    names.seen("/product/other", "Other");
    expect(names.opened()).toEqual([]);
  });

  it("gives a product no name when its page has no heading, or two different headings", () => {
    const names = new ProductNames(["/product/coffee"]);
    names.seen("/product/coffee", null);
    expect(names.opened()).toEqual([{ path: "/product/coffee", name: null }]);
    names.seen("/product/coffee", "Coffee Beans");
    expect(names.opened()).toEqual([{ path: "/product/coffee", name: null }]);
  });

  it("gives the same name for two visits with the same heading", () => {
    const names = new ProductNames(["/product/coffee"]);
    names.seen("/product/coffee", "Coffee Beans");
    names.seen("/product/coffee/", "Coffee Beans");
    expect(names.opened()).toEqual([{ path: "/product/coffee", name: "coffee beans" }]);
  });
});

describe("the most a run can cost", () => {
  it("is the smaller of the orders times per_order and per_day, in riyals", () => {
    const limits = { per_order: 5.1, per_day: 19.99, orders_per_day: 9 };
    expect(mostCost(3, limits)).toBe(15.3);
    expect(mostCost(4, limits)).toBe(19.99);
  });
});

/*
 * The O-S9 cases in orders-permission.test.ts (a piped input, a changed limit, a lapsed date, another machine) are the
 * permission's, checked there. This file checks what the order itself must hold once that permission is valid.
 */
