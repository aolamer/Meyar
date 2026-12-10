import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  contentHash,
  isStamp,
  sha256Of,
  stampStatus,
} from "../src/approval/stamp.js";
import { type RawStep, scenarioHash } from "../src/run/scenario.js";

const HASH = `sha256:${"a".repeat(64)}`;
const OTHER = `sha256:${"b".repeat(64)}`;

describe("isStamp", () => {
  it("accepts a date and a sha256 hash", () => {
    expect(isStamp({ on: "2026-12-07", hash: HASH })).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isStamp(null)).toBe(false);
    expect(isStamp("2026-12-07")).toBe(false);
    expect(isStamp({ on: "2026-12-07" })).toBe(false);
    expect(isStamp({ on: "7 Dec 2026", hash: HASH })).toBe(false);
    expect(isStamp({ on: "2026-12-07", hash: "sha256:abc" })).toBe(false);
    expect(isStamp({ on: "2026-12-07", hash: `sha256:${"A".repeat(64)}` })).toBe(false);
  });
});

describe("stampStatus", () => {
  it("is unapproved when there is no stamp or it is not a stamp", () => {
    expect(stampStatus(undefined, HASH)).toBe("unapproved");
    expect(stampStatus({ on: "nope" }, HASH)).toBe("unapproved");
  });

  it("is approved when the hash is the same, and changed when it is not", () => {
    const stamp = { on: "2026-12-07", hash: HASH };
    expect(stampStatus(stamp, HASH)).toBe("approved");
    expect(stampStatus(stamp, OTHER)).toBe("changed");
  });
});

describe("canonicalJson and contentHash", () => {
  it("sorts object keys at every depth and keeps array order", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: 2 } })).toBe('{"a":{"c":2,"d":[3,1]},"b":1}');
  });

  it("does not change when only the key order changes", () => {
    const first = { id: "x.y", title: { ar: "ا", en: "A" }, severity: "blocker" };
    const second = { severity: "blocker", title: { en: "A", ar: "ا" }, id: "x.y" };
    expect(contentHash(first)).toBe(contentHash(second));
  });

  it("changes when a value changes", () => {
    expect(contentHash({ severity: "blocker" })).not.toBe(contentHash({ severity: "advice" }));
  });

  it("ignores the top-level keys it is told to leave out", () => {
    const base = { id: "x.y", severity: "blocker" };
    const withMeta = {
      ...base,
      regression: { from: "F-1", bug_present: true, on: "2026-12-07" },
      approved: { on: "2026-12-07", hash: HASH },
    };
    expect(contentHash(withMeta, ["regression", "approved"])).toBe(contentHash(base));
  });

  it("does not leave out a key that is not named", () => {
    expect(contentHash({ id: "x.y", regression: { bug_present: true } })).not.toBe(
      contentHash({ id: "x.y", regression: { bug_present: false } }),
    );
  });

  it("ignores undefined values the way JSON does", () => {
    expect(contentHash({ id: "x.y", note: undefined })).toBe(contentHash({ id: "x.y" }));
  });

  it("returns a sha256 hash in the stamp's format", () => {
    expect(contentHash({ id: "x.y" })).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });
});

describe("sha256Of is the journey hash method", () => {
  it("equals scenarioHash for a web journey", () => {
    const steps: RawStep[] = [
      { verb: "open", target: "/", page: null, variant: null },
      { verb: "search", target: "abaya", page: "search", variant: null },
    ];
    const canonical = [
      ["open", "/", null],
      ["search", "abaya", "search"],
    ];
    expect(sha256Of(["x", canonical])).toBe(scenarioHash("x", steps));
  });

  it("equals scenarioHash for a journey whose step has a variant", () => {
    const steps: RawStep[] = [
      { verb: "open", target: "/", page: null, variant: null },
      { verb: "search", target: "abaya", page: "search", variant: "عباية" },
    ];
    const canonical = [
      ["open", "/", null],
      ["search", "abaya", "search", "عباية"],
    ];
    expect(sha256Of(["x", canonical])).toBe(scenarioHash("x", steps));
  });
});
