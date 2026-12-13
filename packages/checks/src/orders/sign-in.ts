import type { Locator, Page, Request, Response, Route } from "playwright";
import type { AccountNames } from "../config/orders.js";
import type { SiteScope } from "../safety/scope.js";
import { refusedWording } from "../safety/wordlists.js";

/*
 * Signs in with the test account on the store's own sign-in page (spec 010, FR-082, contracts/orders.md "The steps").
 * Every check runs before the first character is typed. The one press follows the last check and is never retried.
 * The browser library's errors are caught here and their text is dropped, since a typed value can sit in it.
 * From before the typing until the answer, a request that carries the password may go to the store's own site only, and
 * never in an address: a form says where it sends, and the page's scripts do not.
 */

export interface AccountValues {
  readonly user: string;
  readonly password: string;
}

/** Reads the two named variables. A missing or empty one is named by its name, never by a value. */
export function readAccount(
  names: AccountNames,
  env: Readonly<Record<string, string | undefined>>,
): { ok: true; account: AccountValues } | { ok: false; missing: readonly string[] } {
  const user = env[names.user];
  const password = env[names.password];
  if (user === undefined || user === "" || password === undefined || password === "") {
    const missing = [names.user, names.password].filter((name) => {
      const value = env[name];
      return value === undefined || value === "";
    });
    return { ok: false, missing };
  }
  return { ok: true, account: { user, password } };
}

export type SignInStop =
  | "no_form"
  | "two_forms"
  | "other_site"
  | "captcha"
  | "one_time_code"
  | "not_accepted"
  | "cannot_read";

export type SignInResult = { readonly ok: true } | { readonly ok: false; readonly why: SignInStop };

const DEFAULT_TIMEOUT_MS = 15_000;
const POLL_MS = 100;
/** How long the password field must have been gone before the sign-in counts: a page may hide it while it waits. */
const SETTLED_MS = 1_000;
/** The identifier fields a sign-in may type the user into: text, email or telephone. */
const IDENTIFIER_KIND =
  'input:not([type]), input[type="text"], input[type="email"], input[type="tel"]';
/** The controls that send the form. A plain button, such as "show the password", is not one. */
const CONTROL_KIND =
  'button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]';

const READ_KINDS = [IDENTIFIER_KIND, CONTROL_KIND] as const;

/** The same selectors, each counted only when visible. The page reading and the locators must agree on this. */
function visibleOnly(selectors: string): string {
  return selectors
    .split(", ")
    .map((selector) => `${selector}:visible`)
    .join(", ");
}

/** What one form says, read inside the page. Reads only. */
interface FormReading {
  readonly passwords: number;
  /** Visible identifier fields before the password. */
  readonly identifierBefore: number;
  /** The index of that field among the visible identifier fields, or -1. */
  readonly identifierIndex: number;
  readonly controls: number;
  readonly controlText: string;
  readonly method: string;
  /** The absolute address the form would send to: the control's own, else the form's, else the page itself. */
  readonly target: string;
}

/** Runs inside the page, so it must stay self-contained. The selectors are passed in. */
function readForm(
  formElement: Element,
  [identifierKind, controlKind]: readonly [string, string],
): FormReading {
  const visible = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return (
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  };
  const fields = [...formElement.querySelectorAll(identifierKind)].filter(visible);
  const passwords = [...formElement.querySelectorAll('input[type="password"]')].filter(visible);
  const controls = [...formElement.querySelectorAll(controlKind)].filter(visible);
  const [password] = passwords;
  const before =
    password === undefined
      ? []
      : fields.filter(
          (field) =>
            (password.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
        );
  const [firstBefore] = before;
  const control = controls.length === 1 ? controls[0] : undefined;
  const target = control?.getAttribute("formaction") ?? formElement.getAttribute("action") ?? "";
  const controlText =
    control instanceof HTMLInputElement ? control.value : (control?.textContent ?? "");
  return {
    passwords: passwords.length,
    identifierBefore: before.length,
    identifierIndex: firstBefore === undefined ? -1 : fields.indexOf(firstBefore),
    controls: controls.length,
    controlText,
    method: (
      control?.getAttribute("formmethod") ??
      formElement.getAttribute("method") ??
      ""
    ).toLowerCase(),
    target: target === "" ? location.href : new URL(target, location.href).href,
  };
}

/** What the page says beyond its form, read inside the page. Reads only. */
interface PageReading {
  readonly captcha: boolean;
  readonly oneTimeCode: boolean;
}

/** Runs inside the page, so it must stay self-contained. Reads only. */
function readPage(): PageReading {
  const visible = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return (
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  };
  // Marks are dropped and the case is lowered, so the words match whatever the page wrote around them.
  const plain = (text: string): string =>
    text
      .normalize("NFKD")
      .replace(/[\p{Mn}\p{Me}]/gu, "")
      .toLowerCase();
  const knownCaptcha =
    document.querySelector(
      ".g-recaptcha, .h-captcha, .cf-turnstile, .captcha, [data-sitekey], [data-captcha]",
    ) !== null;
  const boxTexts = [...document.querySelectorAll("label, input[type=checkbox]")]
    .filter(visible)
    .map((element) => `${element.getAttribute("aria-label") ?? ""} ${element.textContent ?? ""}`);
  const notRobot = boxTexts.some((text) => /لست\s*روبوت|not\s+a\s+robot/u.test(plain(text)));
  const inputs = [...document.querySelectorAll("input")].filter(visible);
  // Marks are dropped above, so the alef of "التأكيد" is bare here.
  const codeWords =
    /(رمز|كود)\s*(التحقق|التاكيد|التفعيل|الدخول)|كلمة\s*مرور\s*لمرة\s*واحدة|one[\s-]?time|(verification|confirmation|security)\s+code|(^|[^a-z])otp([^a-z]|$)/u;
  const namedCode = inputs.some((field) => {
    if (field.getAttribute("autocomplete") === "one-time-code") return true;
    const labels = [...(field.labels ?? [])].map((label) => label.textContent);
    const words = [
      field.getAttribute("placeholder"),
      field.getAttribute("name"),
      field.getAttribute("id"),
      field.getAttribute("aria-label"),
      ...labels,
    ]
      .map((part) => part ?? "")
      .join(" ");
    return codeWords.test(plain(words));
  });
  // One box for each digit, as many code pages have it, often with no words on the boxes.
  const oneTimeCode = namedCode || inputs.filter((field) => field.maxLength === 1).length >= 4;
  return { captcha: knownCaptcha || notRobot, oneTimeCode };
}

/** Hosts that serve a known CAPTCHA, as a frame of the page shows them. */
function isCaptchaAddress(address: string): boolean {
  try {
    const { hostname, pathname } = new URL(address);
    const under = (domain: string): boolean =>
      hostname === domain || hostname.endsWith(`.${domain}`);
    return (
      under("recaptcha.net") ||
      under("hcaptcha.com") ||
      under("challenges.cloudflare.com") ||
      (under("google.com") && pathname.startsWith("/recaptcha"))
    );
  } catch {
    return false;
  }
}

/** The page's CAPTCHA and one-time-code signs, read from the page and from its frames. */
async function pageFacts(page: Page): Promise<PageReading> {
  const reading = await page.evaluate(readPage);
  const framed = page
    .frames()
    .some((frame) => frame !== page.mainFrame() && isCaptchaAddress(frame.url()));
  return { captcha: reading.captcha || framed, oneTimeCode: reading.oneTimeCode };
}

interface Inspection {
  readonly form: Locator;
  readonly reading: FormReading;
  readonly identifier: Locator;
  readonly password: Locator;
  readonly submit: Locator;
}

function stop(why: SignInStop): SignInResult {
  return { ok: false, why };
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Every check that must hold before anything is typed. Returns the stop reason, or the form to type into. */
async function inspect(page: Page, scope: SiteScope): Promise<Inspection | SignInStop> {
  if (!scope.allows(page.url())) return "other_site";
  // A sign-in page often has a search or a newsletter form too: the one that counts holds a password field.
  const forms = page
    .locator(visibleOnly("form"))
    .filter({ has: page.locator(visibleOnly('input[type="password"]')) });
  const count = await forms.count();
  if (count === 0) return "no_form";
  if (count > 1) return "two_forms";
  const form = forms.first();
  const reading = await form.evaluate(readForm, READ_KINDS);
  if (reading.passwords !== 1 || reading.identifierBefore !== 1) return "no_form";
  if (reading.controls !== 1) return "no_form";
  // A control with words for ordering or paying is never pressed by a sign-in.
  if (refusedWording(reading.controlText).length > 0) return "cannot_read";
  // No method at all is how a script-built form looks. Should its script not take it, the guard stops the address.
  if (reading.method !== "post" && reading.method !== "") return "no_form";
  if (!scope.allows(reading.target)) return "other_site";
  const facts = await pageFacts(page);
  if (facts.captcha) return "captcha";
  if (facts.oneTimeCode) return "one_time_code";
  return {
    form,
    reading,
    identifier: form.locator(visibleOnly(IDENTIFIER_KIND)).nth(reading.identifierIndex),
    password: form.locator(visibleOnly('input[type="password"]')).first(),
    submit: form.locator(visibleOnly(CONTROL_KIND)).first(),
  };
}

function sameForm(a: FormReading, b: FormReading): boolean {
  return (
    a.target === b.target &&
    a.method === b.method &&
    a.passwords === b.passwords &&
    a.identifierBefore === b.identifierBefore &&
    a.controls === b.controls &&
    a.controlText === b.controlText
  );
}

/** Watches every request that carries the password, from before the typing until the answer. */
class PasswordGuard {
  readonly #page: Page;
  readonly #scope: SiteScope;
  readonly #forms: readonly string[];
  readonly #waiting = new Set<Request>();
  #stopped: SignInStop | null = null;

  constructor(page: Page, scope: SiteScope, password: string) {
    this.#page = page;
    this.#scope = scope;
    // The password as a body or an address writes it: plain, in JSON, percent-encoded, and as a form sends it.
    const asForm = new URLSearchParams({ p: password }).toString().slice(2);
    this.#forms = [
      ...new Set([
        password,
        JSON.stringify(password).slice(1, -1),
        encodeURIComponent(password),
        asForm,
      ]),
    ];
  }

  /** Why a request was refused, or null. */
  get stopped(): SignInStop | null {
    return this.#stopped;
  }

  /** True while the store has not answered a request that carries the password. */
  get waiting(): boolean {
    return this.#waiting.size > 0;
  }

  async start(): Promise<void> {
    this.#page.on("requestfinished", this.#done);
    this.#page.on("requestfailed", this.#done);
    await this.#page.route("**/*", this.#decide);
  }

  async end(): Promise<void> {
    await this.#page.unroute("**/*", this.#decide).catch(() => undefined);
    this.#page.off("requestfinished", this.#done);
    this.#page.off("requestfailed", this.#done);
  }

  readonly #done = (request: Request): void => {
    this.#waiting.delete(request);
  };

  #holds(text: string): boolean {
    return this.#forms.some((form) => text.includes(form));
  }

  readonly #decide = async (route: Route): Promise<void> => {
    const request = route.request();
    const inAddress = this.#holds(request.url());
    const inBody = this.#holds(request.postDataBuffer()?.toString("utf8") ?? "");
    const why =
      !inAddress && !inBody
        ? null
        : !this.#scope.allows(request.url())
          ? "other_site"
          : inAddress
            ? "cannot_read"
            : null;
    if (why !== null) {
      this.#stopped ??= why;
      await route.abort().catch(() => undefined);
      return;
    }
    if (inBody) this.#waiting.add(request);
    // The session's own request filter decides everything else, as before.
    await route.fallback().catch(() => undefined);
  };
}

/** Reads the answer of the store once the press has gone through. Undefined while the page is still waiting. */
async function answerNow(
  page: Page,
  scope: SiteScope,
  statuses: readonly number[],
): Promise<SignInResult | "field_gone" | undefined> {
  if (!scope.allows(page.url())) return stop("other_site");
  const facts = await pageFacts(page);
  if (facts.oneTimeCode) return stop("one_time_code");
  const status = statuses[statuses.length - 1];
  if (status !== undefined && status >= 400) return stop("not_accepted");
  if ((await page.locator(visibleOnly('input[type="password"]')).count()) > 0) return undefined;
  const loaded = await page.evaluate(() => document.readyState !== "loading");
  return loaded ? "field_gone" : undefined;
}

async function waitForAnswer(
  page: Page,
  scope: SiteScope,
  statuses: readonly number[],
  guard: PasswordGuard,
  timeoutMs: number,
): Promise<SignInResult> {
  const deadline = Date.now() + timeoutMs;
  let goneSince: number | null = null;
  for (;;) {
    if (guard.stopped !== null) return stop(guard.stopped);
    // A page that is being replaced cannot be read: it is read again a moment later.
    const answer = await answerNow(page, scope, statuses).catch(() => undefined);
    if (typeof answer === "object") return answer;
    if (answer === "field_gone" && !guard.waiting) {
      goneSince ??= Date.now();
      if (Date.now() - goneSince >= SETTLED_MS) return { ok: true };
    } else {
      goneSince = null;
    }
    if (Date.now() >= deadline) return stop("not_accepted");
    await sleep(POLL_MS);
  }
}

/** The one press. A failed press is not retried: the store's answer, or its absence, is read like any other. */
async function press(
  page: Page,
  scope: SiteScope,
  submit: Locator,
  guard: PasswordGuard,
  timeoutMs: number,
): Promise<SignInResult> {
  const statuses: number[] = [];
  const onResponse = (response: Response): void => {
    if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
      statuses.push(response.status());
    }
  };
  page.on("response", onResponse);
  try {
    await submit.click({ timeout: timeoutMs }).catch(() => undefined);
    return await waitForAnswer(page, scope, statuses, guard, timeoutMs);
  } finally {
    page.off("response", onResponse);
  }
}

async function runSignIn(
  page: Page,
  scope: SiteScope,
  account: AccountValues,
  timeoutMs: number,
): Promise<SignInResult> {
  const found = await inspect(page, scope);
  if (typeof found === "string") return stop(found);
  const guard = new PasswordGuard(page, scope, account.password);
  await guard.start();
  try {
    await found.identifier.fill(account.user);
    await found.password.fill(account.password);
    // The address and the form's action are read again before the press: a change since the check stops it.
    if (!scope.allows(page.url())) return stop("other_site");
    const again = await found.form.evaluate(readForm, READ_KINDS);
    if (!scope.allows(again.target)) return stop("other_site");
    if (!sameForm(again, found.reading)) return stop("cannot_read");
    if (guard.stopped !== null) return stop(guard.stopped);
    return await press(page, scope, found.submit, guard, timeoutMs);
  } finally {
    await guard.end();
  }
}

/**
 * Signs in on the page, which must already show the store's sign-in page. Opens no address itself. Stops with a
 * reason, before typing, when a check fails; after the press, when the answer is one-time code, another site,
 * or not accepted. Never retries and never reports what it typed.
 */
export async function signIn(
  page: Page,
  options: {
    readonly scope: SiteScope;
    readonly account: AccountValues;
    readonly timeoutMs?: number;
  },
): Promise<SignInResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    return await runSignIn(page, options.scope, options.account, timeoutMs);
  } catch {
    // The browser library's error can hold a typed value: its text is dropped here, never shown or kept.
    return stop("cannot_read");
  }
}

/** The plain English for each sign-in stop, for a developer, with what to do next. No value is in any of them. */
export function signInText(why: SignInStop): string {
  switch (why) {
    case "no_form":
      return (
        "The page has no sign-in form, so Meyar typed nothing. Put the sign_in step after a step that opens the " +
        "store's sign-in page."
      );
    case "two_forms":
      return "The page has two sign-in forms, so Meyar typed nothing. Keep one sign-in form on the store's sign-in page.";
    case "other_site":
      return (
        "The sign-in goes to another site, which Meyar does not sign in on, so nothing was typed there. Give the " +
        "test account a sign-in on the store itself."
      );
    case "captcha":
      return "The sign-in page shows a CAPTCHA, which Meyar does not answer. Turn the CAPTCHA off for the sandbox's test account.";
    case "one_time_code":
      return (
        "The store asks for a one-time code after the password, which Meyar does not type. Turn the code off for " +
        "the sandbox's test account."
      );
    case "not_accepted":
      return (
        "The store did not accept the test account's sign-in. Check that the account exists in the sandbox, and " +
        "that the two environment variables named in orders.sandbox.account hold its values."
      );
    case "cannot_read":
      return (
        "The sign-in page could not be read, so nothing was pressed. Run again; if it keeps failing, open the " +
        "sign-in page in a browser."
      );
    default:
      return assertNeverSignIn(why);
  }
}

function assertNeverSignIn(value: never): never {
  throw new Error(`signInText has no sentence for the reason ${String(value)}`);
}
