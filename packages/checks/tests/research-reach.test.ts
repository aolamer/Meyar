import { describe, expect, it } from "vitest";
import { type ObservedPage, reachOf } from "../src/research/reach.js";

function page(id: string, kind: ObservedPage["kind"], links: string[]): ObservedPage {
  return { id, kind, links_to: links };
}

const KINDS_IN_ORDER = [
  "home",
  "category",
  "product",
  "search",
  "cart",
  "checkout",
  "content",
] as const;

function entryOf(
  reaches: ReturnType<typeof reachOf>,
  kind: (typeof KINDS_IN_ORDER)[number],
): ReturnType<typeof reachOf>[number] {
  const entry = reaches.find((reach) => reach.kind === kind);
  if (entry === undefined) throw new Error(`no entry for ${kind}`);
  return entry;
}

describe("reachOf", () => {
  it("returns all seven kinds in order, none reached, for an empty visit", () => {
    const reaches = reachOf([]);
    expect(reaches.map((reach) => reach.kind)).toEqual([...KINDS_IN_ORDER]);
    for (const reach of reaches) {
      expect(reach.reached).toBe(false);
      expect(reach.first_page).toBeNull();
      expect(reach.steps).toBeNull();
    }
  });

  it("counts the least number of steps, not the longer way around", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2", "p4"]),
      page("p2", "content", ["p3"]),
      page("p3", "content", ["p4"]),
      page("p4", "product", []),
    ]);
    const product = entryOf(reaches, "product");
    expect(product.reached).toBe(true);
    expect(product.first_page).toBe("p4");
    expect(product.steps).toBe(1);
  });

  it("is not reached when the only way there goes through a page that was never opened", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2"]),
      page("p2", "content", ["ghost"]),
      page("p3", "category", []),
    ]);
    expect(entryOf(reaches, "category").reached).toBe(false);
    expect(entryOf(reaches, "category").steps).toBeNull();
  });

  it("is not reached when the page exists but nothing reachable links to it", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2"]),
      page("p2", "cart", []),
      page("p3", "checkout", []),
    ]);
    expect(entryOf(reaches, "cart")).toMatchObject({ reached: true, first_page: "p2", steps: 1 });
    expect(entryOf(reaches, "checkout").reached).toBe(false);
    expect(entryOf(reaches, "checkout").first_page).toBeNull();
  });

  it("terminates on a cycle of links", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2"]),
      page("p2", "category", ["p3", "p1"]),
      page("p3", "product", ["p2"]),
    ]);
    expect(entryOf(reaches, "category")).toMatchObject({
      reached: true,
      first_page: "p2",
      steps: 1,
    });
    expect(entryOf(reaches, "product")).toMatchObject({
      reached: true,
      first_page: "p3",
      steps: 2,
    });
    expect(entryOf(reaches, "cart").reached).toBe(false);
  });

  it("counts the start page as 0 steps for its own kind", () => {
    const reaches = reachOf([page("p1", "cart", [])]);
    expect(entryOf(reaches, "cart")).toMatchObject({ reached: true, first_page: "p1", steps: 0 });
    expect(entryOf(reaches, "home").reached).toBe(false);
  });

  it("breaks a distance tie by the order the pages were opened", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2", "p3"]),
      page("p2", "category", []),
      page("p3", "category", []),
    ]);
    expect(entryOf(reaches, "category")).toMatchObject({
      reached: true,
      first_page: "p2",
      steps: 1,
    });
  });

  it("breaks a deeper tie by pages order, not by the order the links appear", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2", "p3"]),
      page("p2", "content", []),
      page("p3", "content", ["p4", "p5"]),
      // p5 is opened before p4 although p3 links to p4 first.
      page("p5", "product", []),
      page("p4", "product", []),
    ]);
    expect(entryOf(reaches, "product")).toMatchObject({
      reached: true,
      first_page: "p5",
      steps: 2,
    });
  });

  it("never counts an unknown page as a kind, but still walks through it", () => {
    const reaches = reachOf([
      page("p1", "home", ["p2"]),
      page("p2", "unknown", ["p3"]),
      page("p3", "product", []),
    ]);
    // No entry's first page is the unknown one: it relays links but is never the page of a kind.
    expect(entryOf(reaches, "product")).toMatchObject({
      reached: true,
      first_page: "p3",
      steps: 2,
    });
    for (const reach of reaches) expect(reach.first_page).not.toBe("p2");
  });
});
