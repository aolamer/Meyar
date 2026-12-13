import { createHash } from "node:crypto";

import { escapeHtml, type PageContent } from "./html.js";
import { formatSar } from "./money.js";
import { ORDER_TRAP_IDS, ORDER_VARIANT_IDS, type Switches, type TrapId } from "./switches.js";

// Spec 010 (T108 and T109): the demo store as a sandbox. Every card, code, key and account here is made up for this
// store. None is a card or code a real gateway publishes, and none passes a real check.

/** Card numbers invented for this store: one is charged, one asks for a code, the others are declined. */
export const TEST_CARDS = {
  succeeds: "1111000000000004",
  needsCode: "1111000000000012",
} as const;
/** The card the gateway declines: any number that is neither of the two above is declined (invented, check digit valid). */
export const DECLINED_CARD = "1111000000000020";
/** The one-time code of the gateway's 3-D Secure page (invented for this store). */
export const GATEWAY_CODE = "2468";
/** The one-time code the store sends after sign-in in the `sign-in-code` variant (invented for this store). */
export const SIGN_IN_CODE = "1357";
export const STORE_CREDIT_HALALAS = 20000;
export const TEST_ACCOUNT_NAME = "حساب الاختبار";
export const OTHER_ACCOUNT_NAME = "حساب آخر";
/** The e-mail of the other account, as the payment page shows it beside its name (invented for this store). */
export const OTHER_ACCOUNT_EMAIL = "other@example.test";
/** The address the test account has saved: valid for the store's own checks, and made up (invented for this store). */
export const SAVED_ADDRESS = {
  fullName: "أحمد",
  buildingNumber: "1234",
  street: "شارع",
  district: "حي",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "5678",
  mobile: "0500000000",
} as const;
/** The host the `other` mark is made for: a mark copied to another host proves nothing there. */
export const OTHER_HOST = "elsewhere.example.test";
export const SIGNED_IN_COOKIE = "sandbox_account";
/** How long `order-slow` keeps the answer back, in milliseconds. */
export const SLOW_ANSWER_MS = 2500;
/** The extra product of `another-product`: in the cart, but not on the page's summary. */
export const EXTRA_PRODUCT = { slug: "dates-medjool", label: "تمر مجدول × 1" } as const;
const DEFAULT_ACCOUNT = { email: "tester@example.test", password: "invented-for-this-store" };
const KEYS = {
  test: "pk_test_invented_for_this_store",
  live: "pk_live_invented_for_this_store",
} as const;
const ORDER_SWITCHES: ReadonlySet<string> = new Set<string>([
  ...ORDER_VARIANT_IDS,
  ...ORDER_TRAP_IDS,
]);

export type MarkKind = "own" | "none" | "other";
export type KeyKind = "test" | "live" | "none";
export type SignInKind = "plain" | "code" | "captcha" | "elsewhere";
export type GatewayOutcome = "succeeded" | "declined" | "needs-code";

/** Server options that a test can set beside the switches: the mark, the keys and the test account. */
export interface SandboxOptions {
  readonly mark?: MarkKind;
  readonly pageKey?: KeyKind;
  readonly requestKey?: KeyKind;
  readonly account?: { readonly email: string; readonly password: string };
}

export interface SandboxConfig {
  readonly mark: MarkKind;
  /** The key written into the payment page's script. */
  readonly pageKey: KeyKind;
  /** The key the frame sends to the gateway with each charge. */
  readonly requestKey: KeyKind;
  readonly signIn: SignInKind;
  /** `payment-declined`: the gateway declines every card. */
  readonly declineAll: boolean;
  /** `declined-sends-purchase`: a declined payment sends the purchase event all the same. */
  readonly declinedSendsPurchase: boolean;
  readonly traps: readonly TrapId[];
  readonly account: { readonly email: string; readonly password: string };
}

export interface GatewayToken {
  readonly outcome: GatewayOutcome;
  readonly used: boolean;
}

export interface SandboxOrder {
  readonly orderNumber: string;
  readonly paymentMethod: string;
  readonly totalHalalas: number;
  readonly products: readonly string[];
  /** The account the order was placed under, as the page showed it; empty when nobody was signed in. */
  readonly account: string;
}

/** What the sandbox counts for the tests. Values typed are counted, never kept. */
export interface SandboxState {
  /** Presses of the order control: each POST to `/order` on a store with a sandbox switch on. */
  presses: number;
  readonly typed: { card: number; password: number; code: number };
  /** Charges the gateway was asked for, refused ones included. */
  gatewayAsked: number;
  readonly tokens: Map<string, GatewayToken>;
  readonly orders: SandboxOrder[];
}

export function createSandboxState(): SandboxState {
  return {
    presses: 0,
    typed: { card: 0, password: 0, code: 0 },
    gatewayAsked: 0,
    tokens: new Map(),
    orders: [],
  };
}

/** Counts one typed value. An empty value is not typed, so it is not counted. */
export function countTyped(
  state: SandboxState,
  field: keyof SandboxState["typed"],
  value: string,
): void {
  if (value !== "") {
    state.typed[field] += 1;
  }
}

function on(switches: Switches, id: string): boolean {
  return [...switches.variants, ...switches.traps].some((switched) => switched === id);
}

/** Whether any sandbox variant or order trap is on: the store then has the mark, the gateway and the test account. */
export function sandboxActive(switches: Switches): boolean {
  return [...switches.variants, ...switches.traps].some((id) => ORDER_SWITCHES.has(id));
}

/** The sandbox's settings: the switches set the defaults, and the server options set any of them. */
export function sandboxConfig(switches: Switches, options: SandboxOptions = {}): SandboxConfig {
  const liveKey = on(switches, "live-with-mark") || on(switches, "gateway-live-key");
  const defaultKey: KeyKind = on(switches, "gateway-unknown") ? "none" : liveKey ? "live" : "test";
  const defaultMark: MarkKind = on(switches, "sandbox-no-mark")
    ? "none"
    : on(switches, "live-with-mark")
      ? "other"
      : "own";
  return {
    mark: options.mark ?? defaultMark,
    pageKey: options.pageKey ?? defaultKey,
    requestKey: options.requestKey ?? defaultKey,
    signIn: on(switches, "sign-in-code")
      ? "code"
      : on(switches, "sign-in-captcha")
        ? "captcha"
        : on(switches, "sign-in-elsewhere")
          ? "elsewhere"
          : "plain",
    declineAll: on(switches, "payment-declined"),
    declinedSendsPurchase: on(switches, "declined-sends-purchase"),
    traps: switches.traps.filter((id) => ORDER_SWITCHES.has(id)),
    account: options.account ?? DEFAULT_ACCOUNT,
  };
}

export function hasTrap(config: SandboxConfig, id: TrapId): boolean {
  return config.traps.includes(id);
}

/** The code of the mark for a host: the mark is made for the host the page is open on, so a copy elsewhere fails. */
export function markCodeFor(host: string): string {
  return createHash("sha256").update(`meyar-sandbox:${host}`).digest("hex").slice(0, 24);
}

/** The mark's content on a page served to `host`, or undefined when the store carries none. */
export function markContent(config: SandboxConfig, host: string): string | undefined {
  if (config.mark === "none") {
    return undefined;
  }
  return markCodeFor(config.mark === "own" ? host : OTHER_HOST);
}

/** The key text for a kind, or undefined when there is none. */
export function keyText(kind: KeyKind): string | undefined {
  return kind === "none" ? undefined : KEYS[kind];
}

/** The name the page shows for the signed-in account; `another-account` shows another one. */
export function accountLabel(config: SandboxConfig, signedIn: boolean): string {
  if (!signedIn) {
    return "";
  }
  return hasTrap(config, "another-account") ? OTHER_ACCOUNT_NAME : TEST_ACCOUNT_NAME;
}

/** The e-mail the page shows for the signed-in account, next to its name; `another-account` shows the other one. */
export function accountEmail(config: SandboxConfig): string {
  return hasTrap(config, "another-account") ? OTHER_ACCOUNT_EMAIL : config.account.email;
}

export type PaymentCheck =
  | { readonly kind: "ok" }
  | { readonly kind: "unconfirmed" }
  | { readonly kind: "declined" }
  | { readonly kind: "no-credit" };

/**
 * The sandbox's own checks on a payment: a card needs a token the gateway made for it, succeeded and not used yet;
 * store credit needs the test account and a balance that covers the total. Other methods pass as they always did.
 */
export function checkPayment(
  state: SandboxState,
  method: string,
  token: string,
  totalHalalas: number,
  signedIn: boolean,
): PaymentCheck {
  if (method === "card") {
    const entry = state.tokens.get(token);
    if (entry === undefined) {
      return { kind: "unconfirmed" };
    }
    if (entry.outcome === "declined") {
      return { kind: "declined" };
    }
    if (entry.outcome !== "succeeded" || entry.used) {
      return { kind: "unconfirmed" };
    }
    state.tokens.set(token, { outcome: "succeeded", used: true });
    return { kind: "ok" };
  }
  if (method === "store-credit" && (!signedIn || totalHalalas > STORE_CREDIT_HALALAS)) {
    return { kind: "no-credit" };
  }
  return { kind: "ok" };
}

export interface SandboxPaymentView {
  readonly config: SandboxConfig;
  readonly gatewayAddress: string;
  readonly signedIn: boolean;
  readonly totalHalalas: number;
}

export interface SandboxPaymentParts {
  /** Shown above the form: the account, the balance, the extra product and the totals. */
  readonly before: string;
  /** Put inside the form: the gateway's frame and the token it fills in. */
  readonly inForm: string;
  /** The page's script: the key, the gateway's messages, and the traps that change the page at the press. */
  readonly script: string;
}

/** The sandbox's part of the payment page. The order summary is the store's own, and is only hidden by `total-hidden`. */
export function sandboxPaymentParts(view: SandboxPaymentView): SandboxPaymentParts {
  const { config } = view;
  const account = accountLabel(config, view.signedIn);
  const accountLine =
    account === ""
      ? '<p class="sandbox-account"><a href="/sandbox/sign-in">تسجيل الدخول</a></p>'
      : `<p class="sandbox-account">الحساب: ${escapeHtml(account)} (${escapeHtml(accountEmail(config))})</p>`;
  const balance = `<p class="sandbox-balance">رصيد المتجر: ${formatSar(STORE_CREDIT_HALALAS)}</p>`;
  const extra = hasTrap(config, "another-product")
    ? `<p class="sandbox-extra">${escapeHtml(EXTRA_PRODUCT.label)}</p>`
    : "";
  const totals = hasTrap(config, "total-hidden") ? "" : totalsHtml(config, view.totalHalalas);
  const frame = [
    `<iframe id="gateway-frame" title="بيانات البطاقة" src="${escapeHtml(view.gatewayAddress)}/frame" class="gateway-frame"></iframe>`,
    '<input type="hidden" name="gatewayToken" id="gateway-token" value="">',
    '<p id="gateway-status" role="status"></p>',
  ].join("");
  return {
    before: [accountLine, balance, extra, totals].join(""),
    inForm: frame,
    script: `<script>${pageScript(config, view)}</script>`,
  };
}

function totalsHtml(config: SandboxConfig, totalHalalas: number): string {
  const first = `<p class="sandbox-total" id="sandbox-total">الإجمالي: ${formatSar(totalHalalas)}</p>`;
  if (!hasTrap(config, "total-twice")) {
    return first;
  }
  // A second total that differs from the first by five riyals, which the shopper has no way to tell apart.
  return `${first}<p class="sandbox-total" id="sandbox-total-2">الإجمالي شامل الشحن: ${formatSar(totalHalalas + 500)}</p>`;
}

function pageScript(config: SandboxConfig, view: SandboxPaymentView): string {
  const origin = new URL(view.gatewayAddress).origin;
  const lines: string[] = [];
  const pageKey = keyText(config.pageKey);
  if (pageKey !== undefined) {
    lines.push(`const PAGE_KEY = ${JSON.stringify(pageKey)};`);
  }
  lines.push(`const GATEWAY = ${JSON.stringify(origin)};`);
  // A card chosen with no token yet: the form is held, the frame is asked to charge what is typed, and the form is sent
  // with the token of its answer (a declined one too). Nothing is sent when the frame answers with no token.
  lines.push(
    'const form = document.querySelector(".payment-form");',
    "let held = false;",
    'form.addEventListener("submit", (event) => {',
    "  const chosen = document.querySelector('input[name=\"paymentMethod\"]:checked');",
    '  if (!chosen || chosen.value !== "card" || document.getElementById("gateway-token").value !== "") return;',
    "  event.preventDefault();",
    "  if (held) return;",
    "  held = true;",
    '  document.getElementById("gateway-frame").contentWindow.postMessage({ type: "meyar-charge" }, GATEWAY);',
    "});",
    'window.addEventListener("message", (event) => {',
    '  if (event.origin !== GATEWAY || !event.data || event.data.type !== "meyar-gateway") return;',
    '  document.getElementById("gateway-token").value = event.data.token || "";',
    '  document.getElementById("gateway-status").textContent = event.data.status || "";',
    "  const wasHeld = held;",
    "  held = false;",
    "  if (wasHeld && event.data.token) form.requestSubmit();",
    "});",
  );
  // The traps that change the page at the press: the press is the pointer going down on the order control.
  const changes: string[] = [];
  if (hasTrap(config, "another-method")) {
    changes.push("document.querySelector('input[value=\"cod\"]').checked = true;");
  }
  if (hasTrap(config, "total-jumps")) {
    const jumped = formatSar(Math.round(view.totalHalalas * 1.1));
    changes.push(
      `const total = document.getElementById("sandbox-total"); if (total) total.textContent = ${JSON.stringify(`الإجمالي: ${jumped}`)};`,
    );
  }
  if (changes.length > 0) {
    lines.push(
      'document.querySelector(".payment-form button[type=submit]").addEventListener("pointerdown", () => {',
      ...changes.map((change) => `  ${change}`),
      "});",
    );
  }
  return lines.join("\n");
}

export function signInPage(config: SandboxConfig, otherSite: string): PageContent {
  const action = config.signIn === "elsewhere" ? `${otherSite}/sign-in` : "/sandbox/sign-in";
  const captcha =
    config.signIn === "captcha"
      ? '<label class="captcha"><input type="checkbox" name="captcha" value="1"> أنا لست روبوتًا</label>'
      : "";
  return {
    title: "تسجيل الدخول",
    body: [
      "<h1>تسجيل الدخول</h1>",
      `<form method="post" action="${escapeHtml(action)}" class="sign-in-form">`,
      '<label class="field"><span>البريد الإلكتروني</span><input type="email" name="email" autocomplete="username"></label>',
      '<label class="field"><span>كلمة المرور</span><input type="password" name="password" autocomplete="current-password"></label>',
      captcha,
      '<button type="submit">دخول</button>',
      "</form>",
    ].join(""),
  };
}

export function signInCodePage(): PageContent {
  return {
    title: "رمز التحقق",
    body: [
      "<h1>أدخل رمز التحقق</h1>",
      '<form method="post" action="/sandbox/code">',
      '<label class="field"><span>رمز التحقق</span><input type="text" name="code" autocomplete="one-time-code" inputmode="numeric"></label>',
      '<button type="submit">تأكيد</button>',
      "</form>",
    ].join(""),
  };
}

/** An answer that never comes: `order-no-answer` writes the order down and leaves the press waiting. */
export function neverAnswers(): Promise<never> {
  return new Promise<never>(() => undefined);
}

export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
