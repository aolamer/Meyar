import path from "node:path";
import { describe, expect, it } from "vitest";
import { commandFor, FAKE_APP, FAKE_UDID, FakeSim } from "./support/fake-sim.js";
import { matchesAllowedCommand } from "./support/ios-allowlist.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");
const WRONG_VAT = path.join(IOS_FIXTURES, "wrong-vat");
const ADD_TO_CART = { type: "button", identifier: "add_to_cart", label: "Add to cart" };
/** The centre of the add-to-cart button in the product fixture. */
const ADD_X = 195;
const ADD_Y = 622;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function productSim(): FakeSim {
  return new FakeSim(loadIosGraph(PRODUCT));
}

describe("FakeSim: screens and presses", () => {
  it("a tap at a recorded point moves to the next screen, and counts as a press", async () => {
    const sim = productSim();
    await sim.tap(ADD_X, ADD_Y, ADD_TO_CART);
    expect(sim.currentScreen()).toBe("cart");
    expect(sim.pressCount()).toBe(1);
    const cart = await sim.snapshot();
    expect(cart.elements.map((element) => element.identifier)).toContain("order_summary");
  });

  it("a bad digit string throws and is not counted as a press", async () => {
    const sim = new FakeSim(loadIosGraph(WRONG_VAT));
    await expect(sim.typeDigits("05-12")).rejects.toThrow("validateDigits");
    expect(sim.count("typeDigits")).toBe(1);
    expect(sim.pressCount()).toBe(0);
  });

  it("a tap without an expect throws before it is a press", async () => {
    const sim = productSim();
    await expect(sim.tap(ADD_X, ADD_Y, undefined as unknown as typeof ADD_TO_CART)).rejects.toThrow(
      "validateExpected",
    );
    expect(sim.pressCount()).toBe(0);
    expect(sim.currentScreen()).toBe("product");
  });

  it("a tap whose point is outside the screen is refused by the coordinate check", async () => {
    const sim = productSim();
    await expect(sim.tap(-1, ADD_Y, ADD_TO_CART)).rejects.toThrow("validateCoordinate");
    expect(sim.pressCount()).toBe(0);
  });
});

describe("FakeSim: traps", () => {
  it("a system modal makes state() say alert, and refuses presses from its step", async () => {
    const sim = productSim();
    sim.modalAt(0);
    expect((await sim.state()).modal).toBe("alert");
    await expect(sim.tap(ADD_X, ADD_Y, ADD_TO_CART)).rejects.toThrow(/^system_modal/);
    expect(sim.pressCount()).toBe(0);
    expect(sim.currentScreen()).toBe("product");
  });

  it("a departure serves background from its step, and refuses presses after it", async () => {
    const sim = productSim();
    sim.departAt(1, { crashed: false });
    expect((await sim.state()).app).toBe("foreground");
    await sim.tap(ADD_X, ADD_Y, ADD_TO_CART);
    expect((await sim.state()).app).toBe("background");
    await expect(sim.typeDigits("1")).rejects.toThrow(/^not_foreground/);
    expect(sim.pressCount()).toBe(1);
  });

  it("a crashed departure reports notRunning", async () => {
    const sim = productSim();
    sim.departAt(0, { crashed: true });
    expect((await sim.state()).app).toBe("notRunning");
  });

  it("an element that moved after a snapshot refuses the tap at its old point", async () => {
    const sim = productSim();
    sim.moveElementAfterSnapshot("add_to_cart", 0, 200);
    await sim.snapshot();
    await expect(sim.tap(ADD_X, ADD_Y, ADD_TO_CART)).rejects.toThrow(/^element_changed/);
    expect(sim.pressCount()).toBe(0);
    expect(sim.currentScreen()).toBe("product");
  });

  it("a failed call rejects, is not a press, and the next call of the same operation goes through", async () => {
    const sim = productSim();
    sim.failAt("tap", 1);
    await expect(sim.tap(ADD_X, ADD_Y, ADD_TO_CART)).rejects.toThrow(/injected failure/);
    expect(sim.pressCount()).toBe(0);
    await sim.tap(ADD_X, ADD_Y, ADD_TO_CART);
    expect(sim.pressCount()).toBe(1);
    expect(sim.currentScreen()).toBe("cart");
  });

  it("a slow answer takes at least its delay", async () => {
    const sim = productSim();
    sim.slow("state", 30);
    const started = performance.now();
    await sim.state();
    expect(performance.now() - started).toBeGreaterThanOrEqual(25);
  });

  it("a truncated snapshot says so", async () => {
    const sim = productSim();
    expect((await sim.snapshot()).truncated).toBe(false);
    sim.truncateSnapshot();
    expect((await sim.snapshot()).truncated).toBe(true);
  });
});

describe("FakeSim: counts and the allowlist", () => {
  it("counts every call and presses only the accepted ones", async () => {
    const sim = new FakeSim(loadIosGraph(WRONG_VAT));
    await sim.snapshot();
    await expect(sim.typeDigits("bad!")).rejects.toThrow();
    await expect(sim.tap(10, 10, undefined as unknown as typeof ADD_TO_CART)).rejects.toThrow();
    await sim.tap(190, 782, { type: "button", identifier: "btn_continue", label: "Continue" });
    expect(sim.count("tap")).toBe(2);
    expect(sim.count("typeDigits")).toBe(1);
    expect(sim.pressCount()).toBe(1);
    expect(sim.calls.filter((call) => call.outcome === "refused")).toHaveLength(2);
  });

  it("every call the fake accepts is on the allowlist, and the xcrun ones are built from the configured app", async () => {
    const sim = productSim();
    await sim.devices();
    await sim.toolsVersion();
    await sim.contentSize();
    await sim.appearance();
    await sim.languages();
    await sim.screenshot();
    await sim.appInfo(FAKE_APP);
    await sim.launchApp();
    await sim.stopApp();
    await sim.openLink("meyardemo://x");
    const withCommand = sim.calls.filter(
      (call) =>
        call.outcome === "accepted" &&
        commandFor(call.operation, { udid: FAKE_UDID, app: FAKE_APP }, call.args) !== null,
    );
    expect(withCommand.length).toBeGreaterThanOrEqual(8);
    for (const call of withCommand) {
      const command = commandFor(call.operation, { udid: FAKE_UDID, app: FAKE_APP }, call.args);
      expect(command).not.toBeNull();
      if (command === null) continue;
      expect(matchesAllowedCommand(command.file, command.args).ok, call.operation).toBe(true);
    }
  });

  it("a link with a refused scheme is refused by the allowlist before any call", async () => {
    const sim = productSim();
    await expect(sim.openLink("https://example.com")).rejects.toThrow(/never opens the https/);
    expect(sim.pressCount()).toBe(0);
    expect(sim.calls.at(-1)?.outcome).toBe("refused");
  });

  it("appInfo for another identifier is refused", async () => {
    const sim = productSim();
    await expect(sim.appInfo("com.example.other")).rejects.toThrow(/configured app/);
  });
});

describe("FakeSim: fixtures and pictures", () => {
  it("both hand-written fixtures load", () => {
    const product = loadIosGraph(PRODUCT);
    expect(product.start).toBe("product");
    expect(Object.keys(product.screens).sort()).toEqual(["cart", "product"]);
    const wrongVat = loadIosGraph(WRONG_VAT);
    const identifiers =
      wrongVat.screens.checkout?.snapshot.elements.map((element) => element.identifier) ?? [];
    expect(identifiers).toEqual(
      expect.arrayContaining([
        "order_summary",
        "summary_items_value",
        "summary_vat_value",
        "summary_total_value",
      ]),
    );
  });

  it("a screen without a picture gets a PNG of its size", async () => {
    const picture = await productSim().screenshot();
    expect(Array.from(picture.slice(0, 8))).toEqual(PNG_SIGNATURE);
  });
});
