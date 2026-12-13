import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { loadConfig } from "../src/config/load.js";
import type { ConfigFile } from "../src/config/schema.js";

/** Spec 010, FR-074 and FR-078 to FR-083: the `orders` block, checked when the config loads. */
const ROOT = path.resolve(import.meta.dirname, "../../..");
const CONTRACT = path.join(ROOT, "specs", "010-guided-setup", "contracts", "orders.md");

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

type Block = Record<string, unknown>;

function header(mode = "builder", stage = "pre_launch"): string {
  return `version: 1\nmode: ${mode}\ncountries: [SA]\nstage: ${stage}\n`;
}

/** Writes a config with the given text after the header, and loads it the way a run does. */
function load(text: string, head = header()): ConfigFile {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-orders-"));
  dirs.push(dir);
  const file = path.join(dir, "meyar.config.yaml");
  fs.writeFileSync(file, `${head}${text}\n`);
  return loadConfig(file);
}

/** The message `loadConfig` prints when the config is refused. */
function refusal(text: string, head = header()): string {
  try {
    load(text, head);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("the config loaded, but it was expected to be refused");
}

function ordersText(block: Block): string {
  return stringify({ orders: block });
}

function sandbox(): Block {
  return { address: "https://uat.example.com", methods: ["card", "mada", "cash_on_delivery"] };
}

function live(): Block {
  return {
    address: "https://example.com",
    handover: ["mada", "cash_on_delivery"],
    automatic: ["store_credit"],
    account: { user: "MEYAR_LIVE_USER", password: "MEYAR_LIVE_PASSWORD" },
    products: ["/product/meyar-test"],
    limits: { per_order: 5, per_day: 20, orders_per_day: 3 },
  };
}

/** A live block with one field replaced, for the refusal tests. */
function liveWith(fields: Block): Block {
  return { ...live(), ...fields };
}

describe("the orders block: the example of the contract", () => {
  it("loads the example in contracts/orders.md", () => {
    const contract = fs.readFileSync(CONTRACT, "utf8");
    const match = /```yaml\n(orders:[\s\S]*?)```/u.exec(contract);
    if (match?.[1] === undefined) throw new Error("no orders example in the contract");
    const config = load(match[1]);
    expect(config.orders?.sandbox?.methods).toEqual(["card", "mada", "cash_on_delivery"]);
    expect(config.orders?.live?.automatic).toEqual(["store_credit"]);
    expect(config.orders?.live?.limits).toEqual({ per_order: 5, per_day: 20, orders_per_day: 3 });
  });

  it("loads a sandbox-only and a live-only block", () => {
    expect(load(ordersText({ sandbox: sandbox() })).orders?.live).toBeUndefined();
    expect(load(ordersText({ live: live() })).orders?.sandbox).toBeUndefined();
  });

  it("loads on the live stage, which the block is for", () => {
    const config = load(
      ordersText({ sandbox: sandbox(), live: live() }),
      header("builder", "live"),
    );
    expect(config.stage).toBe("live");
  });

  it("refuses a block with neither sandbox nor live", () => {
    expect(refusal(ordersText({}))).toMatch(/orders: .*sandbox.*live/u);
  });

  it("refuses an empty orders key", () => {
    expect(refusal("orders:")).toMatch(/orders: /u);
  });
});

describe("the orders block: the sandbox", () => {
  it("refuses an address with a user name or password, and names the field", () => {
    const message = refusal(
      ordersText({ sandbox: { ...sandbox(), address: "https://tester:secret@uat.example.com" } }),
    );
    expect(message).toMatch(/orders\.sandbox\.address/u);
    expect(message).not.toContain("secret");
  });

  it("refuses an address that is not http or https", () => {
    expect(
      refusal(ordersText({ sandbox: { ...sandbox(), address: "ftp://uat.example.com" } })),
    ).toMatch(/orders\.sandbox\.address/u);
  });

  it("refuses an empty methods list", () => {
    expect(refusal(ordersText({ sandbox: { ...sandbox(), methods: [] } }))).toMatch(
      /orders\.sandbox\.methods: .*at least one/u,
    );
  });

  it("refuses a method named twice", () => {
    expect(refusal(ordersText({ sandbox: { ...sandbox(), methods: ["mada", "mada"] } }))).toMatch(
      /orders\.sandbox\.methods: .*once/u,
    );
  });

  it("refuses a method name that is not a name", () => {
    expect(refusal(ordersText({ sandbox: { ...sandbox(), methods: ["Mada Pay!"] } }))).toMatch(
      /orders\.sandbox\.methods/u,
    );
  });

  it("accepts a checkout site that is one host name", () => {
    const config = load(
      ordersText({ sandbox: { ...sandbox(), checkout_site: "api.example-gateway.com" } }),
    );
    expect(config.orders?.sandbox?.checkout_site).toBe("api.example-gateway.com");
  });

  it.each([
    ["a scheme", "https://api.example-gateway.com"],
    ["a path", "api.example-gateway.com/pay"],
    ["a port", "api.example-gateway.com:8443"],
    ["a list", "api.example-gateway.com, pay.example-gateway.com"],
    ["a wildcard", "*.example-gateway.com"],
    ["a user name", "user@api.example-gateway.com"],
    ["an empty value", ""],
  ])("refuses a checkout site with %s, and names the field", (_label, value) => {
    const message = refusal(ordersText({ sandbox: { ...sandbox(), checkout_site: value } }));
    expect(message).toMatch(/orders\.sandbox\.checkout_site/u);
    if (value !== "") expect(message).not.toContain(value);
  });

  it("refuses a checkout site that is the live store's host", () => {
    const message = refusal(
      ordersText({
        sandbox: { ...sandbox(), checkout_site: "EXAMPLE.com." },
        live: live(),
      }),
    );
    expect(message).toMatch(/orders\.sandbox\.checkout_site/u);
  });

  it("refuses an account whose names are not environment variable names", () => {
    const message = refusal(
      ordersText({
        sandbox: { ...sandbox(), account: { user: "MEYAR_UAT_USER", password: "Hunter2!x" } },
      }),
    );
    expect(message).toMatch(/orders\.sandbox\.account\.password/u);
    expect(message).not.toContain("Hunter2");
  });

  it("refuses an unknown field in the sandbox, and names it when it has the form of a field name", () => {
    expect(refusal(ordersText({ sandbox: { ...sandbox(), cvv: "123" } }))).toMatch(
      /orders\.sandbox: .*"cvv"/u,
    );
  });
});

describe("the orders block: the live store", () => {
  it("refuses an address that is not https, and names the field", () => {
    expect(refusal(ordersText({ live: liveWith({ address: "http://example.com" }) }))).toMatch(
      /orders\.live\.address/u,
    );
  });

  it("names each live field that is missing", () => {
    const { products: _products, limits: _limits, ...partial } = live();
    const message = refusal(ordersText({ live: partial }));
    expect(message).toMatch(/products/u);
    expect(message).toMatch(/limits/u);
  });

  it("asks for no account, product or limit when every live order is handed over to a person", () => {
    const config = load(
      ordersText({ live: { address: "https://example.com", handover: ["mada"] } }),
    );
    expect(config.orders?.live).toEqual({
      address: "https://example.com/",
      handover: ["mada"],
      automatic: [],
    });
  });

  it("needs no handover list when a method is automatic, and needs every other field then", () => {
    const { handover: _handover, ...rest } = live();
    expect(load(ordersText({ live: rest })).orders?.live?.handover).toEqual([]);
    for (const field of ["account", "products", "limits"]) {
      const { [field]: _left, ...partial } = live();
      expect(refusal(ordersText({ live: partial })), field).toContain(field);
    }
  });

  it("takes a product path with a barcode, and refuses one with a number a card could have", () => {
    const barcode = "/product/6281007040006-dates";
    expect(
      load(ordersText({ live: liveWith({ products: [barcode] }) })).orders?.live?.products,
    ).toEqual([barcode]);
    for (const number of ["4111111111111111", "٤١١١١١١١١١١١١١١١", "4111-1111-1111-1111"]) {
      const message = refusal(ordersText({ live: liveWith({ products: [`/product/${number}`] }) }));
      expect(message).toMatch(/orders\.live\.products.*card number/u);
      expect(message).not.toContain(number);
    }
  });

  it("accepts an empty automatic list", () => {
    const config = load(ordersText({ live: liveWith({ automatic: [] }) }));
    expect(config.orders?.live?.automatic).toEqual([]);
  });

  it.each(["card", "mada", "cash_on_delivery"])(
    "refuses %s as automatic, since only store credit and gift cards may be",
    (method) => {
      const message = refusal(ordersText({ live: liveWith({ automatic: [method] }) }));
      expect(message).toMatch(/orders\.live\.automatic/u);
      expect(message).toMatch(/store_credit/u);
      expect(message).toMatch(/gift_card/u);
    },
  );

  it("accepts gift cards as automatic", () => {
    const config = load(ordersText({ live: liveWith({ automatic: ["gift_card"] }) }));
    expect(config.orders?.live?.automatic).toEqual(["gift_card"]);
  });

  it("refuses a method that is in both handover and automatic", () => {
    const message = refusal(
      ordersText({ live: liveWith({ handover: ["store_credit"], automatic: ["store_credit"] }) }),
    );
    expect(message).toMatch(/orders\.live\.handover/u);
    expect(message).toMatch(/both/u);
  });

  it.each([
    ["per_order", 0, /orders\.live\.limits\.per_order/u],
    ["per_day", -4, /orders\.live\.limits\.per_day/u],
    ["orders_per_day", 2.5, /orders\.live\.limits\.orders_per_day.*whole/u],
    ["orders_per_day", 0, /orders\.live\.limits\.orders_per_day/u],
    ["per_order", "5", /orders\.live\.limits\.per_order/u],
  ])("refuses %s set to %p, and names the field", (field, value, expected) => {
    const limits = { per_order: 5, per_day: 20, orders_per_day: 3, [field]: value };
    expect(refusal(ordersText({ live: liveWith({ limits }) }))).toMatch(expected);
  });

  it("refuses a per_order above per_day", () => {
    const limits = { per_order: 30, per_day: 20, orders_per_day: 3 };
    expect(refusal(ordersText({ live: liveWith({ limits }) }))).toMatch(
      /orders\.live\.limits\.per_order: .*per_day/u,
    );
  });

  it("refuses a product that is an address, and names the field", () => {
    const message = refusal(
      ordersText({ live: liveWith({ products: ["https://example.com/product/meyar-test"] }) }),
    );
    expect(message).toMatch(/orders\.live\.products/u);
    expect(message).not.toContain("example.com");
  });

  it("refuses a product listed twice", () => {
    const message = refusal(
      ordersText({ live: liveWith({ products: ["/product/a", "/product/a"] }) }),
    );
    expect(message).toMatch(/orders\.live\.products: .*once/u);
  });

  it("refuses an empty product list", () => {
    expect(refusal(ordersText({ live: liveWith({ products: [] }) }))).toMatch(
      /orders\.live\.products: .*at least one/u,
    );
  });

  it("refuses an unknown field in the live block", () => {
    expect(refusal(ordersText({ live: liveWith({ card: "x" }) }))).toMatch(
      /orders\.live: .*"card"/u,
    );
  });
});

describe("the orders block: the two accounts", () => {
  it("refuses a value that is a password rather than a variable name, and never repeats it", () => {
    const message = refusal(
      ordersText({
        live: liveWith({
          account: { user: "MEYAR_LIVE_USER", password: "correct-horse-battery" },
        }),
      }),
    );
    expect(message).toMatch(/orders\.live\.account\.password/u);
    expect(message).not.toContain("correct-horse");
  });

  it("refuses a user name that is a lower-case word, and names the field", () => {
    expect(
      refusal(
        ordersText({
          live: liveWith({ account: { user: "tester", password: "MEYAR_LIVE_PASSWORD" } }),
        }),
      ),
    ).toMatch(/orders\.live\.account\.user/u);
  });

  it("refuses the same name for user and password", () => {
    expect(
      refusal(
        ordersText({
          live: liveWith({
            account: { user: "MEYAR_LIVE_ACCOUNT", password: "MEYAR_LIVE_ACCOUNT" },
          }),
        }),
      ),
    ).toMatch(/orders\.live\.account: .*same/u);
  });

  it("refuses a name that the sandbox and the live account share", () => {
    const message = refusal(
      ordersText({
        sandbox: {
          ...sandbox(),
          account: { user: "MEYAR_UAT_USER", password: "MEYAR_UAT_PASSWORD" },
        },
        live: liveWith({ account: { user: "MEYAR_UAT_USER", password: "MEYAR_LIVE_PASSWORD" } }),
      }),
    );
    expect(message).toMatch(/orders\.live\.account\.user/u);
    expect(message).toMatch(/share/u);
  });

  it("refuses a missing account on live, and names the missing field", () => {
    const { account: _account, ...partial } = live();
    expect(refusal(ordersText({ live: partial }))).toMatch(/account/u);
  });
});

describe("the orders block: the two hosts", () => {
  it("refuses a live address on the sandbox's host, whatever the case and the trailing dot", () => {
    const message = refusal(
      ordersText({
        sandbox: { ...sandbox(), address: "https://UAT.Example.com." },
        live: liveWith({ address: "https://uat.example.com" }),
      }),
    );
    expect(message).toMatch(/orders\.live\.address/u);
  });

  it("refuses two addresses on one host with different ports", () => {
    const message = refusal(
      ordersText({
        sandbox: { ...sandbox(), address: "https://uat.example.com:8443" },
        live: liveWith({ address: "https://uat.example.com" }),
      }),
    );
    expect(message).toMatch(/orders\.live\.address/u);
  });

  it("treats the default port as the same port", () => {
    const message = refusal(
      ordersText({
        sandbox: { ...sandbox(), address: "https://example.com:443" },
        live: liveWith({ address: "https://example.com" }),
      }),
    );
    expect(message).toMatch(/orders\.live\.address/u);
  });

  it("refuses the same host written in punycode and in Arabic script", () => {
    const arabic = "https://مثال.example";
    const punycode = new URL(arabic).hostname;
    expect(punycode).not.toBe("مثال.example");
    const message = refusal(
      ordersText({
        sandbox: { ...sandbox(), address: `https://${punycode}` },
        live: liveWith({ address: arabic }),
      }),
    );
    expect(message).toMatch(/orders\.live\.address/u);
  });

  it("accepts two addresses on different hosts", () => {
    expect(() => load(ordersText({ sandbox: sandbox(), live: live() }))).not.toThrow();
  });
});

describe("the orders block: card numbers and passwords are never written", () => {
  it.each([
    ["12 digits", "411111111111"],
    ["19 digits", "4111111111111111111"],
    ["spaces", "4111 1111 1111 1111"],
    ["dashes", "4111-1111-1111-1111"],
    ["Arabic digits", "٤١١١ ١١١١ ١١١١ ١١١١"],
  ])(
    "refuses a card number of %s in a limit, names the field, and does not repeat it",
    (_label, value) => {
      const message = refusal(
        ordersText({
          live: liveWith({ limits: { per_order: value, per_day: 20, orders_per_day: 3 } }),
        }),
      );
      expect(message).toMatch(/orders\.live\.limits\.per_order.*card number/u);
      expect(message).not.toContain(value.slice(0, 4));
    },
  );

  it("refuses a card number written as a YAML number, and does not repeat it", () => {
    const message = refusal(
      ordersText({
        live: liveWith({ limits: { per_order: 4111111111111111, per_day: 20, orders_per_day: 3 } }),
      }),
    );
    expect(message).toMatch(/orders\.live\.limits\.per_order/u);
    expect(message).not.toContain("4111");
  });

  it("refuses a card number in a value whose own rule would fail first, and does not repeat it", () => {
    const message = refusal(
      ordersText({ sandbox: { ...sandbox(), checkout_site: "4111-1111-1111-1111" } }),
    );
    expect(message).toMatch(/orders\.sandbox\.checkout_site.*card number/u);
    expect(message).not.toContain("4111");
  });

  it("refuses a card number in a method name, and does not repeat it", () => {
    const message = refusal(
      ordersText({ sandbox: { ...sandbox(), methods: ["4111111111111111"] } }),
    );
    expect(message).toMatch(/orders\.sandbox\.methods/u);
    expect(message).not.toContain("4111");
  });

  it("refuses a card number used as a field name, and does not show it", () => {
    const message = refusal(ordersText({ sandbox: { ...sandbox(), 4111111111111111: "x" } }));
    expect(message).toMatch(/orders\.sandbox/u);
    expect(message).not.toContain("4111");
  });

  it("refuses an unknown field name that is not a field name, and does not show it", () => {
    const message = refusal(ordersText({ live: liveWith({ "pass word!": "x" }) }));
    expect(message).toMatch(/orders\.live/u);
    expect(message).not.toContain("pass word");
  });

  it("does not take a short number for a card number", () => {
    expect(() =>
      load(
        ordersText({
          live: liveWith({ limits: { per_order: 5, per_day: 20, orders_per_day: 3 } }),
        }),
      ),
    ).not.toThrow();
  });

  it.each(["card", "number", "cvv"])(
    "refuses a %s field, which is no field of the block",
    (name) => {
      expect(refusal(ordersText({ live: liveWith({ [name]: "x" }) }))).toMatch(
        new RegExp(`orders\\.live: .*"${name}"`, "u"),
      );
    },
  );
});

describe("the orders block: the stage and the mode", () => {
  it("refuses the block in audit mode, and names the mode", () => {
    const message = refusal(
      ordersText({ sandbox: sandbox() }),
      `version: 1\nmode: audit\ncountries: [SA]\ntarget: { url: "https://uat.example.com", environment: local }\n`,
    );
    expect(message).toMatch(/orders: .*audit mode/u);
  });

  it("refuses the block in research mode, and names the mode", () => {
    const message = refusal(
      ordersText({ sandbox: sandbox() }),
      `version: 1\nmode: research\ncountries: [SA]\n`,
    );
    expect(message).toMatch(/orders: .*research mode/u);
  });
});
