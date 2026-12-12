import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * The budgets of a research visit (spec 009, T036; quickstart 9; FR-008, SC-001): the default
 * visit stops at its page budget on the hundred-page fixture, values above the ceilings are
 * refused without a visit, a smaller budget stops earlier, and a page that never answers is cut
 * off at the page timeout while the visit goes on.
 */

const TIMEOUT = 60_000;
/** No seam shortens the page timeout through the CLI, so the real twenty seconds run here. */
const HANG_TIMEOUT = 90_000;
const CHAIN_START = "http://shop.example.test/pages/1";

/** The number of a page id ("p4" is the fourth page), for order assertions. */
function pageIndex(id: string): number {
  return Number(id.slice(1));
}

describe("the budgets of a research visit (T036)", () => {
  let site: ForeignSite;
  /** One harness per visit: each reads back the one folder its own report directory holds. */
  const harnesses: ResearchHarness[] = [];

  const newHarness = (): ResearchHarness => {
    const harness = createResearchHarness(site);
    harnesses.push(harness);
    return harness;
  };

  beforeAll(async () => {
    site = await startForeignSite();
  }, TIMEOUT);

  afterAll(async () => {
    for (const harness of harnesses) await harness.close();
    await site.close();
  });

  describe("the default budget on the hundred-page chain", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      run = await harness.visit([CHAIN_START]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("exits 0 and records the default budgets", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.budgets.pages).toBe(25);
      expect(record.budgets.minutes).toBe(6);
      expect(record.budgets.ceilings).toEqual({ pages: 60, minutes: 15 });
    });

    // Quickstart 9 expects the default visit to stop at its 25-page budget. On this fixture the
    // chain reaches the traps (every content page links the home, the home links /traps), and the
    // /slow-down trap's 429 closes the host for the rest of the visit, so the crawl ends `done`
    // at 20 pages. Left failing on purpose: the finding is T039's material.
    it("ends at the 25-page budget with budget_pages", () => {
      expect(record.ended_because).toBe("budget_pages");
      expect(record.pages).toHaveLength(25);
    });
  });

  describe("values above the ceilings are refused, not clamped", () => {
    it("--max-pages 61 exits 2, writes no folder and makes no request", async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      const before = site.requests.length;
      const run = await harness.visit([CHAIN_START, "--max-pages", "61"]);
      expect(run.code).toBe(2);
      expect(run.folder).toBeNull();
      expect(run.err).toContain("1 to 60");
      expect(site.requests.length, "requests the refusal made").toBe(before);
    });

    it("--max-minutes 16 exits 2, writes no folder and makes no request", async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      const before = site.requests.length;
      const run = await harness.visit([CHAIN_START, "--max-minutes", "16"]);
      expect(run.code).toBe(2);
      expect(run.folder).toBeNull();
      expect(run.err).toContain("1 to 15");
      expect(site.requests.length, "requests the refusal made").toBe(before);
    });
  });

  describe("a smaller page budget", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      run = await harness.visit([CHAIN_START, "--max-pages", "5"]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("exits 0 and stops at the five pages it was given", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.pages).toHaveLength(5);
      expect(record.ended_because).toBe("budget_pages");
      expect(record.budgets.pages).toBe(5);
    });
  });

  describe("a page that never answers", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      run = await harness.visit(["http://shop.example.test/traps", "--max-pages", "6"]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, HANG_TIMEOUT);

    it("exits 0 and cuts the hanging page off at the page timeout", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.budgets.page_timeout_ms).toBe(20_000);
      const timeoutWall = record.walls.find((wall) => wall.kind === "timeout");
      expect(timeoutWall, "a timeout wall was recorded").toBeDefined();
      const hung = record.pages.find((page) => page.id === timeoutWall?.page);
      expect(hung?.address).toBe("http://shop.example.test/hang");
    });

    it("the visit goes on to the page after the hang", () => {
      const timeoutWall = record.walls.find((wall) => wall.kind === "timeout");
      expect(timeoutWall).toBeDefined();
      const hungAt = pageIndex(timeoutWall?.page ?? "p0");
      const after = record.pages.filter((page) => pageIndex(page.id) > hungAt);
      expect(after.map((page) => page.address)).toContain("http://shop.example.test/slow-down");
    });
  });
});
