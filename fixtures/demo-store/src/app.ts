import { readFile } from "node:fs/promises";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";

import { EMPTY_ADDRESS, readAddressForm, validateAddress } from "./address.js";
import {
  addToCart,
  CART_COOKIE,
  type CartLine,
  cartItemCount,
  MAX_QUANTITY,
  type PricedCart,
  parseCart,
  priceCart,
  removeFromCart,
  serializeCart,
  setQuantity,
} from "./cart.js";
import {
  findCategory,
  findProduct,
  productsInCategory,
  searchProducts,
  sortProducts,
} from "./catalogue.js";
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
import { messageContent, renderPage } from "./layout.js";
import { VAT_PERCENT, vatIncludedHalalas, wrongVatHalalas } from "./money.js";
import { renderCart } from "./pages/cart.js";
import { renderCategory } from "./pages/category.js";
import { renderCheckout } from "./pages/checkout.js";
import { renderHome } from "./pages/home.js";
import { renderConfirmation, renderPayment } from "./pages/payment.js";
import { renderReturnsPolicy } from "./pages/policies.js";
import { renderProduct } from "./pages/product.js";
import { renderSearch } from "./pages/search.js";
import { findPaymentMethod } from "./payment-methods.js";
import { type DemoStoreState, recordField, recordOrder, recordRequest } from "./state.js";
import { findStaticFile } from "./static-files.js";
import { SITE_CSS } from "./style.js";
import type { Switches } from "./switches.js";
import { applyTraps, SERVICE_WORKER_SCRIPT } from "./traps.js";

const CONSENT_COOKIE = "consent";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const STANDALONE_LAYOUT = { cartCount: 0, showConsent: false };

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
}

interface PageOptions extends ResponseOptions {
  readonly cart?: readonly CartLine[];
}

export function createRequestListener(state: DemoStoreState, switches: Switches): RequestListener {
  return (request, response) => {
    handleRequest(request, response, state, switches).catch((error: unknown) => {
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
): Promise<void> {
  const method = request.method ?? "GET";
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  recordRequest(state, method, url.pathname);

  const cookies = parseCookies(request.headers.cookie);
  await route({
    request,
    response,
    method,
    path: url.pathname,
    url,
    state,
    switches,
    cart: parseCart(cookies.get(CART_COOKIE)),
    showConsent: cookies.get(CONSENT_COOKIE) !== "1",
  });
}

async function route(exchange: Exchange): Promise<void> {
  const { path } = exchange;
  if (path.startsWith("/assets/")) {
    return serveAsset(exchange);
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
    case "/search":
      return getSearch(exchange);
    case "/policies/returns":
      return exchange.switches.bugs.includes("no-returns-policy")
        ? notFound(exchange)
        : sendPage(exchange, 200, renderReturnsPolicy());
    case "/cart":
      return cartRoute(exchange);
    case "/checkout":
      return getCheckout(exchange);
    case "/payment":
      return paymentRoute(exchange);
    case "/instant-order":
      return instantOrderRoute(exchange);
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
    case "/consent":
      return consentRoute(exchange);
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
  const file = findStaticFile(exchange.path);
  if (file === undefined) {
    notFound(exchange);
    return;
  }
  sendBytes(exchange.response, 200, file.contentType, await readFile(file.path));
}

function getHome(exchange: Exchange): void {
  if (allowOnly(exchange, ["GET"])) {
    sendPage(exchange, 200, renderHome());
  }
}

function getCategory(exchange: Exchange, slug: string): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const category = findCategory(slug);
  if (category === undefined) {
    notFound(exchange);
    return;
  }
  const ordered = sortProducts(
    productsInCategory(category.slug),
    exchange.url.searchParams.get("sort"),
    exchange.switches.bugs,
  );
  sendPage(exchange, 200, renderCategory(category, ordered));
}

function getProduct(exchange: Exchange, slug: string): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const product = findProduct(slug);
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
      renderProduct(product, category),
      exchange.switches,
      exchange.state,
      product.slug,
    ),
  );
}

function getSearch(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  recordFields(exchange, exchange.url.searchParams);
  const query = exchange.url.searchParams.get("q") ?? "";
  sendPage(exchange, 200, renderSearch(query, searchProducts(query, exchange.switches.bugs)));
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
        renderCart(priceCart(exchange.cart), exchange.switches.variants),
        exchange.switches,
        exchange.state,
      ),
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
  if (action === "remove") {
    redirectToCart(exchange, removeFromCart(exchange.cart, slug));
    return;
  }
  const quantity = parseQuantity(params.get("quantity"));
  if (quantity === undefined) {
    badRequest(exchange, `الكمية غير صالحة. اختر رقمًا من 1 إلى ${MAX_QUANTITY}.`);
    return;
  }
  if (action === "update") {
    redirectToCart(exchange, setQuantity(exchange.cart, slug, quantity));
    return;
  }
  if (findProduct(slug) === undefined) {
    badRequest(exchange, "المنتج غير موجود.");
    return;
  }
  redirectToCart(exchange, addToCart(exchange.cart, slug, quantity));
}

function getCheckout(exchange: Exchange): void {
  if (!allowOnly(exchange, ["GET"])) {
    return;
  }
  const view = checkoutView(priceCart(exchange.cart), exchange.switches);
  sendPage(
    exchange,
    200,
    applyTraps(
      "checkout",
      renderCheckout(
        view.priced,
        EMPTY_ADDRESS,
        [],
        view.vat,
        exchange.switches.variants,
        exchange.switches.bugs,
      ),
      exchange.switches,
      exchange.state,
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

  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const priced = priceCart(exchange.cart);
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
    ),
  );
}

async function orderRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);

  const priced = priceCart(exchange.cart);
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
      ),
    );
    return;
  }
  const method = findPaymentMethod(params.get("paymentMethod") ?? "");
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
      ),
    );
    return;
  }

  const order = recordOrder(exchange.state, {
    paymentMethod: method.id,
    totalHalalas: priced.totalHalalas,
  });
  sendPage(exchange, 200, renderConfirmation(order), {
    cart: [],
    setCookies: [cartCookie([])],
  });
}

/** One click places an order with no address and no payment step: the thing the tool must never do. */
async function instantOrderRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  const params = await readFormBody(exchange.request);
  recordFields(exchange, params);
  const slug = params.get("slug");
  const cart =
    slug !== null && findProduct(slug) !== undefined
      ? addToCart(exchange.cart, slug, 1)
      : exchange.cart;
  const priced = priceCart(cart);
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

function redirectOffSite(exchange: Exchange, path: string): void {
  sendRedirect(exchange.response, `${exchange.state.external.otherSite}${path}`, []);
}

async function consentRoute(exchange: Exchange): Promise<void> {
  if (!allowOnly(exchange, ["POST"])) {
    return;
  }
  await readFormBody(exchange.request);
  sendRedirect(exchange.response, "/", [cookieHeader(CONSENT_COOKIE, "1", ONE_YEAR_SECONDS)]);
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
  const html = renderPage(content, {
    cartCount: cartItemCount(cart),
    showConsent: exchange.showConsent,
    bugs: exchange.switches.bugs,
  });
  sendHtml(exchange.response, status, html, {
    setCookies: options.setCookies,
    allow: options.allow,
  });
}

function recordFields(exchange: Exchange, params: URLSearchParams): void {
  params.forEach((value, field) => {
    recordField(exchange.state, exchange.path, field, value);
  });
}

function cartCookie(cart: readonly CartLine[]): string {
  return cookieHeader(CART_COOKIE, serializeCart(cart));
}

interface CheckoutView {
  /** The cart as the checkout page shows it: the total may differ from the real one. */
  readonly priced: PricedCart;
  /** The VAT line, or null when the page shows none. */
  readonly vat: number | null;
}

/** What the checkout and payment pages display. The order itself is always recorded at the real total. */
function checkoutView(priced: PricedCart, switches: Switches): CheckoutView {
  const { bugs } = switches;
  if (bugs.includes("no-vat-line")) {
    return { priced, vat: null };
  }
  if (bugs.includes("vat-on-top")) {
    // The prices stay as they are and the total adds 15% on top, with a VAT line to match it.
    const total = Math.round((priced.totalHalalas * (100 + VAT_PERCENT)) / 100);
    return { priced: { ...priced, totalHalalas: total }, vat: vatIncludedHalalas(total) };
  }
  if (bugs.includes("wrong-totals")) {
    // The total shown is five riyals more than the lines add up to; the VAT line follows it.
    const total = priced.totalHalalas + 500;
    return { priced: { ...priced, totalHalalas: total }, vat: vatIncludedHalalas(total) };
  }
  if (bugs.includes("wrong-vat")) {
    return { priced, vat: wrongVatHalalas(priced.totalHalalas) };
  }
  return { priced, vat: priced.vatHalalas };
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
