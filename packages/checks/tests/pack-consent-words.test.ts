import path from "node:path";
import { describe, expect, it } from "vitest";
import { candidatesFor } from "../src/explore/candidates.js";
import type { OutlineItem } from "../src/map/inspect.js";
import { loadPack } from "../src/pack/load.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");

/** An outline item: a button, as a cookie banner's are. */
function button(text: string): OutlineItem {
  return { tag: "button", role: "button", text, label: "", css: "section button", matches: 1 };
}

// The pack's own consent.accept element, not a copy of it: a word the store writes that the pack lacks makes the safety
// gate refuse the press (`guard_failed`), which is how matgrk's "allow all" button went unpressed (W1, T054, walk 6).
describe("the sa-commerce pack's consent.accept words", () => {
  const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
  const definition = pack.elements.get("consent.accept");

  it("takes the accept button of each spelling the owner's store and others write", () => {
    expect(definition).toBeDefined();
    if (definition === undefined) return;
    for (const label of ["السماح للكل", "السماح بالكل", "قبول الكل", "Allow all"]) {
      const found = candidatesFor("consent.accept", [button(label)], definition, undefined);
      expect(
        found.map((candidate) => candidate.text),
        label,
      ).toEqual([label]);
    }
  });

  it("still refuses the reject and settings buttons beside it", () => {
    expect(definition).toBeDefined();
    if (definition === undefined) return;
    for (const label of ["رفض الكل", "حفظ خياراتي", "Reject all", "Manage settings"]) {
      const found = candidatesFor("consent.accept", [button(label)], definition, undefined);
      expect(found, label).toEqual([]);
    }
  });
});
