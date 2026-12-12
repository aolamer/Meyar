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
 * Tracking in a research visit (spec 009, FR-010 and FR-012): the pages' tracking requests are
 * blocked and recorded by name, never sent; the site's own first-party tag cannot POST either.
 */

const TIMEOUT = 90_000;

describe("tracking requests of the pages a research visit reads", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;
  let run: ResearchVisit;
  let record: ReturnType<typeof readResearchRecord>;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    harness.confirm("example.test");
    run = await harness.visit([site.address, "--max-pages", "14"]);
    if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
    record = readResearchRecord(run.folder);
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  it("sends no tracking request to any platform: the sink receives nothing", () => {
    expect(run.code, run.err).toBe(0);
    expect(site.trackingHits()).toBe(0);
  });

  it("sends nothing to the platforms the home page calls", () => {
    const toPlatforms = site.requests.filter(
      (request) =>
        request.host === "www.google-analytics.com" || request.host === "www.facebook.com",
    );
    expect(toPlatforms, JSON.stringify(toPlatforms)).toEqual([]);
  });

  it("names the tracking services of the pages that carry tags", () => {
    const names = new Set(record.pages.flatMap((page) => page.tracking));
    expect(names.size, JSON.stringify(record.pages.map((page) => page.tracking))).toBeGreaterThan(
      0,
    );
  });

  it("lets no POST reach the site, the first-party tag's included", () => {
    const posts = site.requests.filter(
      (request) => request.method !== "GET" && request.method !== "HEAD",
    );
    expect(posts, JSON.stringify(posts)).toEqual([]);
    expect(record.refused_requests.not_get).toBeGreaterThan(0);
  });
});
