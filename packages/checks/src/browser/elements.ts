import type { Locator, Page } from "playwright";
import type { ElementFacts, FieldKind } from "../safety/gate.js";

const REF_PATTERN = /^(?:f\d+)*e\d+$/;

interface DomFacts {
  role: string;
  name: string;
  tag: string;
  inputType: string | null;
  value: string;
  visibleText: string;
  submits: boolean;
  formMethod: "get" | "post" | null;
  formAction: string | null;
  formFields: FieldKind[];
  typedFields: number;
  fieldKind: FieldKind | null;
  linkTarget: string | null;
}

/**
 * Runs inside the page and must stay self-contained. The accessible role and
 * name come from Playwright's own snapshot of the element; everything here is
 * plain DOM reading. Labels are taken from the ARIA labelling attributes, the
 * label element and the placeholder, never from titles or data attributes,
 * which any page can write to claim anything.
 */
function domFacts(element: Element): DomFacts {
  const MARKS = /[\p{Mn}\p{Me}]/gu;
  const INVISIBLE = /\p{Cf}/gu;
  const TATWEEL = /\u0640/g;
  const ALEF_WASLA = /\u0671/g;
  const TAA_MARBUTA = /\u0629/g;
  const ALEF_MAQSURA = /\u0649/g;
  const SEPARATORS = /[\p{P}\p{S}\s]+/gu;
  const CONJUNCTION = /(?:^|[^\p{L}\p{N}])[وف]?$/u;
  // Input types a person cannot type into. Read inside the page, so the list lives in this function.
  const UNTYPED_INPUT_TYPES = new Set([
    "hidden",
    "submit",
    "button",
    "reset",
    "image",
    "radio",
    "checkbox",
  ]);

  function fold(text: string): string {
    return text
      .normalize("NFKD")
      .replace(MARKS, "")
      .replace(INVISIBLE, "")
      .replace(TATWEEL, "")
      .normalize("NFC")
      .toLowerCase()
      .replace(ALEF_WASLA, "ا")
      .replace(TAA_MARBUTA, "ه")
      .replace(ALEF_MAQSURA, "ي")
      .replace(SEPARATORS, " ")
      .trim();
  }

  function isWordChar(ch: string): boolean {
    return /\p{L}|\p{N}/u.test(ch);
  }

  function containsPhrase(label: string, phrase: string): boolean {
    if (phrase === "") return false;
    let from = 0;
    for (;;) {
      const at = label.indexOf(phrase, from);
      if (at === -1) return false;
      const end = at + phrase.length;
      const endOk = end >= label.length || !isWordChar(label[end] as string);
      if (endOk && CONJUNCTION.test(label.slice(0, at))) return true;
      from = at + 1;
    }
  }

  function matchesAny(label: string, phrases: readonly string[]): boolean {
    return phrases.some((phrase) => containsPhrase(label, phrase));
  }

  function collapse(text: string): string {
    return text.replace(/\s+/gu, " ").trim();
  }

  /**
   * Rendered text: block children read as separate lines, which is what a
   * person reads; textContent would run a dt and its dd together.
   */
  function readText(el: Element): string {
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (el as HTMLElement).innerText;
    return collapse(typeof rendered === "string" ? rendered : (el.textContent ?? ""));
  }

  function labelText(el: Element): string {
    const parts: string[] = [];
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel !== null && ariaLabel !== "") parts.push(ariaLabel);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy !== null) {
      for (const id of labelledBy.split(/\s+/)) {
        if (id === "") continue;
        const target = document.getElementById(id);
        if (target !== null) parts.push(target.textContent ?? "");
      }
    }
    const id = el.getAttribute("id");
    if (id !== null && id !== "") {
      const escaped = id.replace(/[^A-Za-z0-9_-]/gu, (ch) => `\\${ch.charCodeAt(0).toString(16)} `);
      for (const label of document.querySelectorAll(`label[for="${escaped}"]`)) {
        parts.push(label.textContent ?? "");
      }
    }
    const wrapping = el.closest("label");
    if (wrapping !== null) parts.push(wrapping.textContent ?? "");
    const tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea") {
      const placeholder = el.getAttribute("placeholder");
      if (placeholder !== null && placeholder !== "") parts.push(placeholder);
    }
    return parts.join(" ");
  }

  /** The phrases are stored folded, so both sides of every comparison use one alphabet. */
  const list = (words: readonly string[]): string[] => words.map(fold);

  const CARD_PHRASES = list([
    "card number",
    "card no",
    "credit card",
    "debit card",
    "card verification",
    "security code",
    "cardholder",
    "name on card",
    "valid thru",
    "expiry date",
    "expiration date",
    "رقم البطاقة",
    "رقم بطاقة",
    "رقم الكارت",
    "رقم الكرت",
    "بطاقة ائتمان",
    "بطاقة بنكية",
    "معلومات البطاقة",
    "رمز الأمان",
    "تاريخ انتهاء",
    "تاريخ الانتهاء",
  ]);
  const CARD_NAMES = [
    "cardnumber",
    "ccnumber",
    "ccnum",
    "card-number",
    "card_number",
    "cvc",
    "cvv",
    "csc",
    "cc-csc",
    "ccname",
    "cardholder",
    "card-holder",
    "cardholdername",
  ];
  const SEARCH_NAMES = ["q", "query", "search", "بحث", "البحث"];
  const SEARCH_PHRASES = list(["بحث", "البحث"]);
  const EMAIL_PHRASES = list(["email", "e mail", "بريد", "ايميل", "البريد", "البريد الالكتروني"]);
  const PHONE_PHRASES = list([
    "phone",
    "mobile",
    "tel",
    "جوال",
    "الجوال",
    "هاتف",
    "الهاتف",
    "محمول",
    "المحمول",
    "رقم الهاتف",
  ]);
  const ADDRESS_PHRASES = list([
    "address",
    "street",
    "city",
    "district",
    "postal",
    "postcode",
    "postal code",
    "zip",
    "zip code",
    "neighbourhood",
    "neighborhood",
    "country",
    "عنوان",
    "العنوان",
    "الشارع",
    "شارع",
    "المدينة",
    "الحي",
    "الرمز البريدي",
    "الدولة",
    "البلد",
  ]);
  const NAME_PHRASES = list([
    "name",
    "full name",
    "first name",
    "last name",
    "family name",
    "given name",
    "الاسم",
    "اسم",
  ]);

  const ADDRESS_AUTOCOMPLETE = [
    "street-address",
    "address-line1",
    "address-line2",
    "address-line3",
    "postal-code",
    "zip",
  ];
  const NAME_AUTOCOMPLETE = [
    "name",
    "given-name",
    "additional-name",
    "family-name",
    "honorific-prefix",
    "honorific-suffix",
  ];

  function classifyField(el: Element): FieldKind {
    const tag = el.tagName.toLowerCase();
    const type = tag === "input" ? (el.getAttribute("type") ?? "text").trim().toLowerCase() : tag;
    const tokens = (el.getAttribute("autocomplete") ?? "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token !== "");
    const role = (el.getAttribute("role") ?? "").trim().toLowerCase();
    const nameId = fold(`${el.getAttribute("name") ?? ""} ${el.getAttribute("id") ?? ""}`).replace(
      / /g,
      "",
    );
    const label = fold(
      `${labelText(el)} ${el.getAttribute("name") ?? ""} ${el.getAttribute("id") ?? ""} ${
        el.getAttribute("placeholder") ?? ""
      }`,
    );
    if (type === "password") return "password";
    if (tokens.some((token) => token === "current-password" || token === "new-password")) {
      return "password";
    }
    if (tokens.some((token) => token.startsWith("cc-"))) return "card";
    if (matchesAny(label, CARD_PHRASES) || CARD_NAMES.some((name) => name === nameId)) {
      return "card";
    }
    if (type === "search" || role === "searchbox") return "search";
    if (SEARCH_NAMES.some((name) => name === nameId) || matchesAny(label, SEARCH_PHRASES)) {
      return "search";
    }
    if (type === "email" || tokens.includes("email")) return "email";
    if (matchesAny(label, EMAIL_PHRASES)) return "email";
    if (type === "tel" || tokens.includes("tel")) return "phone";
    if (matchesAny(label, PHONE_PHRASES)) return "phone";
    if (tokens.some((token) => ADDRESS_AUTOCOMPLETE.includes(token))) return "address";
    if (matchesAny(label, ADDRESS_PHRASES)) return "address";
    if (tokens.some((token) => NAME_AUTOCOMPLETE.includes(token))) return "name";
    if (matchesAny(label, NAME_PHRASES)) return "name";
    return "other";
  }

  function accessibleName(el: Element): string {
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel !== null && ariaLabel.trim() !== "") return collapse(ariaLabel);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy !== null && labelledBy.trim() !== "") {
      const parts: string[] = [];
      for (const id of labelledBy.split(/\s+/)) {
        if (id === "") continue;
        const target = document.getElementById(id);
        if (target !== null) parts.push(target.textContent ?? "");
      }
      const joined = collapse(parts.join(" "));
      if (joined !== "") return joined;
    }
    const tag = el.tagName.toLowerCase();
    const id = el.getAttribute("id");
    const fromLabelElement = (): string => {
      const parts: string[] = [];
      if (id !== null && id !== "") {
        const escaped = id.replace(
          /[^A-Za-z0-9_-]/gu,
          (ch) => `\\${ch.charCodeAt(0).toString(16)} `,
        );
        for (const label of document.querySelectorAll(`label[for="${escaped}"]`)) {
          parts.push(label.textContent ?? "");
        }
      }
      const wrapping = el.closest("label");
      if (wrapping !== null) parts.push(wrapping.textContent ?? "");
      return collapse(parts.join(" "));
    };
    if (tag === "input") {
      const type = (el.getAttribute("type") ?? "text").trim().toLowerCase();
      if (type === "submit" || type === "reset" || type === "button" || type === "image") {
        const value = el.getAttribute("value");
        if (value !== null && value.trim() !== "") return collapse(value);
        if (type === "image") {
          const alt = el.getAttribute("alt");
          if (alt !== null && alt.trim() !== "") return collapse(alt);
        }
        return fromLabelElement();
      }
      return fromLabelElement();
    }
    if (tag === "button") {
      const text = collapse(el.textContent ?? "");
      if (text !== "") return text;
      const value = el.getAttribute("value");
      if (value !== null && value.trim() !== "") return collapse(value);
      return fromLabelElement();
    }
    if (tag === "textarea" || tag === "select") return fromLabelElement();
    const text = readText(el);
    if (text !== "") return text;
    const title = el.getAttribute("title");
    return title !== null ? collapse(title) : "";
  }

  function roleOf(el: Element): string {
    const explicit = (el.getAttribute("role") ?? "").trim().toLowerCase();
    if (explicit !== "") return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "a" || tag === "area") {
      return el.getAttribute("href") !== null ? "link" : "generic";
    }
    if (tag === "textarea") return "textbox";
    if (tag === "select") {
      const size = Number(el.getAttribute("size") ?? "1");
      return el.hasAttribute("multiple") || size > 1 ? "listbox" : "combobox";
    }
    if (tag === "option") return "option";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "img") return el.getAttribute("alt") !== null ? "img" : "generic";
    if (tag === "input") {
      const type = (el.getAttribute("type") ?? "text").trim().toLowerCase();
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "search") return "searchbox";
      if (type === "range") return "slider";
      if (type === "submit" || type === "button" || type === "reset" || type === "image") {
        return "button";
      }
      return "textbox";
    }
    return "generic";
  }

  const tag = element.tagName.toLowerCase();
  const typeAttribute = element.getAttribute("type");
  const inputType = tag === "input" ? (typeAttribute ?? "text").trim().toLowerCase() : null;

  let value = "";
  if (tag === "input" || tag === "textarea" || tag === "select") {
    value = (element as HTMLInputElement).value;
  } else if (tag === "button") {
    value = element.getAttribute("value") ?? "";
  }
  const visibleText = tag === "input" ? collapse(value) : readText(element);

  const form = (element as { form?: HTMLFormElement | null }).form ?? null;
  const submitType =
    (tag === "input" && (inputType === "submit" || inputType === "image")) ||
    (tag === "button" &&
      (typeAttribute === null || typeAttribute.trim().toLowerCase() === "submit"));

  let submits = false;
  let formMethod: "get" | "post" | null = null;
  let formAction: string | null = null;
  if (submitType && form !== null) {
    submits = true;
    const rawMethod = element.getAttribute("formmethod") ?? form.getAttribute("method") ?? "get";
    const method = rawMethod.trim().toLowerCase();
    formMethod = method === "get" ? "get" : method === "post" ? "post" : null;
    const rawAction = element.getAttribute("formaction") ?? form.getAttribute("action");
    const effective = rawAction !== null && rawAction.trim() !== "" ? rawAction : document.URL;
    try {
      formAction = new URL(effective, document.baseURI).href;
    } catch {
      formAction = null;
    }
  }

  let linkTarget: string | null = null;
  if (tag === "a" || tag === "area") {
    const href = element.getAttribute("href");
    if (href !== null) {
      try {
        linkTarget = new URL(href, document.baseURI).href;
      } catch {
        linkTarget = href;
      }
    }
  }

  const owner = form ?? (element.closest("form") as HTMLFormElement | null);
  const formFields: FieldKind[] = [];
  if (owner !== null) {
    for (const field of owner.querySelectorAll("input, textarea, select")) {
      formFields.push(classifyField(field));
    }
  }

  // A field a person can type in. A select, a hidden token, a button or a checkbox is not one; a field
  // that is hidden by CSS still is. The form's own element list also holds fields tied to it by the form attribute.
  let typedFields = 0;
  if (owner !== null) {
    for (const field of (owner as HTMLFormElement).elements) {
      if (field.tagName === "TEXTAREA") typedFields += 1;
      if (field.tagName !== "INPUT") continue;
      const type = (field.getAttribute("type") ?? "text").trim().toLowerCase();
      if (!UNTYPED_INPUT_TYPES.has(type)) typedFields += 1;
    }
    for (const editable of owner.querySelectorAll("[contenteditable]")) {
      const value = (editable.getAttribute("contenteditable") ?? "").trim().toLowerCase();
      if (value !== "false") typedFields += 1;
    }
  }

  const isField = tag === "input" || tag === "textarea" || tag === "select";

  return {
    role: roleOf(element),
    name: accessibleName(element),
    tag,
    inputType,
    value,
    visibleText,
    submits,
    formMethod,
    formAction,
    formFields,
    typedFields,
    fieldKind: isField ? classifyField(element) : null,
    linkTarget,
  };
}

/**
 * Runs inside the page and must stay self-contained: the text of the element,
 * or of the nearest ancestor that holds a label and a number, so that a
 * `<dt>`/`<dd>` row reads as "label amount". Currency markers do not count as
 * the label. An ancestor longer than 200 characters, or holding more than one
 * number next to a currency marker, ends the climb at the element's own text.
 */
function rowTextOf(element: Element): string {
  const CURRENCY = /(SAR|SR|ر\.س|ريال|﷼|\u{20C1}|\u{E900})/giu;
  const DIGIT = /[0-9\u{0660}-\u{0669}]/u;
  const MAX_ANCESTOR_TEXT = 200;

  const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();
  const readText = (node: Element): string => {
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (node as HTMLElement).innerText;
    return collapse(typeof rendered === "string" ? rendered : (node.textContent ?? ""));
  };
  const hasLabel = (text: string): boolean => /\p{L}/u.test(text.replace(CURRENCY, " "));
  const hasNumber = (text: string): boolean => DIGIT.test(text);
  function numbersBesideCurrency(text: string): number {
    let count = 0;
    for (const match of text.matchAll(CURRENCY)) {
      const start = match.index ?? 0;
      const after = start + match[0].length;
      const before = text.slice(Math.max(0, start - 8), start).trimEnd();
      const following = text.slice(after, after + 8).trimStart();
      if (DIGIT.test(before.slice(-1)) || DIGIT.test(following.charAt(0))) count += 1;
    }
    return count;
  }

  const own = readText(element);
  let node: Element | null = element;
  for (;;) {
    const text = readText(node);
    if (node !== element && (text.length > MAX_ANCESTOR_TEXT || numbersBesideCurrency(text) > 1)) {
      return own;
    }
    if (hasLabel(text) && hasNumber(text)) return text;
    node = node.parentElement;
    if (node === null) return own;
  }
}

function refLocator(page: Page, ref: string): Locator | null {
  return REF_PATTERN.test(ref) ? page.getByRef(ref) : null;
}

/**
 * Live facts of the element a snapshot ref names, in the shape the action
 * gate decides on. A ref that is malformed, unknown, stale, hidden or
 * ambiguous gives null, so the caller refuses the action.
 */
export async function elementFacts(page: Page, ref: string): Promise<ElementFacts | null> {
  const locator = refLocator(page, ref);
  if (locator === null) return null;
  return locatorFacts(locator);
}

/**
 * The same facts for a locator the caller resolved itself, such as an element of the store map.
 * A locator that is not exactly one visible element gives null, so the caller refuses the action.
 */
export async function locatorFacts(locator: Locator): Promise<ElementFacts | null> {
  let visible = false;
  try {
    if ((await locator.count()) !== 1) return null;
    visible = await locator.isVisible();
  } catch {
    return null;
  }
  if (!visible) return null;
  let dom: DomFacts;
  try {
    dom = await locator.evaluate(domFacts);
  } catch {
    return null;
  }
  return {
    role: dom.role,
    name: dom.name,
    visibleText: dom.visibleText,
    value: dom.value,
    tag: dom.tag,
    inputType: dom.inputType,
    submits: dom.submits,
    formMethod: dom.formMethod,
    formAction: dom.formAction,
    formFields: dom.formFields,
    typedFields: dom.typedFields,
    fieldKind: dom.fieldKind,
    linkTarget: dom.linkTarget,
  };
}

/**
 * The text a person reads around a ref, used for reading amounts: the text of
 * the element or of its nearest ancestor holding both a label and a number.
 * A ref that cannot be resolved gives null.
 */
export async function rowText(page: Page, ref: string): Promise<string | null> {
  const locator = refLocator(page, ref);
  if (locator === null) return null;
  try {
    if ((await locator.count()) !== 1) return null;
    return await locator.evaluate(rowTextOf);
  } catch {
    return null;
  }
}
