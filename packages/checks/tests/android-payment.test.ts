import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectPaymentOnScreen } from "../src/android/payment.js";
import {
  ADDRESS_PHRASES,
  CARD_FIELD_PHRASES,
  CHOICE_PHRASES,
  HEADING_PHRASES,
  NOT_A_PAYMENT_CARD,
  WHOLE_HEADINGS,
} from "../src/android/payment-words.js";
import type { Bounds, ScreenNode, Snapshot } from "../src/android/types.js";
import type { SafetyPhaseName } from "../src/safety/phases.js";
import { normalizeLabel } from "../src/safety/wordlists.js";

const APP = "dev.meyar.demo.store";
const DISPLAY: Bounds = { left: 0, top: 0, right: 1080, bottom: 2400 };
const OFF_SCREEN: Bounds = { left: 5000, top: 5000, right: 5100, bottom: 5100 };

interface Spec {
  readonly cls?: string;
  readonly text?: string;
  readonly id?: string;
  readonly desc?: string;
  readonly hint?: string;
  readonly clickable?: boolean;
  readonly password?: boolean;
  readonly pkg?: string;
  readonly bounds?: Bounds;
  readonly children?: readonly Spec[];
}

/** Builds dump-shaped nodes from a small tree, in dump order: the root is the display. */
function screen(root: Spec): Snapshot {
  const nodes: ScreenNode[] = [];
  const add = (spec: Spec, depth: number, parent: number | null): void => {
    const order = nodes.length;
    const childOrders: number[] = [];
    nodes.push({
      order,
      depth,
      parent,
      children: childOrders,
      text: spec.text ?? "",
      resourceId: spec.id ?? "",
      className: spec.cls ?? "android.view.View",
      package: spec.pkg ?? APP,
      contentDesc: spec.desc ?? "",
      hint: spec.hint ?? "",
      checkable: false,
      checked: false,
      clickable: spec.clickable ?? false,
      enabled: true,
      focusable: false,
      focused: false,
      scrollable: false,
      longClickable: false,
      password: spec.password ?? false,
      selected: false,
      bounds: spec.bounds ?? DISPLAY,
      drawingOrder: 0,
    });
    for (const child of spec.children ?? []) {
      childOrders.push(nodes.length);
      add(child, depth + 1, order);
    }
  };
  add({ cls: "android.widget.FrameLayout", pkg: APP, bounds: DISPLAY, ...root }, 0, null);
  return { id: 1, takenAt: 0, activePackage: APP, nodes };
}

const TEXT = "android.widget.TextView";
const EDIT = "android.widget.EditText";
const RADIO = "android.widget.RadioButton";
const BUTTON = "android.widget.Button";

function detect(snap: Snapshot, phase: SafetyPhaseName = "browse") {
  return detectPaymentOnScreen(snap, APP, phase);
}

describe("card fields", () => {
  it("reads a card-number field by its hint and its resource-id as a card field", () => {
    const result = detect(
      screen({ children: [{ cls: EDIT, hint: "رقم البطاقة", id: "field_card_number" }] }),
    );
    expect(result.findings).toEqual(["card-field:label"]);
    expect(result.paymentControls).toBe(true);
    expect(result.checkoutPage).toBe(false);
  });

  it("does not read a one-time-code field alone as a card field", () => {
    const result = detect(
      screen({ children: [{ cls: EDIT, hint: "رمز التحقق", id: "field_otp" }] }),
    );
    expect(result.findings).toEqual([]);
    expect(result.paymentControls).toBe(false);
  });

  it("does not read a password-only field as a card field", () => {
    const result = detect(
      screen({ children: [{ cls: EDIT, password: true, hint: "رقم البطاقة", id: "field_card" }] }),
    );
    expect(result.findings).toEqual([]);
  });
});

describe("checkout address form", () => {
  it("reads two address fields as a checkout page, and the mobile field alone as nothing", () => {
    const result = detect(
      screen({
        children: [
          { cls: TEXT, text: "رقم الجوال" },
          { cls: EDIT, id: "field_mobile" },
          { cls: TEXT, text: "المدينة" },
          { cls: EDIT, id: "field_city" },
          { cls: TEXT, text: "الشارع" },
          { cls: EDIT, id: "field_street" },
        ],
      }),
    );
    expect(result.findings).toEqual(["checkout:address-form"]);
    expect(result.checkoutPage).toBe(true);
    expect(result.paymentControls).toBe(false);
  });

  it("needs two address fields, not one", () => {
    const result = detect(
      screen({
        children: [
          { cls: TEXT, text: "المدينة" },
          { cls: EDIT, id: "field_city" },
        ],
      }),
    );
    expect(result.findings).toEqual([]);
  });
});

describe("pay button", () => {
  it("gives no finding for a clickable pay button alone", () => {
    const result = detect(
      screen({ children: [{ cls: BUTTON, text: "ادفع الآن", clickable: true }] }),
      "browse",
    );
    expect(result.findings).toEqual([]);
    expect(result.paymentControls).toBe(false);
    expect(result.checkoutPage).toBe(false);
  });
});

describe("payment choices", () => {
  it("reads a radio named مدى as a choice in the browse phase", () => {
    const result = detect(screen({ children: [{ cls: RADIO, text: "مدى" }] }), "browse");
    expect(result.findings).toEqual(["choice:mada"]);
    expect(result.paymentControls).toBe(true);
  });

  it("reads a clickable button named مدى as nothing in browse, and as a choice in checkout", () => {
    const button = screen({ children: [{ cls: BUTTON, text: "مدى", clickable: true }] });
    expect(detect(button, "browse").findings).toEqual([]);
    const atCheckout = detect(button, "checkout");
    expect(atCheckout.findings).toEqual(["choice:mada"]);
    expect(atCheckout.paymentControls).toBe(true);
  });

  it("does not read a gift card as a card choice", () => {
    const english = detect(screen({ children: [{ cls: RADIO, text: "Gift card" }] }));
    expect(english.findings).not.toContain("choice:card");
    const arabic = detect(screen({ children: [{ cls: RADIO, text: "بطاقة هدية" }] }));
    expect(arabic.findings).not.toContain("choice:card");
  });

  it("reads a radio named as a card as a card choice", () => {
    const result = detect(screen({ children: [{ cls: RADIO, text: "Credit card" }] }));
    expect(result.findings).toEqual(["choice:card"]);
  });
});

describe("checkout heading", () => {
  it("does not read the cart's clickable checkout button as a heading", () => {
    const result = detect(
      screen({ children: [{ cls: BUTTON, text: "إتمام الشراء", clickable: true }] }),
    );
    expect(result.findings).not.toContain("checkout:heading");
    expect(result.checkoutPage).toBe(false);
  });

  it("does not read the label of a Compose button (a text inside a clickable view) as a heading", () => {
    const result = detect(
      screen({
        children: [
          {
            id: "btn_checkout",
            clickable: true,
            children: [{ cls: TEXT, text: "إتمام الشراء" }],
          },
        ],
      }),
    );
    expect(result.findings).not.toContain("checkout:heading");
    expect(result.checkoutPage).toBe(false);
  });

  it("still reads the heading of a clickable container that holds more than that one text", () => {
    const result = detect(
      screen({
        children: [
          {
            id: "whole_screen",
            clickable: true,
            children: [
              { cls: TEXT, text: "إتمام الشراء" },
              { cls: TEXT, text: "الإجمالي" },
            ],
          },
        ],
      }),
    );
    expect(result.findings).toContain("checkout:heading");
    expect(result.checkoutPage).toBe(true);
  });

  it("reads a plain text إتمام الشراء as a checkout heading", () => {
    const result = detect(screen({ children: [{ cls: TEXT, text: "إتمام الشراء" }] }));
    expect(result.findings).toEqual(["checkout:heading"]);
    expect(result.checkoutPage).toBe(true);
  });
});

describe("scope and visibility", () => {
  it("ignores a node of another package", () => {
    const result = detect(
      screen({ children: [{ cls: RADIO, text: "مدى", pkg: "com.example.other" }] }),
    );
    expect(result.findings).toEqual([]);
  });

  it("ignores an off-screen node", () => {
    const result = detect(
      screen({ children: [{ cls: EDIT, hint: "رقم البطاقة", bounds: OFF_SCREEN }] }),
    );
    expect(result.findings).toEqual([]);
  });

  it("gives no findings for an empty snapshot", () => {
    const empty: Snapshot = { id: 1, takenAt: 0, activePackage: null, nodes: [] };
    expect(detect(empty, "checkout")).toEqual({
      paymentControls: false,
      checkoutPage: false,
      findings: [],
    });
  });
});

describe("drift from the web word lists", () => {
  const webSource = readFileSync(
    path.resolve(import.meta.dirname, "../src/safety/payment-detect.ts"),
    "utf8",
  );

  /** The source of one module constant: from its declaration to the blank line that ends it. */
  function sourceOf(name: string): string {
    const start = webSource.indexOf(`const ${name}`);
    expect(start, `${name} exists in payment-detect.ts`).toBeGreaterThan(-1);
    const end = webSource.indexOf("\n\n", start);
    return webSource.slice(start, end === -1 ? undefined : end);
  }

  /** Every double-quoted word in a block of the web source, as written. */
  function quotedWords(block: string): string[] {
    return [...block.matchAll(/"((?:[^"\\]|\\.)*)"/gu)].map((match) => match[1] ?? "");
  }

  const copies: [string, readonly string[]][] = [
    ["CARD_FIELD_PHRASES", CARD_FIELD_PHRASES],
    ["NOT_A_PAYMENT_CARD", NOT_A_PAYMENT_CARD],
    ["ADDRESS_PHRASES", ADDRESS_PHRASES],
    ["HEADING_PHRASES", HEADING_PHRASES],
    ["WHOLE_HEADINGS", WHOLE_HEADINGS],
    ["CHOICE_PHRASES", CHOICE_PHRASES.flatMap((choice) => [choice.id, ...choice.phrases])],
  ];

  it.each(copies)(
    "every quoted word of %s in the web source is in the Android copy",
    (name, copy) => {
      const words = quotedWords(sourceOf(name));
      expect(words.length).toBeGreaterThan(0);
      for (const word of words) {
        expect(copy, `${name} is missing "${word}"`).toContain(normalizeLabel(word));
      }
    },
  );
});
