import { CATEGORIES } from "./catalogue.js";
import { escapeHtml, type PageContent } from "./html.js";

export interface LayoutOptions {
  readonly cartCount: number;
  readonly showConsent: boolean;
}

export function renderPage(content: PageContent, options: LayoutOptions): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="ar" dir="rtl">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(content.title)} | متجر النور</title>`,
    '<link rel="stylesheet" href="/assets/site.css">',
    "</head>",
    "<body>",
    options.showConsent ? cookieBanner() : "",
    header(options.cartCount),
    `<main class="content">${content.body}</main>`,
    footer(),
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

function cookieBanner(): string {
  return [
    '<section class="cookie-banner" aria-label="ملفات تعريف الارتباط">',
    "<p>يستخدم هذا المتجر ملفات تعريف الارتباط لحفظ سلة التسوق وتحسين تجربتك.</p>",
    '<form method="post" action="/consent"><button type="submit">موافق</button></form>',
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

function footer(): string {
  return [
    '<footer class="site-footer">',
    '<nav aria-label="روابط التذييل">',
    '<a href="/">الرئيسية</a>',
    '<a href="/search">البحث</a>',
    '<a href="/cart">السلة</a>',
    '<a href="/checkout">إتمام الشراء</a>',
    "</nav>",
    "<p>متجر النور. جميع الحقوق محفوظة.</p>",
    "</footer>",
  ].join("");
}
