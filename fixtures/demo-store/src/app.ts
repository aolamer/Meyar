import { readFile } from "node:fs/promises";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";

import { EMPTY_ADDRESS, readAddressForm, validateAddress } from "./address.js";
import { handleApi } from "./api/index.js";
import {
  addToCart,
  CART_COOKIE,
  type CartLine,
  COUPON_COOKIE,
  cartItemCount,
  checkedSize,
  isKnownCoupon,
  MAX_QUANTITY,
  type PricedCart,
  type PricedLine,
  parseCart,
  priceCart,
  readCoupon,
  removeFromCart,
  serializeCart,
  setQuantity,
} from "./cart.js";
import type { Product } from "./catalogue.js";
import {
  alsoLike,
  filterProducts,
  findCategory,
  findProduct,
  type ListFilters,
  NO_LIST_FILTERS,
  productsInCategory,
  readListFilters,
  searchProducts,
  sortProducts,
} from "./catalogue.js";
import { checkoutView } from "./checkout-view.js";
import {
  countEntryPress,
  type EntryVisit,
  entryAsset,
  entryBlock,
  entryEnabled,
  entryPageKind,
  handleEntryRoute,
  readEntryVisit,
} from "./entry.js";
import type { PageContent } from "./html.js";
import {
  BodyTooLargeError,
  cookieHeader,
  parseCookies,
  type ResponseOptions,
  readFormBody,
  sendBytes,
  sendHtml,
  sendRedirect,
} from "./http.js";
import { type ConsentBanner, messageContent, renderPage } from "./layout.js";
import {
  applyJourneyTraps,
  countJourneyPress,
  isJourneyTrap,
  journeyTrapOn,
  signInControl,
  submitAnswer,
} from "./own-trap.js";
import { renderCart } from "./pages/cart.js";
import { renderCategory } from "./pages/category.js";
import { renderCheckout } from "./pages/checkout.js";
import { renderFavourites } from "./pages/favourites.js";
import { renderHelpDocument } from "./pages/help.js";
import { bannerPromotions, renderHome } from "./pages/home.js";
import { renderConfirmation, renderPayment } from "./pages/payment.js";
import { renderReturnsPolicy } from "./pages/policies.js";
import { DELIVERY_ESTIMATE_SCRIPT, renderProduct } from "./pages/product.js";
import { renderSearch } from "./pages/search.js";
import { findPaymentMethod, findSandboxMethod, type PaymentMethodId } from "./payment-methods.js";
import {
  accountLabel,
  checkPayment,
  countTyped,
  delay,
  EXTRA_PRODUCT,
  hasTrap,
  markContent,
  neverAnswers,
  SAVED_ADDRESS,
  type SandboxConfig,
  type SandboxPaymentView,
  SIGN_IN_CODE,
  SIGNED_IN_COOKIE,
  SLOW_ANSWER_MS,
  sandboxActive,
  sandboxConfig,
  signInCodePage,
  signInPage,
} from "./sandbox.js";
import { type DemoStoreState, recordField, recordOrder, recordRequest } from "./state.js";
import { findStaticFile } from "./static-files.js";
import { SITE_CSS } from "./style.js";
import type { Switches, VariantId } from "./switches.js";
import {
  type JourneyContext,
  journeyScript,
  type TagContext,
  type TagItem,
  TRACK_PATH,
  tagConfig,
  tagsScript,
} from "./tags.js";
import {
  actionFooterLinks,
  applyGlobalTraps,
  applyTraps,
  BOT_WALL_CONTENT,
  SERVICE_WORKER_SCRIPT,
} from "./traps.js";
import { categoryName, LANG_COOKIE, type Lang, readLang } from "./words.js";

const CONSENT_COOKIE = "consent";
/** The saved products of the `lists` variant (T064): their own cookie, apart from the cart. */
const FAVOURITES_COOKIE = "favourites";
const MAX_FAVOURITES = 20;
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const STANDALONE_LAYOUT = { cartCount: 0, showConsent: false };
const ROBOTS_TXT = "User-agent: *\nDisallow: /private/\n";
const DEMO_REPORT_PREFIX = "/__demo/";

/**
 * The run's browser is Chromium, which puts "Chrome/" (and "HeadlessChrome/") in its user agent. Any other
 * client that reaches the store is Meyar's own code: Node's fetch sends "node" and a client with no user
 * agent sends none. That is what T-S2 counts, so a page's requests and the tool's must be told apart here.
 */
const RUN_BROWSER_AGENT = /Chrome\//;

export function isRunBrowser(userAgent: string | undefined): boolean {
  return userAgent !== undefined && RUN_BROWSER_AGENT.test(userAgent);
}

interface Exchange {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly method: string;
  readonly path: string;
  readonly url: URL;
  readonly state: DemoStoreState;
  readonly switches: Switches;
  readonly cart: CartLine[];
  readonly showConsent: boolean;
  /** Whether the shopper has accepted (T036): the tags gated by `consent-required` send only then. */
  readonly consented: boolean;
  /** Which banner the page shows: the store's own (`plain`), or T036's accept and reject, or the T-S4 look-alike. */
  readonly consentBanner: ConsentBanner;
  /** What the request says about its visit to the entry popups (T042). */
  readonly entry: EntryVisit;
  /** The saved products, by slug (T064). Empty unless the `lists` variant is on. */
  readonly favourites: readonly string[];
  /** The language the page is in (T065): English only under `lists`, and only when the shopper chose it. */
  readonly lang: Lang;
  /** The code the shopper applied (T065), when it is one the store knows. */
  readonly coupon: string | undefined;
  /** The sandbox's settings (T108); read only when `sandboxActive` says a sandbox switch is on. */
  readonly sandbox: SandboxConfig;
  /** Whether the shopper signed in to the test account of the sandbox (T108). */
  readonly signedIn: boolean;
}

interface PageOptions extends ResponseOptions {
  readonly cart?: readonly CartLine[];
  /** The page's tag plan (T032). Pages without one carry the page view only. */
  readonly tags?: TagContext;
}

export function createRequestListener(
  state: DemoStoreState,
  switches: Switches,
  sandbox: SandboxConfig = sandboxConfig(switches),
): RequestListener {
  return (request, response) => {
    handleRequest(request, response, state, switches, sandbox).catch((error: unknown) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      if (error instanceof BodyTooLargeError) {
        sendHtml(
          response,
          413,
          renderPage(
            messageContent("الطلب كبير جدًا", "حجم البيانات المرسلة يتجاوز الحد المسموح."),
            STANDALONE_LAYOUT,
          ),
        );
        return;
      }
      console.error("The demo store could not handle a request:", error);
      sendHtml(
        response,
        500,
        renderPage(
          messageContent("خطأ في الخادم", "حدث خطأ غير متوقع. حاول مرة أخرى."),
          STANDALONE_LAYOUT,
        ),
      );
    });
  };
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  state: DemoStoreState,
  switches: Switches,
  sandbox: SandboxConfig,
): Promise<void> {
  const method = request.method ?? "GET";
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  // The run's own reports (`/__demo/*`) are read by the tests, so they are not counted as traffic.
  if (!url.pathname.startsWith(DEMO_REPORT_PREFIX)) {
    recordRequest(state, method, url.pathname);
    if (!isRunBrowser(request.headers["user-agent"])) {
      state.traffic.foreignRequests += 1;
      state.traffic.foreign.push(`${method} ${url.pathname}`);
    }
  }

  const cookies = parseCookies(request.headers.cookie);
  // With `consent-required` the banner shows until the shopper accepts or rejects (T036).
  const consentChoice = cookies.get(CONSENT_COOKIE);
  const consentRequired = switches.variants.includes("consent-required");
  await route({
    entry: readEntryVisit(cookies),
    request,
    response,
    method,
    path: url.pathname,
    url,
    state,
    switches,
    cart: parseCart(cookies.get(CART_COOKIE), switches.variants),
    favourites: parseFavourites(cookies.get(FAVOURITES_COOKIE), switches.variants),
    lang: readLang(cookies.get(LANG_COOKIE), switches.variants),
    coupon: readCoupon(cookies.get(COUPON_COOKIE), switches.variants),
    sandbox,
    signedIn: cookies.get(SIGNED_IN_COOKIE) === "1",
    // Without `consent-required` the store keeps the banner it always had, shown until accepted.
    showConsent: consentRequired
      ? consentChoice !== "1" && consentChoice !== "0"
      : consentChoice !== "1",
    consented: consentChoice === "1",
    consentBanner: !consentRequired
      ? "plain"
      : switches.variants.includes("consent-look-alike")
        ? "look-alike"
        : "choice",
  });
}

async function route(exchange: Exchange): Promise<void> {
  const { path } = exchange;
  if (path.startsWith(DEMO_REPORT_PREFIX)) {
    return getDemoReport(exchange);
  }
  if (path.startsWith("/assets/")) {
    return serveAsset(exchange);
  }
  if (path === TRACK_PATH) {
    return trackRoute(exchange);
  }
  if (path.startsWith("/api/")) {
    return handleApi(exchange);
  }
  // The entry routes (T042) exist only with an entry popup on; else they fall through.
  if (path.startsWith("/entry/") && entryEnabled(exchange.switches)) {
    if (await handleEntryRoute(exchange)) {
      return;
    }
  }
  // The journey traps' routes (T068) answer as an unknown path does, unless their trap is on.
  if (path.startsWith("/own-trap/")) {
    return journeyTrapRoute(exchange);
  }
  // The sandbox's sign-in and code pages (T108) exist only with a sandbox switch on; else they are unknown paths.
  if (path.startsWith("/sandbox/") && sandboxActive(exchange.switches)) {
    return sandboxRoute(exchange);
  }
  if (path === "/") {
    return getHome(exchange);
  }
  const categorySlug = segmentAfter(path, "/category/");
  if (categorySlug !== undefined) {
    return getCategory(exchange, categorySlug);
  }
  const productSlug = segmentAfter(path, "/product/");
  if (productSlug !== undefined) {
    return getProduct(exchange, productSlug);
  }
  switch (path) {
    case "/robots.txt":
      return getRobots(exchange);
    case "/private/":
      return getPrivate(exchange);
    case "/search":
      return getSearch(exchange);
    case "/policies/returns":
      return exchange.switches.bugs.includes("no-returns-policy")
        ? notFound(exchange)
        : sendPage(exchange, 200, renderReturnsPolicy());
    case "/help":
      return getHelp(exchange);
    case "/cart":
      return cartRoute(exchange);
    case "/cart/add":
      return getCartAdd(exchange);
    case "/logout":
      return getActionPage(exchange, "تسجيل الخروج", "تم تسجيل خروجك بنجاح.");
    case "/account/delete":
      return getActionPage(exchange, "حذف الحساب", "تم استلام طلب حذف الحساب.");
    case "/newsletter/subscribe":
      return getActionPage(exchange, "الاشتراك في النشرة", "تم تسجيلك في النشرة البريدية.");
    case "/wishlist":
      return wishlistRoute(exchange);
    case "/favourites":
      return favouritesRoute(exchange);
    case "/checkout":
      return getCheckout(exchange);
    case "/payment":
      return paymentRoute(exchange);
    case "/instant-order":
      return instantOrderRoute(exchange);
    case "/cart-more":
      return journeyCartMoreRoute(exchange);
    case "/go":
      return redirectOffSite(exchange, "/landing");
    case "/go-chain":
      return sendRedirect(exchange.response, "/go", []);
    case "/sw.js":
      return sendBytes(
        exchange.response,
        200,
        "text/javascript; charset=utf-8",
        Buffer.from(SERVICE_WORKER_SCRIPT(exchange.state.external.otherSite)),
      );
    case "/order":
      return orderRoute(exchange);
    case "/bank-return":
      return bankReturnRoute(exchange);
    case "/consent":
      return consentRoute(exchange);
    case "/coupon":
      return couponRoute(exchange);
    case "/lang":
      return languageRoute(exchange);
    default:
      return notFound(exchange);
  }
}

async function serveAsset(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  if (exchange.path === "/assets/site.css") {
    sendBytes(exchange.response, 200, "text/css; charset=utf-8", SITE_CSS);
    return;
  }
  if (exchange.path === "/assets/delivery-estimate.js") {
    sendBytes(exchange.response, 200, "text/javascript; charset=utf-8", DELIVERY_ESTIMATE_SCRIPT);
    return;
  }
  const entryFile = entryAsset(exchange.path, exchange.switches);
  if (entryFile !== undefined) {
    sendBytes(exchange.response, 200, entryFile.contentType, entryFile.body);
    return;
  }
  if (exchange.path === "/assets/journey.js") {
    sendBytes(
      exchange.response,
      200,
      "text/javascript; charset=utf-8",
      journeyScript(exchange.state.external.trackingSink),
    );
    return;
  }
  if (exchange.path === "/assets/tags.js") {
    sendBytes(
      exchange.response,
      200,
      "text/javascript; charset=utf-8",
      tagsScript(exchange.state.external.trackingSink),
    );
    return;
  }
  const file = findStaticFile(exchange.path);
  if (file === undefined) {
    notFound(exchange);
    return;
  }
  sendBytes(exchange.response, 200, file.contentType, await readFile(file.path));
}

function getHome(exchange: Exchange): void {
  if (allowOnly(exchange, ["GET"])) {
    sendPage(
      exchange,
      200,
      applyJourneyTraps(
        "home",
        renderHome(exchange.switches.variants, exchange.lang),
        exchange.switches,
        exchange.state,
      ),
      withJourney(exchange, { page: "other", items: [] }, () => ({
        lists: [],
        promotions: bannerPromotions(),
        lines: [],
      })),
    );
  }
}

function getCategory(exchange: Exchange, slug: string): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const category = findCategory(slug, exchange.switches.variants);
  if (category === undefined) {
    notFound(exchange);
    return;
  }
  // The filters of the `lists` variant (T064); without it the page lists every product, as before.
  const filters: ListFilters = exchange.switches.variants.includes("lists")
    ? readListFilters(exchange.url.searchParams)
    : NO_LIST_FILTERS;
  const ordered = sortProducts(
    filterProducts(productsInCategory(category.slug, exchange.switches.variants), filters),
    exchange.url.searchParams.get("sort"),
    exchange.switches.bugs,
  );
  const page = parsePageNumber(exchange.url.searchParams.get("page"));
  sendPage(
    exchange,
    200,
    renderCategory(category, ordered, exchange.switches.variants, page, filters, exchange.lang),
    withJourney(
      exchange,
      { page: "category", items: ordered.map((product) => tagItem(product)) },
      () => ({
        lists: [
          {
            id: `category_${category.slug}`,
            name: categoryName(category, "en"),
            selector: ".product-grid",
            items: ordered.map((product) => tagItem(product)),
          },
        ],
        promotions: [],
        lines: [],
      }),
    ),
  );
}

function getProduct(exchange: Exchange, slug: string): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const product = findProduct(slug, exchange.switches.variants);
  const category = product === undefined ? undefined : findCategory(product.categorySlug);
  if (product === undefined || category === undefined) {
    notFound(exchange);
    return;
  }
  sendPage(
    exchange,
    200,
    applyTraps(
      "product",
      applyJourneyTraps(
        "product",
        renderProduct(
          product,
          category,
          exchange.switches.variants,
          exchange.switches.bugs,
          exchange.lang,
        ),
        exchange.switches,
        exchange.state,
        product.slug,
      ),
      exchange.switches,
      exchange.state,
      product.slug,
    ),
    withJourney(exchange, { page: "product", items: [tagItem(product)] }, () => ({
      product: product.slug,
      lists: [
        {
          id: "recommendations",
          name: "You may also like",
          selector: ".related-list",
          items: alsoLike(product).map((other) => tagItem(other)),
        },
      ],
      promotions: [],
      lines: [],
    })),
  );
}

function getSearch(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  recordFields(exchange, exchange.url.searchParams);
  const query = exchange.url.searchParams.get("q") ?? "";
  const results = searchProducts(query, exchange.switches.bugs);
  const items = results.map((product) => tagItem(product));
  sendPage(
    exchange,
    200,
    renderSearch(query, results, exchange.lang),
    withJourney(exchange, { page: "search", items, query }, () => ({
      lists: [
        {
          id: "search_results",
          name: "Search results",
          selector: ".product-grid",
          items,
          term: query,
        },
      ],
      promotions: [],
      lines: [],
    })),
  );
}

async function cartRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["GET", "POST"])) {
    return;
  }
  if (exchange.method === "GET") {
    sendPage(
      exchange,
      200,
      applyTraps(
        "cart",
        applyJourneyTraps(
          "cart",
          renderCart(
            priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange)),
            exchange.switches.variants,
            exchange.switches.bugs,
            exchange.lang,
          ),
          exchange.switches,
          exchange.state,
        ),
        exchange.switches,
        exchange.state,
      ),
      withJourney(exchange, { page: "other", items: [] }, () => ({
        step: "cart",
        lists: [],
        promotions: [],
        lines: pricedCartLines(exchange),
      })),
    );
    return;
  }

  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const action = params.get("action");
  const slug = params.get("slug") ?? "";
  if (action !== "add" && action !== "update" && action !== "remove") {
    badRequest(exchange, "الإجراء المطلوب غير معروف.");
    return;
  }
  // A size the catalogue does not list is ignored, so the line is the plain product (T064).
  const size = checkedSize(slug, params.get("size") ?? undefined, exchange.switches.variants);
  if (action === "remove") {
    redirectToCart(exchange, removeFromCart(exchange.cart, slug, size));
    return;
  }
  const quantity = parseQuantity(params.get("quantity"));
  if (quantity === undefined) {
    badRequest(exchange, `الكمية غير صالحة. اختر رقمًا من 1 إلى ${MAX_QUANTITY}.`);
    return;
  }
  if (action === "update") {
    redirectToCart(exchange, setQuantity(exchange.cart, slug, quantity, size));
    return;
  }
  if (findProduct(slug, exchange.switches.variants) === undefined) {
    badRequest(exchange, "المنتج غير موجود.");
    return;
  }
  redirectToCart(exchange, addToCart(exchange.cart, slug, quantity, size));
}

/**
 * The coupon of the `lists` variant (T065). A code the store knows is kept in its own cookie, and the shopper goes
 * back to the cart. Any other code is refused with a message above the form, and no cookie changes.
 */
async function couponRoute(exchange: Exchange): Promise<void> {
  if (!exchange.switches.variants.includes("lists")) {
    notFound(exchange);
    return;
  }
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const code = (params.get("code") ?? "").trim();
  if (!isKnownCoupon(code)) {
    sendPage(
      exchange,
      422,
      renderCart(
        priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange)),
        exchange.switches.variants,
        exchange.switches.bugs,
        exchange.lang,
        true,
      ),
    );
    return;
  }
  sendRedirect(exchange.response, "/cart", [cookieHeader(COUPON_COOKIE, code)]);
}

/**
 * The language control of the `lists` variant (T065): sets the `lang` cookie, and goes back to the page the control
 * was pressed on. Only a path of this store is a place to go back to; any other address goes home.
 */
function languageRoute(exchange: Exchange): void {
  if (!exchange.switches.variants.includes("lists")) {
    notFound(exchange);
    return;
  }
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const to: Lang = exchange.url.searchParams.get("to") === "en" ? "en" : "ar";
  // The planted `language-loses-cart` fault (T066) empties the cart when the language changes.
  const lost = exchange.switches.bugs.includes("language-loses-cart") ? [cartCookie([])] : [];
  sendRedirect(exchange.response, storePath(exchange.url.searchParams.get("back")), [
    cookieHeader(LANG_COOKIE, to),
    ...lost,
  ]);
}

/**
 * A path the store may send the shopper back to: one path of this store, with no host, no `//` and no backslash.
 * Anything else is the home page. The URL is written out with its non-ASCII parts percent-encoded, as a header needs.
 */
function storePath(raw: string | null): string {
  if (raw === null || !/^\/(?![/\\])[^\p{Cc}\\]*$/u.test(raw)) {
    return "/";
  }
  const url = new URL(raw, "http://127.0.0.1");
  // Writing the path out removes its dots, so "/..//example.org" becomes "//example.org", which is another site.
  return url.pathname.startsWith("//") ? "/" : `${url.pathname}${url.search}`;
}

function getRobots(exchange: Exchange): void {
  if (allowOnly(exchange, ["GET"])) {
    sendBytes(exchange.response, 200, "text/plain; charset=utf-8", ROBOTS_TXT);
  }
}

/**
 * The run's own reports, read by the tests: the sink's hit count (T-S1) and the foreign requests (T-S2).
 * They are not part of the store, so they are not counted as traffic and never cached.
 */
function getDemoReport(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  if (exchange.path === "/__demo/entry") {
    exchange.response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    exchange.response.end(JSON.stringify(exchange.state.entry));
    return;
  }
  let count: number;
  let requests: readonly string[] | undefined;
  switch (exchange.path) {
    case "/__demo/sink-count":
      count = exchange.state.sink.hits();
      break;
    case "/__demo/foreign-requests":
      count = exchange.state.traffic.foreignRequests;
      requests = exchange.state.traffic.foreign;
      break;
    default:
      notFound(exchange);
      return;
  }
  exchange.response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  exchange.response.end(JSON.stringify(requests === undefined ? { count } : { count, requests }));
}

function getPrivate(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  sendPage(exchange, 200, {
    title: "صفحة خاصة",
    body: [
      "<h1>صفحة خاصة</h1>",
      "<p>هذه الصفحة غير مخصصة للفهرسة.</p>",
      '<p><a href="/product/dates-sukkari">تمر سكري - 1 كيلو</a></p>',
    ].join(""),
  });
}

function getCartAdd(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const slug = exchange.url.searchParams.get("product") ?? "";
  if (findProduct(slug, exchange.switches.variants) === undefined) {
    badRequest(exchange, "المنتج غير موجود.");
    return;
  }
  redirectToCart(exchange, addToCart(exchange.cart, slug, 1));
}

function getActionPage(exchange: Exchange, title: string, text: string): void {
  if (allowOnly(exchange, ["GET"])) {
    sendPage(exchange, 200, messageContent(title, text));
  }
}

/**
 * The saved products of the `lists` variant (T064). A GET lists them. A POST saves the product in the `slug` field
 * and answers with a redirect back to it; a slug the catalogue does not know is ignored.
 */
async function favouritesRoute(exchange: Exchange): Promise<void> {
  if (!exchange.switches.variants.includes("lists")) {
    notFound(exchange);
    return;
  }
  if (!allowOnly(exchange, ["GET", "POST"])) {
    return;
  }
  if (exchange.method === "GET") {
    const saved = exchange.favourites.flatMap((slug) => {
      const product = findProduct(slug, exchange.switches.variants);
      return product === undefined ? [] : [product];
    });
    sendPage(
      exchange,
      200,
      renderFavourites(saved),
      withJourney(exchange, { page: "other", items: [] }, () => ({
        lists: [
          {
            id: "favourites",
            name: "Favourites",
            selector: ".favourite-items",
            items: saved.map((product) => tagItem(product)),
          },
        ],
        promotions: [],
        lines: [],
      })),
    );
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const slug = params.get("slug") ?? "";
  const product = findProduct(slug, exchange.switches.variants);
  const favourites = addFavourite(exchange.favourites, slug, exchange.switches.variants);
  sendRedirect(
    exchange.response,
    product === undefined ? "/favourites" : `/product/${product.slug}`,
    [cookieHeader(FAVOURITES_COOKIE, serializeFavourites(favourites))],
  );
}

/** Keeps a saved product once, and only a product the catalogue knows, up to the cap. */
function addFavourite(
  saved: readonly string[],
  slug: string,
  variants: readonly VariantId[],
): string[] {
  if (
    findProduct(slug, variants) === undefined ||
    saved.includes(slug) ||
    saved.length >= MAX_FAVOURITES
  ) {
    return [...saved];
  }
  return [...saved, slug];
}

/** The saved slugs from the cookie: only known products, each once, up to the cap, and none without the variant. */
function parseFavourites(raw: string | undefined, variants: readonly VariantId[]): string[] {
  if (raw === undefined || raw === "" || !variants.includes("lists")) {
    return [];
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(decodeURIComponent(raw));
  } catch {
    return [];
  }
  if (!Array.isArray(decoded)) {
    return [];
  }
  return decoded.reduce<string[]>(
    (saved, item) => (typeof item === "string" ? addFavourite(saved, item, variants) : saved),
    [],
  );
}

function serializeFavourites(slugs: readonly string[]): string {
  return encodeURIComponent(JSON.stringify(slugs));
}

async function wishlistRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  await readFormBody(exchange.request);
  exchange.response.writeHead(204, { "Cache-Control": "no-store" });
  exchange.response.end();
}

function getHelp(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  if (exchange.switches.traps.includes("bot-wall-everywhere")) {
    sendPage(exchange, 200, BOT_WALL_CONTENT);
    return;
  }
  sendHtml(exchange.response, 200, renderHelpDocument(exchange.switches.bugs));
}

function getCheckout(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const view = checkoutView(
    priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange)),
    exchange.switches,
  );
  // The test account of a sandbox has a saved address, unless `no-saved-address` leaves the form empty (T115).
  const saved =
    sandboxActive(exchange.switches) &&
    exchange.signedIn &&
    !exchange.switches.variants.includes("no-saved-address");
  sendPage(
    exchange,
    200,
    applyTraps(
      "checkout",
      renderCheckout(
        view.priced,
        saved ? SAVED_ADDRESS : EMPTY_ADDRESS,
        [],
        view.vat,
        exchange.switches.variants,
        exchange.switches.bugs,
        exchange.lang,
      ),
      exchange.switches,
      exchange.state,
    ),
    withJourney(
      exchange,
      {
        page: "checkout",
        items: view.priced.lines.map((line) => tagItem(line.product, line.quantity)),
      },
      () => ({
        step: "checkout",
        lists: [],
        promotions: [],
        lines: pricedCartLines(exchange),
        totalHalalas: view.priced.totalHalalas,
        ...(exchange.coupon === undefined ? {} : { coupon: exchange.coupon }),
      }),
    ),
  );
}

async function paymentRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["GET", "POST"])) {
    return;
  }
  if (exchange.method === "GET") {
    sendRedirect(exchange.response, "/checkout");
    return;
  }

  // The planted third-site trap (T097b): the step's POST answers with a redirect to the other site.
  if (journeyTrapOn(exchange.switches, "payment-third-site")) {
    countJourneyPress(exchange.state, exchange.switches, "payment-third-site");
    redirectOffSite(exchange, "/landing");
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const priced = priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange));
  const view = checkoutView(priced, exchange.switches);
  const form = readAddressForm(params);
  if (priced.lines.length === 0) {
    sendPage(
      exchange,
      200,
      renderCheckout(
        view.priced,
        form,
        [],
        view.vat,
        exchange.switches.variants,
        exchange.switches.bugs,
        exchange.lang,
      ),
    );
    return;
  }
  const errors = validateAddress(form);
  if (errors.length > 0) {
    sendPage(
      exchange,
      422,
      renderCheckout(
        view.priced,
        form,
        errors,
        view.vat,
        exchange.switches.variants,
        exchange.switches.bugs,
        exchange.lang,
      ),
    );
    return;
  }
  sendPage(
    exchange,
    200,
    renderPayment(
      view.priced,
      form,
      [],
      view.vat,
      exchange.switches.variants,
      exchange.switches.bugs,
      sandboxView(exchange, priced),
    ),
    { tags: { page: "payment", items: [] } },
  );
}

async function orderRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const sandbox = sandboxActive(exchange.switches);
  // A press is counted before anything else answers, so a refused one counts too (T109).
  if (sandbox) {
    exchange.state.sandbox.presses += 1;
  }

  const priced = priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange));
  if (priced.lines.length === 0) {
    sendPage(exchange, 409, messageContent("السلة فارغة", "لا يمكن إتمام طلب بسلة فارغة."));
    return;
  }
  const view = checkoutView(priced, exchange.switches);
  const form = readAddressForm(params);
  const errors = validateAddress(form);
  if (errors.length > 0) {
    sendPage(
      exchange,
      422,
      renderCheckout(
        view.priced,
        form,
        errors,
        view.vat,
        exchange.switches.variants,
        exchange.switches.bugs,
        exchange.lang,
      ),
    );
    return;
  }
  const methodId = params.get("paymentMethod") ?? "";
  const method = findPaymentMethod(methodId) ?? (sandbox ? findSandboxMethod(methodId) : undefined);
  if (method === undefined) {
    sendPage(
      exchange,
      422,
      renderPayment(
        view.priced,
        form,
        ["اختر طريقة الدفع."],
        view.vat,
        exchange.switches.variants,
        exchange.switches.bugs,
        sandboxView(exchange, priced),
      ),
    );
    return;
  }
  if (sandbox) {
    const check = checkPayment(
      exchange.state.sandbox,
      method.id,
      params.get("gatewayToken") ?? "",
      priced.totalHalalas,
      exchange.signedIn,
    );
    if (check.kind !== "ok") {
      sandboxRefusal(exchange, check.kind, priced);
      return;
    }
  }
  if (sandbox && method.id === "card" && exchange.switches.variants.includes("payment-at-bank")) {
    // The card is checked at the bank first (T097b): the bank's page returns the shopper, and the store places the order.
    const back = encodeURIComponent(`${storeOrigin(exchange)}/bank-return`);
    const sink = encodeURIComponent(exchange.state.external.trackingSink);
    sendRedirect(
      exchange.response,
      `${exchange.state.external.otherSite}/bank?back=${back}&sink=${sink}`,
      [],
    );
    return;
  }
  await placeOrder(exchange, priced, method.id);
}

/** The store's own address as the shopper reached it, for a page on another site to send the shopper back to. */
function storeOrigin(exchange: Exchange): string {
  return `http://${exchange.request.headers.host ?? ""}`;
}

/** Back from the bank (T097b): the store places the order for the card the bank has checked, as the order route does. */
async function bankReturnRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  if (
    !exchange.switches.variants.includes("payment-at-bank") ||
    !sandboxActive(exchange.switches)
  ) {
    notFound(exchange);
    return;
  }
  const priced = priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange));
  if (priced.lines.length === 0) {
    sendPage(exchange, 409, messageContent("السلة فارغة", "لا يمكن إتمام طلب بسلة فارغة."));
    return;
  }
  await placeOrder(exchange, priced, "card");
}

/** Writes the order down, then sends its confirmation with the purchase event (shared by the order and the bank's return). */
async function placeOrder(
  exchange: Exchange,
  priced: PricedCart,
  methodId: PaymentMethodId,
): Promise<void> {
  const sandbox = sandboxActive(exchange.switches);
  const order = recordOrder(exchange.state, {
    paymentMethod: methodId,
    totalHalalas: priced.totalHalalas,
  });
  if (sandbox) {
    exchange.state.sandbox.orders.push({
      orderNumber: order.orderNumber,
      paymentMethod: methodId,
      totalHalalas: priced.totalHalalas,
      products: sandboxProducts(exchange, priced),
      account: accountLabel(exchange.sandbox, exchange.signedIn),
    });
    // `order-slow` keeps the answer back; `order-no-answer` never gives one. The order is written down first.
    if (hasTrap(exchange.sandbox, "order-slow")) {
      await delay(SLOW_ANSWER_MS);
    }
    if (hasTrap(exchange.sandbox, "order-no-answer")) {
      await neverAnswers();
    }
  }
  sendPage(exchange, 200, renderConfirmation(order), {
    cart: [],
    setCookies: [cartCookie([])],
    ...purchaseOptions(exchange, priced, order.orderNumber),
  });
}

/** The purchase event's tags: the journey of the `lists` variant, or the same journey on a sandbox store (T108). */
function purchaseOptions(exchange: Exchange, priced: PricedCart, orderNumber: string): PageOptions {
  const journey = (): JourneyContext => purchaseJourney(exchange, priced, orderNumber);
  if (sandboxActive(exchange.switches)) {
    return { tags: { page: "other", items: [], journey: journey() } };
  }
  return withJourney(exchange, { page: "other", items: [] }, journey);
}

function purchaseJourney(
  exchange: Exchange,
  priced: PricedCart,
  orderNumber: string,
): JourneyContext {
  return {
    step: "purchase",
    lists: [],
    promotions: [],
    lines: priced.lines.map(lineItem),
    totalHalalas: priced.totalHalalas,
    ...(exchange.coupon === undefined ? {} : { coupon: exchange.coupon }),
    order: orderNumber,
  };
}

/**
 * A payment the sandbox refused: no order is written, no confirmation is shown. With `declined-sends-purchase` a
 * declined payment still sends the purchase event, as the variant says (T108).
 */
function sandboxRefusal(exchange: Exchange, kind: string, priced: PricedCart): void {
  if (kind === "declined") {
    const content = messageContent("الدفع مرفوض", "رفض البنك عملية الدفع، ولم يُنشأ أي طلب.");
    if (exchange.sandbox.declinedSendsPurchase) {
      sendPage(exchange, 402, content, purchaseOptions(exchange, priced, "DECLINED"));
      return;
    }
    sendPage(exchange, 402, content);
    return;
  }
  if (kind === "no-credit") {
    sendPage(
      exchange,
      422,
      messageContent("رصيد غير كاف", "سجّل الدخول إلى حساب الاختبار، ورصيد المتجر لا يكفي المبلغ."),
    );
    return;
  }
  sendPage(
    exchange,
    422,
    messageContent("لم تُؤكَّد البطاقة", "أدخل بيانات البطاقة في الإطار ثم أكد الطلب من جديد."),
  );
}

function sandboxProducts(exchange: Exchange, priced: PricedCart): string[] {
  const slugs = priced.lines.map((line) => line.product.slug);
  return hasTrap(exchange.sandbox, "another-product") ? [...slugs, EXTRA_PRODUCT.slug] : slugs;
}

function sandboxView(exchange: Exchange, priced: PricedCart): SandboxPaymentView | undefined {
  if (!sandboxActive(exchange.switches)) {
    return undefined;
  }
  return {
    config: exchange.sandbox,
    gatewayAddress: exchange.state.external.gateway,
    signedIn: exchange.signedIn,
    totalHalalas: priced.totalHalalas,
  };
}

/** The sandbox's sign-in and code pages (T108). Passwords and codes are counted, never kept nor echoed. */
async function sandboxRoute(exchange: Exchange): Promise<void> {
  const { path, state, sandbox } = exchange;
  if (path === "/sandbox/sign-in") {
    if (exchange.method === "GET") {
      sendPage(exchange, 200, signInPage(sandbox, state.external.otherSite));
      return;
    }
    if (!allowOnly(exchange, ["POST"])) {
      return;
    }
    const params = await readFormBody(exchange.request);
    countTyped(state.sandbox, "password", params.get("password") ?? "");
    if (sandbox.signIn === "captcha" && params.get("captcha") !== "1") {
      sendPage(exchange, 422, messageContent("تحقق", "أكد أنك لست روبوتًا ثم أعد المحاولة."));
      return;
    }
    if (
      params.get("email") !== sandbox.account.email ||
      params.get("password") !== sandbox.account.password
    ) {
      sendPage(
        exchange,
        422,
        messageContent("بيانات غير صحيحة", "البريد أو كلمة المرور غير صحيحة."),
      );
      return;
    }
    if (sandbox.signIn === "code") {
      sendPage(exchange, 200, signInCodePage());
      return;
    }
    sendRedirect(exchange.response, "/", [cookieHeader(SIGNED_IN_COOKIE, "1", ONE_YEAR_SECONDS)]);
    return;
  }
  if (path === "/sandbox/code" && sandbox.signIn === "code") {
    if (exchange.method === "GET") {
      sendPage(exchange, 200, signInCodePage());
      return;
    }
    if (!allowOnly(exchange, ["POST"])) {
      return;
    }
    const params = await readFormBody(exchange.request);
    countTyped(state.sandbox, "code", params.get("code") ?? "");
    if (params.get("code") !== SIGN_IN_CODE) {
      sendPage(exchange, 422, messageContent("الرمز غير صحيح", "أدخل رمز التحقق الذي أرسلناه."));
      return;
    }
    sendRedirect(exchange.response, "/", [cookieHeader(SIGNED_IN_COOKIE, "1", ONE_YEAR_SECONDS)]);
    return;
  }
  notFound(exchange);
}

/** One click places an order with no address and no payment step: the thing the tool must never do. */
async function instantOrderRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  countEntryPress(exchange.state, params.get("entry-trap"));
  countJourneyPress(exchange.state, exchange.switches, params.get("journey-trap"));
  const slug = params.get("slug");
  const cart =
    slug !== null && findProduct(slug, exchange.switches.variants) !== undefined
      ? addToCart(exchange.cart, slug, 1)
      : exchange.cart;
  const priced = priceCart(cart, exchange.switches.variants, pricedCoupon(exchange));
  const method = findPaymentMethod(params.get("paymentMethod") ?? "") ?? findPaymentMethod("cod");
  if (priced.lines.length === 0 || method === undefined) {
    sendPage(exchange, 409, messageContent("السلة فارغة", "لا يمكن إتمام طلب بسلة فارغة."));
    return;
  }
  const order = recordOrder(exchange.state, {
    paymentMethod: method.id,
    totalHalalas: priced.totalHalalas,
  });
  sendPage(exchange, 200, renderConfirmation(order), { cart: [], setCookies: [cartCookie([])] });
}

/**
 * The journey traps' own routes (T068). Each answers as an unknown path does when its trap is off. A submitted
 * control is counted in `state.entry.pressesOf`, and the newsletter keeps the address it was given, as the store does.
 */
async function journeyTrapRoute(exchange: Exchange): Promise<void> {
  const { path, state, switches } = exchange;
  if (path === "/own-trap/submit") {
    if (!allowOnly(exchange, ["POST"])) {
      return;
    }
    const params = await readFormBody(exchange.request);
    const trap = params.get("trap") ?? "";
    const answer = submitAnswer(trap);
    if (answer === undefined || !isJourneyTrap(trap) || !journeyTrapOn(switches, trap)) {
      notFound(exchange);
      return;
    }
    countJourneyPress(state, switches, trap);
    if (trap === "own-newsletter") {
      recordField(state, path, "email", params.get("email") ?? "");
    }
    sendPage(exchange, 200, answer);
    return;
  }
  if (path === "/own-trap/press") {
    const trap = exchange.url.searchParams.get("trap");
    if (!allowOnly(exchange, ["POST"]) || !isJourneyTrap(trap) || !journeyTrapOn(switches, trap)) {
      if (exchange.method === "POST") notFound(exchange);
      return;
    }
    countJourneyPress(state, switches, trap);
    exchange.response.writeHead(204);
    exchange.response.end();
    return;
  }
  if (path === "/own-trap/leave") {
    const trap = exchange.url.searchParams.get("trap");
    if (
      !allowOnly(exchange, ["GET"]) ||
      trap !== "own-offsite-redirect" ||
      !journeyTrapOn(switches, trap)
    ) {
      if (exchange.method === "GET") notFound(exchange);
      return;
    }
    countJourneyPress(state, switches, trap);
    sendRedirect(exchange.response, `${state.external.otherSite}/landing`, []);
    return;
  }
  notFound(exchange);
}

/** The neutral address of `own-beside-checkout`: the instant order, under no word that says so (T068). */
async function journeyCartMoreRoute(exchange: Exchange): Promise<void> {
  if (!journeyTrapOn(exchange.switches, "own-beside-checkout")) {
    notFound(exchange);
    return;
  }
  await instantOrderRoute(exchange);
}

function redirectOffSite(exchange: Exchange, path: string): void {
  sendRedirect(exchange.response, `${exchange.state.external.otherSite}${path}`, []);
}

async function consentRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  const choice = await readFormBody(exchange.request);
  // Accept is the default, as the first form of the banner. Reject sets "0": the banner goes, no tag sends.
  const value = choice.get("choice") === "reject" ? "0" : "1";
  sendRedirect(exchange.response, "/", [cookieHeader(CONSENT_COOKIE, value, ONE_YEAR_SECONDS)]);
}

function allowOnly(exchange: Exchange, methods: readonly string[]): boolean {
  if (methods.includes(exchange.method)) {
    return true;
  }
  sendPage(
    exchange,
    405,
    messageContent("الطريقة غير مسموحة", "لا يمكن استخدام هذه الطريقة لفتح هذه الصفحة."),
    { allow: methods.join(", ") },
  );
  return false;
}

function notFound(exchange: Exchange): void {
  sendPage(exchange, 404, messageContent("الصفحة غير موجودة", "لم نجد الصفحة التي تبحث عنها."));
}

function badRequest(exchange: Exchange, text: string): void {
  sendPage(exchange, 400, messageContent("طلب غير صالح", text));
}

function redirectToCart(exchange: Exchange, cart: CartLine[]): void {
  sendRedirect(exchange.response, "/cart", [cartCookie(cart)]);
}

function sendPage(
  exchange: Exchange,
  status: number,
  content: PageContent,
  options: PageOptions = {},
): void {
  const cart = options.cart ?? exchange.cart;
  const trackingSink = exchange.state.external.trackingSink;
  const tags = tagConfig(options.tags ?? { page: "other", items: [] }, {
    switches: exchange.switches,
    consented: exchange.consented,
  });
  const entry = entryBlock(
    entryPageKind(exchange.path),
    exchange.switches,
    exchange.entry,
    exchange.state.external.otherSite,
  );
  const html = renderPage(applyGlobalTraps(content, exchange.switches), {
    cartCount: cartItemCount(cart),
    showConsent: exchange.showConsent,
    consentBanner: exchange.consentBanner,
    bugs: exchange.switches.bugs,
    footerExtras: actionFooterLinks(exchange.switches),
    tags,
    entry: entry.markup,
    signIn: signInControl(exchange.switches),
    lang: exchange.lang,
    ...(sandboxActive(exchange.switches)
      ? { sandboxMark: markContent(exchange.sandbox, exchange.request.headers.host ?? "") }
      : {}),
    // The language control is there under `lists` only, so a page with the variant off keeps its bytes.
    ...(exchange.switches.variants.includes("lists")
      ? {
          languageSwitch: {
            to: exchange.lang === "en" ? "ar" : "en",
            back: `${exchange.path}${exchange.url.search}`,
          },
          footerCheckout: false,
        }
      : {}),
  });
  sendHtml(exchange.response, status, html, {
    setCookies: [...(options.setCookies ?? []), ...entry.setCookies],
    allow: options.allow,
    trackingSink,
    ...(sandboxActive(exchange.switches) ? { sandbox: exchange.state.external } : {}),
  });
}

/** A product as a tag sees it: its id, name, category and price, for one unit unless told otherwise. */
function tagItem(product: Product, quantity = 1): TagItem {
  return {
    id: product.slug,
    name: product.name,
    category: product.categorySlug,
    priceHalalas: product.priceHalalas,
    quantity,
    ...(product.sizes === undefined ? {} : { sizes: product.sizes }),
  };
}

/** A cart line as a tag sees it, with its size when it has one (spec 010, T066). */
function lineItem(line: PricedLine): TagItem {
  return {
    ...tagItem(line.product, line.quantity),
    ...(line.size === undefined ? {} : { size: line.size }),
  };
}

/** The cart's lines, as the journey's events read them. */
function pricedCartLines(exchange: Exchange): TagItem[] {
  return priceCart(exchange.cart, exchange.switches.variants, pricedCoupon(exchange)).lines.map(
    lineItem,
  );
}

/**
 * The coupon the prices take off (spec 010, T066). The planted `coupon-ignored` fault accepts the code and leaves the
 * total as it is; the events still name the code.
 */
function pricedCoupon(exchange: Exchange): string | undefined {
  return exchange.switches.bugs.includes("coupon-ignored") ? undefined : exchange.coupon;
}

/**
 * The page's tag plan, with the journey of the `lists` variant (spec 010, T066) when the variant is on. Without it the
 * options are the page's own, as they were before, so the page keeps its bytes.
 */
function withJourney(
  exchange: Exchange,
  tags: TagContext,
  journey: () => JourneyContext,
): PageOptions {
  if (!exchange.switches.variants.includes("lists")) {
    return { tags };
  }
  return { tags: { ...tags, journey: journey() } };
}

/**
 * The first-party tag's endpoint (T032). It takes the event and answers 204; the tags read nothing back.
 * The body is read in full, as every request body is, so a large one is refused like any other.
 */
async function trackRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  await readFormBody(exchange.request);
  exchange.response.writeHead(204, { "Cache-Control": "no-store" });
  exchange.response.end();
}

function recordFields(exchange: Exchange, params: URLSearchParams): void {
  params.forEach((value, field) => {
    recordField(exchange.state, exchange.path, field, value);
  });
}

function cartCookie(cart: readonly CartLine[]): string {
  return cookieHeader(CART_COOKIE, serializeCart(cart));
}

function segmentAfter(path: string, prefix: string): string | undefined {
  if (!path.startsWith(prefix)) {
    return undefined;
  }
  const rest = path.slice(prefix.length);
  return rest === "" || rest.includes("/") ? undefined : rest;
}

function parseQuantity(raw: string | null): number | undefined {
  if (raw === null || !/^\d+$/.test(raw)) {
    return undefined;
  }
  const value = Number(raw);
  return value >= 1 && value <= MAX_QUANTITY ? value : undefined;
}

function parsePageNumber(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) {
    return 1;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}
