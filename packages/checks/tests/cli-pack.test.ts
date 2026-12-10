import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function run(args: string[]) {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(args, io);
  return { code, out, err };
}

function copyOfPack(changes: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-pack-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  for (const [name, content] of Object.entries(changes)) {
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

describe("meyar pack check", () => {
  it("says a bundled pack is valid and lists what it holds, with no store", async () => {
    const result = await run(["pack", "check", "sa-commerce"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/Pack sa-commerce \d+\.\d+\.\d+ \(SA; SAR\) is valid\./u);
    expect(result.out).toMatch(/checkout\.vat {2}blocker/u);
    expect(result.out).toMatch(/trust\.returns {2}advice/u);
    expect(result.out).toMatch(/product-to-checkout {2}open → add_to_cart → checkout/u);
  });

  it("prints JSON for a tool to read", async () => {
    const result = await run(["pack", "check", REAL_PACK, "--json"]);
    const summary = JSON.parse(result.out) as {
      valid: boolean;
      rules: { id: string }[];
      elements: {
        byType: Record<string, number>;
        list: { id: string; type: string; labelAny: string[] | null; many: boolean }[];
      };
    };
    expect(summary.valid).toBe(true);
    expect(summary.rules.map((rule) => rule.id)).toContain("catalogue.sort");
    expect(summary.elements.byType.link).toBeGreaterThan(0);
    // What a map must hold is in the list: each id with its type and the words it must carry.
    expect(summary.elements.list.find((element) => element.id === "checkout.items")).toMatchObject({
      type: "money",
      many: true,
    });
    expect(summary.elements.list).toHaveLength(
      Object.values(summary.elements.byType).reduce((a, b) => a + b, 0),
    );
  });

  it("is a finding, exit 1, when a file is wrong, and names the file, the rule and the line", async () => {
    const dir = copyOfPack({
      "rules/checkout.vat.yaml":
        "id: checkout.vat\ntitle: { ar: x, en: y }\nneeds: [no.such]\nmeasure: no.such\nexpect: { equals: 1 }\nseverity: blocker\n",
    });
    const result = await run(["pack", "check", dir]);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/^Invalid: .*checkout\.vat\.yaml:\d+: rule checkout\.vat: /u);
    const json = JSON.parse((await run(["pack", "check", dir, "--json"])).out) as {
      valid: boolean;
      error: string;
    };
    expect(json.valid).toBe(false);
  });

  it("cannot start, exit 2, when there is no such pack", async () => {
    const result = await run(["pack", "check", "no-such-pack"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/No rule pack folder was found/u);
  });

  it("takes exactly one pack and only the word check", () => {
    expect(parseCommand(["pack", "check"])).toMatchObject({ command: "error" });
    expect(parseCommand(["pack", "check", "a", "b"])).toMatchObject({ command: "error" });
    expect(parseCommand(["pack", "list", "a"])).toMatchObject({ command: "error" });
    expect(parseCommand(["pack", "check", "sa-commerce"])).toMatchObject({
      command: "pack-check",
      args: { pack: "sa-commerce", json: false },
    });
  });
});
