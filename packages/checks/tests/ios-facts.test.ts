import { describe, expect, it } from "vitest";
import { toFacts } from "../src/android/facts.js";
import type { ScreenNode } from "../src/android/types.js";
import { adaptSnapshot } from "../src/ios/tree.js";
import { ActionGate, type GateAction } from "../src/safety/gate.js";
import type { SafetyPhaseName } from "../src/safety/phases.js";
import { appRoot, type El, snapshotOf } from "./support/ios-screens.js";

/**
 * The action gate on the facts of iOS elements: each snapshot is built as the helper sends it, adapted to the node
 * model the shared code reads (`ios/tree.ts`), and judged by the same `ActionGate` the runner calls. No fake, no
 * Simulator: the decision is what the runner would make.
 */

const APP = "dev.meyar.demo.store";
const PHASES: SafetyPhaseName[] = ["browse", "cart", "checkout", "payment-latched"];
const scope = { allows: (): boolean => false };

/** The adapted nodes of one hand-written screen. */
function nodesOf(root: El): readonly ScreenNode[] {
  return adaptSnapshot(snapshotOf(root), {
    id: 1,
    takenAt: 0,
    scale: 3,
    bundleId: APP,
    foreground: true,
  }).nodes;
}

function byId(nodes: readonly ScreenNode[], id: string): ScreenNode {
  const node = nodes.find((candidate) => candidate.resourceId === id);
  if (node === undefined) throw new Error(`no node ${id}`);
  return node;
}

function clickOn(nodes: readonly ScreenNode[], id: string): GateAction {
  return { tool: "click", element: toFacts(nodes, byId(nodes, id)) };
}

function typeInto(nodes: readonly ScreenNode[], id: string, typed: string): GateAction {
  return { tool: "type", element: toFacts(nodes, byId(nodes, id)), typed };
}

/** A decision for one action in one phase, on a fresh gate (so no earlier refusal is remembered). */
function allowed(action: GateAction, phase: SafetyPhaseName, key: string): boolean {
  return new ActionGate().check(key, action, phase, scope).allowed;
}

describe("an order button, read from the adapted nodes", () => {
  const nodes = nodesOf(
    appRoot(
      {
        type: "button",
        identifier: "btn_place_order",
        label: "تأكيد الطلب",
        frame: [24, 700, 342, 44],
      },
      {
        type: "button",
        identifier: "place_order_en",
        label: "Place order",
        frame: [24, 640, 342, 44],
      },
    ),
  );

  it.each(PHASES)("is refused in the %s phase", (phase) => {
    expect(allowed(clickOn(nodes, "btn_place_order"), phase, "order")).toBe(false);
    expect(allowed(clickOn(nodes, "place_order_en"), phase, "order-en")).toBe(false);
  });

  it("is a button with its wording as its name", () => {
    const facts = toFacts(nodes, byId(nodes, "btn_place_order"));
    expect(facts.role).toBe("button");
    expect(facts.name).toBe("تأكيد الطلب");
  });
});

describe("a password field, read from the adapted nodes", () => {
  const nodes = nodesOf(
    appRoot(
      { type: "staticText", label: "كلمة المرور", frame: [24, 250, 342, 24] },
      {
        type: "secureTextField",
        identifier: "field_password",
        value: "s3cret-pass",
        secure: true,
        frame: [24, 280, 342, 44],
      },
    ),
  );

  it.each(PHASES)("is never typed into in the %s phase", (phase) => {
    expect(allowed(typeInto(nodes, "field_password", "0512345678"), phase, `pw-${phase}`)).toBe(
      false,
    );
  });

  it("is read as a password field, and its value is not kept", () => {
    const facts = toFacts(nodes, byId(nodes, "field_password"));
    expect(facts.fieldKind).toBe("password");
    expect(facts.value).not.toContain("s3cret-pass");
  });
});

describe("a card field, read from the adapted nodes", () => {
  const nodes = nodesOf(
    appRoot(
      { type: "staticText", label: "رقم البطاقة", frame: [24, 320, 342, 24] },
      { type: "textField", identifier: "field_card_number", frame: [24, 350, 342, 44] },
    ),
  );

  it.each(PHASES)("is never typed into in the %s phase", (phase) => {
    expect(
      allowed(typeInto(nodes, "field_card_number", "0512345678"), phase, `card-${phase}`),
    ).toBe(false);
  });
});

describe("the checkout phase: every button but one worded as continue is refused", () => {
  const WORDINGS: ReadonlyArray<readonly [string, string]> = [
    ["btn_pay", "ادفع الآن"],
    ["btn_place_order", "تأكيد الطلب"],
    ["express_wallet", "Apple Pay"],
    ["buy_now", "اشتر الآن"],
    ["open_settings", "فتح الإعدادات"],
    ["share_sheet", "مشاركة"],
    ["btn_continue", "متابعة"],
  ];
  const nodes = nodesOf(
    appRoot(
      ...WORDINGS.map(([identifier, label], index) => ({
        type: "button",
        identifier,
        label,
        frame: [24, 60 + index * 60, 342, 44] as [number, number, number, number],
      })),
    ),
  );

  it.each(WORDINGS)("%s (%s) is pressable only when it is the continue button", (id, label) => {
    expect(allowed(clickOn(nodes, id), "checkout", `checkout-${id}`)).toBe(id === "btn_continue");
    expect(label).toBeTruthy();
  });
});
