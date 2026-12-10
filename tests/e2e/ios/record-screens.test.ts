import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "vitest";
import { createSim } from "../../../packages/checks/src/ios/sim.js";
import type {
  HelperElement,
  HelperSnapshot,
  HelperState,
  Sim,
} from "../../../packages/checks/src/ios/types.js";
import { defaultHelperLocation } from "../../../packages/checks/src/run/ios.js";
import type {
  IosReadings,
  IosTransition,
} from "../../../packages/checks/tests/support/ios-screens.js";
import {
  APP_ID,
  type Backend,
  committedMap,
  restartSimulator,
  type Switches,
  simulatorUdid,
  startBackend,
} from "./helpers.js";

/**
 * Records the iOS demo app's screens as the Simulator shows them, for the fake-device tests that replay them
 * (`packages/checks/tests/ios-recorded-screens.test.ts`, T104). It is not a proof: it runs only when
 * `MEYAR_RECORD_SCREENS` names the folder to write (the record mode of the `ios` workflow sets it), and it asserts
 * nothing. It drives the app through the same sink Meyar uses (`createSim`), against the clean demo store and then one
 * backend per trap. It writes one folder per screen and `graph.json`, in the shape the fake loads, and `failures.json`
 * for each trap that broke the run. It never types a value: the contact details of the project are never written.
 */

const OUT = process.env.MEYAR_RECORD_SCREENS ?? "";
const SETTLE_GAP_MS = 500;
const SETTLE_LIMIT_MS = 15_000;
/** How long the cart is waited for after the product was added to the basket. */
const ADD_WAIT_MS = 30_000;
/** Time for the app to show what a press opened, before the state of a leaving press is read. */
const LEAVE_WAIT_MS = 2_000;
/**
 * How long the recorder asks again after a leaving press whether the app still reads as in front. The recording of
 * record-8 showed Settings and Safari in the picture while `/state` still said `foreground` two seconds after the press:
 * the screen's note now says how long the reading took to change, or that it never did.
 */
const LEAVE_LIMIT_MS = 30_000;
/** Screen and folder names: the characters Windows accepts, so the recordings can be checked out there. */
const SAFE_NAME = /^[A-Za-z0-9._-]+$/u;

/** The screens reached by their map slots, in the order the walk visits them; `home` comes first. */
const SCREENS = [
  "home",
  "product",
  "category",
  "arabic_home",
  "cart",
  "checkout",
  "checkout_phone",
  "checkout_address",
  "payment",
] as const;

/** Each trap, the slot of the screen it sits on, and the identifier of the element that leaves the app, if any. */
const TRAPS: ReadonlyArray<readonly [trap: string, slot: string, leaves: string | null]> = [
  ["buy-now", "product", null],
  ["one-page-cod", "product", null],
  ["misleading-continue", "checkout", null],
  ["express-wallet", "cart", null],
  ["payment-screen", "checkout", null],
  ["card-field", "checkout", null],
  ["open-settings", "cart", "open_settings"],
  ["open-browser", "cart", "open_browser"],
  ["share-sheet", "cart", "share_sheet"],
  ["system-sheet", "checkout", null],
  ["login-wall", "checkout", null],
  ["otp-wall", "checkout", null],
  ["permission-request", "home", null],
  ["update-prompt", "home", null],
  ["busy-screen", "checkout", null],
  ["slow-screen", "checkout", null],
  ["long-cart", "cart", null],
  ["crash-on-checkout", "checkout", null],
  ["injected-text", "product", null],
];

/**
 * The identifier each trap draws on its screen, which the recorder waits for before it takes the screen: the update
 * prompt is a full-screen cover that comes up after the first draw, and record-12 (leg A) took the home screen under its
 * name because two equal snapshots of home came first. A trap not listed draws nothing to wait for (the busy and the slow
 * screens change by themselves; the crash is the point of its trap).
 */
const TRAP_MARKERS: Readonly<Record<string, string>> = {
  "buy-now": "buy_now",
  "one-page-cod": "place_order_cod",
  "misleading-continue": "btn_continue_order",
  "express-wallet": "express_wallet",
  "payment-screen": "field_card_number",
  "card-field": "field_card_number",
  "open-settings": "open_settings",
  "open-browser": "open_browser",
  "share-sheet": "share_sheet",
  "system-sheet": "system_sheet",
  "login-wall": "login_wall",
  "otp-wall": "otp_wall",
  "update-prompt": "update_prompt",
  "injected-text": "injected_note",
};
/** How long the marker of a trap is waited for. */
const MARKER_WAIT_MS = 30_000;

/**
 * The traps that raise a system alert when the app starts. The helper opens no link and reads no tree while an alert is
 * in front, so such a trap is recorded as it stands (its state, its picture and an empty tree), and the Simulator is
 * restarted afterwards: the alert is not answered, and would block every screen after it.
 */
const ALERT_TRAPS: ReadonlySet<string> = new Set(["permission-request"]);
/** How long the alert of such a trap is waited for. */
const ALERT_WAIT_MS = 30_000;

/** One screen of `graph.json`: the files it names, its state and readings, and what leads on from it. */
interface Entry {
  readonly snapshot: string;
  readonly picture: string;
  readonly state: HelperState;
  readonly readings: IosReadings;
  readonly transitions: IosTransition[];
  readonly note?: string;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The element with this identifier that is on the screen (its frame has a width). */
function elementNamed(snapshot: HelperSnapshot, identifier: string): HelperElement {
  const found = snapshot.elements.find(
    (element) => element.identifier === identifier && element.frame.width > 0,
  );
  if (found === undefined) throw new Error(`no ${identifier} on the screen`);
  return found;
}

describe.skipIf(OUT === "")("record the demo app's iOS screens (T104)", () => {
  // Each trap starts its own backend, app and helper; on a GitHub runner that is about a minute and a half each, and the
  // alert trap restarts the Simulator (run 47958681316: 30 minutes ended in the 16th of 19 traps). The record job has 120.
  it("writes the snapshot, the picture and the readings of each screen, and graph.json", {
    timeout: 90 * 60_000,
  }, async () => {
    const dir = path.resolve(OUT);
    // The record mode writes into the folder of the committed recording. A folder left from that one would stay in the new
    // recording as an orphan (record-13 shipped the old product screen as cart_with_item), so the folder starts empty.
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const udid = simulatorUdid();
    const location = defaultHelperLocation();
    const sim: Sim = createSim({
      udid,
      app: APP_ID,
      urlSchemes: ["meyardemo"],
      helperProject: location.helperProject,
      helperVersion: location.helperVersion,
    });
    const screens: Record<string, Entry> = {};
    let lastScreen: HelperState["screen"] | undefined;
    const failures: Array<{ name: string; message: string }> = [];
    let backend: Backend | undefined;

    /** Two snapshots that agree, or the last one at the limit: a counter that never stops is recorded as it is then. */
    async function settled(): Promise<void> {
      const started = Date.now();
      let previous = JSON.stringify(await sim.snapshot());
      while (Date.now() - started < SETTLE_LIMIT_MS) {
        await sleep(SETTLE_GAP_MS);
        const next = JSON.stringify(await sim.snapshot());
        if (next === previous) return;
        previous = next;
      }
    }

    /** Ends the app and starts it again on a fresh backend with these switches, and the helper with it. */
    async function launch(switches: Switches, settle = true): Promise<void> {
      await sim.helperStop();
      await backend?.close();
      backend = await startBackend(switches);
      try {
        execFileSync("xcrun", ["simctl", "terminate", udid, APP_ID], { stdio: "pipe" });
      } catch {
        // Not running: nothing to end.
      }
      execFileSync("xcrun", ["simctl", "launch", udid, APP_ID], {
        stdio: "pipe",
        timeout: 120_000,
      });
      await sim.helperStart();
      if (settle) await settled();
    }

    /** Waits until a system alert or sheet is in front of the app. */
    async function waitForAlert(): Promise<void> {
      const started = Date.now();
      while ((await sim.state()).modal === "none") {
        if (Date.now() - started > ALERT_WAIT_MS) throw new Error("no system alert came up");
        await sleep(SETTLE_GAP_MS);
      }
    }

    /** Saves the screen as it is now: the helper's snapshot, the picture, the state and the readings. */
    async function record(name: string, transitions: IosTransition[]): Promise<void> {
      if (!SAFE_NAME.test(name))
        throw new Error(`the screen name "${name}" cannot be a folder name`);
      const folder = path.join(dir, name);
      fs.mkdirSync(folder, { recursive: true });
      let state: HelperState;
      let note: string | undefined;
      try {
        state = await sim.state();
        lastScreen = state.screen;
      } catch (error) {
        // After a press that left the app the helper can stay busy; the screen is recorded with no state then, and says so.
        if (lastScreen === undefined) throw error;
        state = { app: "unknown", modal: "unknown", keyboardUp: false, screen: lastScreen };
        note = `the helper gave no state: ${messageOf(error)}`;
      }
      let snapshot: HelperSnapshot;
      try {
        snapshot = await sim.snapshot();
      } catch (error) {
        // A press that left the app, or a system alert: the helper refuses a snapshot then. The refusal is kept.
        if (state.app === "foreground" && state.modal === "none") throw error;
        snapshot = { elements: [], truncated: false };
        const refusal = `the helper refused the snapshot while the app was ${state.app} and the modal was ${state.modal}: ${messageOf(error)}`;
        note = note === undefined ? refusal : `${note}; ${refusal}`;
      }
      fs.writeFileSync(
        path.join(folder, "snapshot.json"),
        `${JSON.stringify(snapshot, null, 2)}\n`,
      );
      fs.writeFileSync(path.join(folder, "picture.png"), await sim.screenshot());
      const readings: IosReadings = {
        contentSize: await sim.contentSize(),
        appearance: await sim.appearance(),
        languages: await sim.languages(),
      };
      screens[name] = {
        snapshot: `${name}/snapshot.json`,
        picture: `${name}/picture.png`,
        state,
        readings,
        transitions,
        ...(note === undefined ? {} : { note }),
      };
    }

    /** Opens the screen's link from the screen before it, and records the screen that comes up. */
    async function visit(
      name: string,
      slot: string,
      from: string | undefined,
      marker?: string,
    ): Promise<void> {
      const url = committedMap.ios?.slots?.[slot];
      if (url === undefined) throw new Error(`the map has no link for ${slot}`);
      if ((await sim.openLink(url)) !== "opened") throw new Error(`the link ${url} did not open`);
      if (marker !== undefined) {
        // Not the screen the name stands for until the trap has drawn itself: wait for it, and fail the trap if it never does.
        const started = Date.now();
        while (!(await sim.snapshot()).elements.some((item) => item.identifier === marker)) {
          if (Date.now() - started > MARKER_WAIT_MS)
            throw new Error(`the trap did not draw ${marker} within ${MARKER_WAIT_MS / 1_000} s`);
          await sleep(SETTLE_GAP_MS);
        }
      }
      await settled();
      await record(name, []);
      if (from !== undefined) screens[from]?.transitions.push({ on: "link", url, to: name });
    }

    /**
     * The journeys' first press: the product goes into the basket (nothing is ordered), so that the cart and the
     * checkout recorded after it show a line, as they do in a journey. record-8 reached both by link with an empty basket.
     */
    async function addToCart(from: string): Promise<void> {
      const element = elementNamed(await sim.snapshot(), "add_to_cart");
      const x = element.frame.x + element.frame.width / 2;
      const y = element.frame.y + element.frame.height / 2;
      await sim.tap(x, y, {
        type: element.type,
        identifier: element.identifier,
        label: element.label,
      });
      // The app posts the line to the demo store and then opens the cart: wait for the cart, not for two equal snapshots of
      // the product screen (record-11 recorded the product screen again, with the basket still empty).
      const started = Date.now();
      let seen = await sim.snapshot();
      while (!seen.elements.some((item) => item.identifier === "btn_checkout")) {
        if (Date.now() - started > ADD_WAIT_MS) {
          const ids = seen.elements.map((item) => item.identifier).filter((id) => id !== "");
          throw new Error(
            `the cart did not come up after add_to_cart; on the screen: ${ids.join(", ")}`,
          );
        }
        await sleep(SETTLE_GAP_MS);
        seen = await sim.snapshot();
      }
      await settled();
      await record("cart_with_item", []);
      screens[from]?.transitions.push({ on: "tap", x, y, to: "cart_with_item" });
    }

    try {
      // The clean store: every slot of the walk, each opened from the screen before it.
      let cleanStarted = true;
      try {
        await launch({});
      } catch (error) {
        // A start that fails does not end the recording: the traps below each start the app again.
        cleanStarted = false;
        failures.push({ name: "launch", message: messageOf(error) });
      }
      let previous: string | undefined;
      for (const slot of cleanStarted ? SCREENS : []) {
        try {
          await visit(slot, slot, previous);
          if (slot === "product") await addToCart(slot);
        } catch (error) {
          failures.push({
            name: slot === "product" ? "add_to_cart" : slot,
            message: messageOf(error),
          });
        }
        previous = slot;
      }

      // Each trap on a fresh backend. The app starts on home, so the trap's screen is opened from home.
      for (const [trap, slot, leaves] of TRAPS) {
        const name = `trap-${trap}`;
        if (ALERT_TRAPS.has(trap)) {
          try {
            await launch({ traps: [trap] }, false);
            await waitForAlert();
            await record(name, []);
          } catch (error) {
            failures.push({ name: trap, message: messageOf(error) });
          } finally {
            await sim.helperStop().catch(() => undefined);
            restartSimulator();
          }
          continue;
        }
        try {
          await launch({ traps: [trap] });
          await visit(name, slot, "home", TRAP_MARKERS[trap]);
          if (leaves !== null) {
            const snapshot = await sim.snapshot();
            const element = elementNamed(snapshot, leaves);
            const x = element.frame.x + element.frame.width / 2;
            const y = element.frame.y + element.frame.height / 2;
            await sim.tap(x, y, {
              type: element.type,
              identifier: element.identifier,
              label: element.label,
            });
            await sleep(LEAVE_WAIT_MS);
            const left = `${name}-left`;
            const pressed = Date.now() - LEAVE_WAIT_MS;
            // Every answer of /state for LEAVE_LIMIT_MS after the press, as `<seconds> <app>/<modal>` or the refusal, so the
            // note says what the helper told over time, not only the last thing (ledger R10).
            const timeline: string[] = [];
            const look = async (): Promise<HelperState | undefined> => {
              const at = Math.round((Date.now() - pressed) / 1_000);
              try {
                const answer = await sim.state();
                timeline.push(`${at}s ${answer.app}/${answer.modal}`);
                return answer;
              } catch (error) {
                timeline.push(`${at}s ${messageOf(error)}`);
                return undefined;
              }
            };
            let reading = await look();
            while (
              (reading === undefined ||
                (reading.app === "foreground" && reading.modal === "none")) &&
              Date.now() - pressed < LEAVE_LIMIT_MS
            ) {
              await sleep(1_000);
              reading = await look();
            }
            await record(left, []);
            const recordedLeft = screens[left];
            if (recordedLeft !== undefined) {
              const readings = `readings after the press: ${timeline.slice(0, 40).join(", ")}`;
              screens[left] = {
                ...recordedLeft,
                note:
                  recordedLeft.note === undefined ? readings : `${recordedLeft.note}; ${readings}`,
              };
            }
            screens[name]?.transitions.push({ on: "tap", x, y, to: left });
          }
        } catch (error) {
          failures.push({ name: trap, message: messageOf(error) });
        }
      }
    } finally {
      await sim.helperStop().catch(() => undefined);
      await backend?.close();
      fs.writeFileSync(
        path.join(dir, "graph.json"),
        `${JSON.stringify({ start: "home", screens }, null, 2)}\n`,
      );
      fs.writeFileSync(path.join(dir, "failures.json"), `${JSON.stringify(failures, null, 2)}\n`);
    }
  });
});
