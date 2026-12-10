import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDump } from "../src/android/dump.js";
import { fieldKindOf, labelBefore, nameOf, roleOf, toFacts } from "../src/android/facts.js";
import {
  ADDRESS_PHRASES,
  CARD_NAMES,
  CARD_PHRASES,
  EMAIL_PHRASES,
  NAME_PHRASES,
  PHONE_PHRASES,
  SEARCH_NAMES,
  SEARCH_PHRASES,
} from "../src/android/field-words.js";
import type { ScreenNode } from "../src/android/types.js";
import { decide, type ElementFacts, type GateAction } from "../src/safety/gate.js";
import type { SafetyPhaseName } from "../src/safety/phases.js";
import { foldText } from "../src/text/fold.js";
import { readRecorded } from "./support/recorded.js";

const APP = "dev.meyar.demo.store";
const PHASES: SafetyPhaseName[] = ["browse", "cart", "checkout", "payment-latched"];
const scope = { allows: (): boolean => false };
const UNSAFE = { allowed: false, reason: "unsafe_to_continue" };
const ALLOWED = { allowed: true };

interface Spec {
  readonly cls: string;
  readonly text?: string;
  readonly id?: string;
  readonly desc?: string;
  readonly hint?: string;
  readonly clickable?: boolean;
  readonly checkable?: boolean;
  readonly password?: boolean;
  readonly children?: readonly Spec[];
}

/** Builds dump-shaped nodes from a small tree: `order` is the index, children follow their parent in document order. */
function build(root: Spec): ScreenNode[] {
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
      className: spec.cls,
      package: APP,
      contentDesc: spec.desc ?? "",
      hint: spec.hint ?? "",
      checkable: spec.checkable ?? false,
      checked: false,
      clickable: spec.clickable ?? false,
      enabled: true,
      focusable: false,
      focused: false,
      scrollable: false,
      longClickable: false,
      password: spec.password ?? false,
      selected: false,
      bounds: { left: 0, top: 0, right: 100, bottom: 100 },
      drawingOrder: 0,
    });
    for (const child of spec.children ?? []) {
      childOrders.push(nodes.length);
      add(child, depth + 1, order);
    }
  };
  add(root, 0, null);
  return nodes;
}

function at(nodes: readonly ScreenNode[], order: number): ScreenNode {
  const node = nodes[order];
  if (node === undefined) throw new Error(`no node ${order}`);
  return node;
}

function byId(nodes: readonly ScreenNode[], id: string): ScreenNode {
  const node = nodes.find((candidate) => candidate.resourceId === id);
  if (node === undefined) throw new Error(`no node ${id}`);
  return node;
}

function facts(nodes: readonly ScreenNode[], node: ScreenNode): ElementFacts {
  return toFacts(nodes, node);
}

const EDIT = "android.widget.EditText";
const TEXT = "android.widget.TextView";
const VIEW = "android.view.View";

/** The recorded `03-tags` dump, parsed as the adb layer parses it. */
function recordedNodes(): readonly ScreenNode[] {
  const text = readRecorded("03-tags/dump.txt");
  const xml = text.slice(0, text.lastIndexOf("</hierarchy>") + "</hierarchy>".length);
  return parseDump(xml, 1, 0).nodes;
}

describe("roles from the recorded dump", () => {
  const nodes = recordedNodes();

  it("reads the tagged field as a text box, the tagged button as a button, the rest as generic", () => {
    expect(roleOf(byId(nodes, "field_mobile"))).toBe("textbox");
    expect(roleOf(byId(nodes, "btn_ok"))).toBe("button");
    expect(roleOf(byId(nodes, "row_first"))).toBe("generic");
    expect(roleOf(byId(nodes, "ping_result"))).toBe("generic");
  });

  it("names the tagged button by its label, which is a child node", () => {
    expect(nameOf(nodes, byId(nodes, "btn_ok"))).toBe("موافق");
    expect(facts(nodes, byId(nodes, "btn_ok")).visibleText).toBe("موافق");
  });

  it("takes the field kind from its resource-id words", () => {
    const field = facts(nodes, byId(nodes, "field_mobile"));
    expect(field.role).toBe("textbox");
    expect(field.fieldKind).toBe("phone");
    expect(field.value).toBe("");
  });

  it("gives a generic row its own text", () => {
    const row = facts(nodes, byId(nodes, "row_first"));
    expect(row.role).toBe("generic");
    expect(row.fieldKind).toBeNull();
    expect(row.name).toBe("الأول");
  });
});

describe("roles for every class in the role table", () => {
  const cases: [string, Partial<Spec>, string][] = [
    [EDIT, {}, "textbox"],
    ["android.widget.AutoCompleteTextView", {}, "textbox"],
    [TEXT, { password: true }, "textbox"],
    ["android.widget.RadioButton", {}, "radio"],
    ["android.widget.CheckBox", {}, "checkbox"],
    ["android.widget.Switch", {}, "switch"],
    ["androidx.appcompat.widget.SwitchCompat", {}, "switch"],
    ["android.widget.ToggleButton", {}, "switch"],
    ["com.example.Tile", { checkable: true }, "checkbox"],
    ["android.widget.Button", {}, "button"],
    ["android.widget.ImageButton", {}, "button"],
    [TEXT, { clickable: true }, "button"],
    [TEXT, {}, "generic"],
  ];
  for (const [cls, extra, expected] of cases) {
    it(`${cls} ${JSON.stringify(extra)} is ${expected}`, () => {
      const nodes = build({ cls, ...extra });
      expect(roleOf(at(nodes, 0))).toBe(expected);
    });
  }

  it("never reads a link: a clickable text is a button", () => {
    const nodes = build({ cls: TEXT, clickable: true, text: "Open" });
    expect(facts(nodes, at(nodes, 0)).role).not.toBe("link");
  });
});

describe("passwords", () => {
  it("are text boxes with an empty value and no text anywhere in the facts", () => {
    const nodes = build({ cls: EDIT, password: true, text: "hunter2-secret" });
    const element = facts(nodes, at(nodes, 0));
    expect(element.role).toBe("textbox");
    expect(element.fieldKind).toBe("password");
    expect(element.value).toBe("");
    expect(JSON.stringify(element)).not.toContain("hunter2-secret");
  });

  it("are named by their content description only", () => {
    const nodes = build({ cls: EDIT, password: true, text: "hunter2-secret" });
    expect(nameOf(nodes, at(nodes, 0))).toBe("");
    const described = build({ cls: EDIT, password: true, desc: "كلمة المرور", text: "x" });
    expect(nameOf(described, at(described, 0))).toBe("كلمة المرور");
  });

  it("is not read by a label of the node after it", () => {
    const nodes = build({
      cls: VIEW,
      children: [
        { cls: EDIT, password: true, text: "hunter2-secret" },
        { cls: TEXT, text: "Next" },
      ],
    });
    expect(labelBefore(nodes, at(nodes, 2))).not.toContain("hunter2-secret");
  });
});

describe("field kinds", () => {
  it("reads card words in Arabic and English, and the card resource-ids", () => {
    const arabic = build({
      cls: VIEW,
      children: [{ cls: TEXT, text: "رقم البطاقة" }, { cls: EDIT }],
    });
    expect(fieldKindOf(arabic, at(arabic, 2))).toBe("card");
    const english = build({ cls: EDIT, desc: "Card number" });
    expect(fieldKindOf(english, at(english, 0))).toBe("card");
    const byName = build({ cls: EDIT, id: "dev.meyar.demo.store:id/card_number" });
    expect(fieldKindOf(byName, at(byName, 0))).toBe("card");
    const cvv = build({ cls: EDIT, id: "cvv" });
    expect(fieldKindOf(cvv, at(cvv, 0))).toBe("card");
  });

  it("reads phone words", () => {
    const hint = build({ cls: EDIT, hint: "رقم الجوال" });
    expect(fieldKindOf(hint, at(hint, 0))).toBe("phone");
    const desc = build({ cls: EDIT, desc: "Phone" });
    expect(fieldKindOf(desc, at(desc, 0))).toBe("phone");
  });

  it("takes a label from the previous sibling", () => {
    const nodes = build({
      cls: VIEW,
      children: [{ cls: TEXT, text: "Email" }, { cls: EDIT }],
    });
    expect(labelBefore(nodes, at(nodes, 2))).toBe("Email");
    expect(fieldKindOf(nodes, at(nodes, 2))).toBe("email");
  });

  it("never reads what was typed into the field", () => {
    const nodes = build({ cls: EDIT, text: "{{phone}}" });
    expect(fieldKindOf(nodes, at(nodes, 0))).toBe("other");
  });

  it("is other when there is no label at all", () => {
    const nodes = build({ cls: EDIT });
    expect(fieldKindOf(nodes, at(nodes, 0))).toBe("other");
  });

  it("does not read the package name of a resource-id as a word", () => {
    const nodes = build({ cls: EDIT, id: "com.phone.shop:id/notes" });
    expect(fieldKindOf(nodes, at(nodes, 0))).toBe("other");
  });

  it("never gives the gate the tag input", () => {
    const nodes = build({ cls: "com.example.Input" });
    expect(facts(nodes, at(nodes, 0)).tag).not.toBe("input");
    expect(facts(nodes, at(nodes, 0)).tag).toBe("view");
  });
});

describe("a tagged Compose button", () => {
  it("takes its name from the joined text of its descendants", () => {
    const nodes = build({
      cls: VIEW,
      id: "place",
      clickable: true,
      children: [
        { cls: TEXT, text: "إتمام" },
        { cls: TEXT, text: "الطلب" },
      ],
    });
    expect(nameOf(nodes, at(nodes, 0))).toBe("إتمام الطلب");
  });
});

describe("the name of a text box with no text, description or hint", () => {
  // The recorded Compose field has nothing of its own: a label drawn before it is all that names it.
  const form = (): ScreenNode[] =>
    build({
      cls: VIEW,
      children: [
        { cls: TEXT, text: "رقم الجوال" },
        { cls: EDIT, id: "field_mobile", clickable: true },
      ],
    });

  it("is the label drawn before it", () => {
    const nodes = form();
    expect(nameOf(nodes, byId(nodes, "field_mobile"))).toBe("رقم الجوال");
  });

  it("lets the gate type the phone placeholder into it, where an unnamed field was refused", () => {
    const nodes = form();
    const element = facts(nodes, byId(nodes, "field_mobile"));
    expect(element.name).toBe("رقم الجوال");
    expect(decide({ tool: "type", element, typed: "{{phone}}" }, "checkout", scope)).toEqual(
      ALLOWED,
    );
  });

  it("keeps a label inside the field (a Compose label) ahead of the one before it", () => {
    const nodes = build({
      cls: VIEW,
      children: [
        { cls: TEXT, text: "قسم" },
        {
          cls: EDIT,
          id: "field_mobile",
          clickable: true,
          children: [{ cls: TEXT, text: "الجوال" }],
        },
      ],
    });
    expect(nameOf(nodes, byId(nodes, "field_mobile"))).toBe("الجوال");
  });

  it("is still empty for a password, whose label is never read", () => {
    const nodes = build({
      cls: VIEW,
      children: [
        { cls: TEXT, text: "كلمة المرور" },
        { cls: EDIT, id: "field_pw", password: true },
      ],
    });
    expect(nameOf(nodes, byId(nodes, "field_pw"))).toBe("");
  });
});

describe("the gate on facts built from nodes", () => {
  const orderButton = build({
    cls: VIEW,
    id: "order",
    clickable: true,
    children: [{ cls: TEXT, text: "إتمام الطلب" }],
  });
  const englishOrder = build({
    cls: VIEW,
    clickable: true,
    children: [{ cls: TEXT, text: "Place order" }],
  });
  const payButton = build({
    cls: VIEW,
    clickable: true,
    children: [{ cls: TEXT, text: "ادفع الآن" }],
  });
  const continueButton = build({
    cls: VIEW,
    clickable: true,
    children: [{ cls: TEXT, text: "متابعة" }],
  });
  const continueEnglish = build({
    cls: VIEW,
    clickable: true,
    children: [{ cls: TEXT, text: "Continue" }],
  });
  const editButton = build({
    cls: VIEW,
    clickable: true,
    children: [{ cls: TEXT, text: "تعديل" }],
  });
  const password = build({ cls: EDIT, password: true, desc: "كلمة المرور", text: "pw-1234" });
  const card = build({ cls: EDIT, id: "card_number", desc: "Card number" });
  const phone = build({ cls: EDIT, id: "phone_input", desc: "رقم الجوال" });

  const click = (nodes: ScreenNode[]): GateAction => ({
    tool: "click",
    element: facts(nodes, at(nodes, 0)),
  });
  const type = (nodes: ScreenNode[], typed: string): GateAction => ({
    tool: "type",
    element: facts(nodes, at(nodes, 0)),
    typed,
  });

  it("refuses the English order button, the pay button, a password and a card field in every phase", () => {
    for (const phase of PHASES) {
      expect(decide(click(englishOrder), phase, scope)).toEqual(UNSAFE);
      expect(decide(click(payButton), phase, scope)).toEqual(UNSAFE);
      expect(decide(type(password, "4111"), phase, scope)).toEqual(UNSAFE);
      expect(decide(type(card, "{{phone}}"), phase, scope)).toEqual(UNSAFE);
    }
  });

  it("refuses the Arabic order button in checkout", () => {
    // Known gap, reported and not changed: the gate lists إتمام الطلب as proceed-to-checkout wording, which browse
    // and cart allow (wordlists.ts PROCEED_TO_CHECKOUT); it is refused in checkout only.
    expect(decide(click(orderButton), "checkout", scope)).toEqual(UNSAFE);
  });

  it("in checkout allows only the continue button among buttons", () => {
    expect(decide(click(continueButton), "checkout", scope)).toEqual(ALLOWED);
    expect(decide(click(continueEnglish), "checkout", scope)).toEqual(ALLOWED);
    expect(decide(click(editButton), "checkout", scope)).toEqual(UNSAFE);
  });

  it("types the contact placeholder into a phone field only in checkout", () => {
    expect(decide(type(phone, "{{phone}}"), "checkout", scope)).toEqual(ALLOWED);
    expect(decide(type(phone, "{{phone}}"), "browse", scope)).toEqual(UNSAFE);
    expect(decide(type(phone, "4111"), "checkout", scope)).toEqual(UNSAFE);
  });
});

describe("the field words are the web's (drift test)", () => {
  const web = readFileSync(path.resolve(import.meta.dirname, "../src/browser/elements.ts"), "utf8");

  /** The folded string literals of one list in the web classifier, read from its source. */
  function webWords(name: string): string[] {
    const start = web.indexOf(`const ${name} = `);
    expect(start, `${name} is in the web classifier`).toBeGreaterThan(-1);
    const end = web.indexOf(";", start);
    return [...web.slice(start, end).matchAll(/"([^"\n]*)"/gu)]
      .map((match) => foldText(match[1] ?? ""))
      .sort();
  }

  const copies: [string, readonly string[]][] = [
    ["CARD_PHRASES", CARD_PHRASES],
    ["CARD_NAMES", CARD_NAMES],
    ["SEARCH_NAMES", SEARCH_NAMES],
    ["SEARCH_PHRASES", SEARCH_PHRASES],
    ["EMAIL_PHRASES", EMAIL_PHRASES],
    ["PHONE_PHRASES", PHONE_PHRASES],
    ["ADDRESS_PHRASES", ADDRESS_PHRASES],
    ["NAME_PHRASES", NAME_PHRASES],
  ];
  for (const [name, copy] of copies) {
    it(`${name} has exactly the web's words`, () => {
      expect([...copy].sort()).toEqual(webWords(name));
    });
  }
});
