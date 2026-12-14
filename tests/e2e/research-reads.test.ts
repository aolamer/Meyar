import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
 * Read `POST`s of a research visit (spec 011, T012 and T019), end to end: the foreign shop's pages load their products by
 * `POST`, and the shop's request log says what reached it.
 */

const TIMEOUT = 90_000;
const PAGE = "http://shop.example.test";

interface Visited {
  readonly run: ResearchVisit;
  readonly record: ResearchFile;
  /** The requests that reached the fixture during this visit that were not a `GET` or a `HEAD`. */
  readonly writes: readonly string[];
  /** Every request of this visit, as `METHOD path`. */
  readonly all: readonly string[];
}

describe("read POSTs of a research visit", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;

  beforeAll(async () => {
    site = await startForeignSite({ robots: "closes_private" });
    harness = createResearchHarness(site);
    harness.confirm("example.test");
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  async function visit(path: string, ...options: string[]): Promise<Visited> {
    const before = site.requests.length;
    const run = await harness.visit([`${PAGE}${path}`, ...options]);
    expect(run.folder, run.err).not.toBeNull();
    const all = site.requests
      .slice(before)
      .map((request) => `${request.method} ${request.url.split("?")[0]}`);
    return {
      run,
      record: readResearchRecord(run.folder as string),
      writes: all.filter((line) => !/^(?:GET|HEAD) /u.test(line)),
      all,
    };
  }

  const startPage = (record: ResearchFile) => {
    const page = record.pages[0];
    if (page === undefined) throw new Error("the visit opened no page");
    return page;
  };

  const productReached = (record: ResearchFile): boolean =>
    record.reach.some((row) => row.kind === "product" && row.reached);

  it(
    "reads a catalogue its page loads by GraphQL, and follows its products",
    async () => {
      const { record, writes } = await visit("/category/post", "--max-pages", "3");
      const page = startPage(record);
      expect(page.kind).toBe("category");
      expect(page.read_posts).toEqual([
        { host: "shop.example.test", path: "/graphql", entry: "graphql-query" },
      ]);
      expect(productReached(record)).toBe(true);
      // The visit goes on to the other pages, whose reads are searches.
      const reads = ["POST /graphql", "POST /multi_search", "POST /1/indexes/*/queries"];
      expect(writes.filter((line) => !reads.includes(line))).toEqual([]);
      expect(record.read_posts).toMatchObject({ allowed: true, per_page: 20, per_visit: 200 });
      expect(record.read_posts?.sent).toBe(writes.length);
      expect(record.egress).toBe("checked");
    },
    TIMEOUT,
  );

  it(
    "shows none of it with --no-read-posts, and sends no POST",
    async () => {
      const { run, record, writes } = await visit(
        "/category/post",
        "--max-pages",
        "3",
        "--no-read-posts",
        "--lang",
        "en",
      );
      expect(startPage(record).kind).not.toBe("category");
      expect(productReached(record)).toBe(false);
      expect(writes).toEqual([]);
      expect(record.read_posts).toMatchObject({ allowed: false, sent: 0 });
      expect(run.out).toContain("No read POST was sent.");
      expect(run.out).toContain("refused (--no-read-posts)");
      expect(record.refused_requests.not_get).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    "reads a search on a vendor's host and on the shop's own",
    async () => {
      const { record, writes } = await visit("/search/post", "--max-pages", "3");
      const entries = (startPage(record).read_posts ?? []).map((read) => [read.host, read.entry]);
      expect(entries.sort()).toEqual([
        ["fixture-dsn.algolia.net", "algolia-search"],
        ["shop.example.test", "typesense-search"],
      ]);
      expect(productReached(record)).toBe(true);
      expect([...writes].sort()).toEqual(["POST /1/indexes/*/queries", "POST /multi_search"]);
    },
    TIMEOUT,
  );

  it(
    "refuses everything that says it does something, each under its reason",
    async () => {
      const { record, writes } = await visit("/refusals/post", "--max-pages", "1");
      // One query is a read; nothing else arrives.
      expect(writes).toEqual(["POST /graphql"]);
      expect(startPage(record).refused_requests).toEqual({
        // cart, newsletter, mutation, addToCart, mixed, persisted, robots-closed, PUT, PATCH, DELETE, beacon
        not_get: 11,
        not_public: 0,
        off_scope: 0,
        // too long, binary, a content type no entry reads
        body_unreadable: 3,
        read_cap: 0,
        bypassed: 0,
      });
      expect(record.read_posts?.sent).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "stops at the page's cap",
    async () => {
      const { run, record, writes } = await visit("/reads/post", "--max-pages", "1");
      expect(writes).toHaveLength(20);
      expect(startPage(record).refused_requests.read_cap).toBe(1);
      expect(startPage(record).read_posts).toHaveLength(20);
      expect(record.read_posts?.sent).toBe(20);
      const html = fs.readFileSync(path.join(run.folder as string, "research.html"), "utf8");
      expect(html).toContain("GraphQL catalogue query");
      expect(html).toContain("a cap on read requests was reached");
    },
    TIMEOUT,
  );

  it(
    "judges a redirected read again, and follows a 303 only as a GET",
    async () => {
      const { record, writes, all } = await visit("/redirect/post", "--max-pages", "1");
      expect(writes).toEqual([
        "POST /redirect/again/graphql",
        "POST /graphql",
        "POST /redirect/write/graphql",
        "POST /redirect/page/graphql",
      ]);
      expect(all).not.toContain("POST /api/save");
      expect(all).toContain("GET /redirect/target");
      expect(startPage(record).refused_requests.not_get).toBe(1);
      expect(record.read_posts?.sent).toBe(4);
    },
    TIMEOUT,
  );
});
