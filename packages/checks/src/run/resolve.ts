import type { Locator, Page } from "playwright";
import { locatorFacts } from "../browser/elements.js";
import { parseAmount } from "../checks/amounts.js";
import { isAbsent, type MapElement } from "../map/schema.js";
import type { ElementDefinition } from "../pack/schema.js";
import type { ElementFacts } from "../safety/gate.js";
import { containsAny } from "../text/fold.js";
import type { StaleWhy } from "./types.js";

export type Resolved =
  | {
      readonly state: "ok";
      readonly locator: Locator;
      /** The text the element shows, as the store wrote it. */
      readonly text: string;
      /** For a money amount, riyals; otherwise null. */
      readonly value: number | null;
      /** Present for an action: the live facts the action gate decides on. */
      readonly facts: ElementFacts | null;
    }
  | { readonly state: "absent" }
  | { readonly state: "not_mapped" }
  | { readonly state: "stale"; readonly why: StaleWhy };

interface CandidateInfo {
  readonly visible: boolean;
  readonly text: string;
  readonly label: string;
}

/** Runs inside the page: must stay self-contained. */
function readCandidates(elements: Element[]): CandidateInfo[] {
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

const MAX_CANDIDATES = 100;

/** The label guards of the pack: a node must carry one accepted word and none of the ruled-out ones. */
function guardFailure(definition: ElementDefinition, labelled: string): "guard_failed" | null {
  if (definition.label_any !== undefined && !containsAny(labelled, definition.label_any)) {
    return "guard_failed";
  }
  if (definition.label_none !== undefined && containsAny(labelled, definition.label_none)) {
    return "guard_failed";
  }
  return null;
}

function candidatesOf(page: Page, element: Exclude<MapElement, { state: "absent" }>): Locator {
  const { find } = element;
  if (find.css !== undefined) return page.locator(find.css);
  const role = find.role as Parameters<Page["getByRole"]>[0];
  return page.getByRole(role, find.name === undefined ? {} : { name: find.name });
}

/**
 * Finds one mapped element on the live page. It must be exactly one visible node, must read as
 * its type and must carry a label the pack accepts; otherwise the map is stale. Nothing here
 * clicks or types.
 */
export async function resolveElement(
  page: Page,
  mapped: MapElement | undefined,
  definition: ElementDefinition | undefined,
): Promise<Resolved> {
  if (mapped === undefined || definition === undefined) return { state: "not_mapped" };
  if (isAbsent(mapped)) return { state: "absent" };

  const candidates = candidatesOf(page, mapped);
  let infos: CandidateInfo[];
  try {
    const count = await candidates.count();
    if (count > MAX_CANDIDATES) return { state: "stale", why: "element_ambiguous" };
    infos = count === 0 ? [] : await candidates.evaluateAll(readCandidates);
  } catch {
    return { state: "stale", why: "element_not_found" };
  }

  const after = mapped.find.after;
  const matching = infos.flatMap((info, index) =>
    info.visible && (after === undefined || containsAny(info.label, [after]))
      ? [{ info, index }]
      : [],
  );
  const only = matching[0];
  if (only === undefined) return { state: "stale", why: "element_not_found" };
  const many = definition.many === true && definition.type !== "action";
  if (!many && matching.length > 1) return { state: "stale", why: "element_ambiguous" };

  if (many) {
    // Every node must pass the guards and read; a money element is the sum of its nodes.
    let halalas = 0;
    for (const { info } of matching) {
      const why = guardFailure(definition, `${info.label} ${info.text}`);
      if (why !== null) return { state: "stale", why };
      if (definition.type === "money") {
        const amount = parseAmount(info.text);
        if (amount === null) return { state: "stale", why: "unreadable_value" };
        halalas += amount.halalas;
      }
    }
    return {
      state: "ok",
      locator: candidates.nth(only.index),
      text: matching.map(({ info }) => info.text).join(" "),
      value: definition.type === "money" ? halalas / 100 : null,
      facts: null,
    };
  }

  const locator = candidates.nth(only.index);
  const labelled = `${only.info.label} ${only.info.text}`;

  if (definition.type === "action") {
    const facts = await locatorFacts(locator);
    if (facts === null) return { state: "stale", why: "element_not_found" };
    if (definition.roles !== undefined && !definition.roles.includes(facts.role)) {
      return { state: "stale", why: "guard_failed" };
    }
    const wording = `${facts.name} ${facts.visibleText}`;
    if (definition.label_any !== undefined && !containsAny(wording, definition.label_any)) {
      return { state: "stale", why: "guard_failed" };
    }
    if (definition.label_none !== undefined && containsAny(wording, definition.label_none)) {
      return { state: "stale", why: "guard_failed" };
    }
    return { state: "ok", locator, text: facts.visibleText, value: null, facts };
  }

  const labelWhy = guardFailure(definition, labelled);
  if (labelWhy !== null) return { state: "stale", why: labelWhy };
  if (definition.type === "money") {
    const amount = parseAmount(only.info.text);
    if (amount === null) return { state: "stale", why: "unreadable_value" };
    return { state: "ok", locator, text: only.info.text, value: amount.halalas / 100, facts: null };
  }
  return { state: "ok", locator, text: only.info.text, value: null, facts: null };
}
