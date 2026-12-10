import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedRule, loadPack } from "../src/pack/load.js";
import { normalizeProfile, type Profile, type Stage } from "../src/profile.js";
import { evaluateRule } from "../src/run/evaluate.js";
import type { Observation, RuleResult, StaleWhy } from "../src/run/types.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function packWith(changes: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-engine-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  for (const [name, content] of Object.entries(changes)) {
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

const PACK = loadPack(REAL_PACK);
const BLANK_PROFILE: Profile = normalizeProfile({ countries: ["SA"] });

function ruleOf(id: string, pack = PACK): LoadedRule {
  const rule = pack.rules.find((candidate) => candidate.id === id);
  if (rule === undefined) throw new Error(`no rule ${id}`);
  return rule;
}

interface Scene {
  /** Values read from the page. */
  readonly read?: Readonly<Record<string, number>>;
  /** Elements the developer confirmed absent. */
  readonly absent?: readonly string[];
  /** Elements the page no longer matches, and why. */
  readonly stale?: Readonly<Record<string, StaleWhy>>;
  /** Elements the map does not hold. */
  readonly unmapped?: readonly string[];
  readonly profile?: Partial<Profile>;
}

/** Decides a rule against a described page, with no browser. */
function decide(rule: LoadedRule, scene: Scene, pack = PACK): RuleResult {
  const elements: MeyarMap["elements"] = {};
  const seen = new Map<string, Observation>();
  const everything = [
    ...Object.keys(scene.read ?? {}),
    ...(scene.absent ?? []),
    ...Object.keys(scene.stale ?? {}),
  ];
  for (const id of everything) {
    if (scene.absent?.includes(id)) {
      elements[id] = { page: "checkout", state: "absent", confirmed: "2026-12-06" };
      continue;
    }
    elements[id] = { page: "checkout", find: { css: "x" } };
    const why = scene.stale?.[id];
    seen.set(
      id,
      why === undefined
        ? { state: "found", value: scene.read?.[id] ?? null, readings: {} }
        : { state: "stale", why },
    );
  }
  for (const id of scene.unmapped ?? []) delete elements[id];
  return evaluateRule(rule, {
    map: { version: 1, elements },
    constants: pack.constants,
    profile: { ...BLANK_PROFILE, ...scene.profile },
    observations: new Map([["checkout", seen]]),
    blocking: null,
  });
}

const CLEAN = { "checkout.total": 83, "checkout.vat": 10.83, "checkout.items": 58 } as const;
const SHIPPING = { "checkout.shipping": 25 } as const;
const NO_EXTRAS = ["checkout.fees", "checkout.discount"] as const;

describe("the three VAT rules keep every case of the old VAT check", () => {
  const vat = ruleOf("checkout.vat");
  const included = ruleOf("checkout.prices-include-vat");
  const shown = ruleOf("checkout.vat-shown");

  it("passes when the VAT is 15/115 of the total and the total equals the prices", () => {
    const scene = { read: { ...CLEAN, ...SHIPPING }, absent: NO_EXTRAS };
    expect(decide(vat, scene).status).toBe("pass");
    expect(decide(included, scene).status).toBe("pass");
  });

  it("fails when the amount charged is the shown prices plus VAT on top", () => {
    const scene = {
      read: { "checkout.total": 95.45, "checkout.vat": 12.45, "checkout.items": 58, ...SHIPPING },
      absent: NO_EXTRAS,
    };
    const result = decide(included, scene);
    expect(result.status).toBe("fail");
    expect(result.measured?.value).toBe(95.45);
    expect(result.expected?.comparison).toBe("not_equals");
    expect(result.expected?.value).toBeCloseTo(95.45, 2);
  });

  it("fails when the VAT line matches neither calculation, with both amounts", () => {
    const result = decide(ruleOf("checkout.vat"), {
      read: { ...CLEAN, "checkout.vat": 9, ...SHIPPING },
      absent: NO_EXTRAS,
    });
    expect(result.status).toBe("fail");
    expect(result.measured?.value).toBe(9);
    expect(result.expected?.value).toBeCloseTo(10.826, 3);
  });

  it("is not applicable, and does not fail, with no VAT line and no registration", () => {
    const scene = { read: { "checkout.total": 83 }, absent: ["checkout.vat"] };
    const result = decide(vat, scene);
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("confirmed_absent");
    expect(decide(shown, scene).status).toBe("not_applicable");
    expect(decide(shown, scene).reason).toBe("not_in_profile");
  });

  it("fails a store declared VAT-registered that shows no VAT line", () => {
    const result = decide(shown, {
      read: { "checkout.total": 83 },
      absent: ["checkout.vat"],
      profile: { flags: ["vat_registered"] },
    });
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({ element: "checkout.vat", value: 0, as: "present" });
    expect(result.expected).toEqual({ comparison: "equals", value: 1, tolerance: 0 });
  });

  it("passes a registered store that shows its VAT line", () => {
    const result = decide(shown, {
      read: { "checkout.vat": 10.83 },
      profile: { flags: ["vat_registered"] },
    });
    expect(result.status).toBe("pass");
    expect(result.measured?.value).toBe(1);
  });

  it("does not judge a VAT line that reads zero", () => {
    const result = decide(vat, {
      read: { ...CLEAN, "checkout.vat": 0, ...SHIPPING },
      absent: NO_EXTRAS,
    });
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("zero_value");
  });

  it("gives map stale, not a verdict, for two VAT lines, a missing total, an unreadable amount or a wrong label", () => {
    for (const why of [
      "element_ambiguous",
      "element_not_found",
      "unreadable_value",
      "guard_failed",
    ] as const) {
      const result = decide(vat, {
        read: { "checkout.total": 83 },
        stale: { "checkout.vat": why },
      });
      expect(result.status, why).toBe("map_stale");
      expect(result.reason).toBe(why);
      expect(result.elements).toEqual(["checkout.vat"]);
    }
    const noTotal = decide(vat, {
      read: { "checkout.vat": 10.83 },
      stale: { "checkout.total": "element_not_found" },
    });
    expect(noTotal.status).toBe("map_stale");
  });

  it("says could not test, not fail, when an element was never mapped", () => {
    const result = decide(vat, { read: { "checkout.vat": 10.83 }, unmapped: ["checkout.total"] });
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("not_mapped");
  });

  it("passes with shipping, fees and discounts that make the total", () => {
    // 58 + 25 + 5 - 10 = 78
    const scene = {
      read: {
        "checkout.items": 58,
        "checkout.shipping": 25,
        "checkout.fees": 5,
        "checkout.discount": -10,
        "checkout.total": 78,
        "checkout.vat": 10.17,
      },
    };
    expect(decide(included, scene).status).toBe("pass");
    expect(decide(vat, scene).status).toBe("pass");
    // The same cart with VAT charged on top of the discounted prices is caught.
    const onTop = { read: { ...scene.read, "checkout.total": 89.7 } };
    expect(decide(included, onTop).status).toBe("fail");
  });

  it("accepts a difference of up to 0.05 and no more", () => {
    const base = { ...CLEAN, ...SHIPPING };
    expect(
      decide(vat, { read: { ...base, "checkout.vat": 10.87 }, absent: NO_EXTRAS }).status,
    ).toBe("pass");
    expect(
      decide(vat, { read: { ...base, "checkout.vat": 10.89 }, absent: NO_EXTRAS }).status,
    ).toBe("fail");
  });

  it("counts a missing shipping line as an error unless the developer confirmed it absent", () => {
    const unconfirmed = decide(included, {
      read: { ...CLEAN },
      absent: NO_EXTRAS,
      unmapped: ["checkout.shipping"],
    });
    expect(unconfirmed.status).toBe("could_not_test");
    expect(unconfirmed.elements).toEqual(["checkout.shipping"]);
    const confirmed = decide(included, {
      read: { ...CLEAN, "checkout.total": 58, "checkout.items": 58 },
      absent: ["checkout.shipping", ...NO_EXTRAS],
    });
    expect(confirmed.status).toBe("pass");
  });
});

describe("severity, applicability and scoring come from the rule file", () => {
  const RULE = (extra: string) => `id: checkout.total-positive
title:
  ar: الإجمالي أكبر من الصفر
  en: The total is more than zero
needs: [checkout.total]
measure: checkout.total
expect:
  at_least: 0.01
${extra}`;
  const load = (extra: string) => {
    const pack = loadPack(packWith({ "rules/checkout.total-positive.yaml": RULE(extra) }));
    return { pack, rule: ruleOf("checkout.total-positive", pack) };
  };
  const SCENE = { read: { "checkout.total": 83 } };

  it("lets the stage change the severity", () => {
    const { pack, rule } = load("severity: blocker\nseverity_by_stage:\n  prototype: advice\n");
    const at = (stage: Stage | null) =>
      decide(rule, { ...SCENE, profile: { stage } }, pack).severity;
    expect(at("prototype")).toBe("advice");
    expect(at("pre_launch")).toBe("blocker");
    expect(at("live")).toBe("blocker");
    expect(at(null)).toBe("blocker");
  });

  it("applies only to the stages, countries and flags it names", () => {
    const { pack, rule } = load(
      "severity: advice\napplies_to:\n  countries: [SA]\n  stages: [live]\n  flags: [sells_food]\n",
    );
    const status = (profile: Partial<Profile>) => decide(rule, { ...SCENE, profile }, pack).status;
    expect(status({ stage: "live", flags: ["sells_food"] })).toBe("pass");
    expect(status({ stage: "live", flags: [] })).toBe("not_applicable");
    expect(status({ stage: "prototype", flags: ["sells_food"] })).toBe("not_applicable");
    // A project that did not state its stage is not skipped: a legal check is never dropped by a blank.
    expect(status({ stage: null, flags: ["sells_food"] })).toBe("pass");
    expect(status({ stage: "live", flags: ["sells_food"], countries: ["AE"] })).toBe(
      "not_applicable",
    );
  });

  it("reads a rule that measures the presence of a text element", () => {
    const pack = loadPack(
      packWith({
        "elements.yaml": `${fs.readFileSync(path.join(REAL_PACK, "elements.yaml"), "utf8")}  trust.contact:\n    type: text\n    label_any: [تواصل, contact]\n`,
        "explore.yaml": fs
          .readFileSync(path.join(REAL_PACK, "explore.yaml"), "utf8")
          .replace("\nelements:\n", "\nelements:\n  trust.contact: { page: checkout }\n"),
        "rules/trust.contact.yaml": `id: trust.contact
title:
  ar: وسيلة التواصل ظاهرة
  en: A way to get in touch is shown
needs: [trust.contact]
measure:
  element: trust.contact
  as: present
expect:
  equals: 1
severity: advice
`,
      }),
    );
    const rule = ruleOf("trust.contact", pack);
    expect(decide(rule, { read: {}, absent: ["trust.contact"] }, pack).status).toBe("fail");
    // A text element reads no number; it is simply on the page.
    const map: MeyarMap = {
      version: 1,
      elements: { "trust.contact": { page: "home", find: { css: "a" } } },
    };
    const result = evaluateRule(rule, {
      map,
      constants: pack.constants,
      profile: BLANK_PROFILE,
      observations: new Map([
        [
          "home",
          new Map<string, Observation>([
            ["trust.contact", { state: "found", value: null, readings: {} }],
          ]),
        ],
      ]),
      blocking: null,
    });
    expect(result.status).toBe("pass");
  });
});

describe("rule files that the engine refuses", () => {
  const BASE = `id: checkout.total-positive
title:
  ar: الإجمالي أكبر من الصفر
  en: The total is more than zero
needs: [checkout.total]
measure: checkout.total
expect:
  at_least: 0.01
severity: advice
`;
  function failure(rule: string, elements?: string): FileError {
    const files: Record<string, string> = { "rules/checkout.total-positive.yaml": rule };
    if (elements !== undefined) files["elements.yaml"] = elements;
    try {
      loadPack(packWith(files));
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      return error as FileError;
    }
    throw new Error("The pack loaded, but it should have been refused");
  }
  const elementsText = () => fs.readFileSync(path.join(REAL_PACK, "elements.yaml"), "utf8");

  it("refuses presence with an if_absent, because presence decides absence itself", () => {
    const text = BASE.replace(
      "needs: [checkout.total]\nmeasure: checkout.total",
      "needs:\n  - element: checkout.total\n    if_absent: zero\nmeasure:\n  element: checkout.total\n  as: present",
    );
    expect(failure(text).message).toMatch(/decides absence itself/u);
  });

  it("refuses an if_absent of zero on an element that is not money", () => {
    const text = BASE.replace(
      "needs: [checkout.total]",
      "needs:\n  - checkout.total\n  - element: trust.note\n    if_absent: zero",
    );
    const elements = `${elementsText()}  trust.note:\n    type: text\n`;
    expect(failure(text, elements).message).toMatch(/not money/u);
  });

  it("refuses many on an action, an applies_to with nothing in it and an unknown stage", () => {
    const action = elementsText().replace(
      "cart.checkout:\n    type: action",
      "cart.checkout:\n    type: action\n    many: true",
    );
    expect(failure(BASE, action).message).toMatch(/many applies to money and text/u);
    expect(failure(`${BASE}applies_to: {}\n`).message).toMatch(/at least one of/u);
    expect(failure(`${BASE}severity_by_stage:\n  someday: advice\n`).message).toMatch(
      /someday|stage/u,
    );
    expect(failure(`${BASE}applies_to:\n  flags: [Not-Valid]\n`).message).toMatch(/lower-case/u);
  });

  it("refuses an element listed twice", () => {
    const text = BASE.replace("needs: [checkout.total]", "needs: [checkout.total, checkout.total]");
    expect(failure(text).message).toMatch(/listed twice/u);
  });
});
