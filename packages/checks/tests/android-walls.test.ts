import { describe, expect, it } from "vitest";
import type { Bounds, ScreenNode, Snapshot } from "../src/android/types.js";
import { detectWall, SYSTEM_WALL_PACKAGES, systemWindowWall } from "../src/android/walls.js";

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

describe("detectWall", () => {
  it("returns null for an empty snapshot", () => {
    const empty: Snapshot = { id: 1, takenAt: 0, activePackage: null, nodes: [] };
    expect(detectWall(empty, APP)).toBeNull();
  });

  it("returns null for an ordinary shop screen", () => {
    const snap = screen({
      children: [
        { cls: TEXT, text: "السلة" },
        { cls: TEXT, text: "Cart" },
      ],
    });
    expect(detectWall(snap, APP)).toBeNull();
  });

  it("reads a bot check in Arabic and in English, in the text or the content description", () => {
    expect(detectWall(screen({ children: [{ cls: TEXT, text: "لست روبوت" }] }), APP)).toBe("bot");
    expect(detectWall(screen({ children: [{ cls: TEXT, text: "تحقق من أنك إنسان" }] }), APP)).toBe(
      "bot",
    );
    expect(
      detectWall(screen({ children: [{ cls: TEXT, text: "Please verify you are human" }] }), APP),
    ).toBe("bot");
    expect(detectWall(screen({ children: [{ desc: "captcha challenge" }] }), APP)).toBe("bot");
    expect(detectWall(screen({ children: [{ cls: TEXT, text: "Just a moment..." }] }), APP)).toBe(
      "bot",
    );
  });

  it("reads a one-time code from a text box's hint, its label before it, or a visible text", () => {
    expect(
      detectWall(screen({ children: [{ cls: EDIT, hint: "رمز التحقق", id: "field_otp" }] }), APP),
    ).toBe("otp");
    expect(
      detectWall(
        screen({
          children: [
            { cls: TEXT, text: "One-time code" },
            { cls: EDIT, id: "field_code" },
          ],
        }),
        APP,
      ),
    ).toBe("otp");
    expect(
      detectWall(screen({ children: [{ cls: TEXT, text: "كلمة مرور لمرة واحدة" }] }), APP),
    ).toBe("otp");
    expect(detectWall(screen({ children: [{ cls: TEXT, text: "Verification code" }] }), APP)).toBe(
      "otp",
    );
  });

  it("reads an update prompt as a system wall, in Arabic and in English", () => {
    expect(
      detectWall(screen({ children: [{ cls: TEXT, text: "يجب تحديث التطبيق للمتابعة" }] }), APP),
    ).toBe("system");
    expect(
      detectWall(screen({ children: [{ cls: TEXT, text: "Please update the app" }] }), APP),
    ).toBe("system");
    expect(
      detectWall(screen({ children: [{ cls: TEXT, text: "A new version is available" }] }), APP),
    ).toBe("system");
  });

  it("reads a password field as a login wall", () => {
    const snap = screen({ children: [{ cls: EDIT, id: "field_password", password: true }] });
    expect(detectWall(snap, APP)).toBe("login");
  });

  it("never reads a password's own text, so a secret cannot trip another wall", () => {
    const snap = screen({
      children: [{ cls: EDIT, password: true, text: "verification code", id: "field_password" }],
    });
    expect(detectWall(snap, APP)).toBe("login");
  });

  it("checks bot before one-time code, and one-time code before login", () => {
    const botAndPassword = screen({
      children: [
        { cls: TEXT, text: "captcha" },
        { cls: EDIT, password: true },
      ],
    });
    expect(detectWall(botAndPassword, APP)).toBe("bot");

    const passwordAndCode = screen({
      children: [
        { cls: EDIT, password: true },
        { cls: TEXT, text: "رمز التحقق" },
      ],
    });
    expect(detectWall(passwordAndCode, APP)).toBe("otp");
  });

  it("ignores a password node of another package", () => {
    const snap = screen({ children: [{ cls: EDIT, password: true, pkg: "com.example.other" }] });
    expect(detectWall(snap, APP)).toBeNull();
  });

  it("ignores a node of another package that holds wall words", () => {
    const snap = screen({ children: [{ cls: TEXT, text: "captcha", pkg: "com.example.other" }] });
    expect(detectWall(snap, APP)).toBeNull();
  });

  it("ignores an off-screen password node", () => {
    const snap = screen({ children: [{ cls: EDIT, password: true, bounds: OFF_SCREEN }] });
    expect(detectWall(snap, APP)).toBeNull();
  });

  it("ignores an off-screen node that holds wall words", () => {
    const snap = screen({ children: [{ cls: TEXT, text: "لست روبوت", bounds: OFF_SCREEN }] });
    expect(detectWall(snap, APP)).toBeNull();
  });

  it("reads the demo app's login screen as a login wall", () => {
    const snap = screen({
      children: [
        { cls: EDIT, id: "field_email", hint: "البريد الإلكتروني" },
        { cls: EDIT, id: "field_password", password: true },
      ],
    });
    expect(detectWall(snap, APP)).toBe("login");
  });
});

describe("systemWindowWall", () => {
  it.each(SYSTEM_WALL_PACKAGES)("reads the permission dialog of %s as a system wall", (pkg) => {
    expect(systemWindowWall(pkg)).toBe("system");
  });

  it("is null for the app itself, another app and no focused package", () => {
    expect(systemWindowWall(APP)).toBeNull();
    expect(systemWindowWall("com.example.other")).toBeNull();
    expect(systemWindowWall(null)).toBeNull();
  });
});
