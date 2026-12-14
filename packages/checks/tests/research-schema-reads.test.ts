import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ResearchFile, ResearchFileSchema } from "../src/research/schema.js";

/*
 * The research file with reads (spec 011, T017): the additions are optional, so a file written by 0.4.0 still loads, and a
 * new one holds where each read went and never its content.
 */

const OLD = JSON.parse(
  fs.readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "fixtures/research-0-4-0/research.json",
    ),
    "utf8",
  ),
) as ResearchFile;

const [first, ...rest] = OLD.pages;
if (first === undefined) throw new Error("the 0.4.0 fixture holds no page");

const NEW: ResearchFile = {
  ...OLD,
  read_posts: { allowed: true, per_page: 20, per_visit: 200, sent: 1 },
  egress: "checked",
  refused_requests: { ...OLD.refused_requests, read_cap: 0, body_unreadable: 1, bypassed: 0 },
  pages: [
    {
      ...first,
      read_posts: [{ host: "shop.example.test", path: "/graphql", entry: "graphql-query" }],
      read_posts_more: 0,
    },
    ...rest,
  ],
};

describe("the research file's reads", () => {
  it("loads a file 0.4.0 wrote, which has none of them", () => {
    expect(OLD.tool_version).toBe("0.4.0");
    expect(ResearchFileSchema.parse(OLD)).toEqual(OLD);
  });

  it("round-trips a file with them", () => {
    expect(ResearchFileSchema.parse(JSON.parse(JSON.stringify(NEW)))).toEqual(NEW);
  });

  it("has no room for a body, a query or an entry the list does not have", () => {
    const record = { host: "a.example.test", path: "/graphql", entry: "graphql-query" };
    for (const extra of [
      { ...record, body: "{}" },
      { ...record, entry: "another" },
    ]) {
      const file = { ...NEW, pages: [{ ...first, read_posts: [extra] }, ...rest] };
      expect(ResearchFileSchema.safeParse(file).success).toBe(false);
    }
  });
});
