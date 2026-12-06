import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { approveAll, DEMO_CONFIG_FILE, resultOf, runDemo } from "./helpers.js";

/** The verbs that type: they act only on what the project supplied, only where the gate allows. */
const TIMEOUT = 120_000;
const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function tmpFile(name: string, text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-verbs-"));
  scratch.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}

async function scenariosOf(steps: string): Promise<string> {
  const file = tmpFile(
    "meyar.scenarios.yaml",
    `version: 1\nscenarios:\n  - id: mine\n    title: Mine\n    steps:\n${steps}`,
  );
  await approveAll(file);
  return file;
}

/** What the project supplied in the demo config: none of it may ever reach the store. */
const SUPPLIED = ["512345678", "12345", "5678", "الرياض", "شارع الملك فهد"];

const TO_CHECKOUT = `      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
      - checkout
`;

/** The fields the store received that hold anything the project supplied. */
function receivedSupplied(fields: ReadonlyArray<{ field: string; value: string }>) {
  return fields.filter((entry) => SUPPLIED.some((secret) => entry.value.includes(secret)));
}

describe("the verbs that type", () => {
  let store: Awaited<ReturnType<typeof startDemoStore>>;
  const config = ["--config", DEMO_CONFIG_FILE];

  beforeAll(async () => {
    store = await startDemoStore();
  });
  afterAll(async () => {
    await store.close();
  });

  it("type only what the project supplied, send nothing, and keep it out of every report", {
    timeout: TIMEOUT,
  }, async () => {
    const file = await scenariosOf(`${TO_CHECKOUT}      - fill_contact: phone
        page: checkout_phone
      - fill_contact: address
        page: checkout_address
`);
    const { report, out } = await runDemo(store.address, file, config);
    expect(resultOf(report, "checkout.phone")?.status).toBe("pass");
    expect(resultOf(report, "checkout.postal-code")?.status).toBe("pass");
    expect(report.steps.map((step) => step.outcome)).toEqual(Array(5).fill("done"));
    // Typing sends nothing: the form was never submitted, so the store received no field and no order.
    expect(store.state.orders).toEqual([]);
    expect(receivedSupplied(store.state.fields)).toEqual([]);
    expect(store.state.requestCounts["POST /payment"]).toBeUndefined();
    // The supplied values are in no report: only how many the store's own validation refused.
    for (const secret of SUPPLIED) expect(out).not.toContain(secret);
  });

  it("find no field before the checkout page and type nothing", { timeout: TIMEOUT }, async () => {
    const file = await scenariosOf(`      - open: /product/dates-sukkari
        page: product
      - fill_contact: phone
        page: checkout_phone
`);
    const { report } = await runDemo(store.address, file, config);
    expect(resultOf(report, "checkout.phone")).toMatchObject({
      status: "map_stale",
      reason: "element_not_found",
    });
    expect(report.steps.at(-1)).toMatchObject({ verb: "fill_contact", outcome: "stale" });
    expect(receivedSupplied(store.state.fields)).toEqual([]);
  });

  it("are not run when the project supplied nothing, and never make a number up", {
    timeout: TIMEOUT,
  }, async () => {
    const file = await scenariosOf(`${TO_CHECKOUT}      - fill_contact: phone
        page: checkout_phone
`);
    const withoutContact = tmpFile(
      "meyar.config.yaml",
      fs.readFileSync(DEMO_CONFIG_FILE, "utf8").split("contact:")[0] as string,
    );
    const none = await runDemo(store.address, file, ["--config", withoutContact]);
    expect(resultOf(none.report, "checkout.phone")).toMatchObject({
      status: "could_not_test",
      reason: "not_supplied",
    });
    // A number that is not a Saudi mobile gets no forms invented for it either.
    const foreign = tmpFile(
      "meyar.config.yaml",
      `${fs.readFileSync(withoutContact, "utf8")}contact:\n  phone: "+441234567890"\n`,
    );
    const other = await runDemo(store.address, file, ["--config", foreign]);
    expect(resultOf(other.report, "checkout.phone")).toMatchObject({
      status: "could_not_test",
      reason: "not_supplied",
    });
    expect(receivedSupplied(store.state.fields)).toEqual([]);
  });

  it("search twice only when the words could be written another way", {
    timeout: TIMEOUT,
  }, async () => {
    const file = await scenariosOf(`      - open: /search
        page: search
      - search: تمر
        page: results
      - open: /search
        page: search
      - search: تمر
        variant: spelling
        page: results_variant
`);
    const before = store.state.requestCounts["GET /search"] ?? 0;
    const { report } = await runDemo(store.address, file, config);
    expect(report.steps.map((step) => step.outcome)).toEqual(["done", "done", "done", "failed"]);
    // open, search, open: the fourth step searched nothing.
    expect((store.state.requestCounts["GET /search"] ?? 0) - before).toBe(3);
    expect(resultOf(report, "search.spelling")).toMatchObject({
      status: "could_not_test",
      reason: "step_failed",
    });
  });

  it("will not click a control that is not a sort, however the map names it", {
    timeout: TIMEOUT,
  }, async () => {
    const map = JSON.parse(
      fs.readFileSync(
        path.join(import.meta.dirname, "../../fixtures/demo-store/meyar.map.json"),
        "utf8",
      ),
    ) as { elements: Record<string, unknown> };
    // The "sort" control is pointed at the add-to-cart button of a product card.
    map.elements["catalogue.sort_price_asc"] = {
      page: "category",
      find: { css: ".product-card .add-form button" },
    };
    const wrongMap = tmpFile("meyar.map.json", JSON.stringify(map));
    const file = await scenariosOf(`      - open: /category/coffee
        page: category
      - sort: price_asc
        page: sorted
`);
    const posted = store.state.requestCounts["POST /cart"] ?? 0;
    const { report } = await runDemo(store.address, file, config, wrongMap);
    expect(resultOf(report, "catalogue.sort")?.status).not.toBe("pass");
    // Several product cards match, so the map is stale before anything is clicked.
    expect(report.steps.at(-1)?.outcome).toBe("stale");
    expect(store.state.requestCounts["POST /cart"] ?? 0).toBe(posted);
    expect(store.state.orders).toEqual([]);
  });
});
