import type { Page } from "playwright";
import type { OutlineItem } from "../map/inspect.js";

export const OUTLINE_LIMIT = 200;

/** How many amounts an outline lists after its items, so that a page of links cannot push the prices out. */
export const AMOUNT_LIMIT = 40;

/** The elements an outline lists: every control, heading, cell and role. Only the page's own script reads it. */
export const OUTLINE_SELECTOR =
  "a[href], button, input, select, textarea, h1, h2, h3, dd, dt, td, th, [role]";

/** What the outline script reads: the selector, the most items, and the positions to list (null: all). */
export interface OutlineRequest {
  readonly selector: string;
  readonly limit: number;
  /** Positions in document order among the matches of the selector; a position not here is not listed. */
  readonly pick: readonly number[] | null;
  /** The most amounts to list after the items; null lists none (a cover's outline has no amounts). */
  readonly amountLimit: number | null;
}

/** Runs inside the page: must stay self-contained. Reads only; nothing on the page changes. */
function readOutline(request: OutlineRequest): OutlineItem[] {
  const clean = (text: string, max: number): string =>
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control and direction marks are removed
      .replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, max);
  const roleOf = (element: Element): string => {
    const explicit = element.getAttribute("role");
    if (explicit !== null && explicit !== "") return explicit.toLowerCase();
    const tag = element.tagName.toLowerCase();
    const type = (element.getAttribute("type") ?? "text").toLowerCase();
    if (tag === "a") return element.hasAttribute("href") ? "link" : "generic";
    if (tag === "button") return "button";
    if (tag === "input") {
      // The same roles as the element facts (browser/elements.ts), so a role find written from the outline resolves.
      if (["submit", "button", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "search") return "searchbox";
      if (type === "range") return "slider";
      return "textbox";
    }
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (/^h[1-6]$/u.test(tag)) return "heading";
    if (tag === "dd") return "definition";
    if (tag === "dt") return "term";
    if (tag === "li") return "listitem";
    if (tag === "td") return "cell";
    if (tag === "th") return "columnheader";
    return "generic";
  };
  const selectorOf = (element: Element): string => {
    const tag = element.tagName.toLowerCase();
    const id = element.getAttribute("id");
    if (
      id !== null &&
      /^[A-Za-z][\w-]*$/u.test(id) &&
      document.querySelectorAll(`#${id}`).length === 1
    ) {
      return `#${id}`;
    }
    const testId = element.getAttribute("data-testid");
    if (testId !== null && /^[\w-]+$/u.test(testId)) return `[data-testid='${testId}']`;
    const href = element.getAttribute("href");
    // An address with a space, a line break or a control or direction mark could write lines of its own into the outline.
    if (
      tag === "a" &&
      href !== null &&
      !href.includes("'") &&
      href.length < 120 &&
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control and direction marks are refused
      !/[\s\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u.test(href)
    ) {
      const inMain = element.closest("main") !== null ? "main " : "";
      return `${inMain}a[href='${href}']`;
    }
    const name = element.getAttribute("name");
    if (name !== null && /^[\w-]+$/u.test(name)) return `${tag}[name='${name}']`;
    const classes = [...element.classList]
      .filter((name) => /^[A-Za-z][\w-]*$/u.test(name))
      .slice(0, 2);
    const base = `${tag}${classes.map((name) => `.${name}`).join("")}`;
    // From its parent on: an element that is itself a section is not inside itself, and such a selector matches nothing.
    const parent =
      element.parentElement?.closest("main, header, footer, nav, form, section, article") ?? null;
    return parent === null ? base : `${parent.tagName.toLowerCase()} ${base}`;
  };
  /** The header's or the footer's own link, when the same address is linked from elsewhere too; null when that is not one element. */
  const placeOf = (element: Element, css: string): string | null => {
    const part = element.closest("main") === null ? element.closest("header, footer") : null;
    if (part === null || !css.startsWith("a[href=")) return null;
    const within = `${part.tagName.toLowerCase()} ${css}`;
    return document.querySelectorAll(within).length === 1 ? within : null;
  };
  const visible = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return (
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  };
  /** The inputs a shopper types into; a radio, a checkbox or a button input keeps its old outline text. */
  const TYPED = new Set(["text", "search", "email", "tel", "url", "number", "password"]);
  /**
   * A field's name as a role find matches it (W1): aria-labelledby, aria-label, its labels, its title, and only then
   * its placeholder or its name attribute. A placeholder is not the name of a field that has a label.
   */
  const fieldName = (element: HTMLInputElement | HTMLTextAreaElement): string => {
    const referenced = (element.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/u)
      .filter((id) => id !== "")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    const labels = [...(element.labels ?? [])].map((label) => label.textContent ?? "").join(" ");
    const names = [
      referenced,
      element.getAttribute("aria-label") ?? "",
      labels,
      element.getAttribute("title") ?? "",
      element.placeholder || element.name || "",
    ];
    return names.map((name) => clean(name, 80)).find((name) => name !== "") ?? "";
  };
  const labelOf = (element: Element): string => {
    const previous = element.previousElementSibling;
    return previous === null ? "" : clean(previous.textContent ?? "", 80);
  };
  /**
   * A line of the page's own text that shows an amount: a number beside a riyal marker (SAR, SR, ر.س, ريال, ﷼ or the
   * riyal sign), with Western, Arabic-Indic or Persian digits. The markers and digits are those of checks/amounts.ts.
   */
  const AMOUNT =
    /(?:[0-9٠-٩۰-۹][0-9٠-٩۰-۹.,٫٬\u00A0\u202F\s]*\s*(?:SAR|SR|ر\.س|ريال|﷼|\u20C1|\uE900)(?![A-Za-z]))|(?:(?:SAR|SR|ر\.س|ريال|﷼|\u20C1|\uE900)\s*-?\s*[0-9٠-٩۰-۹])/iu;
  /** An amount drawn with a line through it: its own style or a strike tag around it, or one inside it. */
  const struck = (element: Element): boolean => {
    if (getComputedStyle(element).textDecorationLine.includes("line-through")) return true;
    if (element.closest("s, del, strike") !== null) return true;
    return [...element.querySelectorAll("s, del, strike")].some((tag) =>
      AMOUNT.test(clean(tag.textContent ?? "", Number.MAX_SAFE_INTEGER)),
    );
  };
  // A position is the place of the element among the matches, so a selector that matches several is never confused.
  const picked = request.pick === null ? null : new Set(request.pick);
  const items: OutlineItem[] = [];
  for (const [position, element] of Array.from(
    document.querySelectorAll(request.selector),
  ).entries()) {
    if (items.length >= request.limit) break;
    if (picked !== null && !picked.has(position)) continue;
    if (!visible(element)) continue;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (element as HTMLElement).innerText;
    const text = clean(typeof rendered === "string" ? rendered : (element.textContent ?? ""), 80);
    const own =
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement && TYPED.has(element.type))
        ? fieldName(element)
        : element instanceof HTMLInputElement
          ? clean(element.placeholder || element.name || "", 80)
          : "";
    const css = selectorOf(element);
    let matches = 0;
    try {
      matches = [...document.querySelectorAll(css)].filter(visible).length;
    } catch {
      matches = 0;
    }
    const place = matches > 1 ? placeOf(element, css) : null;
    items.push({
      tag: element.tagName.toLowerCase(),
      role: roleOf(element),
      text: text === "" ? own : text,
      label: labelOf(element),
      css,
      matches,
      ...(place === null ? {} : { place }),
    });
  }
  const amountLimit = request.amountLimit;
  if (amountLimit === null) return items;
  // The amounts the selector does not match, in document order: the smallest visible element whose text of at most 80
  // characters holds an amount, so a price's own element is listed and not the span inside it.
  const holders: Array<{ element: Element; text: string }> = [];
  for (const element of Array.from(document.body.querySelectorAll("*"))) {
    if (element.matches(request.selector)) continue;
    // A cheap pre-filter: the amount itself is read from the cleaned text below, with its marks removed.
    if (!/[0-9٠-٩۰-۹]/u.test(element.textContent ?? "")) continue;
    if (!visible(element)) continue;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (element as HTMLElement).innerText;
    const text = clean(
      typeof rendered === "string" ? rendered : (element.textContent ?? ""),
      1_000,
    );
    if (text.length > 80 || !AMOUNT.test(text)) continue;
    holders.push({ element, text });
  }
  // The smallest holder: one that holds no other holder of an amount.
  const smallest = holders.filter(
    (holder) =>
      !holders.some(
        (other) => other.element !== holder.element && holder.element.contains(other.element),
      ),
  );
  for (const { element, text } of smallest.slice(0, amountLimit)) {
    const css = selectorOf(element);
    let matches = 0;
    try {
      matches = [...document.querySelectorAll(css)].filter(visible).length;
    } catch {
      matches = 0;
    }
    items.push({
      tag: element.tagName.toLowerCase(),
      role: "text",
      text,
      label: labelOf(element),
      css,
      matches,
      amount: true,
      ...(struck(element) ? { struckThrough: true } : {}),
    });
  }
  return items;
}

/**
 * The outline of a page. `amounts` adds the amounts shown as plain text, for a person or an agent that picks one
 * (`meyar inspect`). The explorer does not ask for them: it reads prices its own way, and would count each one twice.
 */
export async function outlinePage(page: Page, amounts = false): Promise<OutlineItem[]> {
  return page.evaluate(readOutline, {
    selector: OUTLINE_SELECTOR,
    limit: OUTLINE_LIMIT,
    pick: null,
    amountLimit: amounts ? AMOUNT_LIMIT : null,
  });
}

/** The outline of the listed positions only: `pick` comes from asking each match whether it is inside the cover. */
export async function outlinePicked(page: Page, pick: readonly number[]): Promise<OutlineItem[]> {
  return page.evaluate(readOutline, {
    selector: OUTLINE_SELECTOR,
    limit: OUTLINE_LIMIT,
    pick,
    amountLimit: null,
  });
}
