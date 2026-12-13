import { normalizeText } from "../checks/amounts.js";
import { isAbsent } from "../map/schema.js";
import type { ElementFacts } from "../safety/gate.js";
import {
  type CouponForm,
  type JourneyDecision,
  type JourneyPressInput,
  type JourneyRefusal,
  journeyPressAllowed,
} from "../safety/journey.js";
import {
  ChoiceError,
  type Handle,
  type ItemLink,
  isAppPlatform,
  StaleElementError,
  type Surface,
} from "../surface/surface.js";
import { foldText } from "../text/fold.js";
import { type CountedHandles, countedHandles } from "./resolve.js";
import {
  clearBeforePress,
  clearEntryPage,
  coveredFailure,
  doneCount,
  type EntryState,
  type Failure,
  failed,
  findMapped,
  pointOf,
  type RunnerInput,
  refused,
  type StepResult,
} from "./runner.js";
import type { Step } from "./scenario.js";
import type { StaleWhy } from "./types.js";

/*
 * The steps that press a control of the page (spec 010, T072): an item of a list, a choice, and the cart's own controls.
 * Each step finds its element, asks the journey's rules (`journeyPressAllowed` decides, nothing here does), and presses
 * through the surface. A refusal names its reason in the fixed words below.
 */

/** What a refused step says, one line per reason. The store's own text, an option, a code and a search word never appear. */
export const REFUSAL_NOTES: Readonly<Record<JourneyRefusal, string>> = {
  payment_latched: "The payment page has been reached, so this journey presses nothing more.",
  checkout_phase: "The journey is at the checkout, so this step presses nothing.",
  checkout_control_visible:
    "A control that leads to the checkout is on the page, so this step does not press.",
  no_words: "The control has no words the journey can read, so it is not pressed.",
  wording: "The control's words are not those a journey may press, so it is not pressed.",
  typed_form: "The control sends a form with a field to type in, so it is not pressed.",
  leaves_store: "The control leads off the store, so it is not pressed.",
  step_words: "The control is not the one this step names. Check its element in the map.",
  quantity_value: "The quantity is not a whole number from 1 to 10 for a plain field.",
  coupon_field: "The field is not a coupon field, so no code is typed into it.",
  coupon_code: "The code is not one a coupon takes: letters, digits, hyphens and underscores.",
  gate: "The safety gate does not allow this press.",
};

/** The note of an item with no link to press: the step presses no button inside an item. */
export const NO_LINK_NOTE =
  "The item has no link to press, and a button inside an item is never pressed.";

/** The note of a quantity that did not change by one after a press: the step stops, it does not guess. */
const NOT_MOVED_NOTE = "The quantity did not change by one after a press, so the step stopped.";

/** The most presses a quantity step makes with the plus and minus buttons. */
const MAX_QUANTITY_PRESSES = 9;

/** A handle a step presses, with the facts the journey's rules judge. */
interface Pressable {
  readonly handle: Handle;
  readonly facts: ElementFacts;
}

/** The result of finding a handle a step presses, or the failure that stops the step. */
type Found<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly failure: Failure };

/** A stale step with the reason given, in the record the report keeps. */
function staleAs(id: string, why: StaleWhy): Failure {
  return {
    ok: false,
    record: { outcome: "stale", element: id, reason: why },
    blocking: { kind: "stale", element: id, why },
  };
}

/** What the failure of a count element is, as the step records it. A cover over a list is recorded as one. */
function listFailure(
  id: string,
  found: Exclude<CountedHandles, { readonly state: "ok" }>,
  entry: EntryState | null,
): Failure {
  if (found.state === "not_mapped") {
    return {
      ok: false,
      record: { outcome: "stale", element: id, reason: "not_mapped" },
      blocking: { kind: "not_mapped", element: id },
    };
  }
  if (found.state === "absent") {
    return {
      ok: false,
      record: { outcome: "failed", element: id, reason: "confirmed_absent" },
      blocking: { kind: "failed" },
    };
  }
  if (found.state === "blocked") {
    return {
      ok: false,
      record: { outcome: "failed", element: id, reason: found.why },
      blocking: found.why === "not_settled" ? { kind: "not_settled" } : { kind: "failed" },
    };
  }
  if (entry?.covered === true && found.why === "element_not_found") return coveredFailure(id);
  return staleAs(id, found.why);
}

/** The counted nodes of a list. The entry steps may clear a layer first, as `findMapped` does, and the list is read again. */
async function listNodes(
  input: RunnerInput,
  surface: Surface,
  id: string,
  entry: EntryState | null,
): Promise<Found<readonly Handle[]>> {
  const read = (): Promise<CountedHandles> =>
    countedHandles(surface, input.map.elements[id], input.pack.elements.get(id));
  let found = await read();
  if (
    entry !== null &&
    entry.page !== null &&
    found.state === "stale" &&
    found.why === "element_not_found"
  ) {
    if (await clearEntryPage(entry, surface, entry.page, false)) found = await read();
  }
  if (found.state === "ok") return { ok: true, value: found.handles };
  return { ok: false, failure: listFailure(id, found, entry) };
}

/**
 * Clears what covers a node before the press, and finds it again when an entry step acted on the way. Without an entry
 * plan a layer over the node stops the step as covered: nothing else may press through it.
 */
async function clearedHandle(
  surface: Surface,
  entry: EntryState | null,
  id: string,
  locate: () => Promise<Found<Handle>>,
): Promise<Found<Handle>> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const found = await locate();
    if (!found.ok) return found;
    if (entry === null) {
      const cover = surface.coverOf === undefined ? null : await surface.coverOf(found.value);
      return cover === null ? found : { ok: false, failure: coveredFailure(id) };
    }
    const before = doneCount(entry.actor);
    const verdict = await entry.actor.clearElement(found.value, {
      page: entry.page,
      step: entry.step,
      element: id,
    });
    if (verdict === "covered") return { ok: false, failure: coveredFailure(id) };
    if (doneCount(entry.actor) === before) return found;
  }
  return { ok: false, failure: failed(id, "a layer kept covering the element") };
}

/**
 * The link an item press goes to, from the links inside an item (spec 010, T072): the address most of them share is the
 * item's own (on a tie, the first in the document); of the links with it, the first with words, or the first without.
 */
export function pickLink(links: readonly ItemLink[]): ItemLink | null {
  const first = links[0];
  if (first === undefined) return null;
  const counts = new Map<string, number>();
  for (const link of links) counts.set(link.address, (counts.get(link.address) ?? 0) + 1);
  let own = first.address;
  let most = 0;
  for (const link of links) {
    const count = counts.get(link.address) ?? 0;
    if (count > most) {
      own = link.address;
      most = count;
    }
  }
  const same = links.filter((link) => link.address === own);
  return same.find((link) => link.name.trim() !== "") ?? same[0] ?? null;
}

/**
 * Whether a control that leads to the checkout is on the page (`checkoutControlVisible`). Only a button is asked: a link,
 * a field or a list is judged without the page's checkout control.
 */
async function checkoutControlOf(surface: Surface, facts: ElementFacts): Promise<boolean> {
  if (facts.role !== "button") return false;
  if (surface.checkoutControlVisible === undefined) return true;
  return surface.checkoutControlVisible();
}

/** The journey's rules for one press. The phase and the scope are read now, so a later press asks again. */
function askJourney(
  surface: Surface,
  asked: Pick<JourneyPressInput, "step" | "facts"> & Partial<JourneyPressInput>,
): JourneyDecision {
  return journeyPressAllowed({
    option: null,
    typed: null,
    couponForm: null,
    checkoutControlVisible: false,
    consentWords: [],
    phase: surface.phaseController.current,
    scope: surface.scope,
    ...asked,
  });
}

/** Presses one element the rules allowed, and records the press. The page is the step's landing page. */
async function pressAllowed(
  input: RunnerInput,
  surface: Surface,
  id: string,
  handle: Handle,
  page: string | null,
): Promise<StepResult> {
  const point = await pointOf(input, surface, handle);
  let recorded = false;
  try {
    await surface.press(handle);
    input.path?.press(id, point, "done");
    recorded = true;
    await surface.settle();
  } catch (error) {
    if (!recorded) input.path?.press(id, point, "failed");
    // The element at the point was not the one the rules judged (iOS, S12): the step is stale, nothing is pressed again.
    if (error instanceof StaleElementError) return staleAs(id, "element_not_found");
    return failed(id, "the press failed", isAppPlatform(surface.platform) ? error : undefined);
  }
  return { ok: true, page };
}

/**
 * One press of a journey step: the rules first, then the press. Refused presses are recorded as refused, with their fixed
 * note. `asked` carries what the step judges beyond the element's facts.
 */
async function judgedPress(
  input: RunnerInput,
  surface: Surface,
  id: string,
  chosen: Pressable,
  asked: Omit<Pick<JourneyPressInput, "step"> & Partial<JourneyPressInput>, "facts">,
  page: string | null,
): Promise<StepResult> {
  const point = await pointOf(input, surface, chosen.handle);
  const decision = askJourney(surface, { ...asked, facts: chosen.facts });
  if (!decision.allowed) {
    input.path?.press(id, point, "refused");
    return refused(id, REFUSAL_NOTES[decision.reason]);
  }
  return pressAllowed(input, surface, id, chosen.handle, page);
}

/** Finds a mapped element that a step presses: found and cleared as every press is, with its facts. */
async function pressableOf(
  input: RunnerInput,
  surface: Surface,
  id: string,
  entry: EntryState | null,
): Promise<Found<Pressable>> {
  const found = await findMapped(input, surface, id, entry);
  if (!found.ok) return found;
  const cleared = await clearBeforePress(input, surface, entry, id, found.resolved);
  if (!cleared.ok) return cleared;
  const { resolved } = cleared;
  if (resolved.facts === null || resolved.handle === null)
    return { ok: false, failure: staleAs(id, "guard_failed") };
  return { ok: true, value: { handle: resolved.handle, facts: resolved.facts } };
}

/** `open_item`: presses the item at one place of a list, through the same rules as every press (spec 010, T072). */
export async function openItemStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = step.target ?? "";
  const place = step.place ?? 0;
  const locate = async (): Promise<Found<Handle>> => {
    const nodes = await listNodes(input, surface, id, entry);
    if (!nodes.ok) return nodes;
    const handle = nodes.value[place - 1];
    // A list shorter than the place is a map that no longer matches the page.
    return handle === undefined
      ? { ok: false, failure: staleAs(id, "element_not_found") }
      : { ok: true, value: handle };
  };
  const item = await clearedHandle(surface, entry, id, locate);
  if (!item.ok) return item.failure;
  const target = await itemTarget(surface, item.value);
  if (target === null) {
    input.path?.press(id, null, "refused");
    return refused(id, NO_LINK_NOTE);
  }
  const checkoutControlVisible = await checkoutControlOf(surface, target.facts);
  return judgedPress(
    input,
    surface,
    id,
    target,
    { step: "open_item", checkoutControlVisible },
    step.page,
  );
}

/**
 * The element an item press goes to: the item itself when it is a link or a button; otherwise the link inside it that
 * `pickLink` names. Null when the item has no link a press can use.
 */
async function itemTarget(surface: Surface, item: Handle): Promise<Pressable | null> {
  const own = await surface.facts(item);
  if (own !== null && (own.role === "link" || own.role === "button")) {
    return { handle: item, facts: own };
  }
  const link = pickLink((await surface.itemLinks?.(item)) ?? []);
  if (link === null) return null;
  const facts = await surface.facts(link.handle);
  return facts === null ? null : { handle: link.handle, facts };
}

/** `choose` on a list of choices: the one node whose name or text is the option, after the project's text folding. */
async function chooseAmongNodes(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = step.target ?? "";
  const option = step.option ?? "";
  const wanted = foldText(option);
  const locate = async (): Promise<Found<Handle>> => {
    const nodes = await listNodes(input, surface, id, entry);
    if (!nodes.ok) return nodes;
    const matches: Handle[] = [];
    for (const handle of nodes.value) {
      const facts = await surface.facts(handle);
      if (
        facts !== null &&
        (foldText(facts.name) === wanted || foldText(facts.visibleText) === wanted)
      ) {
        matches.push(handle);
      }
    }
    const [only] = matches;
    if (only === undefined) return { ok: false, failure: staleAs(id, "element_not_found") };
    if (matches.length > 1) return { ok: false, failure: staleAs(id, "element_ambiguous") };
    return { ok: true, value: only };
  };
  const chosen = await clearedHandle(surface, entry, id, locate);
  if (!chosen.ok) return chosen.failure;
  const facts = await surface.facts(chosen.value);
  if (facts === null) return staleAs(id, "guard_failed");
  const checkoutControlVisible = await checkoutControlOf(surface, facts);
  return judgedPress(
    input,
    surface,
    id,
    { handle: chosen.value, facts },
    { step: "choose", option, checkoutControlVisible },
    step.page,
  );
}

/** `choose` on a select: the option is chosen by its label. An option the select lacks is stale, never a crash. */
async function chooseFromSelect(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = step.target ?? "";
  const option = step.option ?? "";
  const found = await pressableOf(input, surface, id, entry);
  if (!found.ok) return found.failure;
  const { handle, facts } = found.value;
  if (facts.role !== "combobox" && facts.role !== "listbox") return staleAs(id, "guard_failed");
  const point = await pointOf(input, surface, handle);
  const decision = askJourney(surface, { step: "choose", facts, option });
  if (!decision.allowed) {
    input.path?.press(id, point, "refused");
    return refused(id, REFUSAL_NOTES[decision.reason]);
  }
  try {
    if (surface.choose === undefined) throw new Error("this surface cannot choose from a list");
    await surface.choose(handle, option);
    input.path?.press(id, point, "done");
    await surface.settle();
  } catch (error) {
    input.path?.press(id, point, "failed");
    if (error instanceof ChoiceError) return staleAs(id, error.why);
    return failed(id, "the choice failed", isAppPlatform(surface.platform) ? error : undefined);
  }
  return { ok: true, page: step.page };
}

/** `choose`: a select takes the option by its label; a count element takes the node with the option's words. */
export async function chooseStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const definition = input.pack.elements.get(step.target ?? "");
  if (definition?.type === "count") return chooseAmongNodes(input, surface, step, entry);
  return chooseFromSelect(input, surface, step, entry);
}

/** The words that name each language a switch may ask for, folded before they are compared (spec 010, T074). */
const LANGUAGE_WORDS: Readonly<Record<string, readonly string[]>> = {
  en: ["English", "الإنجليزية", "إنجليزي"],
  ar: ["العربية", "عربي", "Arabic"],
};

/** The addresses the journey's own steps reached, in order: a back step goes only to one of them. */
export class JourneyTrail {
  readonly #reached: string[] = [];

  /** Records the address a step left the shopper at; the same address twice in a row is one page. */
  record(address: string | undefined): void {
    if (address === undefined || this.#reached.at(-1) === address) return;
    this.#reached.push(address);
  }

  /** The page a back step goes to: the last one the journey reached that is not this page. Null when there is none. */
  backTarget(current: string): string | null {
    let index = this.#reached.length - 1;
    while (index >= 0 && this.#reached[index] === current) index -= 1;
    if (index < 0) return null;
    // The trail is cut at the page it goes back to: the page after it is no longer one the journey stands on.
    this.#reached.length = index + 1;
    return this.#reached[index] ?? null;
  }
}

/**
 * `press`: one control the project named, pressed once. The page's checkout controls are asked every time, so a press
 * is refused where a control to the checkout is visible (spec 010, T074).
 */
export async function pressStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = step.target ?? "";
  if (input.pack.elements.get(id)?.type !== "action") return staleAs(id, "guard_failed");
  const found = await pressableOf(input, surface, id, entry);
  if (!found.ok) return found.failure;
  // A surface that cannot read the page, or has no such reading, counts a checkout control as visible.
  const checkoutControlVisible = (await surface.checkoutControlVisible?.()) ?? true;
  return judgedPress(
    input,
    surface,
    id,
    found.value,
    { step: "press", checkoutControlVisible },
    step.page,
  );
}

/** `switch_language: en` (or ar): the store's own language control, when its words name that language (spec 010, T074). */
export async function switchLanguageStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = "layout.language";
  const found = await pressableOf(input, surface, id, entry);
  if (!found.ok) return found.failure;
  const { facts, handle } = found.value;
  const wanted = LANGUAGE_WORDS[step.target ?? ""] ?? [];
  const shown = [facts.name, facts.visibleText].map((text) => foldText(text));
  const named = wanted.some((word) => shown.some((text) => text.includes(foldText(word))));
  if (!named) return refused(id, REFUSAL_NOTES.step_words);
  return judgedPress(input, surface, id, { handle, facts }, { step: "switch_language" }, step.page);
}

/**
 * `back`: goes back one page, to an address the journey's own steps reached and no other. Refused once the payment is
 * latched; failed when the journey has no earlier page, or the browser did not go back where the journey says.
 */
export async function backStep(
  surface: Surface,
  step: Step,
  trail: JourneyTrail,
): Promise<StepResult> {
  if (surface.phaseController.current === "payment-latched") {
    return refused("back", REFUSAL_NOTES.payment_latched);
  }
  const current = surface.address?.();
  if (current === undefined || surface.back === undefined) {
    return failed(null, "this surface cannot go back");
  }
  const target = trail.backTarget(current);
  if (target === null) return failed(null, "the journey has no earlier page to go back to");
  if ((await surface.back()) !== "moved") return failed(null, "the browser did not go back");
  await surface.settle();
  if (surface.address?.() !== target) return failed(null, "the browser went back to another page");
  return { ok: true, page: step.page };
}

/** The steps that act on the page as a whole: `press`, `switch_language` and `back`. Null for any other verb. */
export async function pageStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
  trail: JourneyTrail,
): Promise<StepResult | null> {
  if (step.verb === "press") return pressStep(input, surface, step, entry);
  if (step.verb === "switch_language") return switchLanguageStep(input, surface, step, entry);
  if (step.verb === "back") return backStep(surface, step, trail);
  return null;
}

/** `open_cart`, `remove_from_cart`: one named control of the cart, pressed once. */
async function namedStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
  id: string,
): Promise<StepResult> {
  const found = await pressableOf(input, surface, id, entry);
  if (!found.ok) return found.failure;
  return judgedPress(
    input,
    surface,
    id,
    found.value,
    { step: step.verb as JourneyPressInput["step"] },
    step.page,
  );
}

/** Between two presses of one step the page may have changed: the safety layers are checked, and a wall or a leaving stops it. */
async function stillSafe(surface: Surface, id: string): Promise<Failure | null> {
  const safety = await surface.checkSafety();
  if (safety.wall !== null || safety.departure !== null)
    return failed(id, "a wall or a leaving appeared");
  return null;
}

/** The number a page shows, as a whole number, or null when it shows none. Arabic-Indic and Persian digits count too. */
function numberShown(facts: ElementFacts): number | null {
  const text = normalizeText(facts.visibleText.trim() || facts.value.trim()).trim();
  return /^\d+$/u.test(text) ? Number(text) : null;
}

/** The number written as a list shows it: Western digits, then Arabic-Indic, then Persian (spec 010, T073). */
function numberForms(count: number): string[] {
  const digitsFrom = (zero: number): string =>
    String(count).replace(/\d/gu, (digit) => String.fromCodePoint(zero + Number(digit)));
  return [String(count), digitsFrom(0x0660), digitsFrom(0x06f0)];
}

/**
 * Chooses the quantity from a list. A list that shows the number in other digits has no option with the Western number,
 * so the other forms are tried in turn; any other failure is not hidden.
 */
async function chooseQuantity(surface: Surface, handle: Handle, count: number): Promise<void> {
  if (surface.choose === undefined) throw new Error("this surface cannot choose from a list");
  let missing: ChoiceError | null = null;
  for (const label of numberForms(count)) {
    try {
      await surface.choose(handle, label);
      return;
    } catch (error) {
      if (!(error instanceof ChoiceError) || error.why !== "element_not_found") throw error;
      missing = error;
    }
  }
  throw missing ?? new Error("no form of the number was tried");
}

/** The quantity's own control kinds: a select or a text box is set by its value. Anything else only shows the number. */
const QUANTITY_FIELD_ROLES: ReadonlySet<string> = new Set([
  "combobox",
  "listbox",
  "textbox",
  "spinbutton",
]);

/** `set_quantity`: the cart line's quantity, by the field, the list, or the plus and minus buttons (spec 010, T073). */
export async function setQuantityStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = "cart.quantity";
  const count = Number(step.target);
  const found = await pressableOf(input, surface, id, entry);
  if (!found.ok) return found.failure;
  const { handle, facts } = found.value;
  if (QUANTITY_FIELD_ROLES.has(facts.role)) {
    const point = await pointOf(input, surface, handle);
    const decision = askJourney(surface, { step: "set_quantity", facts, typed: String(count) });
    if (!decision.allowed) {
      input.path?.press(id, point, "refused");
      return refused(id, REFUSAL_NOTES[decision.reason]);
    }
    try {
      if (facts.role === "combobox" || facts.role === "listbox") {
        await chooseQuantity(surface, handle, count);
      } else {
        await surface.fill(handle, String(count));
        await surface.leaveField(handle);
      }
      input.path?.press(id, point, "done");
    } catch (error) {
      input.path?.press(id, point, "failed");
      if (error instanceof ChoiceError) return staleAs(id, error.why);
      return failed(
        id,
        "the quantity could not be set",
        isAppPlatform(surface.platform) ? error : undefined,
      );
    }
    await surface.settle();
    return setQuantityUpdate(input, surface, step, entry);
  }
  return setQuantityByButtons(input, surface, step, entry, count, facts);
}

/** Presses the cart's own update button after a typed quantity, when the map names it and it is not absent. */
async function setQuantityUpdate(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = "cart.quantity_update";
  const mapped = input.map.elements[id];
  if (mapped === undefined || isAbsent(mapped) || input.pack.elements.get(id) === undefined) {
    return { ok: true, page: step.page };
  }
  const found = await pressableOf(input, surface, id, entry);
  if (!found.ok) return found.failure;
  return judgedPress(input, surface, id, found.value, { step: "set_quantity" }, step.page);
}

/** The plus and minus buttons, pressed until the number shown is the quantity asked, at most nine times (spec 010, T073). */
async function setQuantityByButtons(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
  count: number,
  shown: ElementFacts,
): Promise<StepResult> {
  const id = "cart.quantity";
  let current = numberShown(shown);
  if (current === null) return failed(id, "the quantity shown is not a whole number");
  for (let presses = 0; current !== count; presses += 1) {
    if (presses === MAX_QUANTITY_PRESSES)
      return failed(id, "the quantity was not reached in nine presses");
    if (presses > 0) {
      const safe = await stillSafe(surface, id);
      if (safe !== null) return safe;
    }
    const wanted = count > current ? "cart.quantity_more" : "cart.quantity_fewer";
    const button = await pressableOf(input, surface, wanted, entry);
    if (!button.ok) return button.failure;
    const pressed = await judgedPress(
      input,
      surface,
      wanted,
      button.value,
      { step: "set_quantity" },
      step.page,
    );
    if (!pressed.ok) return pressed;
    const again = await pressableOf(input, surface, id, entry);
    if (!again.ok) return again.failure;
    const next: number | null = numberShown(again.value.facts);
    const moved: number = count > current ? 1 : -1;
    if (next === null || next !== current + moved) return failed(id, NOT_MOVED_NOTE);
    current = next;
  }
  return { ok: true, page: step.page };
}

/**
 * `apply_coupon`: types the code the developer wrote into the cart's coupon field, then presses the button beside it. The
 * code is in no record, no note and no debug line; a refused button clears the field again (spec 010, T073).
 */
async function applyCouponStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const fieldId = "cart.coupon_field";
  const buttonId = "cart.coupon_apply";
  const code = step.target ?? "";
  const field = await pressableOf(input, surface, fieldId, entry);
  if (!field.ok) return field.failure;
  const { handle, facts } = field.value;
  const couponForm: CouponForm = { typedFields: facts.formFields, fieldLabel: facts.name };
  const point = await pointOf(input, surface, handle);
  const typing = askJourney(surface, {
    step: "apply_coupon_type",
    facts,
    typed: code,
    couponForm,
  });
  if (!typing.allowed) {
    input.path?.press(fieldId, point, "refused");
    return refused(fieldId, REFUSAL_NOTES[typing.reason]);
  }
  try {
    await surface.fill(handle, code);
  } catch {
    input.path?.press(fieldId, point, "failed");
    return failed(fieldId, "the coupon field could not be filled");
  }
  const safe = await stillSafe(surface, buttonId);
  if (safe !== null) return safe;
  const button = await pressableOf(input, surface, buttonId, entry);
  if (!button.ok) return clearCoupon(surface, handle, button.failure);
  const pressing = askJourney(surface, {
    step: "apply_coupon_press",
    facts: button.value.facts,
    couponForm,
  });
  if (!pressing.allowed) {
    input.path?.press(buttonId, await pointOf(input, surface, button.value.handle), "refused");
    return clearCoupon(surface, handle, refused(buttonId, REFUSAL_NOTES[pressing.reason]));
  }
  const pressed = await pressAllowed(input, surface, buttonId, button.value.handle, step.page);
  return pressed.ok ? pressed : clearCoupon(surface, handle, pressed);
}

/** Empties the coupon field after a refused or failed press, as a courtesy: the failure is what the step reports. */
async function clearCoupon(
  surface: Surface,
  handle: Handle,
  result: StepResult,
): Promise<StepResult> {
  try {
    await surface.clear(handle);
  } catch {
    // The field may have left the page; the step still reports what stopped it.
  }
  return result;
}

/** Runs one of the cart steps (spec 010, T073). Returns null for a verb of another group. */
export async function cartStep(
  input: RunnerInput,
  surface: Surface,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult | null> {
  if (step.verb === "open_cart") return namedStep(input, surface, step, entry, "cart.open");
  if (step.verb === "remove_from_cart")
    return namedStep(input, surface, step, entry, "cart.remove");
  if (step.verb === "set_quantity") return setQuantityStep(input, surface, step, entry);
  if (step.verb === "apply_coupon") return applyCouponStep(input, surface, step, entry);
  return null;
}
