import { createHash } from "node:crypto";
import type { Frame, Page, Request } from "playwright";
import type { GatewayFile } from "../pack/schema.js";

/*
 * The proof that a store is a sandbox, read on its pages just before an order (spec 010, FR-075, O-S2 and O-S3,
 * research 23). Two proofs: the mark the developer put on the store, made for its host, and the gateway's own sign of
 * test mode. Anything that cannot be read, or is not what is written here, is a no. Nothing here presses, types,
 * blocks or opens an address: the watch only listens, and the reads only look. No key and no address is kept where a
 * caller can reach it, and no error text is passed on.
 */

const MARK_NAME = "meyar-sandbox";
const MARK_LENGTH = 24;

export type MarkStop =
  | "other_host"
  | "no_mark"
  | "two_marks"
  | "mark_of_another_host"
  | "cannot_read";
export type MarkProof = { readonly ok: true } | { readonly ok: false; readonly why: MarkStop };

/** The content of the mark for a host as the browser shows it (URL.host, with its port when it has one). */
export function markFor(host: string): string {
  return createHash("sha256").update(`meyar-sandbox:${host}`).digest("hex").slice(0, MARK_LENGTH);
}

/** Runs inside the main document: the content of each meta named as the mark. Shadow roots are not read here. */
function markContents(name: string): string[] {
  return [...document.querySelectorAll("meta")]
    .filter((meta) => (meta.getAttribute("name") ?? "").toLowerCase() === name)
    .map((meta) => meta.getAttribute("content") ?? "");
}

/** Runs inside one document: how many metas carry the mark's name, in shadow roots too. Reads only. */
function markCount(name: string): number {
  const visit = (root: Document | ShadowRoot): number => {
    let count = [...root.querySelectorAll("meta")].filter(
      (meta) => (meta.getAttribute("name") ?? "").toLowerCase() === name,
    ).length;
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot !== null) count += visit(element.shadowRoot);
    }
    return count;
  };
  return visit(document);
}

function hostOf(address: string): string {
  return new URL(address).host;
}

/** Read again just before every order. The address is read before and after the marks; a change between stops it. */
export async function proveMark(page: Page, sandboxAddress: string): Promise<MarkProof> {
  try {
    const expected = hostOf(sandboxAddress);
    const main = page.mainFrame();
    const before = main.url();
    if (hostOf(before) !== expected) return { ok: false, why: "other_host" };
    const contents = await main.evaluate(markContents, MARK_NAME);
    if (main.url() !== before) return { ok: false, why: "cannot_read" };
    if (contents.length === 0) return { ok: false, why: "no_mark" };
    if (contents.length > 1) return { ok: false, why: "two_marks" };
    return contents[0] === markFor(expected)
      ? { ok: true }
      : { ok: false, why: "mark_of_another_host" };
  } catch {
    // The library's error is not passed on: it is not needed to say that the page could not be read.
    return { ok: false, why: "cannot_read" };
  }
}

/** For a live store: true when any document of the page, a frame too, carries any mark, right or wrong. True too when it cannot be read. */
export async function carriesMark(page: Page): Promise<boolean> {
  try {
    const counts = await Promise.all(
      page.frames().map((frame) => frame.evaluate(markCount, MARK_NAME)),
    );
    return counts.some((count) => count > 0);
  } catch {
    return true;
  }
}

export type GatewayStop =
  | "no_gateway"
  | "two_gateways"
  | "handover_only"
  | "no_test_key"
  | "live_key"
  | "keys_differ"
  | "cannot_read";
export type GatewayProof =
  | { readonly ok: true; readonly gateway: GatewayFile }
  | { readonly ok: false; readonly why: GatewayStop; readonly gateway: string | null };
export interface GatewayWatch {
  prove(): Promise<GatewayProof>;
  stop(): void;
}

type KeyShape = NonNullable<GatewayFile["evidence"]["test_key"]>;

/** The length rule of a key: an exact length, or the least it may be. Never true when the rule names neither. */
function rightLength(key: string, shape: KeyShape): boolean {
  if (shape.length !== undefined) return key.length === shape.length;
  return shape.least_length !== undefined && key.length >= shape.least_length;
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Header values and their base64 parts, such as `Basic <base64>`: a key travels so with some gateways. */
function headerTexts(values: readonly string[]): string[] {
  const texts: string[] = [];
  for (const value of values) {
    texts.push(value);
    for (const token of value.split(/\s+/u)) {
      if (/^[A-Za-z0-9+/_-]{8,}={0,2}$/u.test(token)) {
        texts.push(Buffer.from(token, "base64").toString("utf8"));
      }
    }
  }
  return texts;
}

function hostnameOf(address: string): string | null {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function originOf(address: string): string | null {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
}

/**
 * Starts listening before the checkout page opens: what the page sends to a gateway is part of the proof. Keys and
 * gateways seen since the watch began stay seen, on the page that is open now or any earlier one in this window.
 */
export function watchGateways(
  page: Page,
  options: { readonly gateways: readonly GatewayFile[]; readonly storeAddress: string },
): GatewayWatch {
  const { gateways } = options;
  // Without a readable store origin nothing is excluded: more gateways seen only ever refuse.
  const storeOrigin = originOf(options.storeAddress);
  const prefixes = [
    ...new Set(
      gateways.flatMap((gateway) => [
        gateway.evidence.test_key?.prefix ?? "",
        gateway.evidence.live_key?.prefix ?? "",
      ]),
    ),
  ]
    .filter((prefix) => prefix !== "")
    .sort((a, b) => b.length - a.length);
  // A key starts with a prefix that is not joined to a word before it, and goes on with the key's characters.
  const keyPattern =
    prefixes.length === 0
      ? null
      : new RegExp(`(?<![A-Za-z0-9_-])(?:${prefixes.join("|")})[A-Za-z0-9_-]*`, "gu");
  const liveKeyPrefixes = gateways.flatMap((gateway) =>
    gateway.evidence.live_key === undefined ? [] : [gateway.evidence.live_key.prefix],
  );

  // Every key seen, in any text. The keys are kept here and nowhere a caller can reach.
  const keys = new Set<string>();
  // The gateways seen, by their record.
  const present = new Set<GatewayFile>();
  let broken = false;
  let stopped = false;

  const isStoreOrigin = (address: string): boolean =>
    storeOrigin !== null && originOf(address) === storeOrigin;

  /** A request is one to a gateway when its host is one of the gateway's hosts, whole. */
  const requestGateways = (address: string): GatewayFile[] => {
    const host = hostnameOf(address);
    if (host === null || isStoreOrigin(address)) return [];
    return gateways.filter((gateway) => gateway.evidence.hosts.some((name) => name === host));
  };

  /** A frame is on a gateway when its host is one of the gateway's hosts, or the host of its frame. */
  const frameGateways = (address: string): GatewayFile[] => {
    const host = hostnameOf(address);
    if (host === null || isStoreOrigin(address)) return [];
    return gateways.filter(
      (gateway) =>
        gateway.evidence.hosts.some((name) => name === host) ||
        gateway.evidence.frame?.host === host,
    );
  };

  const scan = (texts: readonly string[]): void => {
    if (keyPattern === null) return;
    for (const text of texts) {
      for (const match of text.matchAll(keyPattern)) keys.add(match[0]);
    }
  };

  const requestTexts = (request: Request): string[] => {
    const url = request.url();
    const body = request.postDataBuffer()?.toString("utf8") ?? "";
    return [
      url,
      safeDecode(url),
      body,
      safeDecode(body),
      ...headerTexts(Object.values(request.headers())),
    ];
  };

  const onRequest = (request: Request): void => {
    try {
      const matched = requestGateways(request.url());
      if (matched.length === 0) return;
      for (const gateway of matched) present.add(gateway);
      scan(requestTexts(request));
    } catch {
      broken = true;
    }
  };

  const onFrame = (frame: Frame): void => {
    try {
      const url = frame.url();
      for (const gateway of frameGateways(url)) present.add(gateway);
      scan([url, safeDecode(url)]);
    } catch {
      broken = true;
    }
  };

  page.on("request", onRequest);
  page.on("framenavigated", onFrame);

  function decide(): GatewayProof {
    const seenLive = [...keys].some((key) =>
      liveKeyPrefixes.some((prefix) => key.startsWith(prefix)),
    );
    const found = [...present];
    const [only] = found;
    // A live key anywhere refuses, whether its own gateway is present or not.
    if (seenLive) return { ok: false, why: "live_key", gateway: only?.id ?? null };
    if (only === undefined) return { ok: false, why: "no_gateway", gateway: null };
    if (found.length > 1) return { ok: false, why: "two_gateways", gateway: null };
    if (only.handover_only) return { ok: false, why: "handover_only", gateway: only.id };
    const test = only.evidence.test_key;
    if (test === undefined) return { ok: false, why: "no_test_key", gateway: only.id };
    const tests = new Set(
      [...keys].filter((key) => key.startsWith(test.prefix) && rightLength(key, test)),
    );
    if (tests.size === 0) return { ok: false, why: "no_test_key", gateway: only.id };
    if (tests.size > 1) return { ok: false, why: "keys_differ", gateway: only.id };
    return { ok: true, gateway: only };
  }

  return {
    async prove(): Promise<GatewayProof> {
      const unreadable: GatewayProof = { ok: false, why: "cannot_read", gateway: null };
      if (stopped || broken) return unreadable;
      try {
        const main = page.mainFrame();
        scan([await main.content()]);
        for (const frame of page.frames()) {
          if (frame === main) continue;
          onFrame(frame);
          const url = frame.url();
          if (requestGateways(url).length > 0 || frameGateways(url).length > 0) {
            scan([await frame.content()]);
          }
        }
        if (stopped || broken) return unreadable;
        return decide();
      } catch {
        return unreadable;
      }
    },
    stop(): void {
      stopped = true;
      page.off("request", onRequest);
      page.off("framenavigated", onFrame);
      keys.clear();
      present.clear();
    },
  };
}

/** Runs for every reason that a proof stops on. Each sentence says what happened and what the developer does. */
export function proofText(why: MarkStop | GatewayStop, gateway: string | null): string {
  const who = gateway ?? "the gateway";
  switch (why) {
    case "other_host":
      return (
        "The page is not on the host of orders.sandbox.address, so no order is placed. " +
        "Open the sandbox address and run the check again."
      );
    case "no_mark":
      return (
        "The store carries no sandbox mark, so no order is placed. Run meyar orders mark, " +
        "and put the line it prints in the head of every page of the sandbox."
      );
    case "two_marks":
      return (
        "The store carries two sandbox marks, so no order is placed. Keep only the one line " +
        "that meyar orders mark prints, in the head of each page."
      );
    case "mark_of_another_host":
      return (
        "The sandbox mark on the store is made for another host, so no order is placed. " +
        "Run meyar orders mark for the sandbox address, and put the line it prints in its pages."
      );
    case "no_gateway":
      return (
        "No payment gateway was seen on the checkout, so no card is typed. Check that the " +
        "sandbox takes its card fields from a gateway that gateways.yaml lists."
      );
    case "two_gateways":
      return (
        "Two payment gateways were seen on the checkout, so no card is typed. A test card may " +
        "go to one gateway only: remove the other from the sandbox's checkout."
      );
    case "handover_only":
      return (
        `${who} takes payments by handover, so a person pays on its page and no card is typed. ` +
        "Use a handover method for this gateway."
      );
    case "no_test_key":
      return (
        `The checkout shows no test key for ${who} of the length gateways.yaml lists, so no card ` +
        "is typed. Put the gateway's test key on the sandbox's payment page, as its documents show."
      );
    case "live_key":
      return (
        "The checkout or a request to a gateway shows a live key, so no order is placed. " +
        "Remove the live key from the sandbox at once: a live key takes real money."
      );
    case "keys_differ":
      return (
        `The checkout shows two different test keys for ${who}, so no card is typed. ` +
        "Keep one test key in the sandbox."
      );
    case "cannot_read":
      return (
        "The store's pages could not be read just before the order, so no order is placed. " +
        "Run meyar orders check again; if it keeps failing, open the sandbox in a browser."
      );
    default:
      return assertNever(why);
  }
}

function assertNever(value: never): never {
  throw new Error(`proofText has no sentence for the reason ${String(value)}`);
}
