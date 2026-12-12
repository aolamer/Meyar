import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findForbiddenKey } from "../../packages/checks/src/research/schema.js";
import {
  NO_VERDICT_NOT_YOURS,
  NOT_YOUR_SITE,
  profileLine,
  RESEARCH_LABEL,
} from "../../packages/checks/src/research/text.js";
import {
  checksVersion,
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * The journey map of a public site, end to end (spec 009, T019; quickstart 1; SC-001, SC-005,
 * SC-009). The fixture is visited exactly as `meyar research` visits a site: the real policy, the
 * real Chromium, a short page budget and no pause between loads.
 */

const TIMEOUT = 60_000;

describe("a research journey map of the foreign fixture", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;
  let run: ResearchVisit;
  let record: ReturnType<typeof readResearchRecord>;
  let html: string;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    harness.confirm("example.test");
    run = await harness.visit([site.address, "--max-pages", "14"]);
    if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
    record = readResearchRecord(run.folder);
    html = fs.readFileSync(path.join(run.folder, "research.html"), "utf8");
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  it("exits 0 and writes research.json and research.html in the visit folder", () => {
    expect(run.code, run.err).toBe(0);
    expect(fs.existsSync(path.join(run.folder ?? "", "research.json"))).toBe(true);
    expect(fs.existsSync(path.join(run.folder ?? "", "research.html"))).toBe(true);
  });

  it("pages carry kinds, and reach has steps for home, category, product and search", () => {
    expect(record.pages.length).toBeGreaterThan(0);
    const rowOf = (kind: string) => record.reach.find((row) => row.kind === kind);
    expect(rowOf("home")).toMatchObject({ reached: true, steps: 0 });
    expect(rowOf("category")).toMatchObject({ reached: true, steps: 1 });
    expect(rowOf("search")).toMatchObject({ reached: true, steps: 1 });
    expect(rowOf("product"), "the product page, through the category").toMatchObject({
      reached: true,
    });
    expect(rowOf("product")?.steps).toBeGreaterThan(0);
    expect(rowOf("cart")).toMatchObject({ reached: false });
    expect(rowOf("checkout")).toMatchObject({ reached: false });
  });

  it("the cart and the checkout are not reached by following links", () => {
    // The store links its cart and checkout, but their link words are actions, so a visit that
    // only follows links never opens them (the demo's cart is reached by a button).
    for (const kind of ["cart", "checkout"] as const) {
      const row = record.reach.find((entry) => entry.kind === kind);
      expect(row?.reached, kind).toBe(false);
      expect(row?.first_page, kind).toBeNull();
    }
  });

  it("carries the label in both languages in the JSON, above the fold in the HTML", () => {
    expect(record.label).toEqual(RESEARCH_LABEL);
    const fold = html.indexOf("<section>");
    expect(fold).toBeGreaterThan(0);
    expect(html.indexOf(RESEARCH_LABEL.en)).toBeGreaterThanOrEqual(0);
    expect(html.indexOf(RESEARCH_LABEL.en)).toBeLessThan(fold);
    expect(html.indexOf(RESEARCH_LABEL.ar)).toBeGreaterThanOrEqual(0);
    expect(html.indexOf(RESEARCH_LABEL.ar)).toBeLessThan(fold);
  });

  it("holds no key that would make it a verdict", () => {
    expect(findForbiddenKey(record)).toBeNull();
  });

  it("the first screen names the site, the date and a site that is not yours", () => {
    const firstScreen = html.slice(0, html.indexOf("<section>"));
    expect(firstScreen).toContain(record.host);
    expect(firstScreen).toContain(record.started.slice(0, 10));
    expect(firstScreen).toContain(NOT_YOUR_SITE.en);
  });

  it("lists the fixture's own GET under own_calls, with no query", () => {
    const home = record.pages.find((page) => page.kind === "home");
    expect(home?.own_calls).toContainEqual({ host: site.host, path: "/api/products" });
    for (const page of record.pages) {
      for (const call of page.own_calls) {
        expect(call.path.includes("?"), call.path).toBe(false);
      }
    }
  });

  it("the POST the home page fires never reaches the fixture", () => {
    expect(site.requests.some((request) => request.method === "POST")).toBe(false);
  });

  it("states the profile line, not legal advice, and no pass, fail or score", () => {
    expect(html).toContain(profileLine(null).en);
    // The page escapes every sentence it states (an apostrophe becomes &#39;), so the duty
    // sentence is asserted by its stable middle words.
    expect(html).toContain("not legal advice");
    expect(html).toContain(NO_VERDICT_NOT_YOURS.en);
  });

  it("announces Meyar/<version> in the report and in the fixture's log", () => {
    const tail = `Meyar/${checksVersion()}`;
    expect(record.user_agent.endsWith(` ${tail}`)).toBe(true);
    for (const request of site.requests) {
      expect(request.userAgent.endsWith(tail), `${request.method} ${request.url}`).toBe(true);
    }
  });

  it("holds neither the cookie nor the localStorage the fixture sets", () => {
    const json = JSON.stringify(record);
    expect(json).not.toContain("seen=1");
    expect(json).not.toContain("localStorage");
    expect(html).not.toContain("seen=1");
  });
});
