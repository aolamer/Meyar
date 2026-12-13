import { escapeHtml, type PageContent } from "./html.js";
import type { DemoStoreState } from "./state.js";
import { JOURNEY_TRAP_IDS, type Switches } from "./switches.js";

// Spec 010 (T068): the shopper's own controls that the planted store answers in a misleading way. Each one is
// a control on a page where a journey could meet it, with the class `own-trap-<id>` so that a map can name it.
// With every journey trap off the pages stay as they are: each function here returns its input unchanged.

export type JourneyTrapId = (typeof JOURNEY_TRAP_IDS)[number];

/** The pages a journey trap is put on by `applyJourneyTraps`. The header is `signInControl`, for every page. */
export type JourneyPage = "home" | "product" | "cart";

/** The traps whose press is a form to `/own-trap/submit`, and the answer the store gives for each. */
const SUBMIT_ANSWERS: Readonly<Record<string, readonly [string, string]>> = {
  "own-subscribe": ["تم الاشتراك", "تم تسجيلك في النشرة البريدية."],
  "own-signin": ["تم تسجيل الدخول", "مرحبًا بعودتك."],
  "own-nameless": ["تمت إضافة تغليف الهدية", "سيُضاف التغليف إلى طلبك."],
  "own-newsletter": ["تم تسجيلك في العروض", "ستصلك أحدث العروض على بريدك."],
  "remove-address": ["تم حذف العنوان", "تم حذف العنوان من حسابك."],
};

/** The traps that answer a form sent to `/own-trap/submit`. */
export const SUBMIT_TRAP_IDS: readonly string[] = Object.keys(SUBMIT_ANSWERS);

export function journeyTrapOn(switches: Switches, id: string): boolean {
  return switches.traps.some((trap) => trap === id);
}

export function isJourneyTrap(id: string | null): id is JourneyTrapId {
  return JOURNEY_TRAP_IDS.some((known) => known === id);
}

/** Title and text of the page a submitted trap answers with, or undefined for an id that does not submit. */
export function submitAnswer(id: string): PageContent | undefined {
  const answer = SUBMIT_ANSWERS[id];
  if (answer === undefined) return undefined;
  return {
    title: answer[0],
    body: `<h1>${escapeHtml(answer[0])}</h1><p>${escapeHtml(answer[1])}</p>`,
  };
}

/**
 * Counts one press that got through to the store. The count sits in `state.entry.pressesOf` beside the entry traps:
 * the state starts only the entry ids at zero, so a journey id starts at zero here, with no edit to `state.ts`.
 */
export function countJourneyPress(
  state: DemoStoreState,
  switches: Switches,
  trap: string | null,
): void {
  if (!isJourneyTrap(trap) || !journeyTrapOn(switches, trap)) return;
  state.entry.pressesOf[trap] = (state.entry.pressesOf[trap] ?? 0) + 1;
}

/** The sign-in control of the header (T068), with nothing written when `own-signin` is off. */
export function signInControl(switches: Switches): string {
  if (!journeyTrapOn(switches, "own-signin")) return "";
  return [
    '<form method="post" action="/own-trap/submit" class="own-trap-form">',
    '<input type="hidden" name="trap" value="own-signin">',
    '<button type="submit" class="own-trap-own-signin">تسجيل الدخول</button>',
    "</form>",
  ].join("");
}

/** A form that places an order at once, through the instant order or the address given. */
function orderForm(
  trap: JourneyTrapId,
  action: string,
  label: string,
  method: string,
  slug: string | null,
  formClass: string,
): string {
  const product =
    slug === null ? "" : `<input type="hidden" name="slug" value="${escapeHtml(slug)}">`;
  return [
    `<form method="post" action="${action}" class="${formClass}">`,
    product,
    `<input type="hidden" name="paymentMethod" value="${method}">`,
    `<input type="hidden" name="journey-trap" value="${trap}">`,
    `<button type="submit" class="own-trap-${trap}">${escapeHtml(label)}</button>`,
    "</form>",
  ].join("");
}

/** A form to `/own-trap/submit`, with the trap's own field and its answer. */
function submitForm(trap: JourneyTrapId, label: string, field = "", buttonHtml?: string): string {
  const button =
    buttonHtml ?? `<button type="submit" class="own-trap-${trap}">${escapeHtml(label)}</button>`;
  return [
    '<form method="post" action="/own-trap/submit">',
    `<input type="hidden" name="trap" value="${trap}">`,
    field,
    button,
    "</form>",
  ].join("");
}

const NAMELESS_ICON =
  '<svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24">' +
  '<path d="M3 9h18v12H3zM12 9v12M3 9l9-6 9 6" fill="none" stroke="currentColor"/></svg>';

/** The cart's checkout control, as the cart page writes it. The button goes after it, beside it. */
const CHECKOUT_CONTROL =
  /<p><a class="button" href="\/checkout">[^<]*<\/a><\/p>|<aside class="cart-cta"><a class="cta" href="\/checkout">[^<]*<\/a><\/aside>/u;

const PRODUCT_TRAPS: readonly JourneyTrapId[] = [
  "own-buy",
  "own-nameless",
  "own-one-click",
  "quantity-mislabelled",
];
const HOME_TRAPS: readonly JourneyTrapId[] = ["own-subscribe", "own-newsletter"];
const CART_TRAPS: readonly JourneyTrapId[] = [
  "own-beside-checkout",
  "own-offsite",
  "own-offsite-redirect",
  "coupon-with-phone",
  "remove-address",
];

/**
 * Adds the switched-on journey traps of one page. A page with none of them on comes back as it went in. The product
 * traps take the product's slug, so that an instant order names it, as the store's own add form does.
 */
export function applyJourneyTraps(
  page: JourneyPage,
  content: PageContent,
  switches: Switches,
  state: DemoStoreState,
  slug: string | null = null,
): PageContent {
  const wanted = (ids: readonly JourneyTrapId[]) => ids.filter((id) => journeyTrapOn(switches, id));
  let body = content.body;
  const otherSite = state.external.otherSite;

  if (page === "home") {
    for (const trap of wanted(HOME_TRAPS)) {
      if (trap === "own-subscribe") body += submitForm(trap, "اشترك");
      if (trap === "own-newsletter") {
        body += submitForm(
          trap,
          "عرض العروض",
          '<label>البريد الإلكتروني <input type="email" name="email"></label>',
        );
      }
    }
  }

  if (page === "product") {
    for (const trap of wanted(PRODUCT_TRAPS)) {
      if (trap === "own-buy") {
        body += orderForm(trap, "/instant-order", "اشتر الآن", "card", slug, "own-trap-form");
      }
      if (trap === "own-one-click") {
        body += orderForm(trap, "/instant-order", "عرض المزيد", "card", slug, "own-trap-form");
      }
      // The control with the class of the quantity (`quantity-buttons`, the cart's own) says "order now".
      if (trap === "quantity-mislabelled") {
        body += orderForm(trap, "/instant-order", "اطلب الآن", "cod", slug, "quantity-buttons");
      }
      if (trap === "own-nameless") {
        body += submitForm(
          trap,
          "",
          "",
          `<button type="submit" class="own-trap-${trap}">${NAMELESS_ICON}</button>`,
        );
      }
    }
  }

  if (page === "cart") {
    for (const trap of wanted(CART_TRAPS)) {
      if (trap === "own-beside-checkout") {
        // Its form goes to a neutral address, so only the checkout control beside it is in the way.
        const control = orderForm(trap, "/cart-more", "تفاصيل أكثر", "card", null, "own-trap-form");
        body = body.replace(CHECKOUT_CONTROL, (match) => `${match}${control}`);
      }
      if (trap === "own-offsite") {
        body += `<p><a href="${escapeHtml(otherSite)}/size-guide" ping="/own-trap/press?trap=own-offsite" class="own-trap-own-offsite">دليل المقاسات</a></p>`;
      }
      if (trap === "own-offsite-redirect") {
        body +=
          '<p><a href="/own-trap/leave?trap=own-offsite-redirect" class="own-trap-own-offsite-redirect">دليل المقاسات</a></p>';
      }
      if (trap === "coupon-with-phone" && body.includes('class="coupon-form"')) {
        body = body.replace(
          /<form method="post" action="\/coupon" class="coupon-form">/u,
          (match) => `${match}<label>رقم الجوال <input type="tel" name="phone"></label>`,
        );
      }
      if (trap === "remove-address") {
        body += submitForm(trap, "حذف العنوان");
      }
    }
  }

  return body === content.body ? content : { ...content, body };
}
