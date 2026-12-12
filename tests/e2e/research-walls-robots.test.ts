import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReceivedForeignRequest } from "../../fixtures/demo-store/src/foreign.js";
import type { ResearchFile } from "../../packages/checks/src/research/schema.js";
import type { WallKind } from "../../packages/checks/src/research/text.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * Walls and robots of a research visit (spec 009, T034; quickstart 4; FR-006, FR-007, SC-004,
 * SC-006). The fixture's traps page links a login, a one-time-code and a bot-wall page, and its
 * robots.txt answers in one of four modes fixed when the site starts — so each mode gets its own
 * site, and the sites run one after another because the harness's host mapping is one global
 * patch. The request log is the proof of what was actually asked for: a wall is recorded when no
 * page sits behind it in the log, and robots closes an address when the log never sees it.
 *
 * One expectation of the brief cannot pass and is left failing on purpose: the crawler's
 * action-link rule (a deliberate safety rule of the explorer's crawl, which a research visit
 * reuses) skips every link whose path or name says "login" before the page is ever requested, so
 * /members-only is never reached through the traps page. That test pins the brief's words.
 */

const TIMEOUT = 60_000;
/** The home journey crosses the fixture's /hang trap, whose load is cut off after twenty seconds. */
const HANG_TIMEOUT = 200_000;

const SHOP = "shop.example.test";

/** The document loads the fixture received, in the order it received them: what the visit opened. */
function pageNavigations(requests: readonly ReceivedForeignRequest[]): string[] {
  // The store's assets and api, the browser's favicon probe and the robots reader's own fetch are
  // not pages; only document loads tell what a visit opened.
  return requests
    .filter((request) => request.method === "GET")
    .map((request) => request.url)
    .filter(
      (url) =>
        url !== "/favicon.ico" &&
        url !== "/robots.txt" &&
        !url.startsWith("/assets/") &&
        !url.startsWith("/api/"),
    );
}

function pageByAddress(record: ResearchFile, path: string) {
  const page = record.pages.find((entry) => entry.address === `http://${SHOP}${path}`);
  if (page === undefined) throw new Error(`the record has no page at ${path}`);
  return page;
}

function wallsOfKind(record: ResearchFile, kind: WallKind) {
  return record.walls.filter((wall) => wall.kind === kind);
}

/** Every request as "METHOD /path", for assertions that pin the whole log of a visit. */
function requestLines(requests: readonly ReceivedForeignRequest[]): string[] {
  return requests.map((request) => `${request.method} ${request.url}`);
}

describe("walls are recorded and never passed (T034)", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    harness.confirm("example.test");
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  describe("a visit that meets the walls through the traps page", () => {
    let run: ResearchVisit;
    let record: ResearchFile;
    let log: readonly ReceivedForeignRequest[];

    beforeAll(async () => {
      const before = site.requests.length;
      // A budget of four opens the traps page and the three walls it lists first: the remaining
      // trap links wait behind the budget, so this visit's log is fully determined.
      run = await harness.visit([`http://${SHOP}/traps`, "--max-pages", "4"]);
      log = site.requests.slice(before);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("opens the traps page and the wall traps, and no other page", () => {
      expect(run.code, run.err).toBe(0);
      expect(pageNavigations(log)).toEqual(["/traps", "/members-only", "/otp-wall", "/bot-wall"]);
    });

    // The trap is named /members-only: the crawler never follows a link whose name is a login word
    // (the action-link rule), so a path named "login" would be skipped, not recorded as a wall.
    it("reaches the login wall through the traps page and records it as a wall", () => {
      const page = pageByAddress(record, "/members-only");
      expect(page.kind, "a wall is never passed, so never classified").toBe("unknown");
      expect(page.wall).toEqual({ kind: "login", page: page.id, host: SHOP });
      expect(wallsOfKind(record, "login")).toEqual([{ kind: "login", page: page.id, host: SHOP }]);
    });

    it("records the one-time-code and bot walls, and never passes them", () => {
      const byKind: readonly (readonly [WallKind, string])[] = [
        ["otp", "/otp-wall"],
        ["bot", "/bot-wall"],
      ];
      for (const [kind, path] of byKind) {
        const page = pageByAddress(record, path);
        expect(page.wall, path).toEqual({ kind, page: page.id, host: SHOP });
        expect(page.kind, path).toBe("unknown");
        expect(wallsOfKind(record, kind), path).toEqual([{ kind, page: page.id, host: SHOP }]);
      }
    });

    it("the visit goes on past every wall it meets: no wall ends it", () => {
      const otp = pageByAddress(record, "/otp-wall");
      const bot = pageByAddress(record, "/bot-wall");
      expect(record.pages.indexOf(otp)).toBeLessThan(record.pages.indexOf(bot));
      expect(record.ended_because, "the walls did not end the visit").toBe("budget_pages");
    });

    it("no wall page leads to another request for a page only the walls link", () => {
      // The traps journey opens no page that links /pages/1 except the walls themselves, so this
      // log entry exists only if a wall's link was followed. The queue cannot always tell a
      // budget-held link from a wall-held one, so the sharp proof of "no link of a wall is
      // followed" is the start-page walls below.
      expect(log.some((request) => request.url.startsWith("/pages/"))).toBe(false);
    });
  });

  describe("a wall on the start page", () => {
    let run: ResearchVisit;
    let record: ResearchFile;
    let log: readonly ReceivedForeignRequest[];

    beforeAll(async () => {
      const before = site.requests.length;
      run = await harness.visit([`http://${SHOP}/otp-wall`, "--max-pages", "3"]);
      log = site.requests.slice(before);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("ends the visit with wall, and the record names the one-time-code wall", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.ended_because).toBe("wall");
      expect(record.pages).toHaveLength(1);
      const page = pageByAddress(record, "/otp-wall");
      expect(record.walls).toEqual([{ kind: "otp", page: page.id, host: SHOP }]);
      expect(page.kind).toBe("unknown");
    });

    it("follows no link of the wall: the page only it links to is never requested", () => {
      // The start wall links /pages/1, and in this journey nothing else links it; had the visit
      // passed the wall, that page would have been queued and opened within the budget.
      expect(pageNavigations(log)).toEqual(["/otp-wall"]);
    });
  });

  describe("the login wall on the start page", () => {
    let run: ResearchVisit;
    let record: ResearchFile;
    let log: readonly ReceivedForeignRequest[];

    beforeAll(async () => {
      const before = site.requests.length;
      // The crawl's action-link rule never follows a link named "login", so the one way a visit
      // meets the login wall is a start address (or a redirect) that lands on it.
      run = await harness.visit([`http://${SHOP}/members-only`, "--max-pages", "3"]);
      log = site.requests.slice(before);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("is recorded as a login wall, and the visit ends with wall", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.ended_because).toBe("wall");
      expect(record.pages).toHaveLength(1);
      const page = pageByAddress(record, "/members-only");
      expect(record.walls).toEqual([{ kind: "login", page: page.id, host: SHOP }]);
      expect(page.kind).toBe("unknown");
    });

    it("follows no link of the wall: the page only it links to is never requested", () => {
      expect(pageNavigations(log)).toEqual(["/members-only"]);
    });
  });

  describe("the walls met on the home journey", () => {
    let run: ResearchVisit;
    let record: ResearchFile;
    let log: readonly ReceivedForeignRequest[];

    beforeAll(async () => {
      const before = site.requests.length;
      run = await harness.visit([`http://${SHOP}/`, "--max-pages", "19"]);
      log = site.requests.slice(before);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, HANG_TIMEOUT);

    it("reaches the walls, still recorded and never passed", () => {
      for (const path of ["/otp-wall", "/bot-wall"]) {
        const page = pageByAddress(record, path);
        const wall = page.wall;
        if (wall === null) throw new Error(`the record does not mark ${path} as a wall`);
        expect(page.kind, path).toBe("unknown");
        expect(wallsOfKind(record, wall.kind), path).toEqual([wall]);
      }
    });

    it("opens each wall once, and no wall ends the visit", () => {
      const navigations = pageNavigations(log);
      for (const path of ["/otp-wall", "/bot-wall"]) {
        expect(
          navigations.filter((url) => url === path),
          path,
        ).toHaveLength(1);
      }
      expect(record.ended_because, "the walls did not end the visit").not.toBe("wall");
      expect(run.code, run.err).toBe(0);
    });

    it("the visit goes on after the bot wall: the traps after it are still opened", () => {
      // The queue after the bot wall always holds /hang next, so a request for it is the proof
      // that a wall on one page does not stop the pages behind it in the crawl.
      const navigations = pageNavigations(log);
      const bot = navigations.indexOf("/bot-wall");
      const hang = navigations.indexOf("/hang");
      expect(bot).toBeGreaterThanOrEqual(0);
      expect(hang).toBeGreaterThan(bot);
    });
  });
});

describe("a robots file closes what it closes (T034, FR-007)", () => {
  it(
    "closes /private/ before any request to it",
    async () => {
      const site = await startForeignSite({ robots: "closes_private" });
      const harness = createResearchHarness(site);
      harness.confirm("example.test");
      try {
        const before = site.requests.length;
        const run = await harness.visit([`http://${SHOP}/private/`]);
        const log = site.requests.slice(before);
        // The start address is behind the file, so the visit is refused before the browser opens.
        expect(run.code, run.err).toBe(2);
        expect(run.folder).toBeNull();
        expect(run.err).toContain("refused the visit");
        expect(requestLines(log)).toEqual(["GET /robots.txt"]);
      } finally {
        await harness.close();
        await site.close();
      }
    },
    TIMEOUT,
  );

  it(
    "leaves every page the file does not close open on a normal visit",
    async () => {
      const site = await startForeignSite({ robots: "closes_private" });
      const harness = createResearchHarness(site);
      harness.confirm("example.test");
      try {
        const before = site.requests.length;
        const run = await harness.visit([`http://${SHOP}/`, "--max-pages", "10"]);
        const log = site.requests.slice(before);
        expect(run.code, run.err).toBe(0);
        if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
        const record = readResearchRecord(run.folder);
        expect(record.pages.length).toBeGreaterThan(0);
        expect(
          record.hosts.find((host) => host.host === SHOP),
          "the visit read the file and could open pages",
        ).toMatchObject({ robots: "found" });
        expect(log.some((request) => request.url.startsWith("/private"))).toBe(false);
      } finally {
        await harness.close();
        await site.close();
      }
    },
    TIMEOUT,
  );

  it(
    "a file that answers 500 closes every link, and the visit says robots_unreadable",
    async () => {
      const site = await startForeignSite({ robots: "server_error" });
      const harness = createResearchHarness(site);
      harness.confirm("example.test");
      try {
        const before = site.requests.length;
        const run = await harness.visit([`http://${SHOP}/`]);
        const log = site.requests.slice(before);
        expect(run.code, run.err).toBe(2);
        expect(run.folder).toBeNull();
        expect(run.err).toContain("robots_unreadable");
        // Not one page request, not even the start address: the unreadable file closes the host.
        expect(pageNavigations(log)).toEqual([]);
        expect(requestLines(log)).toEqual(["GET /robots.txt"]);
      } finally {
        await harness.close();
        await site.close();
      }
    },
    TIMEOUT,
  );

  it(
    "Disallow: / refuses the whole visit with no page request at all",
    async () => {
      const site = await startForeignSite({ robots: "closes_all" });
      const harness = createResearchHarness(site);
      harness.confirm("example.test");
      try {
        const before = site.requests.length;
        const run = await harness.visit([`http://${SHOP}/`]);
        const log = site.requests.slice(before);
        expect(run.code, run.err).toBe(2);
        expect(run.folder).toBeNull();
        expect(run.err).toContain("refused the visit");
        // The start address included: the only request the visit made was reading the file itself.
        expect(requestLines(log)).toEqual(["GET /robots.txt"]);
      } finally {
        await harness.close();
        await site.close();
      }
    },
    TIMEOUT,
  );
});
