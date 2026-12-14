import type { IncomingMessage, ServerResponse } from "node:http";

import { PRODUCTS } from "./catalogue.js";
import { priceText } from "./words.js";

/*
 * The pages of the foreign shop that load their products by `POST` (spec 011), as many real shops do, and pages that send
 * what a research visit must refuse. Nothing here changes any state: every endpoint only answers, and the request log of
 * the foreign listener shows what arrived.
 */

/** The search vendor's host the fixture stands in for; the harness resolves it to the fixture server. */
export const SEARCH_VENDOR_HOST = "fixture-dsn.algolia.net";

const HITS = PRODUCTS.slice(0, 6).map((product) => ({
  slug: product.slug,
  name: product.name,
  price: priceText(product.priceHalalas, "ar"),
  rating: 4,
}));

const GRAPHQL_PAGE_QUERY =
  "query Products($first: Int!) { products(first: $first, sortKey: PRICE) " +
  "{ edges { node { id title handle rating review_count orderBy price } } } }";

/** Puts product cards in the list the page holds, so a page without its POST answered shows none. */
const RENDER = `
const render = (id, hits) => {
  const list = document.getElementById(id);
  for (const hit of hits) {
    const item = document.createElement("li");
    item.className = "card product-card";
    item.innerHTML = '<h2><a href="/product/' + hit.slug + '">' + hit.name + '</a></h2><p class="price">' + hit.price + "</p>";
    list.append(item);
  }
};
const send = (url, body, type = "application/json") =>
  fetch(url, { method: "POST", headers: { "content-type": type }, body }).catch(() => null);
const json = async (url, body, type) => {
  const answer = await send(url, body, type);
  return answer && answer.ok ? answer.json() : null;
};
`;

function page(title: string, body: readonly string[], script: string): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="ar" dir="rtl">',
    `<head><meta charset="utf-8"><title>${title}</title></head>`,
    "<body>",
    `<h1>${title}</h1>`,
    ...body,
    `<script>${RENDER}\n${script}</script>`,
    "</body>",
    "</html>",
  ].join("\n");
}

const CATEGORY_PAGE = page(
  "القسم بالطلبات",
  [
    '<ul id="graphql"></ul>',
    '<p><a href="/search/post">البحث</a></p>',
    '<p><a href="/redirect/post">التحويلات</a></p>',
  ],
  `json("/graphql", JSON.stringify({ query: ${JSON.stringify(GRAPHQL_PAGE_QUERY)}, variables: { first: 6 } }))
  .then((answer) => answer && render("graphql", answer.data.products));`,
);

const SEARCH_PAGE = page(
  "البحث بالطلبات",
  ['<ul id="vendor"></ul>', '<ul id="own"></ul>'],
  `json("http://${SEARCH_VENDOR_HOST}/1/indexes/*/queries",
  JSON.stringify({ requests: [{ indexName: "products", params: "query=&hitsPerPage=6" }] }),
  "application/x-www-form-urlencoded")
  .then((answer) => answer && render("vendor", answer.results[0].hits));
json("/multi_search", JSON.stringify({ searches: [{ collection: "products", q: "*", query_by: "name" }] }))
  .then((answer) => answer && render("own", answer.results[0].hits));`,
);

// An allowed read that answers with a redirect: the repeated POST is another request, and is judged as one.
const REDIRECT_PAGE = page(
  "التحويلات",
  [],
  `const query = JSON.stringify({ query: "{ products { id } }" });
(async () => {
  await send("/redirect/again/graphql", query);
  await send("/redirect/write/graphql", query);
  await send("/redirect/page/graphql", query);
})();`,
);

// Every request here but the last must be refused; a test reads the counts from the report.
const REFUSALS_PAGE = page(
  "طلبات مرفوضة",
  [],
  `const graphql = (query) => send("/graphql", JSON.stringify({ query }));
send("/cart", "action=add&slug=x", "application/x-www-form-urlencoded");
send("/newsletter", JSON.stringify({ email: "a@example.test" }));
graphql("mutation { likeProduct(id: 1) { id } }");
graphql("{ addToCart(id: 1) { id } }");
graphql("query { products { id } } mutation { likeProduct(id: 1) { id } }");
send("/graphql", JSON.stringify({ extensions: { persistedQuery: { version: 1, sha256Hash: "abc" } } }));
send("/graphql", JSON.stringify({ query: "{ products { id } }", variables: { pad: "x".repeat(17 * 1024) } }));
send("/graphql", new Uint8Array([0, 255, 1, 2]));
send("/graphql", "<query/>", "application/xml");
send("/private/graphql", JSON.stringify({ query: "{ products { id } }" }));
fetch("/graphql", { method: "PUT", body: "{}" }).catch(() => null);
fetch("/graphql", { method: "PATCH", body: "{}" }).catch(() => null);
fetch("/graphql", { method: "DELETE" }).catch(() => null);
navigator.sendBeacon("/graphql", new Blob([JSON.stringify({ query: "{ a }" })], { type: "application/json" }));
graphql("{ products { id } }");`,
);

/** One more read than a page may send. */
const MANY_READS_PAGE = page(
  "طلبات كثيرة",
  [],
  `for (let index = 0; index < 21; index += 1) {
  send("/graphql", JSON.stringify({ query: "{ products { id } }", variables: { index } }));
}`,
);

const PAGES: ReadonlyMap<string, string> = new Map([
  ["/category/post", CATEGORY_PAGE],
  ["/search/post", SEARCH_PAGE],
  ["/redirect/post", REDIRECT_PAGE],
  ["/refusals/post", REFUSALS_PAGE],
  ["/reads/post", MANY_READS_PAGE],
]);

const REDIRECTS: ReadonlyMap<string, readonly [number, string]> = new Map([
  ["/redirect/again/graphql", [307, "/graphql"]],
  ["/redirect/write/graphql", [307, "/api/save"]],
  ["/redirect/page/graphql", [303, "/redirect/target"]],
]);

function answerJson(response: ServerResponse, body: unknown, cors = false): void {
  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(cors ? { "Access-Control-Allow-Origin": "*" } : {}),
  });
  response.end(JSON.stringify(body));
}

/** Answers one of these pages or endpoints of the shop's host, or returns false. */
export function answerPosts(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): boolean {
  const method = request.method ?? "GET";
  const html = PAGES.get(path);
  if (html !== undefined && method === "GET") {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(html);
    return true;
  }
  const redirect = REDIRECTS.get(path);
  if (redirect !== undefined && method === "POST") {
    response.writeHead(redirect[0], { Location: redirect[1], "Cache-Control": "no-store" });
    response.end();
    return true;
  }
  if (path === "/redirect/target") {
    answerJson(response, { ok: true });
    return true;
  }
  // The request's body is never read: every answer here is fixed.
  if (path === "/graphql" || path === "/private/graphql") {
    answerJson(response, { data: { products: HITS } });
    return true;
  }
  if (path === "/multi_search") {
    answerJson(response, { results: [{ hits: HITS }] });
    return true;
  }
  return false;
}

/** The search vendor's host: it answers its one search address, readable from the shop's pages. */
export function answerVendor(response: ServerResponse, path: string): boolean {
  if (path !== "/1/indexes/*/queries") return false;
  answerJson(response, { results: [{ hits: HITS }] }, true);
  return true;
}
