import type { Locator, Page } from "playwright";
import { readDeclaredTypes } from "../browser/declared.js";
import { locatorFacts } from "../browser/elements.js";
import { type ControlRead, readCheckoutControls, readItemLinks } from "../browser/journey-read.js";
import { readLinks } from "../browser/links.js";
import { OUTLINE_SELECTOR, outlinePage, outlinePicked } from "../browser/outline.js";
import type { PromptRecord } from "../browser/prompts.js";
import { type Repeated, readRepeatedValues } from "../browser/repeated.js";
import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { BlockedNavigation, BrowserSession } from "../browser/session.js";
import { type Cover, type CoverAsk, type CoverReading, readCover } from "../entry/cover.js";
import type { OutlineItem } from "../map/inspect.js";
import type { Find } from "../map/schema.js";
import { fieldRejects } from "../run/forms.js";
import { MAX_CANDIDATES } from "../run/resolve.js";
import { detectWall } from "../run/walls.js";
import type { ElementFacts } from "../safety/gate.js";
import { targetsOrdering } from "../safety/intent.js";
import type { PhaseController } from "../safety/phases.js";
import { isProceedToCheckout } from "../safety/wordlists.js";
import { RunError } from "../scan/errors.js";
import {
  type Candidate,
  type CandidatesResult,
  ChoiceError,
  type Environment,
  type FoundMapElement,
  type Handle,
  type ItemLink,
  type LayoutReading,
  type Point,
  type SafetyReading,
  type Scope,
  type Surface,
  type SurfaceSignals,
} from "./surface.js";

const STEP_TIMEOUT_MS = 15_000;
/** A page taller than this is photographed as its first screen only: a picture of a page without end would be useless. */
const MAX_FULL_PAGE_PX = 8_000;
const POINT_TIMEOUT_MS = 1_000;

/** Runs inside the page: must stay self-contained. */
function readCandidates(elements: Element[]): Candidate[] {
  const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();
  return elements.map((element) => {
    const style = getComputedStyle(element);
    const visible =
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none";
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (element as HTMLElement).innerText;
    const text = collapse(typeof rendered === "string" ? rendered : (element.textContent ?? ""));
    const previous = element.previousElementSibling;
    let label = "";
    if (previous !== null && collapse(previous.textContent ?? "") !== "") {
      label = collapse(previous.textContent ?? "");
    } else if (element.parentElement !== null) {
      label = collapse(
        (element.parentElement.textContent ?? "").replace(element.textContent ?? "", ""),
      );
    }
    return { visible, text, label };
  });
}

/** Runs inside the page: must stay self-contained. Reads direction, overflow and clipped text under a node. */
function readLayout(node: Element): { direction: 0 | 1; overflow: number; clipped: number } {
  const root = node as HTMLElement;
  const direction: 0 | 1 = getComputedStyle(root).direction === "rtl" ? 1 : 0;
  const overflow = Math.max(0, root.scrollWidth - root.clientWidth);
  let clipped = 0;
  const all = Array.from(root.querySelectorAll("*")).slice(0, 4000);
  for (const element of all) {
    const box = element as HTMLElement;
    if (box.clientWidth === 0 || box.clientHeight === 0) continue;
    const hasOwnText = Array.from(box.childNodes).some(
      (child) => child.nodeType === 3 && (child.textContent ?? "").trim() !== "",
    );
    if (!hasOwnText) continue;
    const style = getComputedStyle(box);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const cutAcross =
      (style.overflowX === "hidden" || style.overflowX === "clip") &&
      style.textOverflow !== "ellipsis" &&
      box.scrollWidth > box.clientWidth + 1;
    const clamp = (style as unknown as { webkitLineClamp?: string }).webkitLineClamp;
    const cutDown =
      (style.overflowY === "hidden" || style.overflowY === "clip") &&
      (clamp === undefined || clamp === "none") &&
      box.scrollHeight > box.clientHeight + 1;
    if (cutAcross || cutDown) clipped += 1;
  }
  return { direction, overflow, clipped };
}

function candidatesOf(page: Page, element: FoundMapElement): Locator {
  // A web run holds web finds only (the map's `elements`); an Android find never reaches this surface.
  const find = element.find as Find;
  if (find.css !== undefined) return page.locator(find.css);
  const role = find.role as Parameters<Page["getByRole"]>[0];
  return page.getByRole(role, find.name === undefined ? {} : { name: find.name });
}

/**
 * The web surface: a `Surface` over one `BrowserSession`. Every Playwright call the run logic
 * needs is made here; the gate, the phase latch and the request filter stay where the session
 * keeps them. It changes no behaviour of the web path.
 */
/** The explorer's reading of one page (see `WebSurface.readForExplore`). Link names and titles are store text. */
export interface ExplorePageRead {
  readonly address: string;
  /** The page's `<html lang>`, as written; empty when it has none. */
  readonly language: string;
  readonly title: string;
  readonly links: readonly { readonly address: string; readonly name: string }[];
  readonly repeated: Repeated;
  /** A form that sends still needs a choice: a select with no value, or a radio group with nothing checked. */
  readonly unselectedChoice: boolean;
  /**
   * The types the page declares about itself, in lower case: the `@type` of its schema.org JSON-LD (in a graph too) and
   * its `og:type`. Store text: at most 20, each at most 60 characters, used only to classify the page.
   */
  readonly declares: readonly string[];
}

/** The facts an address alone gives: what `targetsOrdering` reads of a link. */
function addressFacts(address: string): ElementFacts {
  return {
    role: "link",
    name: "",
    visibleText: "",
    value: "",
    tag: "a",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: address,
  };
}

/**
 * Whether a control's address leads to the checkout: a path whose last part is `checkout`, or an address the safety layer
 * reads as an order. An address that cannot be read counts as the checkout, so the press is refused.
 */
function leadsToCheckout(address: string | null): boolean {
  if (address === null) return false;
  let path: string;
  try {
    path = new URL(address).pathname;
  } catch {
    return true;
  }
  const parts = path.split("/").filter((part) => part !== "");
  return parts.at(-1) === "checkout" || targetsOrdering(addressFacts(address));
}

/** How long a cover question waits for its element, so one that is gone does not cost the time of a whole step. */
const COVER_READ_MS = 2_000;

export class WebSurface implements Surface {
  readonly platform = "web" as const;
  readonly signals?: SurfaceSignals;
  readonly #session: BrowserSession;
  /** Whether the last plain screen picture was of the whole page, which decides what a position is measured against. */
  #wholePage = false;

  constructor(session: BrowserSession) {
    this.#session = session;
    if (session.signals !== null) this.signals = session.signals;
  }

  get phaseController(): PhaseController {
    return this.#session.phaseController;
  }

  get scope(): Scope {
    return this.#session.scope;
  }

  get #page(): Page {
    return this.#session.page;
  }

  /** The acting verbs ask the session first: a window handed to a person is refused for good (spec 010, W-S1). */
  #mayAct(): void {
    if (!this.#session.mayAct) {
      throw new RunError(
        "invalid_options",
        "Meyar may not act in this window any more: the payment step was reached, or a person has it. Only a person acts from here.",
      );
    }
  }

  async begin(): Promise<void> {
    this.#page.setDefaultTimeout(STEP_TIMEOUT_MS);
    this.#page.setDefaultNavigationTimeout(STEP_TIMEOUT_MS);
  }

  /** Navigates to an absolute address; refused when the scope does not allow it. */
  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.#mayAct();
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      return "failed";
    }
    if (!this.#session.scope.allows(url)) return "refused";
    try {
      await this.#session.goto(url.href);
    } catch {
      return "failed";
    }
    return "opened";
  }

  async candidates(mapped: FoundMapElement): Promise<CandidatesResult> {
    const candidates = candidatesOf(this.#page, mapped);
    try {
      const count = await candidates.count();
      if (count > MAX_CANDIDATES) return { state: "too_many" };
      const items = count === 0 ? [] : await candidates.evaluateAll(readCandidates);
      return {
        state: "ok",
        items,
        handleOf: (index: number): Handle => candidates.nth(index),
      };
    } catch {
      return { state: "not_found" };
    }
  }

  async facts(handle: Handle): Promise<ElementFacts | null> {
    return locatorFacts(handle as Locator);
  }

  async readLayout(handle: Handle): Promise<LayoutReading | null> {
    try {
      return await (handle as Locator).evaluate(readLayout);
    } catch {
      return null;
    }
  }

  async press(handle: Handle): Promise<void> {
    this.#mayAct();
    await (handle as Locator).click({ timeout: STEP_TIMEOUT_MS });
  }

  /**
   * Chooses one option of a select by its label. The option must be the only one whose text is `option` after
   * trimming; the choice is made by that label, never by value or index.
   */
  async choose(handle: Handle, option: string): Promise<void> {
    this.#mayAct();
    const locator = handle as Locator;
    const labels = await locator.evaluate((node) =>
      node instanceof HTMLSelectElement ? Array.from(node.options, (item) => item.label) : null,
    );
    if (labels === null) {
      throw new ChoiceError(
        "guard_failed",
        "A choice needs a select element: the matched element is not one",
      );
    }
    const wanted = option.trim();
    const matches = labels.filter((label) => label.trim() === wanted);
    if (matches.length === 0) {
      throw new ChoiceError("element_not_found", "The select has no option with the wanted text");
    }
    if (matches.length > 1) {
      throw new ChoiceError("element_ambiguous", "The select has the wanted text in two options");
    }
    await locator.selectOption({ label: matches[0] }, { timeout: STEP_TIMEOUT_MS });
  }

  /**
   * The links inside one item: each visible `a[href]` with its full address and its name, and a locator that presses it.
   * The locator is taken by the link's place among all the item's links, so a hidden one before it does not shift it.
   */
  async itemLinks(handle: Handle): Promise<readonly ItemLink[]> {
    const item = handle as Locator;
    let reads: Awaited<ReturnType<typeof readItemLinks>>;
    try {
      reads = await item.evaluate(readItemLinks);
    } catch {
      return [];
    }
    const links = item.locator("a[href]");
    return reads.map((read) => ({
      address: read.address,
      name: read.name,
      handle: links.nth(read.index),
    }));
  }

  /**
   * Whether a visible control of the page leads to the checkout (spec 010, T072): by its words, or by its address. The
   * words are judged here, in Node; the page only reads them. True when the page cannot be read.
   */
  async checkoutControlVisible(): Promise<boolean> {
    let controls: readonly ControlRead[];
    try {
      controls = await this.#page.evaluate(readCheckoutControls);
    } catch {
      return true;
    }
    return controls.some(
      (control) =>
        control.texts.some((text) => isProceedToCheckout(text)) || leadsToCheckout(control.address),
    );
  }

  async fill(handle: Handle, text: string): Promise<void> {
    this.#mayAct();
    await (handle as Locator).fill(text, { timeout: STEP_TIMEOUT_MS });
  }

  async enter(handle: Handle): Promise<void> {
    this.#mayAct();
    await (handle as Locator).press("Enter", { timeout: STEP_TIMEOUT_MS });
  }

  async clear(handle: Handle): Promise<void> {
    this.#mayAct();
    await (handle as Locator).fill("", { timeout: STEP_TIMEOUT_MS });
  }

  async leaveField(handle: Handle): Promise<void> {
    this.#mayAct();
    await (handle as Locator).blur({ timeout: STEP_TIMEOUT_MS });
  }

  /** Whether the store's own validation refused the value in the field; null when it cannot be read. */
  async rejects(handle: Handle, _error: FoundMapElement | undefined): Promise<boolean | null> {
    try {
      return await (handle as Locator).evaluate(fieldRejects);
    } catch {
      return null;
    }
  }

  /** The web reads whole pages, so a list is never partial. */
  async listIsPartial(_handle: Handle, _lines?: readonly Handle[]): Promise<boolean | null> {
    return false;
  }

  async settle(): Promise<"settled" | "not_settled"> {
    try {
      await this.#page.waitForLoadState("load", { timeout: STEP_TIMEOUT_MS });
      return "settled";
    } catch {
      return "not_settled";
    }
  }

  /** Runs the payment detectors (and the latch) and then the wall check, in that order. */
  async checkSafety(): Promise<SafetyReading> {
    const payment = await this.#session.checkPayment();
    const wall = await detectWall(this.#page);
    return { payment, wall, departure: null };
  }

  /** A photo of the page; when a handle is given, the element is outlined for the photo and the outline removed after. */
  async photo(handle: Handle | null, saver: ScreenshotSaver): Promise<string | null> {
    if (handle === null) return saver.take(this.#page);
    const locator = handle as Locator;
    await locator.evaluate((node) => {
      const target = node as HTMLElement;
      target.dataset.meyarOutline = target.style.outline;
      target.style.outline = "4px solid #d6001c";
      target.style.outlineOffset = "3px";
      target.scrollIntoView({ block: "center" });
    });
    const screenshot = await saver.take(this.#page);
    await locator.evaluate((node) => {
      const target = node as HTMLElement;
      target.style.outline = target.dataset.meyarOutline ?? "";
      delete target.dataset.meyarOutline;
    });
    return screenshot;
  }

  async screenPicture(saver: ScreenshotSaver): Promise<string | null> {
    try {
      const height = await this.#page.evaluate(() => document.documentElement.scrollHeight);
      this.#wholePage = height <= MAX_FULL_PAGE_PX;
      return await saver.take(this.#page, { fullPage: this.#wholePage });
    } catch {
      return null;
    }
  }

  async pressPoint(handle: Handle): Promise<Point | null> {
    try {
      const box = await (handle as Locator).boundingBox({ timeout: POINT_TIMEOUT_MS });
      if (box === null || box.width <= 0 || box.height <= 0) return null;
      const view = await this.#page.evaluate(() => ({
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        width: window.innerWidth,
        height: window.innerHeight,
        pageWidth: document.documentElement.scrollWidth,
        pageHeight: document.documentElement.scrollHeight,
      }));
      const whole = this.#wholePage;
      const width = whole ? Math.max(view.pageWidth, view.width) : view.width;
      const height = whole ? view.pageHeight : view.height;
      const x = (box.x + box.width / 2 + (whole ? view.scrollX : 0)) / width;
      const y = (box.y + box.height / 2 + (whole ? view.scrollY : 0)) / height;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
      return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    } catch {
      return null;
    }
  }

  /**
   * The element's centre in pixels of the whole document: its box plus the scroll position. Null when it has no area or
   * cannot be read. Reads only, and never throws.
   */
  async centreOf(handle: Handle): Promise<Point | null> {
    try {
      const box = await (handle as Locator).boundingBox({ timeout: POINT_TIMEOUT_MS });
      if (box === null || box.width <= 0 || box.height <= 0) return null;
      const scroll = await this.#page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
      return { x: box.x + box.width / 2 + scroll.x, y: box.y + box.height / 2 + scroll.y };
    } catch {
      return null;
    }
  }

  async outline(options: { readonly amounts?: boolean } = {}): Promise<OutlineItem[]> {
    return outlinePage(this.#page, options.amounts === true);
  }

  /** Reads the cover question in the page; null when the page could not be asked. Never throws. */
  async #readCover(anchor: Locator, ask: CoverAsk): Promise<CoverReading | null> {
    try {
      return await anchor.evaluate(readCover, { ask }, { timeout: COVER_READ_MS });
    } catch {
      return null;
    }
  }

  /**
   * The outline of what lies inside the cover over the page (`inspect --cover`). Each match is asked on its own, by its
   * place in the document, so a selector that matches a control inside and one outside never mixes them up.
   */
  async outlineInside(): Promise<OutlineItem[]> {
    const count = await this.#page.evaluate(
      (selector) => document.querySelectorAll(selector).length,
      OUTLINE_SELECTOR,
    );
    const pick: number[] = [];
    for (let position = 0; position < count; position += 1) {
      if (await this.#insideAt(position)) pick.push(position);
    }
    return outlinePicked(this.#page, pick);
  }

  /** Whether the match at this place in the document is inside the page's cover. False on any failure. */
  async #insideAt(position: number): Promise<boolean> {
    const match = await this.#page.evaluateHandle(
      ({ selector, index }) => document.querySelectorAll(selector)[index] ?? null,
      { selector: OUTLINE_SELECTOR, index: position },
    );
    try {
      const element = match.asElement();
      if (element === null) return false;
      const reading = await element.evaluate(readCover, { ask: "inside" as const });
      return reading.inside;
    } catch {
      return false;
    } finally {
      await match.dispose();
    }
  }

  async cover(): Promise<Cover | null> {
    const reading = await this.#readCover(this.#page.locator("html"), "page");
    return reading?.cover ?? null;
  }

  async coverOf(handle: Handle): Promise<Cover | null> {
    const reading = await this.#readCover(handle as Locator, "element");
    return reading?.cover ?? null;
  }

  async insideCover(handle: Handle, over?: Handle): Promise<boolean> {
    if (over === undefined) {
      const reading = await this.#readCover(handle as Locator, "inside");
      return reading?.inside === true;
    }
    try {
      const within = await (handle as Locator).elementHandle({ timeout: COVER_READ_MS });
      try {
        const reading = await (over as Locator).evaluate(
          readCover,
          { ask: "element" as const, within },
          { timeout: COVER_READ_MS },
        );
        return reading.inside;
      } finally {
        await within?.dispose();
      }
    } catch {
      return false;
    }
  }

  /**
   * What the explorer reads from the page it is on: the final address, the page's language and title, its visible links
   * and its repeated values and cards. Reads only; nothing on the page changes.
   */
  async readForExplore(): Promise<ExplorePageRead> {
    const page = this.#page;
    const head = await page.evaluate(() => {
      const shown = (element: Element): boolean => element.getClientRects().length > 0;
      // A form that sends (it has a submit control) and still holds a select with no value or a radio group with
      // nothing checked: the shopper must choose before it can be sent (research 9).
      const unselectedChoice = [...document.querySelectorAll("form")].some((form) => {
        const sends =
          form.querySelector(
            "button:not([type=button]):not([type=reset]), input[type=submit], input[type=image]",
          ) !== null;
        if (!sends) return false;
        const selects = [...form.querySelectorAll("select")].filter(shown);
        if (selects.some((select) => select.value === "")) return true;
        const groups = new Map<string, boolean>();
        for (const radio of form.querySelectorAll<HTMLInputElement>("input[type=radio]")) {
          if (!shown(radio)) continue;
          groups.set(radio.name, (groups.get(radio.name) ?? false) || radio.checked);
        }
        return [...groups.values()].some((checked) => !checked);
      });
      return { language: document.documentElement.lang, title: document.title, unselectedChoice };
    });
    const links = await readLinks(page);
    const repeated = await readRepeatedValues(page);
    const declares = await readDeclaredTypes(page);
    return {
      address: page.url(),
      language: head.language,
      title: head.title,
      links,
      repeated,
      unselectedChoice: head.unselectedChoice,
      declares,
    };
  }

  /** Message boxes and permission requests this session saw, by type (spec 010, FR-035). */
  get prompts(): PromptRecord {
    return this.#session.prompts;
  }

  /** Off-site navigations the request filter and the redirect guard refused, for the report. */
  get blockedNavigations(): readonly BlockedNavigation[] {
    return this.#session.blockedNavigations;
  }

  address(): string {
    return this.#page.url();
  }

  /** Goes back one page of the browser. Nothing else is pressed; the journey decides whether it may go back at all. */
  async back(): Promise<"moved" | "refused" | "failed"> {
    this.#mayAct();
    const before = this.#page.url();
    try {
      await this.#page.goBack({ waitUntil: "domcontentloaded" });
      // Playwright returns null, and the address stays, when there is no earlier page of the browser.
      return this.#page.url() === before ? "refused" : "moved";
    } catch {
      return "failed";
    }
  }

  /** The path of the page the surface is on. Web only: the inspect command prints it. */
  currentPath(): string {
    return new URL(this.#page.url()).pathname;
  }

  async environment(): Promise<Environment | null> {
    return null;
  }

  async close(): Promise<void> {
    await this.#session.close();
  }
}
