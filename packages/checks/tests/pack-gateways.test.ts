import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the real pack with some files replaced; a value of null deletes the file. */
function packWith(changes: Record<string, string | null>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-gateways-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  for (const [name, content] of Object.entries(changes)) {
    const target = path.join(dir, name);
    if (content === null) fs.rmSync(target);
    else fs.writeFileSync(target, content);
  }
  return dir;
}

/** The refusal a pack gives when its gateways.yaml is replaced; the test fails if the pack loads. */
function refusal(gateways: readonly unknown[]): FileError {
  // JSON is YAML, so a fixture can be written as data and the loader reads it as the file.
  const dir = packWith({ "gateways.yaml": JSON.stringify({ version: 1, gateways }) });
  try {
    loadPack(dir);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("The pack loaded, but gateways.yaml should have been refused");
}

// Published test numbers, copied from the saved documents (the numbers in their text, not from memory).
// Moyasar: "Card Info" of its documentation, saved as moy_full.txt from its llms-full.txt, 2026-12-13.
// Tap: "Test Cards Numbers" of developers.tap.company/reference/testing-cards, saved as tap-cards.md, 2026-12-13.
const MOYASAR_DOC_NUMBERS = [
  "4201320111111010",
  "4201320000013020",
  "4201320000311101",
  "4201320131000508",
  "4201321234411220",
  "4201322267774310",
  "4201326324640570",
  "4201321144311528",
  "4111118250252531",
  "4111114005765430",
  "4111111111111111",
  "4111113343111067",
  "4111116611600661",
  "4111112205628150",
  "4111115784228433",
  "4111115620358287",
  "4123120000000000",
  "4123120001090000",
  "4123450131000508",
  "4123120001090109",
  "4123128518640738",
  "4123123033308648",
  "4123125276780003",
  "5421080101000000",
  "5105105105105100",
  "5457210001000092",
  "5204010101000000",
  "5204730000002514",
  "5105107550274126",
  "5105106475101067",
  "5105107304607225",
  "340000000900000",
  "371111111111114",
  "340033000000000",
  "340012340501000",
  "340033000000133",
  "340000018441278",
  "340000753060788",
  "340000418501838",
  "6200000000000005",
  "6200000000000013",
  "6200000000000021",
  "6200000000000039",
  "6200000000000047",
  "6200000000000054",
  "6200000000000062",
  "6200000000000070",
];

const TAP_DOC_NUMBERS = [
  "8888880000000001",
  "8888880000000002",
  "8888880000000001",
  "4600410123456789",
  "7777770123456789",
  "1111110123456789",
  "4215375500883243",
  "4712580028965277",
  "5318012475972742",
  "6690109000011016",
  "6690109000011008",
  "6690109000011032",
  "6690109000011057",
  "5123450000000008",
  "5111111111111118",
  "4508750015741019",
  "4012000033330026",
  "4440000009900010",
  "4440000042200014",
  "4440000042200022",
  "345678901234564",
  "371449635398431",
  "4464040000000007",
  "5588480000000003",
  "4837915060379278",
];

/** The six Visa numbers whose page reports a 3-D Secure error: they are left out (research 23). */
const MOYASAR_3DS_ERRORS = [
  "4111118250252531",
  "4111113343111067",
  "4111116611600661",
  "4111112205628150",
  "4111115784228433",
  "4111115620358287",
];

const SOURCE = "https://docs.example.com/test-cards";
const READ = "2026-12-13";
const CARD = {
  number: "4111111111111111",
  result: "succeeds",
  three_d_secure: "not_said",
  brand: "visa",
  published: true,
  source: SOURCE,
  read: READ,
};
const GATEWAY = {
  id: "demo",
  name: "Demo gateway",
  handover_only: false,
  evidence: {
    hosts: ["pay.example.com"],
    test_key: { prefix: "pk_test_", least_length: 32 },
    live_key: { prefix: "pk_live_", least_length: 32 },
    frame: null,
    source: SOURCE,
    read: READ,
  },
  cards: [CARD],
  codes: [],
  sources: [{ url: SOURCE, read: READ }],
};

function gatewayWith(changes: Record<string, unknown>): Record<string, unknown> {
  return { ...GATEWAY, ...changes };
}

describe("the real packs/sa-commerce/gateways.yaml", () => {
  const gateways = loadPack(REAL_PACK).gateways ?? [];
  const byId = (id: string) => gateways.find((gateway) => gateway.id === id);

  it("loads, with the four gateways in file order", () => {
    expect(gateways.map((gateway) => gateway.id)).toEqual(["moyasar", "tap", "paymob", "hyperpay"]);
  });

  it("hands Paymob and HyperPay over, with a reason, and gives them no cards", () => {
    for (const id of ["paymob", "hyperpay"]) {
      const gateway = byId(id);
      expect(gateway?.handover_only).toBe(true);
      expect(gateway?.why?.length ?? 0).toBeGreaterThan(0);
      expect(gateway?.cards).toEqual([]);
    }
  });

  it("publishes every card, of the four brands only, each found in the saved document", () => {
    const brands = new Set(["mada", "visa", "mastercard", "american_express"]);
    const moyasar = byId("moyasar")?.cards ?? [];
    const tap = byId("tap")?.cards ?? [];
    for (const card of moyasar) {
      expect(card.published).toBe(true);
      expect(brands.has(card.brand)).toBe(true);
      expect(MOYASAR_DOC_NUMBERS).toContain(card.number);
    }
    for (const card of tap) {
      expect(card.published).toBe(true);
      expect(brands.has(card.brand)).toBe(true);
      expect(TAP_DOC_NUMBERS).toContain(card.number);
    }
  });

  it("has no Moyasar card for a 3-D Secure error, and reads the APPROVED ones as succeeding", () => {
    const moyasar = byId("moyasar")?.cards ?? [];
    for (const number of MOYASAR_3DS_ERRORS) {
      expect(moyasar.map((card) => card.number)).not.toContain(number);
    }
    const succeeds = moyasar
      .filter((card) => card.result === "succeeds")
      .map((card) => card.number);
    expect(succeeds.sort()).toEqual(
      [
        "4201320111111010",
        "4111111111111111",
        "4111114005765430",
        "5421080101000000",
        "340000000900000",
      ].sort(),
    );
  });

  it("takes anything that begins like a live key as one, however short", () => {
    for (const gateway of loadPack(REAL_PACK).gateways ?? []) {
      const live = gateway.evidence.live_key;
      if (live === undefined) continue;
      expect(live.least_length, gateway.id).toBe(live.prefix.length + 1);
    }
  });

  it("gives Tap one approved and one declined entry per card, by expiry date and code", () => {
    const tap = byId("tap")?.cards ?? [];
    const numbers = [...new Set(tap.map((card) => card.number))];
    expect(numbers).toHaveLength(11);
    for (const number of numbers) {
      const pairs = tap.filter((card) => card.number === number);
      const amex = pairs[0]?.brand === "american_express";
      const cvc = amex ? "1000" : "100";
      expect(pairs.map((card) => [card.expiry, card.cvc, card.result]).sort()).toEqual(
        [
          ["01/39", cvc, "succeeds"],
          ["05/22", cvc, "declined"],
        ].sort(),
      );
    }
  });

  it("publishes no one-time code for any of the four, so each codes list is empty", () => {
    for (const gateway of gateways) expect(gateway.codes).toEqual([]);
  });

  it("loads a pack without gateways.yaml, with no gateways", () => {
    const dir = packWith({ "gateways.yaml": null });
    expect(loadPack(dir).gateways).toEqual([]);
  });

  it("loads a gateway from a pack that the test makes, so a test can add its own gateway", () => {
    const dir = packWith({
      "gateways.yaml": JSON.stringify({ version: 1, gateways: [GATEWAY] }),
    });
    expect(loadPack(dir).gateways?.map((gateway) => gateway.id)).toEqual(["demo"]);
  });
});

describe("gateways.yaml refusals", () => {
  it("refuses a card that is not marked as published", () => {
    const error = refusal([gatewayWith({ cards: [{ ...CARD, published: false }] })]);
    expect(error.message).toMatch(/published/u);
  });

  it("refuses a card number that fails the check digit", () => {
    const error = refusal([gatewayWith({ cards: [{ ...CARD, number: "4111111111111112" }] })]);
    expect(error.message).toMatch(/check digit/u);
  });

  it("refuses the same number, date and code twice in one gateway", () => {
    const error = refusal([gatewayWith({ cards: [CARD, { ...CARD, result: "declined" }] })]);
    expect(error.message).toMatch(/twice/u);
  });

  it("accepts the same number with another date, since a gateway may read the date", () => {
    const other = { ...CARD, result: "declined", expiry: "05/22", cvc: "100" };
    const timed = { ...CARD, expiry: "01/39", cvc: "100" };
    const dir = packWith({
      "gateways.yaml": JSON.stringify({
        version: 1,
        gateways: [gatewayWith({ cards: [timed, other] })],
      }),
    });
    expect(loadPack(dir).gateways?.[0]?.cards).toHaveLength(2);
  });

  it("refuses a card number typed anywhere but in cards", () => {
    const error = refusal([gatewayWith({ name: "Demo 4111111111111111" })]);
    expect(error.message).toMatch(/card number/u);
  });

  it("refuses a card on a gateway that is handed over", () => {
    const error = refusal([
      gatewayWith({ handover_only: true, why: "Its page could not be read." }),
    ]);
    expect(error.message).toMatch(/handover/u);
  });

  it("refuses a handover gateway with no reason, and a reason on a gateway that is not handed over", () => {
    const noWhy = refusal([gatewayWith({ handover_only: true, cards: [] })]);
    expect(noWhy.message).toMatch(/why/u);
    const stray = refusal([gatewayWith({ why: "Not needed." })]);
    expect(stray.message).toMatch(/why/u);
  });

  it("refuses a field the schema does not know", () => {
    const error = refusal([gatewayWith({ note: "Checked." })]);
    expect(error.message).toMatch(/Unrecognized/u);
  });

  it("refuses a source that is not an https address", () => {
    const error = refusal([
      gatewayWith({ sources: [{ url: "http://docs.example.com/x", read: READ }] }),
    ]);
    expect(error.message).toMatch(/https/u);
  });

  it("refuses a read date that is not a date", () => {
    const error = refusal([gatewayWith({ cards: [{ ...CARD, read: "13 December" }] })]);
    expect(error.message).toMatch(/date/u);
  });

  it("refuses a fact whose source is not one the gateway lists", () => {
    const error = refusal([
      gatewayWith({ cards: [{ ...CARD, source: "https://docs.example.com/other" }] }),
    ]);
    expect(error.message).toMatch(/listed/u);
  });

  it("refuses a key prefix that is a pattern rather than a literal", () => {
    const evidence = {
      ...GATEWAY.evidence,
      test_key: { prefix: "pk_(test|live)_", least_length: 32 },
    };
    const error = refusal([gatewayWith({ evidence })]);
    expect(error.message).toMatch(/literal prefix/u);
  });

  it("refuses a key that gives both a length and a least length", () => {
    const evidence = {
      ...GATEWAY.evidence,
      test_key: { prefix: "pk_test_", length: 40, least_length: 32 },
    };
    const error = refusal([gatewayWith({ evidence })]);
    expect(error.message).toMatch(/one of them/u);
  });

  it("refuses a gateway with cards and no test key to show it is in test mode", () => {
    const evidence = { ...GATEWAY.evidence, test_key: undefined };
    const error = refusal([gatewayWith({ evidence })]);
    expect(error.message).toMatch(/test_key/u);
  });

  it("refuses two gateways with one id", () => {
    const error = refusal([GATEWAY, { ...GATEWAY, cards: [] }]);
    expect(error.message).toMatch(/twice/u);
  });
});
