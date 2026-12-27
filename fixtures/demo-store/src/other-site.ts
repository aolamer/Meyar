import { createServer } from "node:http";

import { escapeHtml, type PageContent, scriptString } from "./html.js";
import { closeServer, listenOnLoopback } from "./listen.js";
import { GA4_MEASUREMENT_ID } from "./tags.js";

export interface ReceivedRequest {
  readonly method: string;
  readonly url: string;
  readonly receivedAt: string;
}

export interface OtherSite {
  readonly address: string;
  readonly requests: ReceivedRequest[];
  close(): Promise<void>;
}

// Spec 010 (T097b): the planted words of the bank's page. Every name, card number and field here is made up for
// this store and passes no real check.
export const BANK_NAME = "بنك الاختبار";
export const BANK_CARD_NUMBER = "9999 0000 1111 2222";
export const BANK_CODE_FIELD = "رمز التحقق لمرة واحدة";
export const BANK_PATH = "/bank";

/**
 * The bank's page. Its script sends one GA4 request, as the store's tags address it, and writes one console error.
 * Its button returns the shopper to the store address in `back`.
 */
export function bankPage(sinkAddress: string, back: string): PageContent {
  const query = new URLSearchParams([
    ["v", "2"],
    ["tid", GA4_MEASUREMENT_ID],
    ["en", "bank_page"],
  ]).toString();
  const script = [
    `fetch(${scriptString(`${sinkAddress}/g/collect?${query}`)}, { method: "POST", body: "", keepalive: true }).catch(function () {});`,
    `console.error(${scriptString("bank: the page could not load its check")});`,
  ].join("\n");
  return {
    title: BANK_NAME,
    body: [
      `<h1>${escapeHtml(BANK_NAME)}</h1>`,
      `<p>رقم البطاقة: ${escapeHtml(BANK_CARD_NUMBER)}</p>`,
      `<form method="post" action="${escapeHtml(back)}" class="bank-form">`,
      `<label class="field"><span>${escapeHtml(BANK_CODE_FIELD)}</span><input type="text" name="otp" autocomplete="one-time-code" inputmode="numeric"></label>`,
      `<a id="bank-return" href="${escapeHtml(back)}">العودة إلى المتجر</a>`,
      "</form>",
      `<script>${script}</script>`,
    ].join(""),
  };
}

/** An address from the page's query, kept only when it is a web address: `javascript:` must not reach a link. */
function webAddress(value: string | null): string {
  return value !== null && /^https?:\/\//iu.test(value) ? value : "";
}

/** Serves the other site. The bank's page gets the tracking sink's address from the store, in its address (`sink`). */
export async function startOtherSite(): Promise<OtherSite> {
  const requests: ReceivedRequest[] = [];
  const server = createServer((request, response) => {
    requests.push({
      method: request.method ?? "",
      url: request.url ?? "",
      receivedAt: new Date().toISOString(),
    });
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname === BANK_PATH) {
      const page = bankPage(
        webAddress(url.searchParams.get("sink")),
        webAddress(url.searchParams.get("back")),
      );
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(
        `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(page.title)}</title></head><body>${page.body}</body></html>`,
      );
      return;
    }
    response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("موقع آخر");
  });
  const address = await listenOnLoopback(server, 0);
  return { address, requests, close: () => closeServer(server) };
}
