import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { main } from "../src/cli/main.js";
import { type AcceptLine, acceptProposal } from "../src/map/accept.js";
import { MapFileSchema, type MeyarMap } from "../src/map/schema.js";

const parse = (value: unknown): MeyarMap => MapFileSchema.parse(value);

const ADD = { page: "product", find: { role: "button", name: "Add" } };
const CHANGED_ADD = { page: "product", find: { css: "button.add" } };
const CHECKOUT = { page: "cart", find: { css: "main a" } };
const VAT = { page: "checkout", find: { role: "definition", after: "VAT" } };
const GONE = { page: "cart", state: "absent", confirmed: "2026-12-05" };

const PROPOSAL = parse({
  version: 1,
  store: "https://shop.example",
  slots: { product: "/product/dates" },
  elements: { "product.add_to_cart": ADD, "cart.checkout": CHECKOUT, "checkout.vat": VAT },
});

/** Each id with its outcome, sorted, so the order of the proposal's keys does not matter. */
function outcomes(lines: readonly AcceptLine[]): string[] {
  return lines.map((line) => `${line.id} ${line.outcome}`).sort();
}

describe("acceptProposal", () => {
  it("adds every new element, and takes the store and the slots from the proposal when there is no map", () => {
    const result = acceptProposal(null, PROPOSAL, { ids: [], all: true, slots: false });
    expect(outcomes(result.lines)).toEqual([
      "cart.checkout added",
      "checkout.vat added",
      "product.add_to_cart added",
    ]);
    expect(result.refused).toBe(false);
    expect(result.map).toEqual(PROPOSAL);
  });

  it("leaves an element that is the same, and adds the new ones", () => {
    const map = parse({
      version: 1,
      store: "https://old.example",
      elements: { "cart.checkout": CHECKOUT },
    });
    const result = acceptProposal(map, PROPOSAL, { ids: [], all: true, slots: false });
    expect(outcomes(result.lines)).toEqual([
      "cart.checkout same",
      "checkout.vat added",
      "product.add_to_cart added",
    ]);
    expect(result.map.elements).toEqual(PROPOSAL.elements);
    // The map has no slots, so the proposal's are written; the store is the map's own.
    expect(result.map.slots).toEqual({ product: "/product/dates" });
    expect(result.map.store).toBe("https://old.example");
  });

  it("leaves a different element with --all, and replaces it only when it is named", () => {
    const map = parse({ version: 1, elements: { "product.add_to_cart": CHANGED_ADD } });
    const all = acceptProposal(map, PROPOSAL, { ids: [], all: true, slots: false });
    expect(outcomes(all.lines)).toContain("product.add_to_cart left_different");
    expect(all.map.elements["product.add_to_cart"]).toEqual(CHANGED_ADD);

    const named = acceptProposal(map, PROPOSAL, {
      ids: ["product.add_to_cart"],
      all: false,
      slots: false,
    });
    expect(outcomes(named.lines)).toContain("product.add_to_cart replaced");
    expect(named.refused).toBe(false);
    expect(named.map.elements["product.add_to_cart"]).toEqual(ADD);
  });

  it("accepts nothing with neither ids nor --all, and says what each element is", () => {
    const map = parse({
      version: 1,
      elements: { "product.add_to_cart": CHANGED_ADD, "cart.checkout": CHECKOUT },
    });
    const result = acceptProposal(map, PROPOSAL, { ids: [], all: false, slots: false });
    expect(outcomes(result.lines)).toEqual([
      "cart.checkout same",
      "checkout.vat not_accepted",
      "product.add_to_cart left_different",
    ]);
    expect(result.refused).toBe(false);
    expect(result.map.elements).toEqual(map.elements);
  });

  it("refuses a named absent entry and leaves it; with --all alone it leaves the entry and refuses nothing", () => {
    const map = parse({ version: 1, elements: { "cart.checkout": GONE } });

    const named = acceptProposal(map, PROPOSAL, {
      ids: ["cart.checkout"],
      all: false,
      slots: false,
    });
    expect(outcomes(named.lines)).toContain("cart.checkout refused_absent");
    expect(named.refused).toBe(true);
    expect(named.map.elements["cart.checkout"]).toEqual(GONE);

    const all = acceptProposal(map, PROPOSAL, { ids: [], all: true, slots: false });
    expect(outcomes(all.lines)).toEqual([
      "cart.checkout refused_absent",
      "checkout.vat added",
      "product.add_to_cart added",
    ]);
    expect(all.refused).toBe(false);
    expect(all.map.elements["cart.checkout"]).toEqual(GONE);
  });

  it("refuses a named id that the proposal does not hold", () => {
    const result = acceptProposal(null, PROPOSAL, {
      ids: ["nope.thing"],
      all: false,
      slots: false,
    });
    expect(outcomes(result.lines)).toContain("nope.thing not_in_proposal");
    expect(result.refused).toBe(true);
  });

  it("keeps the map's slots unless --slots is given, and takes the proposal's when the map has none", () => {
    const map = parse({ version: 1, slots: { product: "/old" }, elements: {} });
    const kept = acceptProposal(map, PROPOSAL, { ids: [], all: true, slots: false });
    expect(kept.map.slots).toEqual({ product: "/old" });

    const replaced = acceptProposal(map, PROPOSAL, { ids: [], all: true, slots: true });
    expect(replaced.map.slots).toEqual({ product: "/product/dates" });

    const none = parse({ version: 1, elements: {} });
    const taken = acceptProposal(none, PROPOSAL, { ids: [], all: true, slots: false });
    expect(taken.map.slots).toEqual({ product: "/product/dates" });
  });

  it("keeps the map's store and its android and ios parts as they are", () => {
    const map = parse({
      version: 1,
      store: "https://old.example",
      android: { elements: {} },
      ios: { elements: {} },
      elements: {},
    });
    const result = acceptProposal(map, PROPOSAL, { ids: [], all: true, slots: false });
    expect(result.map.store).toBe("https://old.example");
    expect(result.map.android).toEqual(map.android);
    expect(result.map.ios).toEqual(map.ios);
    expect(result.map.elements).toEqual(PROPOSAL.elements);
  });
});

describe("meyar map accept: parsing", () => {
  it("takes the default files and no ids, and reads the ids, --all, --slots, --from and --map", () => {
    expect(parseCommand(["map", "accept"])).toEqual({
      command: "map-accept",
      args: {
        ids: [],
        all: false,
        slots: false,
        from: "meyar.map.proposed.json",
        map: "meyar.map.json",
      },
    });
    expect(
      parseCommand([
        "map",
        "accept",
        "checkout.vat",
        "checkout.vat",
        "--all",
        "--slots",
        "--from",
        "p.json",
        "--map",
        "m.json",
      ]),
    ).toEqual({
      command: "map-accept",
      args: { ids: ["checkout.vat"], all: true, slots: true, from: "p.json", map: "m.json" },
    });
  });

  it("refuses an id that is not an element id, and an option the command does not take", () => {
    expect(parseCommand(["map", "accept", "Checkout"]).command).toBe("error");
    expect(parseCommand(["map", "accept", "--json"]).command).toBe("error");
    expect(parseCommand(["map", "accept", "--platform", "ios"]).command).toBe("error");
    expect(parseCommand(["map", "accept", "--cart", "yes"]).command).toBe("error");
  });

  it("refuses --slots and --from on every other command, and --all where it chooses nothing", () => {
    for (const argv of [
      ["inspect", "https://shop.example", "--all"],
      ["run", "https://shop.example", "--slots"],
      ["map", "check", "https://shop.example", "--pack", "sa-commerce", "--from", "x.json"],
      ["inspect", "https://shop.example", "--from", "x.json"],
    ]) {
      expect(parseCommand(argv).command, argv.join(" ")).toBe("error");
    }
    const check = parseCommand(["map", "check", "https://shop.example", "--pack", "sa-commerce"]);
    expect(check.command).toBe("map-check");
  });
});

describe("meyar map accept: the command", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-accept-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const at = (name: string): string => path.join(dir, name);
  const writeJson = (name: string, value: unknown): void => {
    fs.writeFileSync(at(name), `${JSON.stringify(value, null, 2)}\n`);
  };
  const digest = (name: string): string =>
    crypto
      .createHash("sha256")
      .update(fs.readFileSync(at(name)))
      .digest("hex");

  /** Runs `meyar map accept` with the given options; the proposal and the map are in the temporary folder. */
  async function accept(...options: string[]) {
    let out = "";
    let err = "";
    const code = await main(["map", "accept", ...options], {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    });
    return { code, out, err };
  }

  const FROM = () => ["--from", at("meyar.map.proposed.json"), "--map", at("meyar.map.json")];

  it("writes the new elements, keeps the map as it was in meyar.map.previous.json, and says so", async () => {
    writeJson("meyar.map.json", { version: 1, elements: { "cart.checkout": CHECKOUT } });
    const before = digest("meyar.map.json");
    writeJson("meyar.map.proposed.json", PROPOSAL);

    const run = await accept("--all", ...FROM());

    expect(run.code).toBe(0);
    expect(run.err).toBe("");
    expect(run.out).toContain("same cart.checkout\n");
    expect(run.out).toContain("added checkout.vat\n");
    expect(run.out).toContain("added product.add_to_cart\n");
    expect(run.out).toContain("Accepted 2 elements into ");
    expect(run.out).toContain("(previous map kept as meyar.map.previous.json).");
    expect(digest("meyar.map.previous.json")).toBe(before);
    const written = parse(JSON.parse(fs.readFileSync(at("meyar.map.json"), "utf8")));
    expect(Object.keys(written.elements).sort()).toEqual([
      "cart.checkout",
      "checkout.vat",
      "product.add_to_cart",
    ]);
  });

  it("replaces a different element only when it is named, and says the count of one", async () => {
    // The other two proposed elements are already in the map as they are, so --all adds nothing.
    writeJson("meyar.map.json", {
      version: 1,
      elements: {
        "product.add_to_cart": CHANGED_ADD,
        "cart.checkout": CHECKOUT,
        "checkout.vat": VAT,
      },
    });
    writeJson("meyar.map.proposed.json", PROPOSAL);

    const left = await accept("--all", ...FROM());
    expect(left.code).toBe(0);
    expect(left.out).toContain("left product.add_to_cart (different: name it to replace)\n");
    expect(left.out).toContain("Nothing was written");
    expect(left.out).not.toContain("Accepted");

    const named = await accept("product.add_to_cart", ...FROM());
    expect(named.code).toBe(0);
    expect(named.out).toContain("replaced product.add_to_cart\n");
    expect(named.out).toContain("Accepted 1 element into ");
    const written = parse(JSON.parse(fs.readFileSync(at("meyar.map.json"), "utf8")));
    expect(written.elements["product.add_to_cart"]).toEqual(ADD);
  });

  it("exits 2 and writes nothing when a named element is absent in the map", async () => {
    writeJson("meyar.map.json", { version: 1, elements: { "cart.checkout": GONE } });
    const before = digest("meyar.map.json");
    writeJson("meyar.map.proposed.json", PROPOSAL);

    const run = await accept("cart.checkout", ...FROM());

    expect(run.code).toBe(2);
    expect(run.out).toContain(
      "refused cart.checkout: it is marked absent in the map; only you change an absent entry, by hand.",
    );
    expect(digest("meyar.map.json")).toBe(before);
    expect(fs.existsSync(at("meyar.map.previous.json"))).toBe(false);
  });

  it("exits 2 and writes nothing when a named id is not in the proposal", async () => {
    writeJson("meyar.map.json", { version: 1, elements: { "cart.checkout": CHECKOUT } });
    const before = digest("meyar.map.json");
    writeJson("meyar.map.proposed.json", PROPOSAL);

    const run = await accept("nope.thing", ...FROM());

    expect(run.code).toBe(2);
    expect(run.out).toContain("refused nope.thing: it is not in the proposal.");
    expect(digest("meyar.map.json")).toBe(before);
  });

  it("exits 2 on an invalid proposal, and writes nothing", async () => {
    writeJson("meyar.map.json", { version: 1, elements: { "cart.checkout": CHECKOUT } });
    const before = digest("meyar.map.json");
    writeJson("meyar.map.proposed.json", { version: 2, elements: {} });

    const run = await accept("--all", ...FROM());

    expect(run.code).toBe(2);
    expect(run.err).not.toBe("");
    expect(digest("meyar.map.json")).toBe(before);
    expect(fs.existsSync(at("meyar.map.previous.json"))).toBe(false);
  });

  it("writes nothing and exits 0 when there is nothing to accept", async () => {
    writeJson("meyar.map.json", { version: 1, elements: { "cart.checkout": CHECKOUT } });
    const before = digest("meyar.map.json");
    writeJson("meyar.map.proposed.json", {
      version: 1,
      elements: { "cart.checkout": CHECKOUT },
    });

    const run = await accept("--all", ...FROM());

    expect(run.code).toBe(0);
    expect(run.out).toContain("same cart.checkout\n");
    expect(run.out).toContain("Nothing was written");
    expect(digest("meyar.map.json")).toBe(before);
    expect(fs.existsSync(at("meyar.map.previous.json"))).toBe(false);
  });

  it("writes the map when there is none, and keeps no previous copy", async () => {
    writeJson("meyar.map.proposed.json", PROPOSAL);

    const run = await accept("--all", ...FROM());

    expect(run.code).toBe(0);
    expect(run.out).toContain("Accepted 3 elements into ");
    expect(run.out).not.toContain("previous map kept");
    expect(fs.existsSync(at("meyar.map.json"))).toBe(true);
    expect(fs.existsSync(at("meyar.map.previous.json"))).toBe(false);
  });
});
