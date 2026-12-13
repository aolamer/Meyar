/**
 * Functions that run inside the page of a journey step (spec 010, T072). Each is self-contained: Playwright sends its
 * source to the page, so it names nothing from this file.
 */

/** One link inside an item: its place among all the item's `a[href]`, its full address and its name. */
export interface ItemLinkRead {
  readonly index: number;
  readonly address: string;
  readonly name: string;
}

/** One control of the page that a step may press: every words it shows, and the address it leads to. */
export interface ControlRead {
  readonly texts: readonly string[];
  readonly address: string | null;
}

/**
 * Reads every visible link, button, submit input and role=button or role=link control of the page, in open shadow roots
 * too. Each control gives every words it shows and the address it leads to. Only what is shown is read: a control in a
 * closed panel, or wholly off the page, is left out. Playwright sends this function alone to the page, so every helper
 * it needs is inside it.
 */
export function readCheckoutControls(): ControlRead[] {
  const SELECTOR =
    "a[href], button, input[type=submit], input[type=image], [role=button], [role=link]";
  const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();

  /** Every control under `root`, and under every open shadow root inside it. */
  const controlsIn = (root: ParentNode): Element[] =>
    Array.from(root.querySelectorAll("*")).flatMap((element) => [
      ...(element.matches(SELECTOR) ? [element] : []),
      ...(element.shadowRoot === null ? [] : controlsIn(element.shadowRoot)),
    ]);

  /** Shown: it has a box, is not hidden, and is not wholly off the page to the left or the right. */
  const isShown = (control: Element): boolean => {
    const style = getComputedStyle(control);
    if (control.getClientRects().length === 0) return false;
    if (style.visibility === "hidden" || style.display === "none") return false;
    const box = control.getBoundingClientRect();
    return box.right > 0 && box.left < window.innerWidth;
  };

  /** The words a control shows: its aria-label and its text, each on its own, so the journey judges both. */
  const textsOf = (control: Element): string[] => {
    const label = control.getAttribute("aria-label") ?? "";
    let shown = "";
    if (control instanceof HTMLInputElement) shown = control.value;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    else if (control instanceof HTMLElement) shown = control.innerText;
    return [collapse(label), collapse(shown)].filter((text) => text !== "");
  };

  /**
   * The address a control leads to: a link's own; for a button or input that submits, its formaction, else its form's
   * action (the browser resolves both). A submit control outside any form submits nowhere.
   */
  const addressOf = (control: Element): string | null => {
    if (control instanceof HTMLAnchorElement) return control.href;
    const submits =
      (control instanceof HTMLButtonElement && control.type === "submit") ||
      (control instanceof HTMLInputElement &&
        (control.type === "submit" || control.type === "image"));
    if (!submits) return null;
    // Its own form, or the one its `form` attribute names.
    const submit = control as HTMLButtonElement | HTMLInputElement;
    return submit.form === null ? null : submit.formAction;
  };

  return controlsIn(document)
    .filter(isShown)
    .map((control) => ({ texts: textsOf(control), address: addressOf(control) }));
}

/**
 * Reads the visible `a[href]` links inside one item, in document order. The index counts every `a[href]` of the item,
 * hidden ones too, so the locator can press the same link. A link with an address that cannot be read is left out.
 */
export function readItemLinks(item: Element): ItemLinkRead[] {
  const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();
  const reads: ItemLinkRead[] = [];
  Array.from(item.querySelectorAll("a[href]")).forEach((link, index) => {
    const style = getComputedStyle(link);
    const shown =
      link.getClientRects().length > 0 && style.visibility !== "hidden" && style.display !== "none";
    if (!shown) return;
    let address: string;
    try {
      address = new URL(link.getAttribute("href") ?? "", document.baseURI).href;
    } catch {
      return;
    }
    // The name is the one the step's facts give (browser/elements.ts): its aria-label, else the text it shows. An image's
    // alt text is not in it, so an image link with no text has no words, as the journey judges it.
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (link as HTMLElement).innerText ?? link.textContent ?? "";
    const name = collapse(link.getAttribute("aria-label") ?? "") || collapse(rendered);
    reads.push({ index, address, name });
  });
  return reads;
}
