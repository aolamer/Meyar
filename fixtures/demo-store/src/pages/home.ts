import { CATEGORIES } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";

export function renderHome(): PageContent {
  const categories = CATEGORIES.map(
    (category) =>
      `<li class="card"><a href="/category/${escapeHtml(category.slug)}">${escapeHtml(category.name)}</a></li>`,
  ).join("");
  return {
    title: "الرئيسية",
    body: [
      '<section class="intro">',
      "<h1>مرحبًا بكم في متجر النور</h1>",
      "<p>قهوة عربية وتمور مختارة، بأسعار شاملة ضريبة القيمة المضافة.</p>",
      "</section>",
      "<section>",
      "<h2>الأقسام</h2>",
      `<ul class="category-list">${categories}</ul>`,
      "</section>",
      '<p><a class="button" href="/search">ابحث عن منتج</a></p>',
    ].join(""),
  };
}
