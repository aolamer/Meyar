import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { FileError } from "../src/files.js";
import { resolvePackReference } from "../src/pack/bundled.js";
import { loadPack } from "../src/pack/load.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const REAL_TEXT = fs.readFileSync(path.join(REAL_PACK, "explore.yaml"), "utf8");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the bundled pack whose explore.yaml is `text`; a value of null deletes the file. */
function packWithHints(text: string | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-hints-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  const file = path.join(dir, "explore.yaml");
  if (text === null) fs.rmSync(file);
  else fs.writeFileSync(file, text);
  return dir;
}

/** The bundled explore.yaml with one piece replaced; the test fails if the piece is not there. */
function edited(from: string, to: string): string {
  if (!REAL_TEXT.includes(from)) {
    throw new Error(`The bundled explore.yaml has no ${JSON.stringify(from)}`);
  }
  return REAL_TEXT.replace(from, to);
}

/** The 1-based line of the nth line that holds `needle`. */
function lineOf(text: string, needle: string, nth = 1): number {
  let seen = 0;
  for (const [index, line] of text.split("\n").entries()) {
    if (!line.includes(needle)) continue;
    seen += 1;
    if (seen === nth) return index + 1;
  }
  throw new Error(`${needle} is not in the text`);
}

/** The error of a pack whose explore.yaml is `text`; the pack must be refused. */
function refusal(text: string): FileError {
  try {
    loadPack(packWithHints(text));
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("The pack loaded, but its explore.yaml should have been refused");
}

async function run(args: string[]): Promise<{ code: number; out: string }> {
  let out = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: () => {},
  };
  const code = await main(args, io);
  return { code, out };
}

describe("the explore.yaml of a pack", () => {
  it("the bundled pack loads with its hints, one entry per element except the link", () => {
    const hints = loadPack(resolvePackReference("sa-commerce")).exploreHints;
    expect(hints).not.toBeNull();
    expect(Object.keys(hints?.pages ?? {}).sort()).toEqual([
      "cart",
      "category",
      "checkout",
      "product",
      "search",
      "sign_in",
    ]);
    expect(hints?.elements.size).toBe(23);
    expect(hints?.elements.has("trust.returns")).toBe(false);
    expect(hints?.pages.product?.has).toEqual(["product.add_to_cart"]);
    expect(hints?.pages.category?.minPrices).toBe(2);
    // What tells a product and a category apart when the address matches none of the paths (W1).
    expect(hints?.pages.product?.byContent).toEqual({
      has: ["product.add_to_cart"],
      minPrices: null,
      declares: ["product"],
      declaresNone: [],
    });
    expect(hints?.pages.category?.byContent).toEqual({
      has: [],
      minPrices: 2,
      declares: [],
      declaresNone: ["product"],
    });
    expect(hints?.pages.search?.byContent).toBeNull();
    expect(hints?.elements.get("catalogue.sort_price_asc")).toMatchObject({ page: "category" });
    expect(hints?.elements.get("catalogue.prices")?.page).toBe("sorted");
    expect(hints?.variantParams).toContain("price_min");
    expect(hints?.stopWords).toContain("من");
  });

  it("accepts a file that leaves out the optional lists", () => {
    const text = REAL_TEXT.split("\n")
      .filter((line) => !/^(variant_params|never_follow|stop_words):/u.test(line))
      .join("\n");
    const hints = loadPack(packWithHints(text)).exploreHints;
    expect(hints?.variantParams).toEqual([]);
    expect(hints?.neverFollow).toEqual([]);
    expect(hints?.stopWords).toEqual([]);
  });

  it("refuses an element that elements.yaml does not define, with its line", () => {
    const text = edited(
      "  cart.checkout: { page: cart }\n",
      "  cart.checkout: { page: cart }\n  no.such: { page: cart }\n",
    );
    const error = refusal(text);
    expect(error.file).toMatch(/explore\.yaml$/u);
    expect(error.message).toMatch(/no\.such is not defined in elements\.yaml/u);
    expect(error.line).toBe(lineOf(text, "no.such:"));
  });

  it("refuses a page that is neither a page kind nor a template's step page, with its line", () => {
    const text = edited("cart.checkout: { page: cart }", "cart.checkout: { page: carts }");
    const error = refusal(text);
    expect(error.message).toMatch(/cart\.checkout is on the page carts/u);
    expect(error.line).toBe(lineOf(text, "cart.checkout:"));
  });

  it("refuses a page kind the engine does not know, with the line of that key", () => {
    const text = edited("  sign_in:\n", "  sign_inn:\n");
    const error = refusal(text);
    expect(error.message).toMatch(/sign_inn/u);
    expect(error.line).toBe(lineOf(text, "sign_inn:"));
  });

  it("refuses an element with no entry, names it, and points at the elements block", () => {
    const text = edited("  cart.checkout: { page: cart }\n", "");
    const error = refusal(text);
    expect(error.message).toMatch(/cart\.checkout has no entry/u);
    expect(error.line).toBe(lineOf(text, "elements:"));
  });

  it("refuses a key written twice, with the line of the second", () => {
    const text = edited(
      "  cart.checkout: { page: cart }\n",
      "  cart.checkout: { page: cart }\n  cart.checkout: { page: cart }\n",
    );
    const error = refusal(text);
    expect(error.message).toMatch(/A key appears twice/u);
    expect(error.line).toBe(lineOf(text, "cart.checkout:", 2));
  });

  it("refuses a by_content has entry that names an element of another page, and an empty by_content", () => {
    const wrongPage = edited(
      "by_content: { declares: [product], has: [product.add_to_cart] }",
      "by_content: { declares: [product], has: [cart.checkout] }",
    );
    const error = refusal(wrongPage);
    expect(error.message).toMatch(/cart\.checkout is not an element of the product page/u);
    expect(error.line).toBe(lineOf(wrongPage, "has: [cart.checkout]"));

    const empty = refusal(
      edited(
        "by_content: { min_prices: 2, declares_none: [product] }",
        "by_content: { declares_none: [product] }",
      ),
    );
    expect(empty.message).toMatch(/by_content needs at least one of has, min_prices or declares/u);
  });

  it("refuses a has entry that names an element of another page, with its line", () => {
    const text = edited("has: [product.add_to_cart]", "has: [cart.checkout]");
    const error = refusal(text);
    expect(error.message).toMatch(/cart\.checkout is not an element of the product page/u);
    expect(error.line).toBe(lineOf(text, "has: [cart.checkout]"));
  });

  it("a pack without the file loads with no hints, and pack check says so", async () => {
    const dir = packWithHints(null);
    expect(loadPack(dir).exploreHints).toBeNull();
    const text = await run(["pack", "check", dir]);
    expect(text.code).toBe(0);
    expect(text.out).toMatch(/^ {2}no explore hints$/mu);
    const json = await run(["pack", "check", dir, "--json"]);
    expect((JSON.parse(json.out) as { exploreHints: unknown }).exploreHints).toBeNull();
  });

  it("pack check reports the bundled hints, in the text and in the JSON", async () => {
    const text = await run(["pack", "check", REAL_PACK]);
    expect(text.out).toMatch(/^ {2}explore hints: 6 page kinds, 23 elements$/mu);
    const json = await run(["pack", "check", REAL_PACK, "--json"]);
    expect((JSON.parse(json.out) as { exploreHints: unknown }).exploreHints).toEqual({
      pages: 6,
      elements: 23,
    });
  });
});
