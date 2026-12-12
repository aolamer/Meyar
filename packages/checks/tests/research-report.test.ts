import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  RESEARCH_HTML,
  researchSummaryLines,
  writeResearchReport,
} from "../src/research/report.js";
import {
  findForbiddenKey,
  RESEARCH_FILE,
  type ResearchFile,
  ResearchFileSchema,
} from "../src/research/schema.js";
import {
  NO_PICTURES_KEPT,
  NOT_REACHED,
  NOT_YOUR_SITE,
  RESEARCH_LABEL,
  UNTRUSTED_TEXT_NOTE,
  WALL_LABEL,
} from "../src/research/text.js";
import { parsePathRecord } from "../src/run/path.js";

const HOST = "shop.example.test";

type ObservedPage = ResearchFile["pages"][number];

function newFolder(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "meyar-"));
}

function startPage(): ObservedPage {
  return {
    id: "p1",
    address: `https://${HOST}/`,
    host: HOST,
    kind: "home",
    kind_basis: "path:/",
    steps_from_start: 0,
    links_to: ["p2"],
    links_out: { off_site: 0, robots: 0, variant: 0, action: 0, file: 0, never: 0, budget: 0 },
    wall: null,
    refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
    tracking: ["gtag"],
    own_calls: [{ host: HOST, path: "/api/cart" }],
    consent: { seen: true, buttons: ["Accept all"] },
    picture: null,
    title: "A shop",
  };
}

function productPage(): ObservedPage {
  return {
    id: "p2",
    address: `https://${HOST}/product/1`,
    host: HOST,
    kind: "product",
    kind_basis: "path:product",
    steps_from_start: 1,
    links_to: [],
    links_out: { off_site: 0, robots: 0, variant: 0, action: 0, file: 0, never: 0, budget: 0 },
    wall: null,
    refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
    tracking: [],
    own_calls: [],
    consent: { seen: false, buttons: [] },
    picture: null,
    title: "A product",
  };
}

/** A complete, valid visit record: two opened pages and the kinds that were not reached. */
function baseRecord(): ResearchFile {
  return {
    schema: 1,
    tool_version: "0.2.0",
    label: { en: RESEARCH_LABEL.en, ar: RESEARCH_LABEL.ar },
    profile: null,
    own_site_hint: false,
    user_agent: "Mozilla/5.0 (X11; Linux x86_64) Meyar/0.2.0",
    address: `https://${HOST}/`,
    host: HOST,
    scope: { domain: "example.test", shared_platform: false },
    confirmation: { date: "2026-12-01", valid_until: "2026-12-31" },
    started: "2026-12-10T09:00:00.000Z",
    ended: "2026-12-10T09:00:34.000Z",
    ended_because: "done",
    budgets: {
      pages: 25,
      minutes: 6,
      pause_ms: 2000,
      page_timeout_ms: 20000,
      ceilings: { pages: 60, minutes: 15 },
    },
    pictures: "deleted",
    hosts: [{ host: HOST, robots: "found", pages: 2 }],
    subresource_hosts: ["cdn.example.test"],
    pages: [startPage(), productPage()],
    reach: [
      { kind: "home", reached: true, first_page: "p1", steps: 0 },
      { kind: "category", reached: false, first_page: null, steps: 0 },
      { kind: "product", reached: true, first_page: "p2", steps: 1 },
      { kind: "search", reached: false, first_page: null, steps: 0 },
      { kind: "cart", reached: false, first_page: null, steps: 0 },
      { kind: "checkout", reached: false, first_page: null, steps: 0 },
      { kind: "content", reached: false, first_page: null, steps: 0 },
    ],
    walls: [],
    skipped: { kept: [], total: 0 },
    refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
    stories: null,
  };
}

/** A copy of the record with one key added to its first page (a forbidden key at depth). */
function withPageKey(record: ResearchFile, key: string, value: unknown): ResearchFile {
  const pages = record.pages.map((page) => ({ ...page }));
  const first = pages[0];
  if (first !== undefined) (first as Record<string, unknown>)[key] = value;
  return { ...record, pages };
}

/** A record with everything the report can show: a wall, stories, kept pictures, a skipped link. */
function richRecord(): ResearchFile {
  const base = baseRecord();
  const pages: ObservedPage[] = base.pages.map((page) =>
    page.id === "p1"
      ? { ...page, picture: "p1.png" }
      : { ...page, wall: { kind: "bot", page: "p2", host: HOST } },
  );
  return {
    ...base,
    pictures: "kept",
    pages,
    walls: [{ kind: "bot", page: "p2", host: HOST }],
    skipped: {
      kept: [{ from: "p1", address: "https://elsewhere.test/", reason: "off_site", via: "link" }],
      total: 3,
    },
    stories: {
      file: "research-stories.json",
      label: { en: "A model's opinion, not a result", ar: "رأي نموذج، وليس نتيجة" },
    },
  };
}

async function writeHtml(record: ResearchFile, lang: "ar" | "en"): Promise<string> {
  const folder = newFolder();
  await writeResearchReport({ record, folder, lang });
  return fs.readFileSync(path.join(folder, RESEARCH_HTML), "utf8");
}

describe("writeResearchReport", () => {
  it("writes research.json, research.html and path.json; the record round-trips", async () => {
    const folder = newFolder();
    const record = baseRecord();
    await writeResearchReport({ record, folder, lang: "en" });
    expect(fs.readdirSync(folder).sort()).toEqual(["path.json", RESEARCH_HTML, RESEARCH_FILE]);
    expect(JSON.parse(fs.readFileSync(path.join(folder, RESEARCH_FILE), "utf8"))).toEqual(record);
  });

  it("the duty section says the report is not legal advice and is not to be committed or published", async () => {
    const folder = newFolder();
    await writeResearchReport({ record: baseRecord(), folder, lang: "en" });
    const html = fs.readFileSync(path.join(folder, RESEARCH_HTML), "utf8");
    expect(html).toContain("not legal advice");
    expect(html).toContain("Do not commit or publish what the visit writes.");
    expect(html).toContain("لا تُضِف ما كتبته الزيارة إلى git ولا تنشره.");
  });

  it("path.json is the explorer's record, in the order the walk over links_to gives", async () => {
    const folder = newFolder();
    const p3: ObservedPage = { ...productPage(), id: "p3", kind: "product", steps_from_start: 1 };
    const p2: ObservedPage = { ...productPage(), id: "p2", kind: "category", steps_from_start: 1 };
    const p4: ObservedPage = { ...productPage(), id: "p4", kind: "content", steps_from_start: 1 };
    const record: ResearchFile = {
      ...baseRecord(),
      pages: [{ ...startPage(), links_to: ["p3", "p2"] }, p3, p2, p4],
    };
    await writeResearchReport({ record, folder, lang: "en" });
    const parsed = parsePathRecord(fs.readFileSync(path.join(folder, "path.json"), "utf8"));
    expect(parsed).toEqual({
      version: "1.0",
      platform: "web",
      startedAt: record.started,
      screens: [
        {
          id: "p1",
          scenario: "research",
          page: "home",
          picture: null,
          size: null,
          contactTyped: false,
        },
        {
          id: "p3",
          scenario: "research",
          page: "product",
          picture: null,
          size: null,
          contactTyped: false,
        },
        {
          id: "p2",
          scenario: "research",
          page: "category",
          picture: null,
          size: null,
          contactTyped: false,
        },
        {
          id: "p4",
          scenario: "research",
          page: "content",
          picture: null,
          size: null,
          contactTyped: false,
        },
      ],
      presses: [],
    });
  });

  it("a hostile page title is escaped and never becomes markup, under the untrusted note", async () => {
    const base = baseRecord();
    const pages = base.pages.map((page) =>
      page.id === "p1" ? { ...page, title: "<script>alert(1)</script>" } : page,
    );
    const html = await writeHtml({ ...base, pages }, "en");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)");
    expect(html.indexOf(UNTRUSTED_TEXT_NOTE.en)).toBeLessThan(html.indexOf("&lt;script&gt;"));
  });

  it("loads nothing from the network", async () => {
    const html = await writeHtml(richRecord(), "en");
    expect(html).not.toContain("<script src");
    expect(html).not.toContain("<link");
    expect(html).not.toContain('src="http');
    expect(html).not.toContain('href="http');
    // The only scheme in the file is inside the escaped text of the site's own addresses.
    expect(html).toContain("https://shop.example.test/");
  });

  it("the label is above the fold, with the site, the date and the not-your-site words", async () => {
    const html = await writeHtml(baseRecord(), "en");
    const firstSection = html.indexOf("<section");
    expect(firstSection).toBeGreaterThan(-1);
    for (const text of [
      RESEARCH_LABEL.en,
      RESEARCH_LABEL.ar,
      HOST,
      "2026-12-10",
      NOT_YOUR_SITE.en,
      NOT_YOUR_SITE.ar,
    ]) {
      const at = html.indexOf(text);
      expect(at, text).toBeGreaterThan(-1);
      expect(at, text).toBeLessThan(firstSection);
    }
  });

  it("a kind with no opened page says it was not reached, never that the site has none", async () => {
    const html = await writeHtml(baseRecord(), "en");
    expect(html).toContain(NOT_REACHED.en);
    expect(html).toContain(NOT_REACHED.ar);
    expect(html).not.toContain("has no");
  });

  it("a record with a forbidden key is rejected, and nothing is written", async () => {
    const poisoned = { ...baseRecord(), pass: true } as ResearchFile;
    expect(ResearchFileSchema.safeParse(poisoned).success).toBe(false);
    expect(findForbiddenKey(poisoned)).toBe("pass");
    const folder = newFolder();
    await expect(writeResearchReport({ record: poisoned, folder, lang: "en" })).rejects.toThrow(
      /forbidden/,
    );
    expect(fs.readdirSync(folder)).toEqual([]);

    const deep = withPageKey(baseRecord(), "verdict", "bad");
    expect(ResearchFileSchema.safeParse(deep).success).toBe(false);
    expect(findForbiddenKey(deep)).toBe("pages[0].verdict");
    const deepFolder = newFolder();
    await expect(
      writeResearchReport({ record: deep, folder: deepFolder, lang: "en" }),
    ).rejects.toThrow();
    expect(fs.readdirSync(deepFolder)).toEqual([]);
  });

  it("no element's text is exactly a verdict word", async () => {
    const exact = />[^\S\r\n]*(pass|fail|score|grade|rank)[^\S\r\n]*</iu;
    expect(exact.test(await writeHtml(baseRecord(), "en"))).toBe(false);
    expect(exact.test(await writeHtml(richRecord(), "ar"))).toBe(false);
  });

  it("the Arabic report carries dir=rtl, the English one ltr", async () => {
    expect(await writeHtml(baseRecord(), "ar")).toContain('<html lang="ar" dir="rtl">');
    expect(await writeHtml(baseRecord(), "en")).toContain('<html lang="en" dir="ltr">');
  });

  it("kept pictures are named relatively; deleted says none were kept", async () => {
    const base = baseRecord();
    const pages = base.pages.map((page) =>
      page.id === "p1" ? { ...page, picture: "p1.png" } : page,
    );
    const kept = await writeHtml({ ...base, pictures: "kept", pages }, "en");
    expect(kept).toContain('<img src="evidence/p1.png"');
    expect(kept).not.toContain("data:image");
    expect(kept).toContain(NO_PICTURES_KEPT.en);
    const deleted = await writeHtml(base, "en");
    expect(deleted).not.toContain("<img");
    expect(deleted).toContain(NO_PICTURES_KEPT.en);

    const hostile = base.pages.map((page) =>
      page.id === "p1" ? { ...page, picture: "../../escape.png" } : page,
    );
    const escaped = await writeHtml({ ...base, pictures: "kept", pages: hostile }, "en");
    expect(escaped).not.toContain('src="evidence/..');
    expect(escaped).toContain(NO_PICTURES_KEPT.en);
  });

  it("the summary lines follow contracts/cli.md, in both languages", () => {
    const lines = researchSummaryLines(baseRecord(), "en");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      "Visited shop.example.test in 34s: 2 pages opened (budget 25), no links not followed.",
    );
    expect(lines[1]).toContain("home 0 steps");
    expect(lines[1]).toContain("product 1 step");
    expect(lines[1]).toContain("cart not reached");
    expect(lines[2]).toBe(
      "Walls: none. Refused requests that could change the site: 0. Pictures: deleted.",
    );
    expect(lines[3]).toBe("Every line above was observed from public pages by an automated visit.");

    const arabic = researchSummaryLines(baseRecord(), "ar");
    expect(arabic).toHaveLength(4);
    expect(arabic[1]).toContain(NOT_REACHED.ar);
    expect(arabic[3]).toContain("مُلاحَظ من صفحات عامة بزيارة آلية");

    const walled: ResearchFile = {
      ...baseRecord(),
      walls: [{ kind: "login", page: "p2", host: HOST }],
    };
    expect(researchSummaryLines(walled, "en")[2]).toContain(`Walls: ${WALL_LABEL.login.en}.`);
  });
});
