/*
 * The shared state of `meyar setup propose` (spec 010): the inputs, the page context, and how an address is found.
 */
import type { ScreenshotSaver } from "../browser/screenshot.js";
import { createBrowserSession } from "../browser/session.js";
import type { EntryStep } from "../entry/load.js";
import { looksLikeKind } from "../explore/classify.js";
import { type ExploreHints, PAGE_KINDS } from "../explore/hints.js";
import type { Find, MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import type { ElementDefinition } from "../pack/schema.js";
import { PRODUCT_NAME } from "../product.js";
import type { Profile } from "../profile.js";
import type { Exploration, PageFound } from "../report/explore-file.js";
import { createSiteScope } from "../safety/scope.js";
import type { Point } from "../surface/surface.js";
import { WebSurface } from "../surface/web.js";
import type { Picks } from "./picks.js";
import type { LineCode } from "./proposal.js";

export interface SetupInput {
  readonly storeUrl: string;
  readonly version: string;
  readonly sandbox?: boolean;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  /** The project's accepted map, or null. */
  readonly map: MeyarMap | null;
  /** The steps of meyar.entry.yaml. */
  readonly entrySteps: readonly EntryStep[];
  readonly picks: Picks | null;
  /** The last exploration of this store, or null; one of another store is ignored by the caller. */
  readonly exploration: Exploration | null;
  /** The folder of the page and the photos (meyar-setup). */
  readonly outDir: string;
  readonly maxMinutes: number;
  readonly now?: () => Date;
}

/** A probe that needs its page open: an element to resolve on it. */
export interface Job {
  readonly key: string;
  readonly page: string;
  readonly find: Find;
  readonly definition: ElementDefinition;
  readonly photo: boolean;
  readonly forMap: boolean;
}

/** A slot's page to read on a visit: the picks' or the map's path of a page name. */
export interface PageJob {
  readonly key: string;
  readonly name: string;
}

export interface Visit {
  readonly url: URL;
  readonly elements: Job[];
  readonly pages: PageJob[];
}

export interface Ctx {
  readonly input: SetupInput;
  readonly store: URL;
  readonly scope: ReturnType<typeof createSiteScope>;
  readonly saver: ScreenshotSaver;
  readonly deadline: number;
  readonly picks: Picks;
  readonly map: MeyarMap | null;
  readonly exploration: Exploration | null;
  readonly visits: Map<string, Visit>;
  readonly reads: Map<string, ReadResult>;
  readonly pageReads: Map<string, PageRead>;
}

export interface ReadOk {
  readonly kind: "ok";
  readonly href: string;
  readonly raw: string;
  readonly value: number | null;
  readonly point: Point | null;
  readonly photo: string | null;
}

/** A probe's result: found, or why it is not (a fixed code). `usual` marks a candidate that is not checked live. */
export type ReadResult =
  | ReadOk
  | { readonly kind: "fail"; readonly code: LineCode; readonly usual?: true };

export type PageRead =
  | {
      readonly kind: "opened";
      readonly title: string;
      readonly photo: string | null;
      readonly walled: boolean;
    }
  | { readonly kind: "fail"; readonly code: LineCode };

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The address of a page name, or why there is none: a journey page is not opened by its address. */
export type Address =
  | { readonly kind: "url"; readonly url: URL }
  | { readonly kind: "journey" | "unknown" };

export function urlOf(ctx: Ctx, value: string): Address {
  try {
    return { kind: "url", url: new URL(value, ctx.store) };
  } catch {
    return { kind: "unknown" };
  }
}

function pageAddress(ctx: Ctx, page: PageFound): Address {
  if (page.hints.some((hint) => hint.startsWith("journey "))) return { kind: "journey" };
  return urlOf(ctx, page.address);
}

/**
 * Where a page's name is checked (research 8, step 2): a slot of the picks, then the map's slot, then the explorer's page
 * `n` of the candidate, then the explorer's page of that kind, then the store's address for `home`.
 */
export function addressOf(ctx: Ctx, name: string, candidatePage: number | null): Address {
  const slot = ctx.picks.slots.find((pick) => pick.name === name)?.path ?? ctx.map?.slots?.[name];
  if (slot !== undefined) return urlOf(ctx, slot);
  const pages = ctx.exploration?.pages ?? [];
  if (candidatePage !== null) {
    const page = pages.find((found) => found.n === candidatePage);
    if (page !== undefined) return pageAddress(ctx, page);
  }
  const ofKind = pages.find((found) => found.kind === name);
  if (ofKind !== undefined) return pageAddress(ctx, ofKind);
  if (name === "home") return { kind: "url", url: ctx.store };
  return { kind: "unknown" };
}

/** The explorer's page at an address, if it reached one there. */
export function explorerPageAt(ctx: Ctx, href: string): PageFound | undefined {
  return ctx.exploration?.pages.find((page) => {
    const address = urlOf(ctx, page.address);
    return address.kind === "url" && address.url.href === href;
  });
}

/** The page name an address reads as, so the entry steps know which pages they are for. */
export function pageNameOf(ctx: Ctx, href: string): string | null {
  if (href === ctx.store.href) return "home";
  const known = explorerPageAt(ctx, href);
  if (known !== undefined) return known.kind;
  const hints = pageHints(ctx);
  if (hints === null) return null;
  return PAGE_KINDS.find((kind) => looksLikeKind(href, kind, hints)) ?? null;
}

/** The pack's explore hints, or null for a pack that has none. */
export function pageHints(ctx: Ctx): ExploreHints | null {
  return ctx.input.pack.exploreHints ?? null;
}

export function startSession(input: SetupInput, store: URL): Promise<WebSurface> {
  return createBrowserSession({
    scope: createSiteScope(store.origin),
    startUrl: store.href,
    productName: PRODUCT_NAME,
    productVersion: input.version,
    sandbox: input.sandbox,
  }).then((session) => new WebSurface(session));
}
