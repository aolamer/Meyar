import { escapeHtml } from "../html.js";

/**
 * The order-help page as its own document, with no site header, footer or cookie banner, so that the
 * only way out is the links in it. The dead-end bug drops those links and nothing else.
 */
export function renderHelpDocument(bugs: readonly string[]): string {
  const deadEnd = bugs.includes("dead-end");
  return [
    "<!DOCTYPE html>",
    '<html lang="ar" dir="rtl">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml("مساعدة الطلب | متجر النور")}</title>`,
    '<link rel="stylesheet" href="/assets/site.css">',
    "</head>",
    "<body>",
    '<main class="content">',
    "<h1>مساعدة الطلب</h1>",
    "<p>إذا واجهت مشكلة في طلبك، يمكنك الرجوع إلى سلتك أو إلى الصفحة الرئيسية لمتابعة التسوق.</p>",
    deadEnd
      ? ""
      : '<p class="help-links"><a class="button" href="/cart">العودة إلى السلة</a> <a class="button" href="/">الرئيسية</a></p>',
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
