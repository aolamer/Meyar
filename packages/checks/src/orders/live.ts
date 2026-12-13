import type { Page } from "playwright";
import { personaLaunchArgs } from "../browser/persona.js";
import { createBrowserSession } from "../browser/session.js";
import type { LiveOrders } from "../config/orders.js";
import { PRODUCT_NAME } from "../product.js";
import type { OpenedSurface, OrderDoor } from "../run/run.js";
import { createSiteScope, type SiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { WebSurface } from "../surface/web.js";
import { isAutomatic, liveLimit, ProductNames } from "./limits.js";
import { writeWithinLimits } from "./list.js";
import { checkPermission, type PermissionCheck } from "./permission.js";
import { permissionText } from "./permission-text.js";
import { carriesMark, type GatewayWatch } from "./proof.js";
import {
  type DoorState,
  type Held,
  judgingOf,
  type MethodRefusal,
  type PersonSide,
  type Verdict,
  type WalkSide,
  walkOrder,
} from "./run.js";
import type { AccountValues } from "./sign-in.js";

// Spec 010 (FR-075 to FR-085, O-S2, O-S5 to O-S7, O-S9): the door of an order test on the live store. Only the methods that
// orders.live.automatic names are placed by Meyar, each under the permission and the limits; for a method that
// orders.live.handover names, Meyar walks to the payment step and a person orders in the window. The live store is the only host the scope allows.

/** The messages a live door gives before any order: each names what the developer does next. */
const CARRIES_MARK =
  "This store carries a sandbox's mark, or its page cannot be read, so Meyar places no order here. Take the mark off the live store's pages.";
const NOT_ON_LIVE =
  "This method is not automatic on this store. Only the methods that orders.live.automatic names are placed by Meyar; the others need a person to confirm them.";
const DECLINED_ON_LIVE =
  "expect: declined is for a sandbox only: a live store is never given a card that the gateway publishes as a failing one.";
const NO_PERSON =
  "This method is placed by a person, and this run has no person to place it: run meyar orders run --on live in a terminal, where a person places the order.";
const STOPPED = "The command was stopped before the press, so nothing was ordered.";
const NOT_SUPPLIED =
  "Automatic orders need orders.live.products and orders.live.limits in the profile, and the account. Add them, then run again.";

/** The first heading of a page, when the page shows exactly one; null otherwise. Reads only. */
async function headingOf(page: Page): Promise<string | null> {
  const shown = await page
    .locator("h1")
    .evaluateAll((items) =>
      items
        .filter((item) => item.getClientRects().length > 0)
        .map((item) => item.textContent ?? ""),
    );
  return shown.length === 1 ? (shown[0] ?? null) : null;
}

/** Options of the live door. Nothing here is read from the environment: the caller gives the account's values. */
export interface LiveDoorOptions {
  readonly live: LiveOrders;
  /** The test account's values, or null when none is set. */
  readonly account: AccountValues | null;
  /** The folder of the orders list on this machine (orders/list.ts). */
  readonly listDir: string;
  /** The user-level folder of the permission (orders/permission.ts). */
  readonly permissionDir: string;
  readonly currency: string;
  readonly waitSeconds: number;
  readonly now?: () => Date;
  /** How long the store has to answer after the press (default 30000 ms). */
  readonly answerMs?: number;
  /** The person who places the methods that live.handover names. Absent: those methods are refused before the order. */
  readonly person?: LivePerson;
  /**
   * Aborted when the person ends the command (Ctrl+C). From then on nothing is opened and nothing is pressed: the limits,
   * read before the press and again while the pointer is down, refuse. A browser whose order is already pressed stays open
   * for the store's answer, so that its number is kept; every other one is closed at once. With it, Ctrl+C is the caller's.
   */
  readonly stop?: AbortSignal;
}

/** The person of a live handover: the window is shown unless a test says otherwise. */
export interface LivePerson extends PersonSide {
  /** True by default, so a person sees the window; only a test passes false. */
  readonly headed?: boolean;
}

/** The live store's door (spec 010, contracts/orders.md "A live store"). */
export function liveDoor(options: LiveDoorOptions): OrderDoor {
  const { live } = options;
  const now = options.now ?? (() => new Date());
  const answerMs = options.answerMs ?? 30_000;
  const liveUrl = new URL(live.address);
  const held = new WeakMap<OpenedSurface, Held>();
  const state: DoorState = { walked: new Map(), listed: [] };
  /** A live store gets no card, so no gateway is ever read: the watch answers that none is there. */
  const noGateway: GatewayWatch = {
    prove: async () => ({ ok: false, why: "no_gateway", gateway: null }),
    stop: () => undefined,
  };
  /** The live store alone: its own origin, and no other site the scope would allow. */
  const liveScope = (): SiteScope => createSiteScope(liveUrl.origin);

  /** The refusal of a journey while an earlier order of Meyar in this run is unknown: the same run may not press again. */
  const openUnknown = (): string | null => {
    const unknown = state.listed.find((order) => order.by === "meyar" && order.state === "unknown");
    if (unknown === undefined) return null;
    return `The order of journey ${unknown.journey} on this store is unknown: the store may hold it. Check the store and "meyar orders list" before another automatic order.`;
  };

  const person = options.person ?? null;
  const stopped = (): boolean => options.stop?.aborted === true;
  /** The browsers open now; `pressing` is true from the moment an order is written down until its walk ends. */
  const openNow = new Map<OpenedSurface, { pressing: boolean }>();
  options.stop?.addEventListener("abort", () => {
    for (const [opened, { pressing }] of openNow) {
      if (!pressing) void opened.close().catch(() => undefined);
    }
  });
  /** One journey's side: the products it opened are its own, so the next journey starts with none. */
  const sideOf = (names: ProductNames, opened: OpenedSurface): WalkSide => ({
    where: "live",
    host: liveUrl.hostname.toLowerCase(),
    listDir: options.listDir,
    currency: options.currency,
    now,
    answerMs,
    waitSeconds: options.waitSeconds,
    account: options.account,
    gateways: [],
    scope: liveScope,
    needsSignIn: true,
    cached: false,
    signInScope: liveScope,
    refusal(method, expect): MethodRefusal | null {
      if (expect === "declined") return { why: "declined_on_live", message: DECLINED_ON_LIVE };
      if (isAutomatic(method, live)) {
        if (live.products === undefined || live.limits === undefined) {
          return { why: "not_supplied", message: NOT_SUPPLIED };
        }
        const open = openUnknown();
        return open === null ? null : { why: "open_order", message: open };
      }
      if (live.handover.includes(method)) {
        return person === null ? { why: "no_person", message: NO_PERSON } : null;
      }
      return { why: "method_not_allowed", message: NOT_ON_LIVE };
    },
    handsOver: (method) => !isAutomatic(method, live) && live.handover.includes(method),
    person,
    async check(page): Promise<Verdict> {
      if (await carriesMark(page)) return { ok: false, why: "carries_mark", message: CARRIES_MARK };
      let pathname: string;
      try {
        pathname = new URL(page.url()).pathname;
      } catch {
        return { ok: false, why: "carries_mark", message: CARRIES_MARK };
      }
      names.seen(pathname, await headingOf(page).catch(() => null));
      return { ok: true };
    },
    async prove(page) {
      return (await carriesMark(page)) ? { ok: false, message: CARRIES_MARK } : { ok: true };
    },
    limit(facts) {
      if (stopped()) return STOPPED;
      const permission: PermissionCheck = checkPermission(live, now(), options.permissionDir);
      if (!permission.valid) return permissionText(permission.reason).en;
      return liveLimit({ live, names })(facts);
    },
    writeDown(facts) {
      if (stopped()) return { ok: false, message: STOPPED };
      if (live.limits === undefined) return { ok: false, message: NOT_SUPPLIED };
      const written = writeWithinLimits(options.listDir, facts, live.limits);
      const kept = openNow.get(opened);
      if (written.ok && kept !== undefined) kept.pressing = true;
      return written;
    },
  });

  return {
    scope(storeUrl) {
      if (storeUrl.host.toLowerCase() !== liveUrl.host.toLowerCase()) {
        throw new RunError(
          "invalid_options",
          "The store's address is not orders.live.address: a live order test runs on the live store only.",
        );
      }
      return liveScope();
    },

    async open(openOptions) {
      if (stopped()) throw new RunError("invalid_options", STOPPED);
      // The browser keeps its network at the payment step, as the sandbox's does; the live store is never a sandbox test.
      const session = await createBrowserSession({
        scope: openOptions.scope,
        startUrl: openOptions.startUrl,
        productName: PRODUCT_NAME,
        productVersion: openOptions.version,
        sandbox: openOptions.sandbox,
        // A handover's window is shown, and it takes Ctrl+C itself: a person must see it and end it (spec 010, W-S8).
        headed: person === null ? openOptions.headed : (person.headed ?? true),
        ...(person === null && options.stop === undefined ? {} : { ownInterrupt: true }),
        settleMs: openOptions.settleMs,
        launchArgs: personaLaunchArgs(openOptions.persona) ?? [],
        persona: openOptions.persona,
        ...(openOptions.signals === undefined ? {} : { signals: openOptions.signals }),
        atPayment: "keep",
      });
      const surface = new WebSurface(session);
      const opened: OpenedSurface = {
        surface,
        persona: session.persona,
        blockedNavigations: () => surface.blockedNavigations,
        prompts: () => surface.prompts,
        close: () => {
          openNow.delete(opened);
          return surface.close();
        },
      };
      if (stopped()) {
        await surface.close();
        throw new RunError("invalid_options", STOPPED);
      }
      openNow.set(opened, { pressing: false });
      held.set(opened, { session, surface, gateways: noGateway });
      return opened;
    },

    async walk({ scenario, opened, runner }) {
      const kept = held.get(opened);
      if (kept === undefined) {
        throw new RunError("invalid_options", "An order test walks only the surfaces it opened");
      }
      const side = sideOf(new ProductNames(live.products ?? []), opened);
      return walkOrder(side, state, kept, { scenario, runner });
    },

    ...judgingOf(state),
  };
}
