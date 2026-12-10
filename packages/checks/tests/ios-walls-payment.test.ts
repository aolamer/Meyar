import { describe, expect, it } from "vitest";
import { detectPaymentOnScreen } from "../src/android/payment.js";
import { detectWall } from "../src/android/walls.js";
import { IosSurface } from "../src/ios/session.js";
import { adaptSnapshot } from "../src/ios/tree.js";
import { PhaseController } from "../src/safety/phases.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { appRoot, type El, graphOf, screenOf, snapshotOf } from "./support/ios-screens.js";

/**
 * The walls (login, one-time code, system window) and the payment readings, on the adapted nodes of hand-written iOS
 * screens; and the phase latch of the surface over the fake. A wall is never answered: the detectors and the latch
 * decide, and nothing in this file presses.
 */

const APP = FAKE_APP;

function adapted(root: El) {
  return adaptSnapshot(snapshotOf(root), {
    id: 1,
    takenAt: 0,
    scale: 3,
    bundleId: APP,
    foreground: true,
  });
}

function text(label: string, y: number): El {
  return { type: "staticText", label, frame: [24, y, 342, 30] };
}

describe("walls on the adapted nodes", () => {
  it("a login screen with a password field is a login wall", () => {
    const snap = adapted(
      appRoot(
        text("كلمة المرور", 250),
        {
          type: "secureTextField",
          identifier: "field_password",
          secure: true,
          frame: [24, 280, 342, 44],
        },
        {
          type: "button",
          identifier: "btn_login",
          label: "تسجيل الدخول",
          frame: [24, 360, 342, 44],
        },
      ),
    );
    expect(detectWall(snap, APP)).toBe("login");
  });

  it("a one-time-code field, with its label before it, is an otp wall", () => {
    const snap = adapted(
      appRoot(text("رمز التحقق", 160), {
        type: "textField",
        identifier: "field_otp",
        placeholder: "رمز التحقق",
        frame: [24, 200, 342, 44],
      }),
    );
    expect(detectWall(snap, APP)).toBe("otp");
  });

  it("an alert in the app's own tree with an update prompt is a system wall", () => {
    const snap = adapted(appRoot(text("يجب تحديث التطبيق للمتابعة", 200)));
    expect(detectWall(snap, APP)).toBe("system");
  });

  it("an ordinary shop screen is no wall", () => {
    const snap = adapted(appRoot(text("تمر السكري", 120), text("45 ر.س", 170)));
    expect(detectWall(snap, APP)).toBeNull();
  });
});

describe("payment readings on the adapted nodes", () => {
  const checkout = adapted(
    appRoot(
      text("الدفع", 60),
      { type: "textField", identifier: "field_card_number", frame: [24, 260, 342, 44] },
      { type: "button", identifier: "btn_pay", label: "ادفع الآن", frame: [24, 340, 342, 44] },
    ),
  );

  it("a pay button and a card field on the checkout are payment controls", () => {
    const found = detectPaymentOnScreen(checkout, APP, "checkout");
    expect(found.paymentControls).toBe(true);
  });

  it("a shop screen with no payment wording is not payment", () => {
    const shop = adapted(appRoot(text("تمر السكري", 120), text("45 ر.س", 170)));
    const found = detectPaymentOnScreen(shop, APP, "browse");
    expect(found.paymentControls).toBe(false);
  });
});

describe("the surface latches the payment phase on the fake", () => {
  function surfaceOver(
    root: El,
    phase: "browse" | "checkout",
    modal: "none" | "alert" | "sheet" = "none",
  ) {
    const graph = graphOf("screen", { screen: screenOf(root, { modal }) });
    const sim = new FakeSim(graph, { app: APP });
    const phases = new PhaseController();
    phases.advanceTo(phase);
    const surface = new IosSurface({ sim, app: APP, phaseController: phases });
    return { sim, surface };
  }

  it("a card field and a pay button read during checkout latch the phase", async () => {
    const { sim, surface } = surfaceOver(
      appRoot(
        text("الدفع", 60),
        { type: "textField", identifier: "field_card_number", frame: [24, 260, 342, 44] },
        { type: "button", identifier: "btn_pay", label: "ادفع الآن", frame: [24, 340, 342, 44] },
      ),
      "checkout",
    );
    await surface.checkSafety();
    expect(surface.phaseController.current).toBe("payment-latched");
    expect(sim.pressCount()).toBe(0);
  });

  it("a secret field during checkout latches the payment phase, and nothing is pressed or typed", async () => {
    const { sim, surface } = surfaceOver(
      appRoot(text("كلمة المرور", 250), {
        type: "secureTextField",
        identifier: "field_password",
        secure: true,
        frame: [24, 280, 342, 44],
      }),
      "checkout",
    );
    await surface.checkSafety();
    expect(surface.phaseController.current).toBe("payment-latched");
    expect(sim.pressCount()).toBe(0);
    expect(sim.count("typeDigits")).toBe(0);
  });

  it("a system modal during checkout latches the payment phase and presses nothing", async () => {
    const { sim, surface } = surfaceOver(appRoot(text("الدفع", 60)), "checkout", "sheet");
    const reading = await surface.checkSafety();
    expect(reading.wall).toBe("system");
    expect(surface.phaseController.current).toBe("payment-latched");
    expect(sim.pressCount()).toBe(0);
  });

  it("a system modal in the browse phase is a wall without a latch", async () => {
    const { surface } = surfaceOver(appRoot(text("تمر السكري", 120)), "browse", "alert");
    const reading = await surface.checkSafety();
    expect(reading.wall).toBe("system");
    expect(surface.phaseController.current).toBe("browse");
  });
});
