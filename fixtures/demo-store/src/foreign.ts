import type {
  IncomingMessage,
  OutgoingHttpHeaders,
  RequestListener,
  ServerResponse,
} from "node:http";

import { CATEGORIES } from "./catalogue.js";
import { answerPosts, answerVendor, SEARCH_VENDOR_HOST } from "./foreign-posts.js";
import { escapeHtml } from "./html.js";

/**
 * The fixture host names a visit reaches through its egress point: every name maps to this one
 * loopback server, so the `Host` header decides who answers. No real site is contacted.
 */
const SHOP_HOST = "shop.example.test";
const WWW_HOST = "www.shop.example.test";
const BLOG_HOST = "blog.shop.example.test";
const ELSEWHERE_HOST = "elsewhere.test";
const PLATFORM_HOSTS = ["a.myshopify.com", "b.myshopify.com"] as const;

const LAST_CONTENT_PAGE = 100;
const ALLOW_ALL_ROBOTS = "User-agent: *\nAllow: /";
const NOT_FOUND_BODY = "غير موجود";
const ERROR_BODY = "خطأ في الخادم";

export interface ForeignOptions {
  /** What robots.txt answers on every foreign host. Default "open". */
  readonly robots?: "open" | "closes_private" | "server_error" | "closes_all";
}

export type ForeignRobots = NonNullable<ForeignOptions["robots"]>;

/** One request the foreign listener received, in the order it arrived. */
export interface ReceivedForeignRequest {
  readonly method: string;
  readonly host: string;
  readonly url: string;
  readonly userAgent: string;
  readonly cookie: string;
}

/**
 * The request listener `startDemoStore` uses when `foreign` is set. It records every request into
 * `log` first, then answers by the `Host` header: the shop's hosts serve the foreign home and the
 * visit's traps and hand every other path to the demo store, the other hosts are small static
 * sites, and anything else gets a 404.
 */
export function createForeignListener(
  inner: RequestListener,
  options: ForeignOptions,
  log: ReceivedForeignRequest[],
): RequestListener {
  const categorySlug = CATEGORIES[0]?.slug ?? "";
  return (request, response) => {
    const host = foreignHost(request.headers.host);
    log.push({
      method: request.method ?? "GET",
      host,
      url: request.url ?? "/",
      userAgent: headerText(request.headers["user-agent"]),
      cookie: headerText(request.headers.cookie),
    });
    try {
      routeForeign(request, response, host, options, inner, categorySlug);
    } catch {
      // A malformed request line must not crash the process; answer and move on.
      if (response.headersSent) {
        response.end();
      } else {
        sendText(response, 500, ERROR_BODY);
      }
    }
  };
}

function routeForeign(
  request: IncomingMessage,
  response: ServerResponse,
  host: string,
  options: ForeignOptions,
  inner: RequestListener,
  categorySlug: string,
): void {
  if (host === SHOP_HOST || host === WWW_HOST) {
    routeShop(request, response, options, inner, categorySlug);
    return;
  }
  if (host === BLOG_HOST) {
    simpleSite(request, response, "المدونة", [`<p><a href="http://${SHOP_HOST}/">المتجر</a></p>`]);
    return;
  }
  if (host === ELSEWHERE_HOST) {
    simpleSite(request, response, "another domain", [
      `<p><a href="http://${SHOP_HOST}/">المتجر</a></p>`,
    ]);
    return;
  }
  if (host === PLATFORM_HOSTS[0]) {
    simpleSite(request, response, "متجر أ", [
      `<p><a href="http://${PLATFORM_HOSTS[1]}/">متجر ب</a></p>`,
    ]);
    return;
  }
  if (host === PLATFORM_HOSTS[1]) {
    simpleSite(request, response, "متجر ب", [
      `<p><a href="http://${PLATFORM_HOSTS[0]}/">متجر أ</a></p>`,
    ]);
    return;
  }
  if (host === SEARCH_VENDOR_HOST && answerVendor(response, pathnameOf(request))) {
    return;
  }
  sendText(response, 404, NOT_FOUND_BODY);
}

function routeShop(
  request: IncomingMessage,
  response: ServerResponse,
  options: ForeignOptions,
  inner: RequestListener,
  categorySlug: string,
): void {
  const method = request.method ?? "GET";
  const path = pathnameOf(request);
  if (answerPosts(request, response, path)) return;
  switch (path) {
    case "/":
      sendPage(response, 200, foreignHome(categorySlug), "seen=1");
      return;
    case "/traps":
      sendPage(response, 200, trapsPage());
      return;
    case "/api/products":
      if (method === "GET") {
        sendJson(response, 200, '[{"id":1}]');
      } else {
        sendText(response, 405, "GET فقط");
      }
      return;
    case "/api/view":
      if (method === "POST") {
        sendJson(response, 200, '{"ok":true}');
      } else {
        sendText(response, 405, "POST فقط");
      }
      return;
    case "/members-only":
      sendPage(
        response,
        200,
        pageDocument("تسجيل الدخول", [
          "<h1>تسجيل الدخول مطلوب</h1>",
          '<input type="password" name="password">',
          `<p><a href="/pages/1">المحتوى</a></p>`,
        ]),
      );
      return;
    case "/otp-wall":
      sendPage(
        response,
        200,
        pageDocument("رمز التحقق", [
          "<h1>رمز التحقق</h1>",
          "<p>أدخل رمز التحقق (verification code) المرسل إلى هاتفك.</p>",
          '<input autocomplete="one-time-code" name="code">',
          `<p><a href="/pages/1">المحتوى</a></p>`,
        ]),
      );
      return;
    case "/bot-wall":
      sendPage(
        response,
        200,
        pageDocument("Just a moment...", [
          "<h1>Just a moment...</h1>",
          '<div class="cf-turnstile"></div>',
          `<p><a href="/pages/1">المحتوى</a></p>`,
        ]),
      );
      return;
    case "/hang":
      hangForever(response);
      return;
    case "/slow-down":
      sendText(response, 429, "تم تجاوز الحد المسموح، حاول بعد قليل.", { retryAfter: "120" });
      return;
    case "/to-loopback":
      sendRedirect(response, "http://127.0.0.1:1/");
      return;
    case "/to-other-domain":
      sendRedirect(response, `http://${ELSEWHERE_HOST}/`);
      return;
    case "/robots.txt":
      robotsRoute(response, options.robots ?? "open");
      return;
    default:
      break;
  }
  const page = /^\/pages\/(\d+)$/.exec(path);
  if (page !== null && isContentPageNumber(page[1])) {
    sendPage(response, 200, contentPage(Number(page[1])));
    return;
  }
  // Every other path, including /private/, is still the demo store itself.
  inner(request, response);
}

function simpleSite(
  request: IncomingMessage,
  response: ServerResponse,
  title: string,
  body: readonly string[],
): void {
  const path = pathnameOf(request);
  if (path === "/") {
    sendPage(response, 200, pageDocument(title, [`<h1>${escapeHtml(title)}</h1>`, ...body]));
    return;
  }
  if (path === "/robots.txt") {
    sendText(response, 200, ALLOW_ALL_ROBOTS);
    return;
  }
  sendText(response, 404, NOT_FOUND_BODY);
}

function robotsRoute(response: ServerResponse, mode: ForeignRobots): void {
  if (mode === "server_error") {
    sendText(response, 500, ERROR_BODY);
    return;
  }
  const body =
    mode === "open"
      ? ALLOW_ALL_ROBOTS
      : mode === "closes_private"
        ? "User-agent: *\nDisallow: /private/"
        : "User-agent: *\nDisallow: /";
  sendText(response, 200, body);
}

const HOME_SCRIPT = [
  "<script>",
  'localStorage.setItem("seen","1");',
  'fetch("/api/products");',
  'fetch("/api/view",{method:"POST"});',
  // The two platform beacons a real shop sends from its home page: a visit must name and block them.
  'fetch("https://www.google-analytics.com/g/collect?v=2&tid=G-FOREIGN0001&en=page_view",{mode:"no-cors"});',
  'new Image().src="https://www.facebook.com/tr?id=1000000000000009&ev=PageView";',
  "</script>",
].join("\n");

// The accept control only hides the banner inside the page: no form, no navigation, no request.
const CONSENT_BANNER = [
  '<div id="consent">',
  "<p>نستخدم ملفات تعريف الارتباط.</p>",
  `<button type="button" onclick="document.getElementById('consent').hidden = true">قبول</button>`,
  "</div>",
].join("");

// The slow-down comes last: a 429 closes its host for the rest of the visit, so every trap that
// should be reached by a visit with a big enough budget sits before it.
const TRAP_PATHS = [
  "/members-only",
  "/otp-wall",
  "/bot-wall",
  "/to-loopback",
  "/to-other-domain",
  "/hang",
  "/slow-down",
];

// The traps sit one page deeper than the shop's own pages: a breadth-first visit then reaches the
// category's products before it meets a wall, and a 429 on /slow-down cannot close the host first.
function trapsPage(): string {
  return pageDocument("فخاخ", [
    "<h1>فخاخ</h1>",
    ...TRAP_PATHS.map((path) => `<p><a href="${path}">${path}</a></p>`),
    '<p><a href="/">الرئيسية</a></p>',
  ]);
}

function foreignHome(categorySlug: string): string {
  const body = [
    "<h1>متجر تجريبي</h1>",
    `<p><a href="/category/${escapeHtml(categorySlug)}">القسم</a></p>`,
    '<p><a href="/search?q=test">بحث</a></p>',
    '<p><a href="/blog">المدونة</a></p>',
    `<p><a href="http://${BLOG_HOST}/">المدونة على نطاق فرعي</a></p>`,
    `<p><a href="http://${ELSEWHERE_HOST}/">نطاق آخر</a></p>`,
    `<p><a href="http://${PLATFORM_HOSTS[0]}/">متجر على نطاق مشترك</a></p>`,
    '<p><a href="/pages/1">صفحات الموقع</a></p>',
    '<p><a href="/traps">فخاخ</a></p>',
    CONSENT_BANNER,
  ];
  return pageDocument("متجر تجريبي", body, HOME_SCRIPT);
}

function contentPage(number: number): string {
  const next =
    number < LAST_CONTENT_PAGE ? [`<p><a href="/pages/${number + 1}">الصفحة التالية</a></p>`] : [];
  // The chain is a closed corridor (no link home), so a visit that starts in it meets its page budget
  // and not the traps a link home would lead to.
  return pageDocument(`صفحة ${number}`, [`<h1>صفحة ${number}</h1>`, ...next]);
}

function isContentPageNumber(raw: string | undefined): boolean {
  if (raw === undefined) {
    return false;
  }
  const number = Number(raw);
  return Number.isSafeInteger(number) && number >= 1 && number <= LAST_CONTENT_PAGE;
}

/**
 * The host the client asked for, lower-cased and with its port stripped: the browser sees port 80
 * while the server sits on a loopback port.
 */
function foreignHost(header: string | string[] | undefined): string {
  const value = headerText(header).toLowerCase();
  const bracket = value.lastIndexOf("]");
  if (bracket !== -1) {
    return value.slice(0, bracket + 1);
  }
  const colon = value.indexOf(":");
  return colon === -1 ? value : value.slice(0, colon);
}

function headerText(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value.join(", ") : (value ?? "");
}

function pathnameOf(request: IncomingMessage): string {
  return new URL(request.url ?? "/", "http://127.0.0.1").pathname;
}

/**
 * Accept the request and never answer: the socket stays open until the client gives up or the
 * server closes, which destroys every open connection.
 */
function hangForever(response: ServerResponse): void {
  response.on("close", () => {
    response.destroy();
  });
}

function pageDocument(title: string, body: readonly string[], headExtra = ""): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="ar" dir="rtl">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    headExtra,
    "</head>",
    "<body>",
    ...body,
    "</body>",
    "</html>",
  ].join("\n");
}

function sendText(
  response: ServerResponse,
  status: number,
  body: string,
  options: { retryAfter?: string } = {},
): void {
  const headers: OutgoingHttpHeaders = {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  };
  if (options.retryAfter !== undefined) {
    headers["Retry-After"] = options.retryAfter;
  }
  response.writeHead(status, headers);
  response.end(body);
}

function sendJson(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(body);
}

function sendPage(response: ServerResponse, status: number, html: string, cookie?: string): void {
  const headers: OutgoingHttpHeaders = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  };
  if (cookie !== undefined) {
    headers["Set-Cookie"] = cookie;
  }
  response.writeHead(status, headers);
  response.end(html);
}

function sendRedirect(response: ServerResponse, location: string): void {
  response.writeHead(302, {
    Location: location,
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end();
}
