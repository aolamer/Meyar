import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { entryStatus, parseEntry } from "../src/entry/load.js";
import { MapFileSchema } from "../src/map/schema.js";
import {
  type AcceptChoice,
  mapAcceptance,
  mapFingerprint,
  planAccept,
  requireFingerprint,
  writeAccepted,
} from "../src/setup/accept.js";
import {
  makeProposal,
  type PageLine,
  type SetupLine,
  type SetupProposal,
} from "../src/setup/proposal.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A folder for one test's files, with the names the command uses. */
function folder(): { map: string; entry: string; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-accept-"));
  created.push(dir);
  return { dir, map: path.join(dir, "meyar.map.json"), entry: path.join(dir, "meyar.entry.yaml") };
}

const STORE = "https://shop.example";
const MADE = "2026-12-13T09:00:00.000Z";
const TODAY = "2026-12-13";

function element(id: string, overrides: Record<string, unknown> = {}): SetupLine {
  return {
    kind: "element",
    id,
    page: "product",
    find: { css: ".buy" },
    others: [],
    origin: "agent",
    state: "new",
    certain: true,
    codes: [],
    reason: "the only buy button",
    photo: null,
    text: "Add to cart",
    ...overrides,
  } as SetupLine;
}

function page(id: string, value: string): SetupLine {
  return {
    kind: "page",
    id,
    path: value,
    origin: "explorer",
    state: "new",
    certain: true,
    codes: [],
    reason: null,
    photo: null,
    text: value,
  } as SetupLine;
}

function entryLine(id: string, overrides: Record<string, unknown> = {}): SetupLine {
  return {
    kind: "entry",
    id,
    origin: "explorer",
    state: "new",
    certain: true,
    codes: [],
    reason: null,
    photo: null,
    text: "Arabic",
    step: {
      id,
      kind: "language",
      value: "Saudi Arabia, Arabic",
      language: "ar",
      pages: "any",
      expect: { role: "dialog" },
      do: [{ press: { role: "button", name: "Arabic" } }],
    },
    ...overrides,
  } as SetupLine;
}

function proposalOf(lines: SetupLine[]): SetupProposal {
  return makeProposal(STORE, MADE, lines);
}

const NONE: AcceptChoice = { named: [], except: [] };

/** The outcome of each line by its key, so the order of the lines does not matter. */
function outcomes(lines: readonly { key: string; outcome: string }[]): Record<string, string> {
  return Object.fromEntries(lines.map((line) => [line.key, line.outcome]));
}

const MAP = MapFileSchema.parse({
  version: 1,
  store: STORE,
  elements: {
    "product.buy": { page: "product", find: { css: ".old-buy" } },
    "cart.gone": { page: "cart", state: "absent", confirmed: "2026-12-05" },
  },
});

const LINES: SetupLine[] = [
  element("product.buy"),
  element("checkout.vat", { page: "checkout", find: { role: "definition", after: "VAT" } }),
  element("cart.gone", { page: "cart" }),
  element("cart.lost", { state: "not_found", certain: false, codes: ["nothing_matches"] }),
  page("product", "/product/dates"),
  entryLine("language-ar"),
];

function plan(
  choice: AcceptChoice,
  overrides: Partial<Parameters<typeof planAccept>[0]> = {},
): ReturnType<typeof planAccept> {
  return planAccept({
    proposal: proposalOf(LINES),
    map: MAP,
    entryText: null,
    choice,
    how: "chat",
    today: TODAY,
    ...overrides,
  });
}

describe("setup accept (spec 010, FR-019, FR-020, FR-022, FR-027)", () => {
  it("with no names, adds each new line and leaves the one that differs", () => {
    const result = plan(NONE);
    expect(outcomes(result.lines)).toEqual({
      "product.buy": "left_different",
      "checkout.vat": "added",
      "cart.gone": "cannot_accept",
      "cart.lost": "cannot_accept",
      "page:product": "added",
      "entry:language-ar": "added",
    });
    expect(result.refused).toBe(false);
    expect(result.map.elements["product.buy"]).toEqual({
      page: "product",
      find: { css: ".old-buy" },
    });
    expect(result.map.slots).toEqual({ product: "/product/dates" });
  });

  it("with names, replaces only the named differing line and adds nothing else", () => {
    const result = plan({ named: ["product.buy"], except: [] });
    expect(outcomes(result.lines)["product.buy"]).toBe("replaced");
    expect(outcomes(result.lines)["checkout.vat"]).toBe("left_out");
    expect(result.map.elements["product.buy"]).toEqual({ page: "product", find: { css: ".buy" } });
    expect(result.map.elements["checkout.vat"]).toBeUndefined();
    expect(result.entryText).toBeNull();
  });

  it("writes an accepted word as the map's slot, and leaves another word of the map alone (T132)", () => {
    const { path: _path, ...rest } = page("search_term", "قهوة") as PageLine;
    const word: SetupLine = { ...rest, kind: "word", word: "قهوة" };
    const own = { ...MAP, slots: { search_term: "تمر" } };
    const proposal = proposalOf([word]);
    expect(plan(NONE, { proposal }).map.slots).toEqual({ search_term: "قهوة" });
    const kept = plan(NONE, { proposal, map: own });
    expect(outcomes(kept.lines)).toEqual({ "word:search_term": "left_different" });
    expect(kept.map.slots).toEqual({ search_term: "تمر" });
  });

  it("takes an excepted new line out", () => {
    const result = plan({ named: [], except: ["checkout.vat"] });
    expect(outcomes(result.lines)["checkout.vat"]).toBe("left_out");
    expect(outcomes(result.lines)["page:product"]).toBe("added");
  });

  it("refuses, and writes nothing, for a name not in the list, a name that cannot be accepted, or a name also excepted", () => {
    const unknown = plan({ named: ["nope.here"], except: [] });
    expect(unknown.refused).toBe(true);
    expect(outcomes(unknown.lines)["nope.here"]).toBe("not_in_proposal");
    expect(unknown.entryText).toBeNull();

    const lost = plan({ named: ["cart.lost"], except: [] });
    expect(lost.refused).toBe(true);
    expect(outcomes(lost.lines)["cart.lost"]).toBe("cannot_accept");

    const both = plan({ named: ["checkout.vat"], except: ["checkout.vat"] });
    expect(both.refused).toBe(true);
  });

  it("judges a new line again: an id the map now holds with other content is a difference", () => {
    const changed = MapFileSchema.parse({
      version: 1,
      elements: { "checkout.vat": { page: "checkout", find: { css: "dd" } } },
    });
    const result = plan(NONE, { map: changed });
    expect(outcomes(result.lines)["checkout.vat"]).toBe("left_different");
  });

  it("never touches an element the map marks absent", () => {
    const named = plan({ named: ["cart.gone"], except: [] });
    expect(named.refused).toBe(true);
    expect(named.map.elements["cart.gone"]).toEqual(MAP.elements["cart.gone"]);
  });

  it("keeps the android, ios and calls parts, and the store, as they were", () => {
    const withParts = MapFileSchema.parse({
      version: 1,
      store: STORE,
      elements: {},
      android: { elements: { "product.buy": { screen: "product", find: { id: "buy" } } } },
      ios: { elements: { "product.buy": { screen: "product", find: { id: "buy" } } } },
      calls: { "call.delivery_estimate": { page: "checkout", method: "GET", path: "/api/eta" } },
    });
    const result = plan(NONE, { map: withParts });
    expect(result.map.android).toEqual(withParts.android);
    expect(result.map.ios).toEqual(withParts.ios);
    expect(result.map.calls).toEqual(withParts.calls);
    expect(result.map.store).toBe(STORE);
  });

  it("stamps the web part with the day and how, and a hand edit later says changed", () => {
    const accepted = plan({ named: ["product.buy"], except: [] }, { how: "terminal" });
    const stamped = MapFileSchema.parse(JSON.parse(JSON.stringify(accepted.map)));
    expect(stamped.accepted?.how).toBe("terminal");
    expect(stamped.accepted?.on).toBe(TODAY);
    expect(mapAcceptance(stamped)).toBe("accepted");
    expect(stamped.accepted?.hash).toBe(mapFingerprint(stamped));

    const edited = MapFileSchema.parse({
      ...stamped,
      elements: { ...stamped.elements, "product.buy": { page: "product", find: { css: "x" } } },
    });
    expect(mapAcceptance(edited)).toBe("changed");
  });

  it("does not count an android element as a change to the accepted web part", () => {
    const accepted = plan({ named: ["product.buy"], except: [] });
    const stamped = MapFileSchema.parse(JSON.parse(JSON.stringify(accepted.map)));
    const withAndroid = MapFileSchema.parse({
      ...stamped,
      android: { elements: { "product.buy": { screen: "product", find: { id: "buy" } } } },
    });
    expect(mapAcceptance(withAndroid)).toBe("accepted");
  });

  it("writes an entry step with its approval, and never puts an entry line into the map", () => {
    const result = plan({ named: ["entry:language-ar"], except: [] });
    expect(result.entryText).not.toBeNull();
    const steps = parseEntry("meyar.entry.yaml", result.entryText ?? "");
    const [written] = steps;
    expect(written?.id).toBe("language-ar");
    expect(written?.approval?.how).toBe("chat");
    expect(written && entryStatus(written)).toBe("approved");
    expect(result.map.elements["language-ar"]).toBeUndefined();
    expect(result.map.elements["entry:language-ar"]).toBeUndefined();
  });

  it("keeps a replaced step in its place, adds a new one at the end, and keeps the comments", () => {
    const existing = [
      "# The steps of this project. Keep this comment.",
      "version: 1",
      "steps:",
      "  - id: step-first",
      "    kind: close",
      "    pages: any",
      "    expect: { role: dialog }",
      "    do:",
      '      - press: { role: button, name: "Close" }',
      "  # The language step, written by hand before.",
      "  - id: language-ar",
      "    kind: language",
      '    value: "old choice"',
      "    pages: any",
      "    expect: { role: dialog }",
      "    do:",
      '      - press: { role: button, name: "Old" }',
      "  - id: step-last",
      "    kind: close",
      "    pages: any",
      "    expect: { role: dialog }",
      "    do:",
      '      - press: { role: button, name: "Close" }',
      "",
    ].join("\n");
    const result = plan(
      { named: ["entry:language-ar", "entry:store-sa"], except: [] },
      {
        entryText: existing,
        proposal: proposalOf([
          entryLine("language-ar"),
          entryLine("store-sa", {
            step: {
              id: "store-sa",
              kind: "store",
              value: "KSA",
              pages: "any",
              expect: { role: "dialog" },
              do: [{ choose: { find: { role: "combobox" }, option: "KSA" } }],
            },
          }),
        ]),
      },
    );
    const text = result.entryText ?? "";
    expect(text).toContain("# The steps of this project. Keep this comment.");
    expect(text).toContain("# The language step, written by hand before.");
    const ids = parseEntry("meyar.entry.yaml", text).map((step) => step.id);
    expect(ids).toEqual(["step-first", "language-ar", "step-last", "store-sa"]);
  });

  it("refuses a file with more than twenty steps, with a clear message", () => {
    const steps = Array.from({ length: 20 }, (_, index) =>
      [
        `  - id: step-n${index}`,
        "    kind: close",
        "    pages: any",
        "    expect: { role: dialog }",
        "    do:",
        '      - press: { role: button, name: "Close" }',
      ].join("\n"),
    );
    const full = ["version: 1", "steps:", ...steps, ""].join("\n");
    expect(() => plan({ named: ["entry:language-ar"], except: [] }, { entryText: full })).toThrow(
      /at most 20/u,
    );
  });

  it("writes both files and accepting the same list again gives the same bytes", async () => {
    const target = folder();
    const first = plan({ named: ["checkout.vat", "entry:language-ar"], except: [] }, { map: null });
    fs.writeFileSync(target.map, "the map as it was");
    await writeAccepted(target, first);
    // The map it replaces is kept beside it.
    const kept = path.join(path.dirname(target.map), "meyar.map.previous.json");
    expect(fs.readFileSync(kept, "utf8")).toBe("the map as it was");
    const mapBefore = fs.readFileSync(target.map, "utf8");
    const entryBefore = fs.readFileSync(target.entry, "utf8");

    const loaded = MapFileSchema.parse(JSON.parse(mapBefore));
    const again = planAccept({
      proposal: proposalOf(LINES),
      map: loaded,
      entryText: entryBefore,
      choice: { named: ["checkout.vat", "entry:language-ar"], except: [] },
      how: "chat",
      today: TODAY,
    });
    expect(
      again.lines.filter((line) => line.outcome === "added" || line.outcome === "replaced"),
    ).toEqual([]);
    await writeAccepted(target, again);
    expect(fs.readFileSync(target.map, "utf8")).toBe(mapBefore);
    expect(fs.readFileSync(target.entry, "utf8")).toBe(entryBefore);
  });

  it("says so and writes nothing when no line is acceptable", async () => {
    const target = folder();
    const none = planAccept({
      proposal: proposalOf([
        element("cart.lost", { state: "not_found", certain: false, codes: ["nothing_matches"] }),
      ]),
      map: null,
      entryText: null,
      choice: NONE,
      how: "chat",
      today: TODAY,
    });
    expect(none.refused).toBe(false);
    expect(none.lines.map((line) => line.outcome)).toEqual(["cannot_accept"]);
    await writeAccepted(target, none);
    expect(fs.existsSync(target.map)).toBe(false);
    expect(fs.existsSync(target.entry)).toBe(false);
  });

  it("refuses to write a refused accept", async () => {
    const target = folder();
    const refused = plan({ named: ["nope.here"], except: [] });
    await expect(writeAccepted(target, refused)).rejects.toThrow(/Nothing was written/u);
    expect(fs.existsSync(target.map)).toBe(false);
  });

  it("names the file that was written when the second write fails", async () => {
    const target = folder();
    // A folder where the map should be: the rename over it fails after the entry file is written.
    fs.mkdirSync(target.map);
    const result = plan({ named: ["checkout.vat", "entry:language-ar"], except: [] });
    await expect(writeAccepted(target, result)).rejects.toThrow(
      /meyar.entry.yaml was written, but/u,
    );
  });

  it("refuses a stale fingerprint and names the command to run", () => {
    const proposal = proposalOf(LINES);
    expect(() =>
      requireFingerprint(proposal, proposal.fingerprint, "meyar.setup.proposed.yaml"),
    ).not.toThrow();
    expect(() =>
      requireFingerprint(proposal, `sha256:${"0".repeat(64)}`, "meyar.setup.proposed.yaml"),
    ).toThrow(/meyar setup propose/u);
  });
});
