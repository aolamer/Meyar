import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReceivedForeignRequest } from "../../fixtures/demo-store/src/foreign.js";
import type { ResearchFile } from "../../packages/checks/src/research/schema.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * The slow-down stop (spec 009, T037; FR-008). The fixture's /slow-down answers 429 with
 * Retry-After: 120. A visit that believes the site must open no further page of that host, record
 * one site_refused wall for it, never retry, never sleep the Retry-After away (the visit's own
 * budget is the limit), and still write its report. The traps queue /hang ahead of /slow-down, so
 * the 429 cannot close the host before the walls are met, and the visit's clock stays its own.
 */

const TIMEOUT = 60_000;
/** The traps journey crosses /hang first, whose load is cut off after twenty real seconds. */
const HANG_TIMEOUT = 150_000;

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

describe("the slow-down stop (T037)", () => {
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

  describe("a 429 with Retry-After on a path the visit reaches through the traps", () => {
    let run: ResearchVisit;
    let record: ResearchFile;
    let folder: string;
    let log: readonly ReceivedForeignRequest[];
    let elapsedMs: number;

    beforeAll(async () => {
      const before = site.requests.length;
      const startedAt = Date.now();
      // The budget is far above what the closed host will allow: after the 429 the remaining trap
      // links must be held back by the site's refusal, not by this budget.
      run = await harness.visit([`http://${SHOP}/traps`, "--max-pages", "8"]);
      elapsedMs = Date.now() - startedAt;
      log = site.requests.slice(before);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      folder = run.folder;
      record = readResearchRecord(folder);
    }, HANG_TIMEOUT);

    it("still writes its report, and the visit itself is not a failure", () => {
      expect(run.code, run.err).toBe(0);
      // The 429 closed the host and emptied the queue: the visit says the site's slow-down ended it.
      expect(record.ended_because).toBe("site_refused");
      expect(fs.existsSync(path.join(folder, "research.json"))).toBe(true);
      expect(fs.existsSync(path.join(folder, "research.html"))).toBe(true);
    });

    it("records one site_refused wall for the host that answered 429", () => {
      const page = pageByAddress(record, "/slow-down");
      // A refused page is not passed, so it is never classified as content.
      expect(page.kind).toBe("unknown");
      expect(page.wall).toEqual({ kind: "site_refused", page: page.id, host: SHOP });
      expect(
        record.walls.filter((wall) => wall.kind === "site_refused"),
        "exactly one slow-down wall",
      ).toEqual([{ kind: "site_refused", page: page.id, host: SHOP }]);
    });

    it("asks for /slow-down exactly once, and never retries it", () => {
      expect(log.filter((request) => request.url === "/slow-down")).toHaveLength(1);
    });

    it("opens no further page of the closed host, and no other host either", () => {
      // The page order itself: every trap the crawl queued was either opened before the 429 or
      // never requested at all — /hang is the one request the visit abandoned, so it is kept out
      // of the comparison while its position before /slow-down is still pinned by this list.
      // (The login trap is named /members-only because the action-link rule never follows a link named "login", so it would be
      // absent from any crawl that only follows links; that is walls-test business, not this
      // stop's.)
      const withoutHang = pageNavigations(log).filter((url) => url !== "/hang");
      expect(withoutHang).toEqual([
        "/traps",
        "/members-only",
        "/otp-wall",
        "/bot-wall",
        "/to-loopback",
        "/to-other-domain",
        "/slow-down",
      ]);
      const at = log.findIndex((request) => request.url === "/slow-down");
      expect(pageNavigations(log.slice(at + 1)), "nothing is requested after the 429").toEqual([]);
      // What the fixture can show of other hosts: the only one it links (blog.shop.example.test)
      // hangs off the home page, which the closed shop host now holds back in the queue, so after
      // the 429 the visit cannot reach another host at all. The closure is per host; another host
      // is unaffected exactly as far as the visit may still reach it — here, not at all.
      // The traps page links home last, after the 429: the closed host holds that link back.
      const home = record.skipped.kept.find((entry) => entry.address === `http://${SHOP}/`);
      expect(home, "the closed host holds back its home link").toBeDefined();
      expect(home?.reason).toBe("robots");
    });

    it("never sleeps through the Retry-After of 120 seconds", () => {
      expect(elapsedMs, `the visit took ${elapsedMs} ms`).toBeLessThan(90_000);
    });
  });

  describe("a start page that answers 429", () => {
    let run: ResearchVisit;
    let record: ResearchFile;
    let folder: string;
    let log: readonly ReceivedForeignRequest[];
    let elapsedMs: number;

    beforeAll(async () => {
      const before = site.requests.length;
      const startedAt = Date.now();
      run = await harness.visit([`http://${SHOP}/slow-down`, "--max-pages", "3"]);
      elapsedMs = Date.now() - startedAt;
      log = site.requests.slice(before);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      folder = run.folder;
      record = readResearchRecord(folder);
    }, TIMEOUT);

    it("opens nothing but the refused start, records it, and exits 2", () => {
      expect(run.code, run.err).toBe(2);
      expect(record.ended_because).toBe("site_refused");
      expect(record.pages).toHaveLength(1);
      const page = pageByAddress(record, "/slow-down");
      expect(record.walls).toEqual([{ kind: "site_refused", page: page.id, host: SHOP }]);
      expect(pageNavigations(log)).toEqual(["/slow-down"]);
      expect(log.filter((request) => request.url === "/slow-down")).toHaveLength(1);
    });

    it("still writes its folder, and does not sleep the Retry-After", () => {
      expect(fs.existsSync(path.join(folder, "research.json"))).toBe(true);
      expect(elapsedMs, `the visit took ${elapsedMs} ms`).toBeLessThan(30_000);
    });
  });
});
