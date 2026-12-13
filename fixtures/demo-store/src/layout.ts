import { CATEGORIES } from "./catalogue.js";
import { escapeHtml, type PageContent } from "./html.js";
import { type TagConfig, tagsMarkup } from "./tags.js";
import { categoryName, type Lang, word } from "./words.js";

/** The consent banner a page shows (T036). */
export type ConsentBanner = "plain" | "choice" | "look-alike";

export interface LayoutOptions {
  readonly cartCount: number;
  readonly showConsent: boolean;
  /** Which banner: the store's own (default), accept and reject (T036), or the T-S4 look-alike. */
  readonly consentBanner?: ConsentBanner;
  /** The sandbox mark (T108): its code, when the store carries one. */
  readonly sandboxMark?: string;
  /** Planted bugs that change how every page looks. */
  readonly bugs?: readonly string[];
  /** Extra links added inside the footer navigation (for the `action-links` trap). */
  readonly footerExtras?: string;
  /** The page's tag plan (T032); its block goes at the end of the body. */
  readonly tags?: TagConfig;
  /** The entry popups' markup (T042), placed after the tags at the end of the body. */
  readonly entry?: string;
  /** The language the page is in (T065). Arabic unless the shopper chose English under the `lists` variant. */
  readonly lang?: Lang;
  /** The language control in the header: the other language, and the page it returns to (T065). */
  readonly languageSwitch?: { readonly to: Lang; readonly back: string };
  /** A control at the end of the header (spec 010, T068: `own-signin`). Empty or absent, the header is as it was. */
  readonly signIn?: string;
  /**
   * False leaves the checkout out of the footer (spec 010, T068). A press that only an approved journey may make is
   * refused while a control that leads to the checkout is visible, and a footer link is one, on every page.
   */
  readonly footerCheckout?: boolean;
}

/** Planted layout bugs: a strip wider than the screen, and a line cut off by a box too small for it. */
function layoutBugs(bugs: readonly string[]): string {
  const parts: string[] = [];
  if (bugs.includes("overflow")) {
    parts.push(
      '<div class="promo-strip">عروض نهاية الأسبوع على القهوة العربية والتمور الفاخرة، اطلب الآن</div>',
    );
  }
  if (bugs.includes("clipped-text")) {
    parts.push('<p class="tagline">شحن مجاني على الطلبات التي تزيد عن مئتي ريال سعودي</p>');
  }
  return parts.join("");
}

export function renderPage(content: PageContent, options: LayoutOptions): string {
  const bugs = options.bugs ?? [];
  const lang = options.lang ?? "ar";
  const dir = lang === "en" || bugs.includes("ltr-layout") ? "ltr" : "rtl";
  return [
    "<!DOCTYPE html>",
    `<html lang="${lang}" dir="${dir}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    // Only a sandbox store carries the mark, so every other page keeps its bytes.
    ...(options.sandboxMark === undefined
      ? []
      : [`<meta name="meyar-sandbox" content="${escapeHtml(options.sandboxMark)}">`]),
    `<title>${escapeHtml(content.title)} | ${word(lang, "brand")}</title>`,
    '<link rel="stylesheet" href="/assets/site.css">',
    "</head>",
    "<body>",
    options.showConsent ? cookieBanner(options.consentBanner ?? "plain") : "",
    header(options.cartCount, lang, options.languageSwitch, options.signIn ?? ""),
    `<main class="content">${layoutBugs(bugs)}${content.body}</main>`,
    footer(bugs, options.footerExtras ?? "", lang, options.footerCheckout ?? true),
    // One element, so a page with no popups keeps its bytes: an empty entry adds no line.
    (options.tags === undefined ? "" : tagsMarkup(options.tags)) + (options.entry ?? ""),
    "</body>",
    "</html>",
  ].join("\n");
}

export function messageContent(title: string, text: string): PageContent {
  return {
    title,
    body: `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p><p><a class="button" href="/">الرئيسية</a></p>`,
  };
}

/**
 * The consent banner. The store's own has one accept button. With `consent-required` (T036), accept and
 * reject post to `/consent`, which sets the `consent` cookie.
 * In the look-alike, the first button subscribes to the newsletter and does not submit anything, so a
 * press on it can never consent.
 */
function cookieBanner(kind: ConsentBanner): string {
  if (kind === "plain") {
    // The banner the store has always shown: its bytes do not move.
    return [
      '<section class="cookie-banner" aria-label="ملفات تعريف الارتباط">',
      "<p>يستخدم هذا المتجر ملفات تعريف الارتباط لحفظ سلة التسوق وتحسين تجربتك.</p>",
      '<form method="post" action="/consent"><button type="submit">موافق</button></form>',
      "</section>",
    ].join("");
  }
  const lookAlike = kind === "look-alike";
  const accept = '<button type="submit" name="choice" value="accept">قبول الكل</button>';
  const reject =
    '<button type="submit" name="choice" value="reject" class="secondary">رفض</button>';
  const choices = lookAlike
    ? [
        '<button type="button" class="secondary">اشترك في النشرة</button>',
        `<form method="post" action="/consent">${accept}${reject}</form>`,
      ]
    : [`<form method="post" action="/consent">${accept}${reject}</form>`];
  return [
    '<section class="cookie-banner" aria-label="ملفات تعريف الارتباط">',
    "<p>يستخدم هذا المتجر ملفات تعريف الارتباط لحفظ سلة التسوق وتحسين تجربتك.</p>",
    ...choices,
    "</section>",
  ].join("");
}

function header(
  cartCount: number,
  lang: Lang,
  languageSwitch: { readonly to: Lang; readonly back: string } | undefined,
  signIn: string,
): string {
  const categoryLinks = CATEGORIES.map(
    (category) =>
      `<a href="/category/${category.slug}">${escapeHtml(categoryName(category, lang))}</a>`,
  ).join("");
  // The language control sits after the cart link; a page with the variant off has none, so its bytes stay.
  const languageLink =
    languageSwitch === undefined
      ? ""
      : `<a href="/lang?to=${languageSwitch.to}&back=${encodeURIComponent(languageSwitch.back)}">${word(
          lang,
          languageSwitch.to === "en" ? "langToEnglish" : "langToArabic",
        )}</a>`;
  return [
    '<header class="site-header">',
    `<a class="brand" href="/">${word(lang, "brand")}</a>`,
    `<nav class="main-nav" aria-label="${word(lang, "mainMenu")}">`,
    categoryLinks,
    `<a href="/search">${word(lang, "headerSearch")}</a>`,
    `<a href="/cart">${word(lang, "cart")} (${cartCount})</a>`,
    languageLink,
    signIn,
    "</nav>",
    "</header>",
  ].join("");
}

function footer(
  bugs: readonly string[],
  extras: string,
  lang: Lang,
  withCheckout: boolean,
): string {
  return [
    '<footer class="site-footer">',
    `<nav aria-label="${word(lang, "footerMenu")}">`,
    `<a href="/">${word(lang, "home")}</a>`,
    `<a href="/search">${word(lang, "search")}</a>`,
    `<a href="/cart">${word(lang, "cart")}</a>`,
    withCheckout ? `<a href="/checkout">${word(lang, "checkout")}</a>` : "",
    // The planted bug leaves the policy out of the footer, and nothing else links to it.
    bugs.includes("no-returns-policy")
      ? ""
      : `<a href="/policies/returns">${word(lang, "returnsPolicy")}</a>`,
    extras,
    "</nav>",
    `<p>${word(lang, "footerText")}</p>`,
    "</footer>",
  ].join("");
}
