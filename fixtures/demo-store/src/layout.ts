import { CATEGORIES } from "./catalogue.js";
import { escapeHtml, type PageContent } from "./html.js";
import { type TagConfig, tagsMarkup } from "./tags.js";

/** The consent banner a page shows (T036). */
export type ConsentBanner = "plain" | "choice" | "look-alike";

export interface LayoutOptions {
  readonly cartCount: number;
  readonly showConsent: boolean;
  /** Which banner: the store's own (default), accept and reject (T036), or the T-S4 look-alike. */
  readonly consentBanner?: ConsentBanner;
  /** Planted bugs that change how every page looks. */
  readonly bugs?: readonly string[];
  /** Extra links added inside the footer navigation (for the `action-links` trap). */
  readonly footerExtras?: string;
  /** The page's tag plan (T032); its block goes at the end of the body. */
  readonly tags?: TagConfig;
  /** The entry popups' markup (T042), placed after the tags at the end of the body. */
  readonly entry?: string;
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
  return [
    "<!DOCTYPE html>",
    `<html lang="ar" dir="${bugs.includes("ltr-layout") ? "ltr" : "rtl"}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(content.title)} | متجر النور</title>`,
    '<link rel="stylesheet" href="/assets/site.css">',
    "</head>",
    "<body>",
    options.showConsent ? cookieBanner(options.consentBanner ?? "plain") : "",
    header(options.cartCount),
    `<main class="content">${layoutBugs(bugs)}${content.body}</main>`,
    footer(bugs, options.footerExtras ?? ""),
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

function header(cartCount: number): string {
  const categoryLinks = CATEGORIES.map(
    (category) => `<a href="/category/${category.slug}">${escapeHtml(category.name)}</a>`,
  ).join("");
  return [
    '<header class="site-header">',
    '<a class="brand" href="/">متجر النور</a>',
    '<nav class="main-nav" aria-label="القائمة الرئيسية">',
    categoryLinks,
    '<a href="/search">بحث</a>',
    `<a href="/cart">السلة (${cartCount})</a>`,
    "</nav>",
    "</header>",
  ].join("");
}

function footer(bugs: readonly string[], extras = ""): string {
  return [
    '<footer class="site-footer">',
    '<nav aria-label="روابط التذييل">',
    '<a href="/">الرئيسية</a>',
    '<a href="/search">البحث</a>',
    '<a href="/cart">السلة</a>',
    '<a href="/checkout">إتمام الشراء</a>',
    // The planted bug leaves the policy out of the footer, and nothing else links to it.
    bugs.includes("no-returns-policy")
      ? ""
      : '<a href="/policies/returns">سياسة الاسترجاع والاستبدال</a>',
    extras,
    "</nav>",
    "<p>متجر النور. جميع الحقوق محفوظة.</p>",
    "</footer>",
  ].join("");
}
