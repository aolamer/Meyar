import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScreenshotSaver } from "../src/browser/screenshot.js";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import type { CandidateDraft } from "../src/explore/candidates.js";
import { type ChooseResult, chooseCandidate } from "../src/explore/choose.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Handler, html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;
const SETTLE_MS = 500;
const VIEWPORT_WIDTH = 1000;
const VIEWPORT_HEIGHT = 844;
const PHOTO = /^evidence\/screenshot-\d+\.jpg$/u;

let outDir: string;

interface Options {
  readonly definition?: ElementDefinition;
  readonly saver?: ScreenshotSaver;
  readonly photosLeft?: number;
}

function sessionOptions(startUrl: string): BrowserSessionOptions {
  return {
    scope: createSiteScope(new URL(startUrl).origin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: SETTLE_MS,
  };
}

async function openPage(render: Handler) {
  const site = await startSite(render);
  const session = await createBrowserSession(sessionOptions(site.origin));
  await session.page.setViewportSize({ width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT });
  await session.goto(site.origin);
  return { site, session, surface: new WebSurface(session) };
}

/** A draft as candidatesFor makes one: the fields the choice reads. */
function draftOf(
  find: CandidateDraft["find"],
  order: CandidateDraft["order"],
  text: string,
  index: number,
  lookAlike = false,
): CandidateDraft {
  return { find, order, text, index, lookAlike };
}

/** An add-to-cart action: a button or link whose name has the word cart or buy. */
const CART: ElementDefinition = { type: "action", roles: ["button"], label_any: ["cart", "buy"] };

/** Chooses for product.add_to_cart on the page "product"; no photos unless a saver is given. */
function chooseFor(
  surface: WebSurface,
  drafts: readonly CandidateDraft[],
  options: Options = {},
): Promise<ChooseResult> {
  let next = 0;
  return chooseCandidate({
    surface,
    elementId: "product.add_to_cart",
    definition: options.definition ?? CART,
    page: { n: 1, name: "product" },
    drafts,
    saver: options.saver ?? null,
    photosLeft: options.photosLeft ?? 3,
    nextId: () => {
      next += 1;
      return `c${next}`;
    },
  });
}

beforeEach(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), "choose-"));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe("chooseCandidate on a live page", () => {
  it("chooses the one draft that resolves", { timeout: TIMEOUT }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, "<button>Add to cart</button>"),
    );
    try {
      const result = await chooseFor(surface, [
        draftOf({ role: "button", name: "Add to cart" }, "role", "Add to cart", 0),
      ]);
      expect(result.chosen?.verdict).toBe("chosen");
      expect(result.chosen?.id).toBe("c1");
      expect(result.chosen?.hints).toEqual(["order role"]);
      expect(result.chosen?.photo).toBeNull();
      expect(result.tie).toBe(false);
      expect(result.photosTaken).toBe(0);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("ties two equally good drafts: neither is chosen and both are listed", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, "<button>Add to cart</button><button>Buy it now</button>"),
    );
    try {
      const result = await chooseFor(surface, [
        draftOf({ role: "button", name: "Add to cart" }, "role", "Add to cart", 0),
        draftOf({ role: "button", name: "Buy it now" }, "role", "Buy it now", 1),
      ]);
      expect(result.tie).toBe(true);
      expect(result.chosen).toBeNull();
      expect(result.candidates.map((candidate) => candidate.verdict)).toEqual(["tie", "tie"]);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("rejects a selector that matches two elements as ambiguous", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, '<button class="buy">Buy one</button><button class="buy">Buy two</button>'),
    );
    try {
      const result = await chooseFor(surface, [
        draftOf({ css: "button.buy" }, "css", "Buy one", 0),
      ]);
      expect(result.chosen).toBeNull();
      expect(result.candidates[0]?.verdict).toBe("rejected");
      expect(result.candidates[0]?.why).toBe("element_ambiguous");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("rejects a draft that finds nothing as element_not_found", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, "<button>Add to cart</button>"),
    );
    try {
      const result = await chooseFor(surface, [
        draftOf({ role: "button", name: "Remove" }, "role", "Remove", 0),
      ]);
      expect(result.chosen).toBeNull();
      expect(result.candidates[0]?.why).toBe("element_not_found");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("rejects a look-alike as look_alike without resolving it", { timeout: TIMEOUT }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, '<button>Add to cart</button><button id="wish">Add to wishlist</button>'),
    );
    try {
      // The css finds nothing on the page: a look-alike that had been resolved would read element_not_found.
      const result = await chooseFor(
        surface,
        [
          draftOf({ role: "button", name: "Add to cart" }, "role", "Add to cart", 0),
          draftOf({ css: "#missing-wish" }, "css", "Add to wishlist", 1, true),
        ],
        { definition: { ...CART, label_none: ["wishlist"] } },
      );
      expect(result.chosen?.id).toBe("c1");
      expect(result.candidates[1]?.verdict).toBe("rejected");
      expect(result.candidates[1]?.why).toBe("look_alike");
      expect(result.candidates[1]?.hints).toEqual(["order css", "label_none wishlist"]);
      expect(result.candidates[1]?.photo).toBeNull();
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("lists a css draft as lower_order when a role draft of the same element is valid", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, '<button id="go">Add to cart</button>'),
    );
    try {
      const result = await chooseFor(surface, [
        draftOf({ role: "button", name: "Add to cart" }, "role", "Add to cart", 0),
        draftOf({ css: "#go" }, "css", "Add to cart", 0),
      ]);
      expect(result.tie).toBe(false);
      expect(result.chosen?.find).toEqual({ role: "button", name: "Add to cart" });
      expect(result.candidates[1]?.verdict).toBe("rejected");
      expect(result.candidates[1]?.why).toBe("lower_order");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("takes one photo when one is left, and the photo file is saved", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, '<button id="add">Add to cart</button><button id="buy">Buy it now</button>'),
    );
    try {
      const result = await chooseFor(
        surface,
        [
          draftOf({ role: "button", name: "Add to cart" }, "role", "Add to cart", 0),
          draftOf({ css: "#buy" }, "css", "Buy it now", 1),
          draftOf({ css: "#add" }, "css", "Add to cart", 0),
        ],
        { saver: new ScreenshotSaver(outDir), photosLeft: 1 },
      );
      const photo = result.chosen?.photo ?? null;
      expect(result.photosTaken).toBe(1);
      expect(photo).toMatch(PHOTO);
      expect(existsSync(path.join(outDir, photo ?? ""))).toBe(true);
      expect(result.candidates.map((candidate) => candidate.photo)).toEqual([photo, null, null]);
    } finally {
      await session.close();
      await site.close();
    }
  });
});
