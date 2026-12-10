import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The committed iOS map names elements by accessibility identifier; the demo app must set every one of them, or the map check
// finds the element stale on the Simulator (the first run found `sort_price_desc` was in the map and not in the app). Text only:
// nothing here needs a Mac.

const DEMO = path.resolve(import.meta.dirname, "..", "..", "..", "fixtures", "demo-ios-app");

/** Every `.swift` file under a folder, whole. */
function sources(folder: string): string {
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .map((entry) => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) return sources(file);
      return entry.name.endsWith(".swift") ? fs.readFileSync(file, "utf8") : "";
    })
    .join("\n");
}

interface MapEntry {
  readonly find?: { readonly id?: string };
  readonly error?: { readonly id?: string };
}

describe("the demo app sets the identifiers its map names", () => {
  const map = JSON.parse(fs.readFileSync(path.join(DEMO, "meyar.map.json"), "utf8")) as {
    ios: { elements: Record<string, MapEntry> };
  };
  const swift = sources(path.join(DEMO, "Sources"));
  const named = Object.entries(map.ios.elements).flatMap(([element, entry]) => [
    ...(entry.find?.id === undefined ? [] : [{ element, id: entry.find.id }]),
    ...(entry.error?.id === undefined
      ? []
      : [{ element: `${element} (error)`, id: entry.error.id }]),
  ]);

  it("names some identifiers", () => {
    expect(named.length).toBeGreaterThan(15);
  });

  it.each(named.map((item) => [item.element, item.id]))("%s: %s", (_element, id) => {
    expect(swift).toContain(`"${id}"`);
  });
});
