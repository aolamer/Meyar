import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The demo iOS app's analytics (spec 008, T046). The app is not built here (no Xcode), so these tests read its source
// and the recorded sample as text: the subsystem, the category, the switch and the events must be exact, because a
// log filter built for the Firebase SDK depends on them.

const ROOT = path.resolve(import.meta.dirname, "../..");
const IOS_DIR = path.join(ROOT, "fixtures", "demo-ios-app");
const SOURCES = path.join(IOS_DIR, "Sources", "DemoStore");
const ANALYTICS = path.join(SOURCES, "Analytics.swift");
const SAMPLE = path.join(IOS_DIR, "recorded", "analytics", "journey.ndjson");

const analytics = fs.readFileSync(ANALYTICS, "utf8");

describe("the demo iOS app's analytics", () => {
  it("is a Swift file in the app's sources, with no Firebase SDK import", () => {
    expect(fs.existsSync(ANALYTICS)).toBe(true);
    expect(analytics).not.toMatch(/^import\s+Firebase/m);
    expect(analytics).toMatch(/^import os$/m);
  });

  it("logs under the Firebase subsystem and the analytics category, exactly", () => {
    expect(analytics).toContain('static let subsystem = "com.google.firebase"');
    expect(analytics).toContain('static let category = "[FirebaseAnalytics]"');
    expect(analytics).toContain("Logger(subsystem: subsystem, category: category)");
  });

  it("writes only when launched with the debug argument or the debug default is set", () => {
    expect(analytics).toContain('static let debugArgument = "-FIRAnalyticsDebugEnabled"');
    expect(analytics).toContain('static let debugDefault = "/google/firebase/debug_mode"');
    expect(analytics).toContain("ProcessInfo.processInfo.arguments.contains(debugArgument)");
    expect(analytics).toContain("UserDefaults.standard.bool(forKey: debugDefault)");
    // The write function returns before it logs when debugOn is false.
    expect(analytics).toMatch(/guard debugOn else \{\s*return\s*\}/);
  });

  it("writes the Firebase line form of research 12", () => {
    expect(analytics).toContain(
      "[FirebaseAnalytics][I-ACS023051] Logging event: origin, name, params: app, \\(name), {",
    );
    expect(analytics).toContain('logger.info("\\(text, privacy: .public)")');
  });

  it("names the four events", () => {
    for (const event of ["screen_view (_vs)", "view_item", "add_to_cart", "begin_checkout"]) {
      expect(analytics, event).toContain(`"${event}"`);
    }
  });

  it("reads the three bugs from the app's switches", () => {
    for (const bug of [
      "track-missing-add-to-cart",
      "track-value-without-vat",
      "track-missing-param",
    ]) {
      expect(analytics, bug).toContain(`bug("${bug}")`);
    }
  });

  it("is called from the screens that open, the product, the cart and the checkout", () => {
    const calls: Array<[string, string]> = [
      ["Screens/Home.swift", 'Analytics.screenView("home")'],
      ["Screens/Product.swift", 'Analytics.screenView("product")'],
      ["Screens/Product.swift", "Analytics.viewItem(product, switches: switches)"],
      ["Screens/Product.swift", "Analytics.addToCart(product, switches: switches)"],
      ["Screens/Cart.swift", 'Analytics.screenView("cart")'],
      ["Screens/Checkout.swift", 'Analytics.screenView("checkout")'],
      ["Screens/Checkout.swift", "Analytics.beginCheckout(figures, switches: switches)"],
    ];
    for (const [file, call] of calls) {
      const text = fs.readFileSync(path.join(SOURCES, file), "utf8");
      expect(text, `${call} in ${file}`).toContain(call);
    }
  });
});

describe("the recorded analytics sample", () => {
  const records = fs
    .readFileSync(SAMPLE, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

  it("is ndjson, one record per logged event, from the Firebase subsystem and category", () => {
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(record.subsystem).toBe("com.google.firebase");
      expect(record.category).toBe("[FirebaseAnalytics]");
      expect(String(record.eventMessage)).toMatch(
        /^\[FirebaseAnalytics\]\[I-ACS023051\] Logging event: origin, name, params: app, /,
      );
      expect(String(record.eventMessage).endsWith("\n}")).toBe(true);
    }
  });

  it("holds the four events of one journey, with no bug in the clean run", () => {
    const messages = records.map((record) => String(record.eventMessage));
    for (const event of ["screen_view (_vs)", "view_item", "add_to_cart", "begin_checkout"]) {
      expect(
        messages.some((text) => text.includes(`params: app, ${event}, {`)),
        event,
      ).toBe(true);
    }
  });
});
