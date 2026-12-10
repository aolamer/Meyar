import fs from "node:fs";
import path from "node:path";
import { type Site, send, startSite } from "../../test-servers.js";

/** The address of each page of the English test store, and the file that holds it. */
const ROUTES = new Map<string, string>([
  ["/", "index.html"],
  ["/about", "about.html"],
  ["/returns", "returns.html"],
  ["/search", "search.html"],
  ["/category/tea", "category/tea.html"],
  ["/category/coffee", "category/coffee.html"],
  ["/product/green-tea", "product/green-tea.html"],
  ["/product/black-tea", "product/black-tea.html"],
  ["/product/ethiopian-coffee", "product/ethiopian-coffee.html"],
  ["/product/espresso-beans", "product/espresso-beans.html"],
]);

const HTML_HEADERS = { "content-type": "text/html; charset=utf-8" };

/** Starts the English test store on a local port. A query string is ignored; other addresses are a 404. */
export async function startEnglishStore(): Promise<Site> {
  const pages = new Map<string, string>();
  for (const [route, file] of ROUTES) {
    pages.set(route, fs.readFileSync(path.join(import.meta.dirname, file), "utf8"));
  }
  return startSite((req, res) => {
    const route = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const page = pages.get(route);
    if (page === undefined) send(res, 404, HTML_HEADERS, "Not found");
    else send(res, 200, HTML_HEADERS, page);
  });
}
