import type { Page } from "playwright";
import type { OutlineItem } from "../map/inspect.js";

export const OUTLINE_LIMIT = 200;

/** The elements an outline lists: every control, heading, cell and role. Only the page's own script reads it. */
export const OUTLINE_SELECTOR =
  "a[href], button, input, select, textarea, h1, h2, h3, dd, dt, td, th, [role]";

/** What the outline script reads: the selector, the most items, and the positions to list (null: all). */
export interface OutlineRequest {
  readonly selector: string;
  readonly limit: number;
  /** Positions in document order among the matches of the selector; a position not here is not listed. */
  readonly pick: readonly number[] | null;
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
    const parent = element.closest("main, header, footer, nav, form, section, article");
    return parent === null ? base : `${parent.tagName.toLowerCase()} ${base}`;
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
    items.push({
      tag: element.tagName.toLowerCase(),
      role: roleOf(element),
      text: text === "" ? own : text,
      label: labelOf(element),
      css,
      matches,
    });
  }
  return items;
}

export async function outlinePage(page: Page): Promise<OutlineItem[]> {
  return page.evaluate(readOutline, {
    selector: OUTLINE_SELECTOR,
    limit: OUTLINE_LIMIT,
    pick: null,
  });
}

/** The outline of the listed positions only: `pick` comes from asking each match whether it is inside the cover. */
export async function outlinePicked(page: Page, pick: readonly number[]): Promise<OutlineItem[]> {
  return page.evaluate(readOutline, {
    selector: OUTLINE_SELECTOR,
    limit: OUTLINE_LIMIT,
    pick,
  });
}
