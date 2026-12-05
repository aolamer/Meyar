import { describe, expect, it } from "vitest";
import {
  elementsIn,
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

describe("snapshot elements", () => {
  it("reads the role, accessible name and ref of every element that has a ref", () => {
    expect(elementsIn(SHOP)).toEqual([
      { ref: "e1", role: "heading", name: "متجر تجريبي" },
      { ref: "e2", role: "button", name: "أضف إلى السلة" },
      { ref: "e3", role: "textbox", name: "البحث" },
      { ref: "e4", role: "link", name: "الدفع" },
      { ref: "e5", role: "iframe", name: "" },
      { ref: "f1e2", role: "textbox", name: "اسم حامل البطاقة" },
      { ref: "e6", role: "button", name: 'Say "hi"' },
      { ref: "e7", role: "paragraph", name: "" },
      { ref: "e8", role: "combobox", name: "الترتيب" },
    ]);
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
