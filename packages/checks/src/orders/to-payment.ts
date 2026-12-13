import type { Locator, Page } from "playwright";
import type { BrowserSession } from "../browser/session.js";
import { decide } from "../safety/gate.js";
import { isContinueSubmit } from "../safety/wordlists.js";
import type { WebSurface } from "../surface/web.js";

/*
 * From the page where the journey ended to the page that shows the payment options (spec 010, part 1). It presses only the
 * store's own continue control, once for each step, and never chooses between two of them. The gate of the safety layer
 * decides each press; nothing here types, and nothing here orders.
 */

export type ToPaymentStop =
  | "address_needed"
  | "no_continue"
  | "two_continues"
  | "refused_by_gate"
  | "no_payment_options"
  | "cannot_read";

export type ToPayment = { readonly ok: true } | { readonly ok: false; readonly why: ToPaymentStop };

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_PRESSES = 3;
const POLL_MS = 100;
/** The controls a shopper can press to move on; the gate reads each one before it is pressed. */
const CONTROLS = 'button, input[type="submit"], input[type="button"], input[type="image"]';

interface ContinueControl {
  readonly locator: Locator;
  readonly label: string;
}

/** What a control is labelled with: its text, or its value when it is an input. Read inside the page. */
function labelOfControl(node: Element): string {
  return node instanceof HTMLInputElement ? node.value : (node.textContent ?? "");
}

/**
 * True when the control's form can be sent as it stands: nothing is typed to make it valid. A control in no form is held
 * to every field of the page, since nothing says which of them it sends.
 */
function formCanBeSent(node: Element): boolean {
  const form =
    node instanceof HTMLButtonElement || node instanceof HTMLInputElement ? node.form : null;
  if (form !== null) return form.checkValidity();
  return [
    ...document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "input, select, textarea",
    ),
  ].every((field) => field.checkValidity());
}

/** The visible, enabled controls whose whole label is continue wording, in page order. Reads only. */
async function continueControls(page: Page): Promise<ContinueControl[]> {
  const controls = page.locator(CONTROLS);
  const count = await controls.count();
  const found: ContinueControl[] = [];
  for (let index = 0; index < count; index += 1) {
    const locator = controls.nth(index);
    if (!(await locator.isVisible()) || !(await locator.isEnabled())) continue;
    const label = (await locator.evaluate(labelOfControl)).replace(/\s+/g, " ").trim();
    if (isContinueSubmit(label)) found.push({ locator, label });
  }
  return found;
}

/** What the page is for this step: its address and its continue control. A press that changes neither did nothing. */
function stateKey(url: string, controls: readonly ContinueControl[]): string {
  return [url, ...controls.map((control) => control.label)].join("\n");
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Waits until the page changes from `before`, or the time is up. Never presses. */
async function waitForChange(page: Page, before: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const now = await continueControls(page).then(
      (controls) => stateKey(page.url(), controls),
      () => before,
    );
    if (now !== before) {
      await page
        .waitForLoadState("domcontentloaded", { timeout: timeoutMs })
        .catch(() => undefined);
      return;
    }
  }
}

/** Every reason to stop before the first press, read from the page. Null when the press may go ahead. */
async function beforePress(control: ContinueControl): Promise<ToPaymentStop | null> {
  const complete = await control.locator.evaluate(formCanBeSent);
  return complete ? null : "address_needed";
}

/**
 * Moves the journey from the page it ended on to the page with the payment options. Stops, with a reason, when the page
 * already has them (no press), has no continue control, has two, needs an address that is not saved, is refused by the
 * gate, or still shows no options after the presses allowed.
 */
export async function toPayment(
  session: BrowserSession,
  surface: WebSurface,
  options: { readonly timeoutMs?: number; readonly maxPresses?: number },
): Promise<ToPayment> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxPresses = options.maxPresses ?? DEFAULT_MAX_PRESSES;
  let presses = 0;
  let pressedKey: string | null = null;
  for (;;) {
    if ((await session.checkPayment()).paymentControls) return { ok: true };

    const controls = await continueControls(session.page);
    const [control] = controls;
    if (controls.length === 0) {
      return { ok: false, why: presses === 0 ? "no_continue" : "no_payment_options" };
    }
    if (controls.length > 1 || control === undefined) return { ok: false, why: "two_continues" };

    const key = stateKey(session.page.url(), controls);
    // The same page with the same control after a press: that press did nothing, and a second one is not made.
    if (key === pressedKey) return { ok: false, why: "no_payment_options" };
    const stop = await beforePress(control);
    if (stop !== null) return { ok: false, why: stop };
    if (presses >= maxPresses) return { ok: false, why: "no_payment_options" };

    const facts = await surface.facts(control.locator);
    if (facts === null) return { ok: false, why: "cannot_read" };
    const decision = decide(
      { tool: "click", element: facts },
      surface.phaseController.current,
      surface.scope,
    );
    if (!decision.allowed) return { ok: false, why: "refused_by_gate" };

    await surface.press(control.locator);
    presses += 1;
    pressedKey = key;
    await waitForChange(session.page, key, timeoutMs);
  }
}

/** The plain English for each stop, for a developer, with what to do next. */
export function toPaymentText(why: ToPaymentStop): string {
  switch (why) {
    case "address_needed":
      return (
        "The checkout form is not complete, so Meyar typed nothing and pressed nothing. Give the test account a saved " +
        "address in the store, then begin the journey with `sign_in: test_account`."
      );
    case "no_continue":
      return (
        "The page has no visible, enabled control whose whole label is continue wording. Check that the journey " +
        "reached the checkout, and that the store's continue control is a plain button."
      );
    case "two_continues":
      return (
        "The page has two continue controls, so Meyar chose neither. Make the store show one continue control on " +
        "this page, or name the step that leads to the payment options."
      );
    case "refused_by_gate":
      return (
        "The safety gate refused the continue control, so it was not pressed. The journey stops here; read the " +
        "gate's reason in the run's log before changing the journey."
      );
    case "no_payment_options":
      return (
        "The payment options did not appear after the continue control was pressed (up to the allowed presses). " +
        "Open the store's checkout in a browser and check what the continue control does."
      );
    case "cannot_read":
      return (
        "The continue control could not be read, so it was not pressed. Check that the page loads and that its " +
        "controls are plain buttons."
      );
  }
}
