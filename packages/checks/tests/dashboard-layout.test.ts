import { describe, expect, it } from "vitest";
import {
  type Card,
  cardOrder,
  gridSlot,
  heatFor,
  RUN_COLOURS,
  runLines,
  suggestedColumns,
} from "../src/dashboard/layout.js";
import type { PathPress, PathRecord, PathScreen } from "../src/run/path.js";

const STARTED = "2026-12-07T05:40:00.000Z";

function shot(
  id: string,
  scenario: string,
  page: string,
  extra: Partial<PathScreen> = {},
): PathScreen {
  return {
    id,
    scenario,
    page,
    picture: `evidence/${id}.jpg`,
    size: { width: 1280, height: 720 },
    contactTyped: false,
    ...extra,
  };
}

function tap(
  screen: string | null,
  x: number | null,
  y: number | null,
  outcome: PathPress["outcome"] = "done",
): PathPress {
  return { screen, step: 0, verb: "tap", element: null, x, y, outcome };
}

function run(screens: PathScreen[], presses: PathPress[] = []): PathRecord {
  return { version: "1.0", platform: "web", startedAt: STARTED, screens, presses };
}

function cardFor(cards: Card[], page: string): Card {
  const card = cards.find((candidate) => candidate.page === page);
  if (card === undefined) throw new Error(`no card for ${page}`);
  return card;
}

/** A small deterministic generator (mulberry32), so the property test is repeatable. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("cardOrder", () => {
  it("gives no cards for no records or only null records", () => {
    expect(cardOrder([])).toEqual([]);
    expect(cardOrder([null, null])).toEqual([]);
  });

  it("gives no cards for a record with no screens", () => {
    expect(cardOrder([run([], [tap(null, 0.5, 0.5)])])).toEqual([]);
  });

  it("skips a null record among others", () => {
    const cards = cardOrder([null, run([shot("s1", "a", "cart")]), null]);
    expect(cards.map((card) => card.page)).toEqual(["cart"]);
  });

  it("orders cards by first appearance in the first run, then appends later runs' new pages", () => {
    const first = run([shot("s1", "a", "home"), shot("s2", "a", "cart")]);
    const second = run([
      shot("s1", "a", "search"),
      shot("s2", "a", "cart"),
      shot("s3", "a", "home"),
    ]);
    const cards = cardOrder([first, second]);
    expect(cards.map((card) => card.page)).toEqual(["home", "cart", "search"]);
  });

  it("uses the first run's order even when a later run reaches the pages in another order", () => {
    const first = run([shot("s1", "a", "x"), shot("s2", "a", "y")]);
    const second = run([shot("s1", "a", "y"), shot("s2", "a", "x")]);
    expect(cardOrder([first, second]).map((card) => card.page)).toEqual(["x", "y"]);
  });

  it("makes one card for a page reached in two scenarios of one run", () => {
    const cards = cardOrder([run([shot("s1", "a", "product"), shot("s2", "b", "product")])]);
    expect(cards).toHaveLength(1);
    expect(cardFor(cards, "product").scenarios).toEqual(["a", "b"]);
    expect(cardFor(cards, "product").pictures).toEqual(["evidence/s1.jpg", "evidence/s2.jpg"]);
  });

  it("collects scenarios in first-appearance order, unique, over all runs", () => {
    const cards = cardOrder([
      run([shot("s1", "b", "cart"), shot("s2", "a", "cart")]),
      run([shot("s1", "c", "cart"), shot("s2", "b", "cart")]),
    ]);
    expect(cardFor(cards, "cart").scenarios).toEqual(["b", "a", "c"]);
  });

  it("keeps distinct pictures in order and skips null pictures", () => {
    const cards = cardOrder([
      run([shot("s1", "a", "cart", { picture: null }), shot("s2", "a", "home")]),
      run([shot("s1", "a", "cart", { picture: "evidence/cart-2.jpg" }), shot("s2", "a", "cart")]),
    ]);
    const cart = cardFor(cards, "cart");
    expect(cart.pictures).toEqual(["evidence/cart-2.jpg", "evidence/s2.jpg"]);
    expect(cardFor(cards, "home").pictures).toEqual(["evidence/s2.jpg"]);
  });

  it("gives a card with no picture an empty picture list", () => {
    const cards = cardOrder([run([shot("s1", "a", "cart", { picture: null })])]);
    expect(cardFor(cards, "cart").pictures).toEqual([]);
  });

  it("takes the size of the first screen of the page that has one", () => {
    const cards = cardOrder([
      run([shot("s1", "a", "cart", { size: null })]),
      run([
        shot("s1", "a", "cart", { size: { width: 800, height: 600 } }),
        shot("s2", "a", "home", { size: { width: 1, height: 2 } }),
      ]),
    ]);
    expect(cardFor(cards, "cart").size).toEqual({ width: 800, height: 600 });
    expect(cardFor(cards, "home").size).toEqual({ width: 1, height: 2 });
  });

  it("gives a null size when no screen of the page has one", () => {
    const cards = cardOrder([run([shot("s1", "a", "cart", { size: null })])]);
    expect(cardFor(cards, "cart").size).toBeNull();
  });

  it("marks a card contactTyped when any screen of the page, in any run, is", () => {
    const cards = cardOrder([
      run([shot("s1", "a", "form")]),
      run([shot("s1", "b", "form", { contactTyped: true })]),
    ]);
    expect(cardFor(cards, "form").contactTyped).toBe(true);
    expect(cardFor(cards, "form").key).toBe("form");
  });

  it("keeps cards of a page reached only once as not contactTyped", () => {
    expect(cardOrder([run([shot("s1", "a", "home")])])[0]?.contactTyped).toBe(false);
  });
});

describe("runLines", () => {
  it("gives an empty line for a null record and keeps the run number", () => {
    const records = [null, run([shot("s1", "a", "home")])];
    const cards = cardOrder(records);
    expect(runLines(records, cards)).toEqual([
      { run: 0, cards: [] },
      { run: 1, cards: [0] },
    ]);
  });

  it("gives the card indexes a run passed through, in order", () => {
    const records = [
      run([shot("s1", "a", "home"), shot("s2", "a", "cart"), shot("s3", "a", "pay")]),
      run([shot("s1", "a", "pay"), shot("s2", "a", "home")]),
    ];
    const cards = cardOrder(records);
    expect(runLines(records, cards)).toEqual([
      { run: 0, cards: [0, 1, 2] },
      { run: 1, cards: [2, 0] },
    ]);
  });

  it("removes only consecutive repeats of a card", () => {
    const records = [
      run([shot("s1", "a", "home"), shot("s2", "b", "home"), shot("s3", "b", "cart")]),
    ];
    const cards = cardOrder(records);
    expect(runLines(records, cards)).toEqual([{ run: 0, cards: [0, 1] }]);
  });

  it("counts a return to an earlier page as a new stop: cart, checkout, cart, checkout", () => {
    const records = [
      run([
        shot("s1", "a", "cart"),
        shot("s2", "a", "checkout"),
        shot("s3", "b", "cart"),
        shot("s4", "b", "checkout"),
      ]),
    ];
    const cards = cardOrder(records);
    expect(runLines(records, cards)).toEqual([{ run: 0, cards: [0, 1, 0, 1] }]);
  });

  it("gives an empty line for a record with no screens", () => {
    const records = [run([])];
    expect(runLines(records, cardOrder(records))).toEqual([{ run: 0, cards: [] }]);
  });

  it("gives no lines for no records", () => {
    expect(runLines([], [])).toEqual([]);
  });
});

describe("heatFor", () => {
  it("gives a weight-1 point for each located press on the card's screens", () => {
    const records = [run([shot("s1", "a", "cart")], [tap("s1", 0.2, 0.3), tap("s1", 0.9, 0.1)])];
    const card = cardFor(cardOrder(records), "cart");
    expect(heatFor(card, records)).toEqual({
      points: [
        { x: 0.2, y: 0.3, weight: 1 },
        { x: 0.9, y: 0.1, weight: 1 },
      ],
      unlocated: 0,
      refused: 0,
      failed: 0,
    });
  });

  it("counts no press whose screen is null, unknown, or of another page", () => {
    const records = [
      run(
        [shot("s1", "a", "cart"), shot("s2", "a", "home")],
        [
          tap(null, 0.5, 0.5, "failed"),
          tap("zz", 0.5, 0.5, "refused"),
          tap("s2", 0.5, 0.5, "failed"),
        ],
      ),
    ];
    const card = cardFor(cardOrder(records), "cart");
    expect(heatFor(card, records)).toEqual({ points: [], unlocated: 0, refused: 0, failed: 0 });
  });

  it("counts a press with a null position as unlocated, not as a point", () => {
    const records = [run([shot("s1", "a", "cart")], [tap("s1", null, 0.4), tap("s1", 0.4, null)])];
    const heat = heatFor(cardFor(cardOrder(records), "cart"), records);
    expect(heat.points).toEqual([]);
    expect(heat.unlocated).toBe(2);
  });

  it("counts refused and failed presses among all presses on the card, located or not", () => {
    const records = [
      run(
        [shot("s1", "a", "cart")],
        [
          tap("s1", null, null, "refused"),
          tap("s1", 0.1, 0.1, "failed"),
          tap("s1", 0.7, 0.7, "done"),
          tap("s1", 0.5, null, "refused"),
        ],
      ),
    ];
    const heat = heatFor(cardFor(cardOrder(records), "cart"), records);
    expect(heat.refused).toBe(2);
    expect(heat.failed).toBe(1);
    expect(heat.unlocated).toBe(2);
    expect(heat.points).toHaveLength(2);
  });

  it("clamps positions to 0..1 and treats NaN as null", () => {
    const records = [
      run(
        [shot("s1", "a", "cart")],
        [
          tap("s1", -0.5, 1.7),
          tap("s1", Number.NaN, 0.5),
          tap("s1", 0.5, Number.POSITIVE_INFINITY),
        ],
      ),
    ];
    const heat = heatFor(cardFor(cardOrder(records), "cart"), records);
    expect(heat.points).toEqual([
      { x: 0, y: 1, weight: 1 },
      { x: 0.5, y: 1, weight: 1 },
    ]);
    expect(heat.unlocated).toBe(1);
  });

  it("merges points within 0.02 on both axes, keeping the first point's coordinates", () => {
    const records = [
      run(
        [shot("s1", "a", "cart")],
        [tap("s1", 0.5, 0.5), tap("s1", 0.51, 0.505), tap("s1", 0.515, 0.515)],
      ),
    ];
    const heat = heatFor(cardFor(cardOrder(records), "cart"), records);
    expect(heat.points).toEqual([{ x: 0.5, y: 0.5, weight: 3 }]);
  });

  it("keeps points apart when either axis is 0.02 or more away", () => {
    const records = [run([shot("s1", "a", "cart")], [tap("s1", 0.5, 0.5), tap("s1", 0.53, 0.5)])];
    const heat = heatFor(cardFor(cardOrder(records), "cart"), records);
    expect(heat.points).toHaveLength(2);
  });

  it("joins a point to the first earlier point within 0.02, deterministically", () => {
    // B joins A (0.015 away). C is 0.03 from A, so it starts its own point even though it is near B.
    const records = [
      run(
        [shot("s1", "a", "cart")],
        [tap("s1", 0.5, 0.5), tap("s1", 0.515, 0.5), tap("s1", 0.53, 0.5)],
      ),
    ];
    const heat = heatFor(cardFor(cardOrder(records), "cart"), records);
    expect(heat.points).toEqual([
      { x: 0.5, y: 0.5, weight: 2 },
      { x: 0.53, y: 0.5, weight: 1 },
    ]);
  });

  it("resolves screen ids per record, so the same id in another run is another screen", () => {
    const records = [
      run([shot("s1", "a", "home")], [tap("s1", 0.1, 0.1)]),
      run([shot("s1", "a", "cart")], [tap("s1", 0.9, 0.9)]),
    ];
    const cards = cardOrder(records);
    expect(heatFor(cardFor(cards, "cart"), records).points).toEqual([
      { x: 0.9, y: 0.9, weight: 1 },
    ]);
    expect(heatFor(cardFor(cards, "home"), records).points).toEqual([
      { x: 0.1, y: 0.1, weight: 1 },
    ]);
  });

  it("gives an empty heat for no records and skips null records", () => {
    const card: Card = {
      key: "cart",
      page: "cart",
      scenarios: [],
      pictures: [],
      size: null,
      contactTyped: false,
    };
    expect(heatFor(card, [])).toEqual({ points: [], unlocated: 0, refused: 0, failed: 0 });
    expect(heatFor(card, [null])).toEqual({ points: [], unlocated: 0, refused: 0, failed: 0 });
  });
});

describe("gridSlot", () => {
  it("fills rows left to right", () => {
    expect([0, 1, 2, 3, 4].map((index) => gridSlot(index, 3))).toEqual([
      { column: 0, row: 0 },
      { column: 1, row: 0 },
      { column: 2, row: 0 },
      { column: 0, row: 1 },
      { column: 1, row: 1 },
    ]);
  });

  it("treats fewer than one column as one column", () => {
    expect(gridSlot(2, 0)).toEqual({ column: 0, row: 2 });
    expect(gridSlot(2, -4)).toEqual({ column: 0, row: 2 });
    expect(gridSlot(2, Number.NaN)).toEqual({ column: 0, row: 2 });
  });

  it("floors a fractional column count", () => {
    expect(gridSlot(3, 2.7)).toEqual({ column: 1, row: 1 });
  });
});

describe("suggestedColumns", () => {
  it.each([
    [0, 1],
    [599, 1],
    [600, 2],
    [899, 2],
    [900, 3],
    [1299, 3],
    [1300, 4],
    [4000, 4],
  ])("gives the column count for width %i", (width, columns) => {
    expect(suggestedColumns(width)).toBe(columns);
  });

  it("gives one column for a width that is not a finite number", () => {
    expect(suggestedColumns(Number.NaN)).toBe(1);
    expect(suggestedColumns(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("RUN_COLOURS", () => {
  it("has six distinct hex colours", () => {
    expect(RUN_COLOURS).toHaveLength(6);
    for (const colour of RUN_COLOURS) expect(colour).toMatch(/^#[0-9A-F]{6}$/iu);
    expect(new Set(RUN_COLOURS.map((colour) => colour.toLowerCase())).size).toBe(6);
  });
});

describe("scale", () => {
  it("handles 50 and 500 screens and 5000 presses in under 200 ms", () => {
    const pages = Array.from({ length: 40 }, (_, index) => `page-${index}`);
    const random = seeded(7);
    const records: PathRecord[] = [0, 1].map((runIndex) => {
      const screens = Array.from({ length: 250 }, (_, index) =>
        shot(
          `s${index + 1}`,
          `scenario-${runIndex}`,
          pages[Math.floor(random() * pages.length)] ?? "page-0",
        ),
      );
      const presses = Array.from({ length: 2500 }, () =>
        tap(
          `s${1 + Math.floor(random() * 250)}`,
          random(),
          random(),
          random() < 0.1 ? "refused" : "done",
        ),
      );
      return run(screens, presses);
    });
    const started = performance.now();
    const cards = cardOrder(records);
    runLines(records, cards);
    for (const card of cards) heatFor(card, records);
    const elapsed = performance.now() - started;
    expect(cards.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(200);
  });
});

describe("property: generated records", () => {
  const PAGES = ["home", "cart", "checkout", "product"];
  const SCREEN_IDS = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "zz"];

  function generate(random: () => number): (PathRecord | null)[] {
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const count = Math.floor(random() * 4);
    return Array.from({ length: count }, () => {
      if (random() < 0.15) return null;
      const screenCount = Math.floor(random() * 7);
      const screens = Array.from({ length: screenCount }, (_, index) =>
        shot(`s${index + 1}`, pick(["a", "b"]), pick(PAGES), {
          picture: random() < 0.2 ? null : `evidence/p${index}.jpg`,
        }),
      );
      const pressCount = Math.floor(random() * 13);
      const presses = Array.from({ length: pressCount }, () => {
        const coordinate = (): number | null => {
          const roll = random();
          if (roll < 0.15) return null;
          if (roll < 0.2) return Number.NaN;
          return random() * 2 - 0.5;
        };
        return tap(
          pick(SCREEN_IDS),
          coordinate(),
          coordinate(),
          pick(["done", "refused", "failed"]),
        );
      });
      return run(screens, presses);
    });
  }

  it("keeps heat points inside 0..1 and weights equal to the located presses of each card", () => {
    const random = seeded(20261207);
    for (let round = 0; round < 300; round += 1) {
      const records = generate(random);
      const cards = cardOrder(records);

      for (const line of runLines(records, cards)) {
        for (const index of line.cards) {
          expect(index).toBeGreaterThanOrEqual(0);
          expect(index).toBeLessThan(cards.length);
        }
      }

      for (const card of cards) {
        const heat = heatFor(card, records);
        let located = 0;
        let matched = 0;
        for (const record of records) {
          if (record === null) continue;
          const onCard = new Set(
            record.screens.filter((s) => s.page === card.page).map((s) => s.id),
          );
          for (const press of record.presses) {
            if (press.screen === null || !onCard.has(press.screen)) continue;
            matched += 1;
            const x = press.x;
            const y = press.y;
            if (
              typeof x === "number" &&
              typeof y === "number" &&
              !Number.isNaN(x) &&
              !Number.isNaN(y)
            ) {
              located += 1;
            }
          }
        }
        const weight = heat.points.reduce((sum, point) => sum + point.weight, 0);
        expect(weight).toBe(located);
        expect(heat.unlocated + weight).toBe(matched);
        for (const point of heat.points) {
          expect(Number.isFinite(point.x)).toBe(true);
          expect(Number.isFinite(point.y)).toBe(true);
          expect(point.x).toBeGreaterThanOrEqual(0);
          expect(point.x).toBeLessThanOrEqual(1);
          expect(point.y).toBeGreaterThanOrEqual(0);
          expect(point.y).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
