import { describe, expect, it } from "vitest";
import { type ElementCheck, keepBest } from "../src/map/check.js";

// Spec 010 (the walk, T131): journeys reach different pages under one name, so one page without an element is no verdict.

function check(status: ElementCheck["status"], screenshot: string | null = null): ElementCheck {
  return {
    element: "own.size",
    page: "product",
    status,
    why: status === "stale" ? "element_not_found" : null,
    value: null,
    screenshot,
  };
}

describe("the map check over several pages of one name", () => {
  it("says ok when a later page has the element that an earlier one lacked", () => {
    const checks: ElementCheck[] = [];
    keepBest(checks, [check("stale")]);
    keepBest(checks, [check("ok", "evidence/screenshot-2.jpg")]);
    expect(checks).toEqual([check("ok", "evidence/screenshot-2.jpg")]);
  });

  it("keeps the first page that had it, and its photo", () => {
    const checks: ElementCheck[] = [];
    keepBest(checks, [check("ok", "evidence/screenshot-1.jpg")]);
    keepBest(checks, [check("stale")]);
    keepBest(checks, [check("ok", "evidence/screenshot-3.jpg")]);
    expect(checks).toEqual([check("ok", "evidence/screenshot-1.jpg")]);
  });

  it("stays stale when no page had it", () => {
    const checks: ElementCheck[] = [];
    keepBest(checks, [check("stale")]);
    keepBest(checks, [check("not_reached")]);
    expect(checks).toEqual([check("stale")]);
  });
});
