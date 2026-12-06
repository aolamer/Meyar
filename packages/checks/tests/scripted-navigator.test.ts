import { describe, expect, it } from "vitest";
import {
  elementsIn,
  type MissionSteps,
  ScriptedNavigator,
  type ScriptedNavigatorOptions,
  type ScriptStep,
} from "../src/agent/scripted-navigator.js";
import type { MissionBrief, Observation } from "../src/agent/types.js";
import { BudgetMeter } from "../src/llm/budget.js";
import { betaUsage } from "./helpers/beta-usage.js";

const SHOP = [
  '- heading "متجر تجريبي" [level=1] [ref=e1]',
  '- button "أضف إلى السلة" [ref=e2]',
  '- textbox "البحث" [ref=e3]',
  '- link "الدفع" [ref=e4]:',
  "  - /url: /checkout",
  "- iframe [ref=e5]:",
  '  - textbox "اسم حامل البطاقة" [ref=f1e2]',
  '- button "Say \\"hi\\"" [ref=e6]',
  "- paragraph [ref=e7]: 115.00 ر.س",
  '- combobox "الترتيب" [ref=e8]',
  "- text: no reference on this line",
].join("\n");

const BRIEF: MissionBrief = {
  mission: "product",
  goal: "Add the product to the cart",
  turnCap: 10,
};

const CAPPED_LIMITS = { maxCostUsd: 4, maxMinutes: 15, maxTokens: null };

function meter(maxCostUsd = 4): BudgetMeter {
  return new BudgetMeter({
    model: "claude-opus-5-5",
    limits: { ...CAPPED_LIMITS, maxCostUsd },
  });
}

function navigatorWith(
  steps: readonly ScriptStep[],
  overrides: Partial<ScriptedNavigatorOptions> = {},
): ScriptedNavigator {
  return new ScriptedNavigator({
    steps,
    request: { estimatedInputTokens: 1000, maxOutputTokens: 100 },
    model: "claude-opus-5-5",
    response: betaUsage({ input_tokens: 1000, output_tokens: 100 }),
    ...overrides,
  });
}

function snapshot(text: string): Observation {
  return { kind: "snapshot", text, screenshot: null };
}

// The element lines of a store's checkout, in the format of its AI-mode snapshot.
const CHECKOUT = [
  '- link "التمور" [ref=e10] [cursor=pointer]:',
  "  - /url: /category/dates",
  "- generic [ref=f2e13]:",
  "  - term [ref=f2e14]: الشحن",
  "  - definition [ref=f2e15]: 25.00 ر.س",
  "  - term [ref=f2e16]: ضريبة القيمة المضافة (15%) مشمولة",
  "  - definition [ref=f2e17]: 26.87 ر.س",
  "  - term [ref=f2e18]: الإجمالي",
  "  - definition [ref=f2e19]: 206.00 ر.س",
  '- link "إتمام الشراء" [ref=e30] [cursor=pointer]',
].join("\n");

describe("snapshot elements", () => {
  it("reads the role, accessible name, inline text and ref of every element that has a ref", () => {
    expect(elementsIn(SHOP)).toEqual([
      { ref: "e1", role: "heading", name: "متجر تجريبي", text: "" },
      { ref: "e2", role: "button", name: "أضف إلى السلة", text: "" },
      { ref: "e3", role: "textbox", name: "البحث", text: "" },
      { ref: "e4", role: "link", name: "الدفع", text: "" },
      { ref: "e5", role: "iframe", name: "", text: "" },
      { ref: "f1e2", role: "textbox", name: "اسم حامل البطاقة", text: "" },
      { ref: "e6", role: "button", name: 'Say "hi"', text: "" },
      { ref: "e7", role: "paragraph", name: "", text: "115.00 ر.س" },
      { ref: "e8", role: "combobox", name: "الترتيب", text: "" },
    ]);
  });

  it("reads the inline text after the colon, quoted or not, and leaves it empty when there is none", () => {
    const prices = [
      "- generic [ref=f2e13]:",
      "  - term [ref=f2e14]: ضريبة القيمة المضافة (15%) مشمولة",
      "  - definition [ref=f2e15]: 10.83 ر.س",
      '- link "قهوة" [ref=e20]: "مختارة"',
      '- link "التمور" [ref=e21] [cursor=pointer]:',
    ].join("\n");
    expect(elementsIn(prices)).toEqual([
      { ref: "f2e13", role: "generic", name: "", text: "" },
      { ref: "f2e14", role: "term", name: "", text: "ضريبة القيمة المضافة (15%) مشمولة" },
      { ref: "f2e15", role: "definition", name: "", text: "10.83 ر.س" },
      { ref: "e20", role: "link", name: "قهوة", text: "مختارة" },
      { ref: "e21", role: "link", name: "التمور", text: "" },
    ]);
  });
});

describe("ScriptedNavigator targets after a label", () => {
  it("reports the first element with the role that follows the element named by afterText", async () => {
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "amounts",
        targets: [
          {
            role: "vat",
            elementRole: "definition",
            afterText: "ضريبة القيمة المضافة (15%) مشمولة",
          },
        ],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(CHECKOUT))).toEqual({
      kind: "tools",
      requests: [{ name: "report", kind: "amounts", refs: [{ ref: "f2e17", role: "vat" }] }],
    });
  });

  it("reports several amounts in one answer, each after its own label", async () => {
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "amounts",
        targets: [
          { role: "shipping", elementRole: "definition", afterText: "الشحن" },
          {
            role: "vat",
            elementRole: "definition",
            afterText: "ضريبة القيمة المضافة (15%) مشمولة",
          },
          { role: "total", elementRole: "definition", afterText: "الإجمالي" },
        ],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(CHECKOUT))).toEqual({
      kind: "tools",
      requests: [
        {
          name: "report",
          kind: "amounts",
          refs: [
            { ref: "f2e15", role: "shipping" },
            { ref: "f2e17", role: "vat" },
            { ref: "f2e19", role: "total" },
          ],
        },
      ],
    });
  });

  it("does not pick an element with the role that comes before the label", async () => {
    const before = `- definition [ref=e40]: 9.99 ر.س\n${CHECKOUT}`;
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "amounts",
        targets: [{ role: "shipping", elementRole: "definition", afterText: "الشحن" }],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(before))).toEqual({
      kind: "tools",
      requests: [{ name: "report", kind: "amounts", refs: [{ ref: "f2e15", role: "shipping" }] }],
    });
  });

  it("takes the later element with the role when nth is given", async () => {
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "amounts",
        targets: [{ role: "total", elementRole: "definition", afterText: "الشحن", nth: 1 }],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(CHECKOUT))).toEqual({
      kind: "tools",
      requests: [{ name: "report", kind: "amounts", refs: [{ ref: "f2e17", role: "total" }] }],
    });
  });

  it("finds the label by its accessible name as well as by its inline text", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "link", afterText: "التمور", intent: "to checkout" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(CHECKOUT))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e30", intent: "to checkout" }],
    });
  });

  it("ends with not_found when no element carries the afterText", async () => {
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "amounts",
        targets: [{ role: "fee", elementRole: "definition", afterText: "الخصم" }],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(CHECKOUT))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_found" }],
    });
  });

  it("ends with not_observable when two elements carry the afterText, rather than picking one", async () => {
    const twice = `${CHECKOUT}\n  - term [ref=f2e50]: الشحن\n  - definition [ref=f2e51]: 0.00 ر.س`;
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "amounts",
        targets: [{ role: "shipping", elementRole: "definition", afterText: "الشحن" }],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(twice))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_observable" }],
    });
  });
});

describe("ScriptedNavigator nth", () => {
  const TWICE = ['- link "التمور" [ref=e10]', '- link "التمور" [ref=e11]'].join("\n");

  it("ends with not_observable when several elements match a name and no nth is given", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "link", name: "التمور", intent: "dates" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(TWICE))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_observable" }],
    });
  });

  it("clicks the match chosen by nth, counting from 0", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "link", name: "التمور", nth: 1, intent: "dates" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(TWICE))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e11", intent: "dates" }],
    });
  });

  it("ends with not_found when nth is beyond the matches", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "link", name: "التمور", nth: 2, intent: "dates" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(TWICE))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_found" }],
    });
  });

  it("keeps a single match working without nth", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "link", name: "التمور", intent: "dates" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(CHECKOUT))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e10", intent: "dates" }],
    });
  });
});

describe("ScriptedNavigator per-mission steps", () => {
  function missionNavigator(missionSteps: MissionSteps): ScriptedNavigator {
    return new ScriptedNavigator({
      missionSteps,
      request: { estimatedInputTokens: 1000, maxOutputTokens: 100 },
      model: "claude-opus-5-5",
      response: betaUsage({ input_tokens: 1000, output_tokens: 100 }),
    });
  }

  it("plays the steps of the mission the brief names", async () => {
    const navigator = missionNavigator({
      recon: [{ kind: "click", elementRole: "button", name: "أضف إلى السلة", intent: "open" }],
      product: [{ kind: "click", elementRole: "textbox", name: "البحث", intent: "search" }],
    });
    navigator.start({ ...BRIEF, mission: "recon" }, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "open" }],
    });
    navigator.start({ ...BRIEF, mission: "product" }, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e3", intent: "search" }],
    });
  });

  it("starts each mission from its first step", async () => {
    const navigator = missionNavigator({
      product: [
        { kind: "click", elementRole: "button", name: "أضف إلى السلة", intent: "add" },
        { kind: "back" },
      ],
    });
    navigator.start({ ...BRIEF, mission: "product" }, meter());
    await navigator.next(snapshot(SHOP));
    navigator.start({ ...BRIEF, mission: "product" }, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "add" }],
    });
  });

  it("refuses to start a mission it has no steps for", () => {
    const navigator = missionNavigator({ product: [] });
    expect(() => navigator.start({ ...BRIEF, mission: "checkout" }, meter())).toThrow(/checkout/);
  });

  it("takes steps or missionSteps, not both and not neither", () => {
    const costs = {
      request: { estimatedInputTokens: 1000, maxOutputTokens: 100 },
      model: "claude-opus-5-5",
      response: betaUsage({ input_tokens: 1000, output_tokens: 100 }),
    };
    const neither = () => new ScriptedNavigator(costs);
    const both = () => new ScriptedNavigator({ ...costs, steps: [], missionSteps: {} });
    expect(neither).toThrow(/steps or missionSteps/);
    expect(both).toThrow(/steps or missionSteps/);
  });
});

describe("ScriptedNavigator steps", () => {
  it("clicks the element with the step's role and name, carrying the intent", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "button", name: "أضف إلى السلة", intent: "add to cart" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "add to cart" }],
    });
  });

  it("types into a field, selects an option, goes back and asks for a picture", async () => {
    const navigator = navigatorWith([
      { kind: "type", elementRole: "textbox", name: "البحث", value: "قميص" },
      { kind: "select", elementRole: "combobox", name: "الترتيب", option: "السعر" },
      { kind: "back" },
      { kind: "look", reason: "check the price" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "type", ref: "e3", value: "قميص" }],
    });
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "select", ref: "e8", option: "السعر" }],
    });
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "back" }],
    });
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "look", reason: "check the price" }],
    });
  });

  it("reports the elements of a step with their roles", async () => {
    const navigator = navigatorWith([
      {
        kind: "report",
        reportKind: "products",
        targets: [{ elementRole: "button", name: "أضف إلى السلة", role: "other" }],
      },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "report", kind: "products", refs: [{ ref: "e2", role: "other" }] }],
    });
  });

  it("ends the mission with not_found when a step's element is absent, rather than guessing", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "button", name: "حذف", intent: "remove" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_found" }],
    });
  });

  it("matches the role as well as the name", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "button", name: "البحث", intent: "search" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_found" }],
    });
  });

  it("ends with not_observable when two elements match, rather than picking one", async () => {
    const twice = `${SHOP}\n- button "أضف إلى السلة" [ref=e9]`;
    const navigator = navigatorWith([
      { kind: "click", elementRole: "button", name: "أضف إلى السلة", intent: "add" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(twice))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "not_observable" }],
    });
  });

  it("ends the mission with the reason of a blocked step", async () => {
    const navigator = navigatorWith([{ kind: "blocked", reason: "login_required" }]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "blocked", reason: "login_required" }],
    });
  });

  it("finishes as done once the steps are used up", async () => {
    const navigator = navigatorWith([]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "done", reason: null }],
    });
  });

  it("carries on with the next step after a refusal, using the last snapshot", async () => {
    const navigator = navigatorWith([
      { kind: "click", elementRole: "button", name: "أضف إلى السلة", intent: "add" },
      { kind: "click", elementRole: "link", name: "الدفع", intent: "to checkout" },
    ]);
    navigator.start(BRIEF, meter());
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "add" }],
    });
    expect(
      await navigator.next({ kind: "refusal", reason: "unsafe_to_continue", screenshot: null }),
    ).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e4", intent: "to checkout" }],
    });
  });
});

describe("ScriptedNavigator budget and judgments", () => {
  it("reserves and settles one request per answer with the configured usage", async () => {
    const budget = meter();
    const navigator = navigatorWith([{ kind: "back" }]);
    navigator.start(BRIEF, budget);
    await navigator.next(snapshot(SHOP));
    // 1000 input tokens at $4 per million and 100 output tokens at $20 per million: 6_000 micro-dollars
    expect(budget.usage()).toMatchObject({
      requests: 1,
      inputTokens: 1000,
      outputTokens: 100,
      estimatedCostUsd: 0.006,
    });
  });

  it("stops with limit_reached when the budget refuses the next request", async () => {
    // Worst case: 1000 prompt tokens at 10 plus 100 output tokens at 25 is 12_500 micro-dollars,
    // above the 1_000 cap
    const budget = meter(0.001);
    const navigator = navigatorWith([{ kind: "back" }]);
    navigator.start(BRIEF, budget);
    expect(await navigator.next(snapshot(SHOP))).toEqual({
      kind: "stopped",
      reason: "limit_reached",
    });
    expect(budget.usage()).toMatchObject({ requests: 0, limitReached: "cost" });
  });

  it("returns scripted judgments by key and nothing for a key it was not given", () => {
    const navigator = navigatorWith([], {
      judgments: { "icon-mirroring": true, "policy-page": "found" },
    });
    expect(navigator.judge("icon-mirroring")).toBe(true);
    expect(navigator.judge("policy-page")).toBe("found");
    expect(navigator.judge("missing")).toBeNull();
    expect(navigator.judge("constructor")).toBeNull();
  });
});
