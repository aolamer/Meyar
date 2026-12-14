import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  RESEARCH_HTML,
  researchSummaryLines,
  writeResearchReport,
} from "../src/research/report.js";
import { type ResearchFile, ResearchFileSchema } from "../src/research/schema.js";

/*
 * What a report says of read `POST`s and of the egress point (spec 011, T018), in the page and in the terminal summary.
 */

const OLD = ResearchFileSchema.parse(
  JSON.parse(
    fs.readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "fixtures/research-0-4-0/research.json",
      ),
      "utf8",
    ),
  ),
);

function withReads(sent: number): ResearchFile {
  const [first, ...rest] = OLD.pages;
  if (first === undefined) throw new Error("the fixture holds no page");
  return {
    ...OLD,
    read_posts: { allowed: true, per_page: 20, per_visit: 200, sent },
    egress: "checked",
    refused_requests: { ...OLD.refused_requests, read_cap: 2, body_unreadable: 1, bypassed: 0 },
    pages: [
      {
        ...first,
        read_posts:
          sent === 0
            ? []
            : [{ host: "a.algolia.net", path: "/1/indexes/*/queries", entry: "algolia-search" }],
        read_posts_more: sent === 0 ? 0 : 3,
      },
      ...rest,
    ],
  };
}

async function page(record: ResearchFile): Promise<string> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-reads-"));
  try {
    await writeResearchReport({ record, folder, lang: "en" });
    return fs.readFileSync(path.join(folder, RESEARCH_HTML), "utf8");
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

describe("a report with reads", () => {
  it("lists a page's reads with their entry's name, both languages, and how many more", async () => {
    const html = await page(withReads(4));
    expect(html).toContain("Read requests (POST)");
    expect(html).toContain("طلبات القراءة (POST)");
    expect(html).toContain("a.algolia.net");
    expect(html).toContain("/1/indexes/*/queries");
    expect(html).toContain("Algolia search");
    expect(html).toContain("and 3 more");
    expect(html).toContain("Read requests sent");
  });

  it("names each refusal reason in both languages, and the egress line", async () => {
    const html = await page(withReads(4));
    expect(html).toContain("a cap on read requests was reached");
    expect(html).toContain("a request body that could not be read");
    expect(html).toContain("a request that did not pass the egress point");
    expect(html).toContain("بلغت طلبات القراءة حدّها");
    expect(html).toContain("Every connection was checked by the egress point when it was made.");
  });

  it("says when no read POST was sent", async () => {
    const html = await page(withReads(0));
    expect(html).toContain("No read POST was sent.");
    expect(researchSummaryLines(withReads(0), "en").join("\n")).toContain("No read POST was sent.");
  });

  it("says the totals in the terminal summary, in either language", () => {
    const lines = researchSummaryLines(withReads(4), "en");
    expect(lines).toContain(
      "Read requests (POST) sent: 4. Refused at a cap: 2 (read_cap). Refused unread: 1 (body_unreadable).",
    );
    expect(researchSummaryLines(withReads(4), "ar").join("\n")).toContain("read_cap");
  });

  it("says nothing of reads for a file written before them", async () => {
    const html = await page(OLD);
    expect(html).not.toContain("Read requests (POST)");
    expect(html).not.toContain("egress point when it was made");
    expect(researchSummaryLines(OLD, "en").join("\n")).not.toContain("Read request");
  });
});
