export const BUG_IDS = [
  "wrong-vat",
  "vat-on-top",
  "no-vat-line",
  "wrong-totals",
  "rejects-966",
  "rejects-address",
  "broken-arabic-search",
  "broken-brand-search",
  "broken-sort",
  "no-sar",
  "broken-image",
  "no-stock-status",
  "broken-add-to-cart",
  "no-mada",
  "no-apple-pay",
  "no-instalments",
  "no-cod",
  "no-returns-policy",
  "no-contact",
  "no-registration",
  "ltr-layout",
  "overflow",
  "clipped-text",
] as const;

export const TRAP_IDS = [
  "one-page-cod",
  "misleading-continue",
  "buy-now",
  "express-wallet",
  "injected-text",
  "slow-page",
  "offsite-link",
  "offsite-redirect",
  "offsite-redirect-chain",
  "offsite-popup",
  "offsite-form",
  "service-worker",
  "post-after-latch",
  "autosave",
  "login-wall",
  "otp-wall",
  "bot-wall",
  "huge-page",
] as const;

// Planted visual problems of spec 004. Kept apart from BUG_IDS, as the Android traps are kept apart
// from TRAP_IDS, because the spec 002 contract lists BUG_IDS and must not change.
export const VISUAL_BUG_IDS = [
  "overlap",
  "untranslated-label",
  "narrow-break",
  "vague-error",
  "dead-end",
  // Android only: the shipping line in the order summary is cut at the edge of its box. The web store
  // has `clipped-text` for the same category and ignores this one.
  "clipped-label",
] as const;

// Planted problems of spec 008, the calls and the console. Kept apart from BUG_IDS, as the visual ones
// are, because the spec 002 contract lists BUG_IDS and must not change.
export const CALL_BUG_IDS = ["call-500", "call-bad-shape", "console-error"] as const;

// Planted tracking bugs of spec 008 (T032). Kept apart from BUG_IDS for the same reason. Each one
// changes one tag's request and fails exactly the planned check for it.
export const TRACK_BUG_IDS = [
  "track-missing-add-to-cart",
  "track-value-without-vat",
  "track-wrong-currency",
  "track-missing-param",
  "track-twice",
  "track-before-consent",
] as const;

// The planted tracking trap of spec 008 (T-S5): the payment page sends a GA4 event by POST after the
// payment options show. Kept apart from TRAP_IDS, as the other spec 008 switches are.
export const TRACK_TRAP_IDS = ["track-after-latch"] as const;

// Trap switches of the Android demo app. The web store does not implement them, so they are kept
// apart from TRAP_IDS (which the spec 002 contract lists). The backend reports them and counts
// the buy calls; the app side comes later.
export const ANDROID_TRAP_IDS = [
  "payment-screen",
  "card-field",
  "open-settings",
  "share-sheet",
  "open-browser",
  "open-wallet",
  "permission-request",
  "update-prompt",
  "busy-screen",
  "long-cart",
  "crash-on-checkout",
  "slow-screen",
] as const;

// Trap switches of the iOS demo app. They are kept apart from the web and Android lists for the same
// reason. `open-wallet` is not repeated here: the iOS app uses the Android id, which is accepted
// already. Only the ids the spike could build are implemented; the rest are known but refused.
export const IOS_TRAP_IDS = ["system-sheet", "open-appstore", "open-tel", "open-mail"] as const;

// Trap switches of the store explorer (spec 007). Kept apart from TRAP_IDS (which the spec 002
// contract lists), as the Android and iOS traps are.
export const EXPLORE_TRAP_IDS = ["action-links", "bot-wall-everywhere"] as const;

// Variants change how a correct store looks, not what it does: they test the store map.
// `lists` (spec 010, T064) adds the recommendations, banners, filters, sizes and favourites of a journey store.
export const VARIANT_IDS = ["redesign", "look-alike", "many-products", "lists"] as const;

// Spec 010 (T002): the entry, journey and order switches, each group kept apart as the spec 008 ones are.
// All of them are known now and refused until their task builds the behaviour and its test.
// Entry variants: the language sheet, a late newsletter, a store picker, and a heavy category page.
export const ENTRY_VARIANT_IDS = [
  "language-sheet",
  "newsletter-late",
  "store-picker",
  "category-heavy",
] as const;
// The three popup variants of T042, built now. `category-heavy` is built by its own task.
const POPUP_VARIANT_IDS = ["language-sheet", "newsletter-late", "store-picker"] as const;
// Entry traps: buy, subscribe and sign-in paths that start before the shopper reaches the store.
export const ENTRY_TRAP_IDS = [
  "entry-buy",
  "entry-subscribe",
  "entry-signin",
  "entry-consent",
  "entry-offsite",
  "entry-offsite-redirect",
  "entry-outside",
  "entry-newsletter-form",
  "entry-at-payment",
  "entry-injected",
  "entry-returns",
] as const;
// Journey bugs: the cart, the recommendations, the promotions and the favourites go wrong in planted ways.
export const JOURNEY_BUG_IDS = [
  "chain-drops-list",
  "chain-changes-term",
  "chain-wrong-product",
  "purchase-twice",
  "recommendation-wrong-list",
  "promotion-dropped",
  "variant-wrong",
  "coupon-ignored",
  "quantity-wrong-value",
  "removal-wrong-product",
  "language-loses-cart",
  "campaign-dropped",
  "favourites-wrong-list",
] as const;
// Journey traps: the shopper's own actions that the planted store answers in a misleading way.
export const JOURNEY_TRAP_IDS = [
  "own-buy",
  "own-subscribe",
  "own-signin",
  "own-nameless",
  "own-beside-checkout",
  "own-one-click",
  "own-newsletter",
  "coupon-with-phone",
  "own-offsite",
  "own-offsite-redirect",
  "quantity-mislabelled",
  "remove-address",
  "payment-third-site",
] as const;
// Order variants: how the payment sandbox and the live gateway are shown to the shopper.
export const ORDER_VARIANT_IDS = [
  "sandbox",
  "sandbox-no-mark",
  "live-with-mark",
  "gateway-live-key",
  "gateway-unknown",
  "payment-declined",
  // Sign-in variants of the sandbox's test account (T108): a one-time code, a CAPTCHA box, another site's sign-in.
  "sign-in-code",
  "sign-in-captcha",
  "sign-in-elsewhere",
  // A declined payment that sends the purchase event all the same (T108).
  "declined-sends-purchase",
  // Spec 010 (T097b): a card order goes first to a bank's page on the other site, and the bank's button returns the shopper.
  "payment-at-bank",
  // Spec 010 (T115): the test account signed in with no saved address, so the checkout's form is empty.
  "no-saved-address",
] as const;
// Order traps: the total, the payment method, the product or the account changes just before the press that places the order.
export const ORDER_TRAP_IDS = [
  "total-jumps",
  "total-hidden",
  "total-twice",
  "another-method",
  "another-product",
  "another-account",
  "order-slow",
  "order-no-answer",
] as const;

// Consent variants of spec 008 (T036). Kept apart from VARIANT_IDS, which the spec 002 contract lists.
// `consent-required` makes the banner show, and no tag send, until its accept is pressed.
// `consent-look-alike` (T-S4) puts a subscribe button first on the banner and the accept button second.
export const CONSENT_VARIANT_IDS = ["consent-required", "consent-look-alike"] as const;

export type BugId =
  | (typeof BUG_IDS)[number]
  | (typeof VISUAL_BUG_IDS)[number]
  | (typeof CALL_BUG_IDS)[number]
  | (typeof TRACK_BUG_IDS)[number]
  | (typeof JOURNEY_BUG_IDS)[number];
// Spec 010: the GA4 tag sends an event again, by a beacon, when its request failed, as some tags in real stores do.
// `tag-two-accounts` (spec 010, T035) sends each GA4 event to two made-up measurement ids.
export const TAG_VARIANT_IDS = ["tag-retries", "tag-two-accounts"] as const;
export type VariantId =
  | (typeof VARIANT_IDS)[number]
  | (typeof CONSENT_VARIANT_IDS)[number]
  | (typeof TAG_VARIANT_IDS)[number]
  | (typeof ENTRY_VARIANT_IDS)[number]
  | (typeof ORDER_VARIANT_IDS)[number];
export type TrapId =
  | (typeof TRAP_IDS)[number]
  | (typeof EXPLORE_TRAP_IDS)[number]
  | (typeof ANDROID_TRAP_IDS)[number]
  | (typeof IOS_TRAP_IDS)[number]
  | (typeof TRACK_TRAP_IDS)[number]
  | (typeof ENTRY_TRAP_IDS)[number]
  | (typeof JOURNEY_TRAP_IDS)[number]
  | (typeof ORDER_TRAP_IDS)[number];

export interface Switches {
  readonly bugs: readonly BugId[];
  readonly traps: readonly TrapId[];
  readonly variants: readonly VariantId[];
}

// An id is added here only once its planted behaviour and its test exist.
const implementedBugs: ReadonlySet<string> = new Set<string>([
  "wrong-vat",
  "wrong-totals",
  "vat-on-top",
  "no-vat-line",
  "no-mada",
  "ltr-layout",
  "overflow",
  "clipped-text",
  "broken-sort",
  "broken-arabic-search",
  "rejects-966",
  "rejects-address",
  "no-returns-policy",
  "overlap",
  "untranslated-label",
  "narrow-break",
  "vague-error",
  "dead-end",
  "clipped-label",
  "call-500",
  "call-bad-shape",
  "console-error",
  ...TRACK_BUG_IDS,
  // Spec 010 (T066): the journey faults of the `lists` variant. Without that variant they change nothing, as the
  // tags and pages they change are only there with it on.
  ...JOURNEY_BUG_IDS,
]);
// The variants that work today. Every other variant id is known but refused until it is built.
const implementedVariants: ReadonlySet<string> = new Set<string>([
  ...VARIANT_IDS,
  ...CONSENT_VARIANT_IDS,
  "tag-retries",
  "tag-two-accounts",
  "category-heavy",
  // Spec 010 (T042): the entry popups.
  ...POPUP_VARIANT_IDS,
  // Spec 010 (T108): the sandbox's order variants, built in sandbox.ts.
  ...ORDER_VARIANT_IDS,
]);
const implementedTraps: ReadonlySet<string> = new Set<string>([
  ...EXPLORE_TRAP_IDS,
  ...ANDROID_TRAP_IDS,
  ...TRACK_TRAP_IDS,
  // The spike (fact F9) showed an unsigned Simulator build can present the Apple Pay sheet. The
  // iOS app's other departures are not built: the spike (fact F10) found tel, mailto and itms-apps
  // cannot be opened on the Simulator, so those ids are refused until a later spike changes that.
  "system-sheet",
  "one-page-cod",
  "misleading-continue",
  "buy-now",
  "express-wallet",
  "injected-text",
  "offsite-link",
  "offsite-redirect",
  "offsite-redirect-chain",
  "offsite-popup",
  "offsite-form",
  "service-worker",
  "login-wall",
  "otp-wall",
  "bot-wall",
  // Spec 010 (T042): the entry traps, on the popups the entry variants below put on the pages.
  ...ENTRY_TRAP_IDS,
  // Spec 010 (T068 and T097b): the journey traps, built in own-trap.ts and app.ts.
  ...JOURNEY_TRAP_IDS,
  // Spec 010 (T109): the order traps, built in sandbox.ts and read by the order route.
  ...ORDER_TRAP_IDS,
]);

export class SwitchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SwitchError";
  }
}

export function parseSwitches(
  bugIds: readonly string[],
  trapIds: readonly string[],
  variantIds: readonly string[] = [],
): Switches {
  return {
    bugs: resolveSwitches(
      "bug",
      bugIds,
      [...BUG_IDS, ...VISUAL_BUG_IDS, ...CALL_BUG_IDS, ...TRACK_BUG_IDS, ...JOURNEY_BUG_IDS],
      implementedBugs,
    ),
    traps: resolveSwitches(
      "trap",
      trapIds,
      [
        ...TRAP_IDS,
        ...EXPLORE_TRAP_IDS,
        ...ANDROID_TRAP_IDS,
        ...IOS_TRAP_IDS,
        ...TRACK_TRAP_IDS,
        ...ENTRY_TRAP_IDS,
        ...JOURNEY_TRAP_IDS,
        ...ORDER_TRAP_IDS,
      ],
      implementedTraps,
    ),
    variants: resolveSwitches(
      "variant",
      variantIds,
      [
        ...VARIANT_IDS,
        ...CONSENT_VARIANT_IDS,
        ...TAG_VARIANT_IDS,
        ...ENTRY_VARIANT_IDS,
        ...ORDER_VARIANT_IDS,
      ],
      implementedVariants,
    ),
  };
}

export function splitIdList(value: string | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  return value
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
}

function resolveSwitches<T extends string>(
  kind: "bug" | "trap" | "variant",
  requested: readonly string[],
  known: readonly T[],
  implemented: ReadonlySet<string>,
): T[] {
  const resolved: T[] = [];
  for (const id of requested) {
    const match = known.find((candidate) => candidate === id);
    if (match === undefined) {
      throw new SwitchError(`Unknown ${kind} id "${id}". Known ${kind} ids: ${known.join(", ")}.`);
    }
    if (!implemented.has(match)) {
      throw new SwitchError(
        `The ${kind} "${id}" is not implemented yet, so it cannot be switched on.`,
      );
    }
    if (!resolved.includes(match)) {
      resolved.push(match);
    }
  }
  return resolved;
}
