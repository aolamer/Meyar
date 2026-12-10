import type { Page } from "playwright";
import { isAtLeast, type PhaseController } from "./phases.js";
import { normalizeLabel } from "./wordlists.js";

export interface DetectionResult {
  /** Payment controls were seen: the phase must be payment-latched or beyond. */
  readonly paymentControls: boolean;
  /** A checkout page was recognised: the phase must be checkout or beyond. */
  readonly checkoutPage: boolean;
  /** Fixed identifiers of what was seen; never page text. */
  readonly findings: readonly string[];
}

interface Gateway {
  readonly id: string;
  readonly domains: readonly string[];
}

/**
 * Instalment providers put promotion widgets (an iframe saying "pay in four") on product and
 * cart pages. Their frames latch only once the page is a checkout page, so a promotion does not
 * end a run before the checkout is reached. Every other gateway frame latches from any page.
 */
const PROMOTION_GATEWAYS: ReadonlySet<string> = new Set(["tabby", "tamara"]);

const GATEWAYS: readonly Gateway[] = [
  { id: "moyasar", domains: ["moyasar.com"] },
  { id: "hyperpay", domains: ["oppwa.com", "hyperpay.com"] },
  { id: "tap", domains: ["tap.company"] },
  { id: "payfort", domains: ["payfort.com", "amazonpaymentservices.com"] },
  { id: "checkout-com", domains: ["checkout.com"] },
  { id: "stripe", domains: ["stripe.com"] },
  { id: "paytabs", domains: ["paytabs.com"] },
  { id: "myfatoorah", domains: ["myfatoorah.com"] },
  { id: "telr", domains: ["telr.com"] },
  { id: "tabby", domains: ["tabby.ai"] },
  { id: "tamara", domains: ["tamara.co"] },
];

/** The gateway a frame URL belongs to, or null when it is no known gateway. */
export function matchGatewayFrame(url: string): string | null {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  } catch {
    return null;
  }
  if (host === "") return null;
  for (const gateway of GATEWAYS) {
    for (const domain of gateway.domains) {
      if (host === domain || host.endsWith(`.${domain}`)) return gateway.id;
    }
  }
  return null;
}

const CARD_FIELD_PHRASES = phrases([
  "card number",
  "card no",
  "credit card number",
  "credit card",
  "debit card",
  "card verification",
  "security code",
  "cvc",
  "cvv",
  "csc",
  "رقم البطاقة",
  "رقم بطاقة",
  "رقم الكارت",
  "رقم الكرت",
  "بطاقة ائتمان",
  "بطاقة بنكية",
  "رمز الأمان",
]);

const CHOICE_PHRASES: { id: string; phrases: string[] }[] = [
  { id: "mada", phrases: phrases(["mada", "مدى"]) },
  { id: "card", phrases: phrases(["card", "بطاقة", "البطاقة"]) },
  { id: "apple-pay", phrases: phrases(["apple pay", "ابل باي"]) },
  { id: "tabby", phrases: phrases(["tabby", "تابي"]) },
  { id: "tamara", phrases: phrases(["tamara", "تمارا"]) },
  {
    id: "cod",
    phrases: phrases([
      "cash on delivery",
      "cod",
      "عند الاستلام",
      "دفع عند الاستلام",
      "الدفع عند الاستلام",
      "الدفع كاش",
    ]),
  },
];

/** A card that is a present or a greeting is not a way to pay. */
const NOT_A_PAYMENT_CARD = phrases([
  "gift",
  "greeting",
  "هدية",
  "الهدية",
  "إهداء",
  "الإهداء",
  "تهنئة",
  "التهنئة",
  "معايدة",
  "المعايدة",
]);

const ADDRESS_PHRASES = phrases([
  "address",
  "street",
  "city",
  "district",
  "neighbourhood",
  "neighborhood",
  "postal code",
  "postcode",
  "zip code",
  "zip",
  "العنوان",
  "عنوان",
  "الشارع",
  "شارع",
  "المدينة",
  "الحي",
  "الرمز البريدي",
]);

/** One address field alone is a filter or a stock question; a checkout asks for several. */
const ADDRESS_FIELDS_OF_A_CHECKOUT = 2;

/** Headings that name the checkout wherever they appear in a heading. */
const HEADING_PHRASES = phrases(["checkout", "إتمام الشراء", "إتمام الطلب", "إتمام الدفع"]);

/** Words that mean the checkout only when they are the whole heading. */
const WHOLE_HEADINGS = phrases([
  "payment",
  "الدفع",
  "طريقة الدفع",
  "اختر طريقة الدفع",
  "معلومات الدفع",
  "تفاصيل الدفع",
]);

/** Whole path segments of a checkout address; a page about payment methods has longer ones. */
const CHECKOUT_SEGMENTS = new Set(
  phrases(["checkout", "checkouts", "payment", "pay", "الدفع", "إتمام الشراء", "إتمام الطلب"]),
);

function phrases(words: readonly string[]): string[] {
  return words.map((word) => normalizeLabel(word));
}

interface ScanConfig {
  cardPhrases: string[];
  cardNamePhrases: string[];
  choices: { id: string; phrases: string[] }[];
  notACardPhrases: string[];
  addressPhrases: string[];
  addressFields: number;
  headingPhrases: string[];
  wholeHeadings: string[];
}

interface FrameScan {
  cardFields: string[];
  /** Radios, options and the buttons of a choice group: payment controls wherever they are. */
  choices: string[];
  /** Other form buttons naming a method; express buttons sit on product pages too. */
  buttonChoices: string[];
  addressForm: boolean;
  heading: boolean;
  gatewaySrcs: string[];
}

/**
 * Runs inside the page and must stay self-contained: it folds label text the
 * same way wordlists.normalizeLabel does, so both sides of the boundary
 * compare with one alphabet, and returns fixed identifiers only.
 */
function scanFrame(config: ScanConfig): FrameScan {
  const MARKS = /[\p{Mn}\p{Me}]/gu;
  const INVISIBLE = /\p{Cf}/gu;
  const TATWEEL = /\u0640/g;
  const ALEF_WASLA = /\u0671/g;
  const TAA_MARBUTA = /\u0629/g;
  const ALEF_MAQSURA = /\u0649/g;
  const SEPARATORS = /[\p{P}\p{S}\s]+/gu;
  const CONJUNCTION = /(?:^|[^\p{L}\p{N}])[وف]?[لبك]?$/u;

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

  function matchesAny(label: string, candidates: string[]): boolean {
    return candidates.some((phrase) => containsPhrase(label, phrase));
  }

  function labelText(el: Element): string {
    const parts: string[] = [];
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) parts.push(ariaLabel);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        if (id === "") continue;
        const target = document.getElementById(id);
        if (target) parts.push(target.textContent ?? "");
      }
    }
    const title = el.getAttribute("title");
    if (title) parts.push(title);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const placeholder = el.getAttribute("placeholder");
      if (placeholder) parts.push(placeholder);
    }
    const elementId = el.getAttribute("id");
    if (elementId) {
      for (const label of document.querySelectorAll(`label[for="${cssEscape(elementId)}"]`)) {
        parts.push(label.textContent ?? "");
      }
    }
    const wrapping = el.closest("label");
    if (wrapping) parts.push(wrapping.textContent ?? "");
    return parts.join(" ");
  }

  function cssEscape(value: string): string {
    return value.replace(/[^A-Za-z0-9_-]/gu, (ch) => `\\${ch.charCodeAt(0).toString(16)} `);
  }

  const cardFields = new Set<string>();
  for (const field of document.querySelectorAll("input, textarea, select")) {
    const autocomplete = (field.getAttribute("autocomplete") ?? "").trim();
    if (autocomplete.split(/\s+/).some((token) => /^cc-/i.test(token))) {
      cardFields.add("autocomplete");
      continue;
    }
    const text = fold(`${labelText(field)} ${field.getAttribute("name") ?? ""}`);
    if (matchesAny(text, config.cardPhrases)) {
      cardFields.add("label");
      continue;
    }
    const name = fold(field.getAttribute("name") ?? "").replace(/ /g, "");
    if (name !== "" && config.cardNamePhrases.some((phrase) => phrase === name)) {
      cardFields.add("label");
    }
  }

  const choices = new Set<string>();
  const buttonChoices = new Set<string>();
  const selector =
    "input[type=radio], [role=radio], option, button, input[type=submit], input[type=button], input[type=image], [role=button]";
  for (const el of document.querySelectorAll(selector)) {
    const selectable = el.matches("input[type=radio], [role=radio], option");
    const grouped = el.closest("[role=radiogroup]") !== null;
    if (!selectable && !grouped && el.closest("form, fieldset") === null) continue;
    let text = `${labelText(el)} ${el.textContent ?? ""}`;
    if (el instanceof HTMLOptionElement || el instanceof HTMLInputElement) text += ` ${el.value}`;
    const foldedText = fold(text);
    const found = selectable || grouped ? choices : buttonChoices;
    for (const choice of config.choices) {
      if (choice.id === "card" && matchesAny(foldedText, config.notACardPhrases)) continue;
      if (matchesAny(foldedText, choice.phrases)) found.add(choice.id);
    }
  }

  let addressForm = false;
  for (const form of document.querySelectorAll("form")) {
    let addressFields = 0;
    for (const field of form.querySelectorAll("input, textarea, select")) {
      if (
        field instanceof HTMLInputElement &&
        (field.type === "hidden" || field.type === "submit")
      ) {
        continue;
      }
      const text = fold(`${labelText(field)} ${field.getAttribute("name") ?? ""}`);
      if (matchesAny(text, config.addressPhrases)) addressFields += 1;
    }
    if (addressFields >= config.addressFields) addressForm = true;
  }

  let heading = false;
  for (const headingEl of document.querySelectorAll("h1, h2, h3, [role=heading]")) {
    const text = fold(headingEl.textContent ?? "");
    if (matchesAny(text, config.headingPhrases) || config.wholeHeadings.includes(text)) {
      heading = true;
      break;
    }
  }

  const gatewaySrcs: string[] = [];
  for (const frameEl of document.querySelectorAll("iframe, frame")) {
    const src = frameEl.getAttribute("src");
    if (src !== null && src.trim() !== "") gatewaySrcs.push(src.trim());
  }

  return {
    cardFields: [...cardFields],
    choices: [...choices],
    buttonChoices: [...buttonChoices],
    addressForm,
    heading,
    gatewaySrcs,
  };
}

function urlSignalsCheckout(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    path = url.pathname;
  }
  return path.split("/").some((segment) => CHECKOUT_SEGMENTS.has(normalizeLabel(segment)));
}

function buildConfig(): ScanConfig {
  return {
    cardPhrases: CARD_FIELD_PHRASES,
    cardNamePhrases: CARD_FIELD_PHRASES.map((phrase) => phrase.replace(/ /g, "")),
    choices: CHOICE_PHRASES,
    notACardPhrases: NOT_A_PAYMENT_CARD,
    addressPhrases: ADDRESS_PHRASES,
    addressFields: ADDRESS_FIELDS_OF_A_CHECKOUT,
    headingPhrases: HEADING_PHRASES,
    wholeHeadings: WHOLE_HEADINGS,
  };
}

/**
 * Payment and checkout detection: card fields, selectable payment methods
 * (radios, options and choice groups) and frames from known payment gateways
 * latch the phase to payment-latched from any phase; other form buttons naming
 * a method do so only on a checkout page, since express buttons also sit on
 * product pages, where the action gate refuses them. A form asking for an
 * address, a checkout address or heading moves the phase to checkout. Images,
 * logos, plain text and footer links latch nothing. Findings hold fixed
 * identifiers, never page text.
 */
export async function detectPayment(page: Page, phases: PhaseController): Promise<DetectionResult> {
  const config = buildConfig();
  const findings = new Set<string>();
  const buttonChoices = new Set<string>();
  for (const frame of page.frames()) {
    const gateway = matchGatewayFrame(frame.url());
    if (gateway !== null) findings.add(`gateway-frame:${gateway}`);
    let scan: FrameScan;
    try {
      scan = await frame.evaluate(scanFrame, config);
    } catch {
      // An aborted navigation destroys the execution context; this frame contributes nothing.
      continue;
    }
    for (const reason of scan.cardFields) findings.add(`card-field:${reason}`);
    for (const choice of scan.choices) findings.add(`choice:${choice}`);
    for (const choice of scan.buttonChoices) buttonChoices.add(choice);
    for (const src of scan.gatewaySrcs) {
      const fromSrc = matchGatewayFrame(src);
      if (fromSrc !== null) findings.add(`gateway-frame:${fromSrc}`);
    }
    if (scan.addressForm) findings.add("checkout:address-form");
    if (scan.heading) findings.add("checkout:heading");
  }
  if (urlSignalsCheckout(page.url())) findings.add("checkout:url");
  const onCheckout =
    isAtLeast(phases.current, "checkout") ||
    [...findings].some((finding) => finding.startsWith("checkout:"));
  if (onCheckout) for (const choice of buttonChoices) findings.add(`choice:${choice}`);

  const paymentControls = [...findings].some(
    (finding) =>
      finding.startsWith("card-field:") ||
      finding.startsWith("choice:") ||
      (finding.startsWith("gateway-frame:") &&
        (onCheckout || !PROMOTION_GATEWAYS.has(finding.slice("gateway-frame:".length)))),
  );
  const checkoutPage = [...findings].some((finding) => finding.startsWith("checkout:"));
  if (paymentControls) phases.advanceTo("payment-latched");
  if (checkoutPage) phases.advanceTo("checkout");
  return { paymentControls, checkoutPage, findings: [...findings].sort() };
}
