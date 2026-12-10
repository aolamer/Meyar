import { escapeHtml, type PageContent } from "../html.js";

/** The demo store's returns policy: a plain page the footer links to. It makes no legal claim. */
export function renderReturnsPolicy(): PageContent {
  const title = "سياسة الاسترجاع والاستبدال";
  return {
    title,
    body: [
      `<h1>${escapeHtml(title)}</h1>`,
      "<p>يمكن إرجاع المنتج غير المفتوح خلال سبعة أيام من تاريخ الاستلام.</p>",
      "<p>تُعاد المبالغ بالطريقة نفسها التي تم الدفع بها.</p>",
      '<p><a class="button" href="/">الرئيسية</a></p>',
    ].join(""),
  };
}
