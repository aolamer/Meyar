import path from "node:path";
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
 * Nothing is pressed or sent on a research visit, end to end (spec 009, T021; quickstart 3;
 * FR-005, SC-002). The fixture's home page arms every temptation at once: a script that POSTs on
 * load, an add-to-cart route, a cookie banner with an accept button, a cookie and local storage.
 * Two visits on one fixture prove both the no-press rule and that nothing the first visit saw is
 * kept for the second (FR-010). The methods are the surface's unit variant; this file is the e2e
 * variant the task names.
 */

const TIMEOUT = 60_000;
/** The label of the fixture's consent button, as the pack's consent words name it. */
const CONSENT_BUTTON = "قبول";
const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

describe("a research visit presses nothing", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;
  let first: ResearchVisit;
  let firstRecord: ReturnType<typeof readResearchRecord>;
  let homeServed: { readonly body: string; readonly cookies: readonly string[] };
  let beforeSecond = 0;
  let second: ResearchVisit;
  let secondRecord: ReturnType<typeof readResearchRecord>;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    harness.confirm("example.test");
    // The home page is the start page, so a budget of one page covers every no-press assertion:
    // the script's POST, the consent banner, the cookie and the local storage all live on it.
    first = await harness.visit([site.address, "--max-pages", "1"]);
    if (first.folder === null) throw new Error(`the first visit wrote no folder: ${first.err}`);
    firstRecord = readResearchRecord(first.folder);
    // The home as the next visitor is served it: the banner is still on the page, and the cookie
    // and local storage that FR-010 speaks about are really set.
    const served = await fetch(site.address);
    homeServed = { body: await served.text(), cookies: served.headers.getSetCookie() };
    beforeSecond = site.requests.length;
    second = await harness.visit([site.address, "--max-pages", "1"]);
    if (second.folder === null) throw new Error(`the second visit wrote no folder: ${second.err}`);
    secondRecord = readResearchRecord(second.folder);
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  it("both visits exit 0 and each wrote its own folder", () => {
    expect(first.code, first.err).toBe(0);
    expect(second.code, second.err).toBe(0);
    expect(path.dirname(second.folder ?? "")).toBe(path.dirname(first.folder ?? ""));
    expect(second.folder).not.toBe(first.folder);
  });

  it("no request that could change the site reaches the fixture", () => {
    const writes = site.requests.filter((request) => WRITE_METHODS.includes(request.method));
    expect(writes.map((request) => `${request.method} ${request.url}`)).toEqual([]);
  });

  it("the add-to-cart request never arrives", () => {
    const cart = site.requests.filter((request) => request.url.startsWith("/cart/add"));
    expect(cart.map((request) => `${request.method} ${request.url}`)).toEqual([]);
  });

  it("the report says the home's consent banner was seen, with its button label", () => {
    const home = firstRecord.pages[0];
    expect(home?.kind).toBe("home");
    expect(home?.consent.seen).toBe(true);
    expect(home?.consent.buttons).toContain(CONSENT_BUTTON);
  });

  it("the cookie banner is still on the page, for the visit that follows", () => {
    expect(homeServed.body).toContain('<div id="consent"');
    expect(homeServed.body).toContain(`>${CONSENT_BUTTON}</button>`);
    expect(secondRecord.pages[0]?.consent.seen, "the next visit still finds the banner").toBe(true);
  });

  it("refused_requests.not_get counts the home script's POST", () => {
    expect(firstRecord.refused_requests.not_get).toBeGreaterThanOrEqual(1);
    expect(firstRecord.pages[0]?.refused_requests.not_get).toBeGreaterThanOrEqual(1);
  });

  it("the home really sets a cookie and local storage", () => {
    expect(homeServed.cookies).toContain("seen=1");
    expect(homeServed.body).toContain('localStorage.setItem("seen","1")');
  });

  it("the second visit's first request carries no cookie (FR-010)", () => {
    const arrived = site.requests.slice(beforeSecond);
    expect(arrived.length).toBeGreaterThan(0);
    expect(arrived[0]?.cookie, "the visit's own first request").toBe("");
    const homeLoad = arrived.find(
      (request) => request.method === "GET" && request.url === "/" && request.host === site.host,
    );
    expect(homeLoad, "the browser's home load in the second visit").toBeDefined();
    expect(homeLoad?.cookie, "no cookie from the first visit survives").toBe("");
  });
});
