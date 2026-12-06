import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, it } from "vitest";
import { createAdb } from "../../../packages/checks/src/android/adb.js";
import { parseDump } from "../../../packages/checks/src/android/dump.js";
import { sameScreen } from "../../../packages/checks/src/android/screen.js";
import type { Adb, Bounds, Snapshot } from "../../../packages/checks/src/android/types.js";
import { APP_ID, type Backend, emulatorSerial, startBackend, withPort } from "./helpers.js";

/**
 * Records the demo app's screens as the emulator shows them, for the fake-device tests that run on real dumps
 * (`packages/checks/tests/android-recorded.test.ts`, T093). It is not a proof: it only runs when
 * `MEYAR_RECORD_SCREENS` names the folder to write (the record mode of the `android` workflow sets it), and it asserts
 * nothing. It uses the same adb sink as Meyar (digits only, Tab, swipe, deep links of the app), against the clean demo
 * store on its own backend, and writes the dumps plus `graph.json`: the screens it reached and the inputs that led from
 * one to the next. The only text it types is a value each field refuses, and never the contact details of the project.
 */

const OUT = process.env.MEYAR_RECORD_SCREENS ?? "";
const SETTLE_GAP_MS = 500;
const SETTLE_LIMIT_MS = 15_000;
const SWIPE = { x: 540, from: 1680, to: 720 } as const;

/** What each field of the checkout refuses, so that its error line is on the screen. */
const REFUSED: ReadonlyArray<readonly [name: string, field: string, value: string]> = [
  ["mobile", "field_mobile", "0123456789"],
  ["building", "field_building_number", "123"],
  ["postal", "field_postal_code", "123"],
  ["additional", "field_additional_number", "12"],
];

interface Step {
  readonly from: string;
  readonly on: Record<string, string | boolean>;
  readonly to: string;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

let backend: Backend | undefined;
afterAll(async () => {
  await backend?.close();
});

describe.skipIf(OUT === "")("record the demo app's screens (T093)", () => {
  it("writes the dumps of the screens the journeys reach, and the graph between them", {
    timeout: 20 * 60_000,
  }, async () => {
    const serial = await emulatorSerial();
    const adb: Adb = createAdb({ serial });
    backend = await startBackend({});
    const dir = path.resolve(OUT);
    fs.mkdirSync(dir, { recursive: true });

    const snapshot = (xml: string): Snapshot => parseDump(xml, 0, Date.now());

    /** Two dumps at least half a second apart that show the same screen: the screen has settled. */
    async function settled(): Promise<string> {
      const started = Date.now();
      let previous = await adb.dump();
      while (Date.now() - started < SETTLE_LIMIT_MS) {
        await sleep(SETTLE_GAP_MS);
        const next = await adb.dump();
        if (sameScreen(snapshot(previous), snapshot(next))) return next;
        previous = next;
      }
      throw new Error("the screen did not settle");
    }

    const save = (name: string, xml: string): void => {
      fs.writeFileSync(path.join(dir, `${name}.xml`), `${xml.trim()}\n`);
    };

    const boundsOf = (xml: string, id: string): Bounds | null => {
      const node = snapshot(xml).nodes.find((item) => item.resourceId === id);
      const b = node?.bounds;
      return b === undefined || b.right <= b.left || b.bottom <= b.top ? null : b;
    };

    /** The dump with the node `id` on it, after at most four swipes; null when it never shows. */
    async function reach(xml: string, id: string, steps: Step[], screen: string) {
      let current = xml;
      let name = screen;
      for (let swipes = 0; swipes < 5; swipes += 1) {
        const at = boundsOf(current, id);
        if (at !== null) return { xml: current, bounds: at, screen: name };
        await adb.swipe(SWIPE.x, SWIPE.from, SWIPE.x, SWIPE.to);
        const next = await settled();
        const label = `${screen}_scrolled_${swipes + 1}`;
        save(label, next);
        steps.push({ from: name, on: { swipe: true }, to: label });
        current = next;
        name = label;
      }
      return null;
    }

    async function tapId(xml: string, id: string): Promise<void> {
      const at = boundsOf(xml, id);
      if (at === null) throw new Error(`no ${id} on the screen`);
      await adb.tap(Math.floor((at.left + at.right) / 2), Math.floor((at.top + at.bottom) / 2));
    }

    const steps: Step[] = [];
    const screens: string[] = [];
    const home = withPort("meyardemo://home", backend.port);

    // home, and the sorted list one tap from it.
    await adb.stopApp(APP_ID);
    await adb.openDeepLink(home, APP_ID);
    const homeXml = await settled();
    save("home", homeXml);
    screens.push("home");
    steps.push({ from: "*", on: { link: "meyardemo://home" }, to: "home" });
    await tapId(homeXml, "sort_price_asc");
    save("sorted", await settled());
    screens.push("sorted");
    steps.push({ from: "home", on: { tapId: "sort_price_asc" }, to: "sorted" });

    // the product, the cart and the checkout.
    await adb.openDeepLink("meyardemo://product/dates-sukkari", APP_ID);
    const productXml = await settled();
    save("product", productXml);
    screens.push("product");
    steps.push({ from: "*", on: { link: "meyardemo://product/dates-sukkari" }, to: "product" });
    await tapId(productXml, "add_to_cart");
    const cartXml = await settled();
    save("cart", cartXml);
    screens.push("cart");
    steps.push({ from: "product", on: { tapId: "add_to_cart" }, to: "cart" });
    await tapId(cartXml, "btn_checkout");
    const checkoutXml = await settled();
    save("checkout", checkoutXml);
    screens.push("checkout");
    steps.push({ from: "cart", on: { tapId: "btn_checkout" }, to: "checkout" });

    // the checkout from top to bottom (what a swipe shows), and one error screen for each field with a rule.
    const scrolled: Step[] = [];
    await reach(checkoutXml, "field_city", scrolled, "checkout");
    steps.push(...scrolled);
    for (const step of scrolled) screens.push(step.to);

    for (const [name, field, value] of REFUSED) {
      await adb.stopApp(APP_ID);
      await adb.openDeepLink(withPort("meyardemo://checkout", backend.port), APP_ID);
      const top = await settled();
      const found = await reach(top, field, [], "checkout");
      if (found === null) throw new Error(`${field} did not show on the checkout`);
      await tapId(found.xml, field);
      await settled();
      await adb.typeDigits(value);
      await adb.tab();
      save(`checkout_error_${name}`, await settled());
      screens.push(`checkout_error_${name}`);
    }

    const size = await adb.displaySize();
    const named = Object.fromEntries(screens.map((screen) => [screen, { xml: `${screen}.xml` }]));
    fs.writeFileSync(
      path.join(dir, "graph.json"),
      `${JSON.stringify(
        {
          app: APP_ID,
          start: "home",
          display: size ?? { width: 1080, height: 2400 },
          screens: named,
          transitions: steps,
        },
        null,
        2,
      )}\n`,
    );
  });
});
