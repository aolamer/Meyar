import { describe, expect, it } from "vitest";
import { readDirection } from "../src/android/direction.js";
import {
  describePartlySettled,
  hasMovingPart,
  isMoving,
  MOVING_SCROLL_LIMIT,
  MOVING_SHARE_LIMIT,
  PARTLY_SETTLED_MIN_READS,
  partlySettled,
  sameApartFromMoving,
  signatureOf,
  withoutMovingWords,
} from "../src/android/moving.js";
import {
  type Clock,
  SETTLE_EXTRA_ATTEMPTS,
  SnapshotSource,
  sameScreen,
  settle,
} from "../src/android/screen.js";
import { AndroidSurface } from "../src/android/session.js";
import {
  type Adb,
  AdbError,
  type Bounds,
  type ScreenNode,
  type Snapshot,
} from "../src/android/types.js";
import type { AndroidFind } from "../src/map/schema.js";
import type { FoundMapElement } from "../src/surface/surface.js";

/**
 * A screen that mostly holds still and has a part that keeps changing, a banner that turns over or a ticker, used to be
 * `not_settled` as a whole, so a home page with a carousel could not be read at all. The part is now set aside and the
 * rest is read; a value on the moving part is still never measured (contracts/surface-and-adb.md, S5).
 */

const APP = "dev.meyar.demo.store";

function box(left: number, top: number, right: number, bottom: number): Bounds {
  return { left, top, right, bottom };
}

function node(order: number, fields: Partial<ScreenNode> = {}): ScreenNode {
  return {
    order,
    depth: 0,
    parent: null,
    children: [],
    text: "",
    resourceId: "",
    className: "android.view.View",
    package: APP,
    contentDesc: "",
    hint: "",
    checkable: false,
    checked: false,
    clickable: false,
    enabled: true,
    focusable: false,
    focused: false,
    scrollable: false,
    longClickable: false,
    password: false,
    selected: false,
    bounds: box(0, 0, 100, 100),
    drawingOrder: order,
    ...fields,
  };
}

/** Where a node of this text sits: a place of its own, so that a node added or dropped does not move the others. */
function topOf(text: string): number {
  let sum = 0;
  for (const char of text) sum += char.charCodeAt(0);
  return (sum % 200) * 10;
}

/** A snapshot of leaves: node `i` is order `i`, all at depth 0 (a flat list is enough for the moving computation). */
function flat(id: number, texts: readonly string[]): Snapshot {
  return {
    id,
    takenAt: id * 1000,
    activePackage: APP,
    nodes: texts.map((text, index) =>
      node(index, { text, bounds: box(0, topOf(text), 100, topOf(text) + 9) }),
    ),
  };
}

describe("signatureOf", () => {
  it("is the same for equal nodes and differs when what the node shows differs", () => {
    expect(signatureOf(node(0, { text: "a" }))).toBe(signatureOf(node(5, { text: "a" })));
    expect(signatureOf(node(0, { text: "a" }))).not.toBe(signatureOf(node(0, { text: "b" })));
    expect(signatureOf(node(0, { bounds: box(0, 0, 1, 1) }))).not.toBe(
      signatureOf(node(0, { bounds: box(0, 0, 1, 2) })),
    );
  });

  it("agrees with sameScreen about what the same screen is", () => {
    expect(sameScreen(flat(1, ["a", "b"]), flat(2, ["a", "b"]))).toBe(true);
    expect(sameScreen(flat(1, ["a", "b"]), flat(2, ["a", "c"]))).toBe(false);
    expect(sameScreen(flat(1, ["a"]), flat(2, ["a", "b"]))).toBe(false);
  });
});

describe("partlySettled", () => {
  const banner = (n: number) => flat(n, ["menu", "search", `banner ${n}`, "cart", "account"]);

  it("marks the node that changed and keeps the rest", () => {
    const part = partlySettled([banner(1), banner(2), banner(3), banner(4)]);
    expect(part?.id).toBe(4);
    expect([...(part?.moving ?? [])]).toEqual([2]);
  });

  it("is a snapshot of the last dump, unchanged but for `moving`", () => {
    const last = banner(4);
    const part = partlySettled([banner(1), banner(2), banner(3), last]);
    expect(part?.nodes).toBe(last.nodes);
    expect(part?.takenAt).toBe(last.takenAt);
  });

  it("needs at least three dumps: two cannot tell a part that holds still from one that has not changed yet", () => {
    expect(PARTLY_SETTLED_MIN_READS).toBe(3);
    expect(partlySettled([banner(1), banner(2)])).toBeNull();
    expect(partlySettled([banner(1)])).toBeNull();
    expect(partlySettled([])).toBeNull();
    expect(partlySettled([banner(1), banner(2), banner(3)])?.id).toBe(3);
  });

  it("compares only the last four dumps, so a part that loaded earlier and holds still now is not moving", () => {
    const loading = flat(1, ["menu", "spinner", "cart"]);
    const loaded = (n: number) => flat(n, ["menu", "content", "cart", `banner ${n}`]);
    const part = partlySettled([loading, loaded(2), loaded(3), loaded(4), loaded(5)]);
    expect(part?.id).toBe(5);
    // Content was loaded and held still for the last four dumps; only the banner moves.
    expect([...(part?.moving ?? [])]).toEqual([3]);
  });

  it("leaves out a first dump taken before the screen was drawn, and reads the last three", () => {
    // The iBrand app after a link (ledger R39): 17 nodes while it launched, then the home page of 74 to 76 nodes.
    const launching = flat(1, ["splash", "logo"]);
    const part = partlySettled([launching, banner(2), banner(3), banner(4)]);
    expect(part?.id).toBe(4);
    expect([...(part?.moving ?? [])]).toEqual([2]);
    // Its earlier dumps are the two that were compared, not the one left out.
    expect(part?.earlier?.map((read) => read.id)).toEqual([2, 3]);
    expect(describePartlySettled([launching, banner(2), banner(3), banner(4)])).toMatch(
      /^partly settled: 1 of 5 nodes moved over 3 dumps .*the first 1 of the last 4 dumps was left out/u,
    );
  });

  it("leaves out no more than that: a screen still drawing in its last three dumps is not partly settled", () => {
    const drawing = (n: number) => flat(n, ["menu", `a ${n}`, `b ${n}`, `c ${n}`]);
    expect(partlySettled([flat(1, ["splash"]), drawing(2), drawing(3), drawing(4)])).toBeNull();
    // Nor is the window made shorter when most of the screen moved in a check of three dumps.
    expect(partlySettled([flat(1, ["splash"]), banner(2), banner(3)])).toBeNull();
  });

  it("is null when the last dump differs from the earlier ones only by what went away", () => {
    const withToast = flat(1, ["menu", "toast", "cart"]);
    const without = flat(2, ["menu", "cart"]);
    expect(partlySettled([withToast, withToast, without])).toBeNull();
  });

  it("is null when most of the nodes changed: a screen still drawing, not a screen with a moving part", () => {
    expect(MOVING_SHARE_LIMIT).toBe(0.5);
    const drawing = (n: number) => flat(n, [`a ${n}`, `b ${n}`, `c ${n}`, "d"]);
    expect(partlySettled([drawing(1), drawing(2), drawing(3), drawing(4)])).toBeNull();
    // Exactly half is still a moving part.
    const half = (n: number) => flat(n, [`a ${n}`, `b ${n}`, "c", "d"]);
    expect(partlySettled([half(1), half(2), half(3), half(4)])?.moving?.size).toBe(2);
  });

  it("finds a node by what it shows, not by its place: a node added before the others does not make them moving", () => {
    const first = flat(1, ["menu", "cart", "account"]);
    const second = flat(2, ["ticker 2", "menu", "cart", "account"]);
    const third = flat(3, ["ticker 3", "menu", "cart", "account"]);
    const fourth = flat(4, ["ticker 4", "menu", "cart", "account"]);
    const part = partlySettled([first, second, third, fourth]);
    expect([...(part?.moving ?? [])]).toEqual([0]);
  });
});

describe("sameApartFromMoving", () => {
  const banner = (n: number): Snapshot => ({
    ...flat(n, ["menu", `banner ${n}`, "cart"]),
    moving: new Set([1]),
  });

  it("is true for two screens that differ only on the moving part", () => {
    expect(sameApartFromMoving(banner(1), banner(2))).toBe(true);
  });

  it("is false when a node that holds still is not the same, or is not there", () => {
    expect(
      sameApartFromMoving(banner(1), {
        ...flat(2, ["menu", "banner", "bag"]),
        moving: new Set([1]),
      }),
    ).toBe(false);
    expect(
      sameApartFromMoving(banner(1), { ...flat(2, ["menu", "banner"]), moving: new Set([1]) }),
    ).toBe(false);
  });
});

describe("the dumps of a partly settled screen", () => {
  it("are kept, so that what left the screen can be told", () => {
    const banner = (n: number) => flat(n, ["menu", `banner ${n}`, "cart"]);
    const part = partlySettled([banner(1), banner(2), banner(3), banner(4)]);
    expect(part?.earlier?.map((read) => read.id)).toEqual([1, 2, 3]);
  });

  it("allow one swipe to look for an element, no more", () => {
    expect(MOVING_SCROLL_LIMIT).toBe(1);
  });
});

describe("the moving part of a snapshot", () => {
  const withMoving = (moving?: ReadonlySet<number>): Snapshot => ({
    ...flat(1, ["calm", "turns"]),
    ...(moving === undefined ? {} : { moving }),
  });

  it("says whether there is one, and which nodes are on it", () => {
    expect(hasMovingPart(withMoving())).toBe(false);
    expect(hasMovingPart(withMoving(new Set()))).toBe(false);
    expect(hasMovingPart(withMoving(new Set([1])))).toBe(true);
    expect(isMoving(withMoving(new Set([1])), 1)).toBe(true);
    expect(isMoving(withMoving(new Set([1])), 0)).toBe(false);
  });

  it("blanks the words of the moving nodes, and only theirs", () => {
    const nodes = withoutMovingWords(withMoving(new Set([1])));
    expect(nodes.map((n) => n.text)).toEqual(["calm", ""]);
    expect(nodes[1]?.bounds).toEqual(flat(1, ["calm", "turns"]).nodes[1]?.bounds);
  });

  it("is the very same nodes for a snapshot that held still", () => {
    const calm = withMoving();
    expect(withoutMovingWords(calm)).toBe(calm.nodes);
  });
});

describe("readDirection leaves out the nodes it is told to skip", () => {
  /** A container (0) with two rows; in each the first leaf of the dump is to the right of the second (right to left). */
  function page(): ScreenNode[] {
    const leaves = [
      node(1, { text: "الرئيسية", bounds: box(600, 600, 1000, 700), parent: 0, depth: 1 }),
      node(2, { text: "التصنيفات", bounds: box(100, 600, 500, 700), parent: 0, depth: 1 }),
      // A ticker whose two items are laid out the other way, as a marquee does while it scrolls.
      node(3, { text: "عرض ١", bounds: box(100, 800, 400, 900), parent: 0, depth: 1 }),
      node(4, { text: "عرض ٢", bounds: box(600, 800, 900, 900), parent: 0, depth: 1 }),
      node(5, { text: "عرض ٣", bounds: box(100, 1000, 400, 1100), parent: 0, depth: 1 }),
      node(6, { text: "عرض ٤", bounds: box(600, 1000, 900, 1100), parent: 0, depth: 1 }),
    ];
    return [node(0, { children: [1, 2, 3, 4, 5, 6] }), ...leaves];
  }

  it("reads the page as left to right when the moving ticker is counted, and as right to left when it is left out", () => {
    expect(readDirection(page(), 0)).toBe(0);
    expect(readDirection(page(), 0, new Set([3, 4, 5, 6]))).toBe(1);
  });

  it("gives null when nothing is left to read", () => {
    expect(readDirection(page(), 0, new Set([1, 2, 3, 4, 5, 6]))).toBeNull();
  });
});

describe("settle with a part set aside", () => {
  const DUMP_MS = 300;

  function clockOf(): Clock {
    let at = 1_000_000;
    return {
      now: () => at,
      sleep: (ms: number) => {
        at += ms;
        return Promise.resolve();
      },
    };
  }

  function xmlOf(texts: readonly string[]): string {
    const leaves = texts
      .map(
        (text, index) =>
          `<node index="${index + 1}" text="${text}" resource-id="" class="android.widget.TextView" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,${index * 100}][500,${index * 100 + 90}]" drawing-order="${index + 1}" hint="" />`,
      )
      .join("");
    return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]" drawing-order="0" hint="">${leaves}</node></hierarchy>`;
  }

  /** Dumps that each cost `DUMP_MS`; the Nth answer is `frames(N)`. */
  function source(frames: (n: number) => string | null) {
    const clock = clockOf();
    let n = 0;
    const adb = {
      dump: async () => {
        n += 1;
        const frame = frames(n);
        await clock.sleep(DUMP_MS);
        if (frame === null) throw new AdbError("not_settled", "no idle state");
        return frame;
      },
    } satisfies Pick<Adb, "dump">;
    return { clock, source: new SnapshotSource(adb, clock), dumps: () => n };
  }

  const turning = (n: number) => xmlOf(["menu", "search", `banner ${n}`, "cart"]);

  it("reads a screen with a banner that never holds still: `settled`, with the banner in `moving`", async () => {
    const { clock, source: dumps } = source(turning);
    const result = await settle(dumps, clock, { minReads: 4, setAside: true });
    expect(result.state).toBe("settled");
    if (result.state !== "settled") return;
    const moved = [...(result.snapshot.moving ?? [])].map(
      (order) => result.snapshot.nodes[order]?.text,
    );
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatch(/^banner \d+$/u);
  });

  it("reads the screen after a link launched the app: the first dump, taken while it drew, is left out", async () => {
    // The production run of ledger R39: four dumps, the first of 17 nodes while the app launched, the last three of the
    // home page with its banner turning. Compared with the first, 60 of 76 nodes had "moved".
    const launched = (n: number) => (n === 1 ? xmlOf(["splash"]) : turning(n));
    const { clock, source: dumps } = source(launched);
    const result = await settle(dumps, clock, { minReads: 4, maxMs: 900, setAside: true });
    expect(result.state).toBe("settled");
    if (result.state !== "settled") return;
    const moved = [...(result.snapshot.moving ?? [])].map(
      (order) => result.snapshot.nodes[order]?.text,
    );
    expect(moved).toEqual([expect.stringMatching(/^banner \d+$/u)]);
  });

  it("takes more dumps while the app is still drawing: two launch dumps, then the home page with its banner", async () => {
    // The production run of ledger R41: dumps of 17, 4, 74 and 75 nodes. The four the check had were not enough to tell
    // the banner from the launch; two more are.
    const launched = (n: number) =>
      n === 1 ? xmlOf(["splash", "logo"]) : n === 2 ? xmlOf(["splash"]) : turning(n);
    const { clock, source: dumps, dumps: count } = source(launched);
    const result = await settle(dumps, clock, { minReads: 4, maxMs: 900, setAside: true });
    expect(result.state).toBe("settled");
    if (result.state !== "settled") return;
    expect(
      [...(result.snapshot.moving ?? [])].map((order) => result.snapshot.nodes[order]?.text),
    ).toEqual([expect.stringMatching(/^banner \d+$/u)]);
    expect(count()).toBeLessThanOrEqual(4 + SETTLE_EXTRA_ATTEMPTS);
  });

  it("without the option it is still not_settled, as before", async () => {
    const { clock, source: dumps } = source(turning);
    expect(await settle(dumps, clock, { minReads: 4 })).toEqual({ state: "not_settled" });
  });

  it("a screen that settles is `settled` without a moving part, with or without the option", async () => {
    const calm = (n: number) => (n < 3 ? xmlOf([`early ${n}`]) : xmlOf(["calm"]));
    const { clock, source: dumps } = source(calm);
    const result = await settle(dumps, clock, { minReads: 4, setAside: true });
    expect(result.state).toBe("settled");
    if (result.state === "settled") expect(result.snapshot.moving).toBeUndefined();
  });

  it("gives not_settled when the dumps stop being read, after two more tries", async () => {
    const { clock, source: dumps, dumps: count } = source((n) => (n >= 10 ? null : turning(n)));
    // From the tenth dump on the screen answers "no idle state": the check ends at the first give-up, and then asks twice.
    const result = await settle(dumps, clock, { minReads: 10, maxMs: 0, setAside: true });
    expect(result).toEqual({ state: "not_settled" });
    expect(count()).toBe(10 + SETTLE_EXTRA_ATTEMPTS);
  });

  it("asks for one more dump when the last one was not read, and reads the screen apart from its moving part", async () => {
    // The dump numbered fifteen is where the check would end (700 ms a dump); it is busy, the next one is read.
    const { clock, source: dumps, dumps: count } = source((n) => (n === 15 ? null : turning(n)));
    const result = await settle(dumps, clock, { minReads: 4, setAside: true });
    expect(result.state).toBe("settled");
    expect(count()).toBe(16);
  });

  it("does not ask for more dumps without the option, or when they were read", async () => {
    const strict = source((n) => (n === 15 ? null : turning(n)));
    expect(await settle(strict.source, strict.clock, { minReads: 4 })).toEqual({
      state: "not_settled",
    });
    const read = source(turning);
    await settle(read.source, read.clock, { minReads: 4, setAside: true });
    expect(read.dumps()).toBe(15);
  });

  it("gives not_settled when most of the screen changes", async () => {
    const { clock, source: dumps } = source((n) => xmlOf([`a ${n}`, `b ${n}`, `c ${n}`, "d"]));
    expect(await settle(dumps, clock, { minReads: 4, setAside: true })).toEqual({
      state: "not_settled",
    });
  });
});

describe("a surface reads a screen with a banner that keeps turning", () => {
  const container: AndroidFind = { id: "content" };

  function leaf(
    order: number,
    text: string,
    id: string,
    at: Bounds,
    extra: { clickable?: boolean } = {},
  ): string {
    return `<node index="${order}" text="${text}" resource-id="${id}" class="android.widget.${extra.clickable === true ? "Button" : "TextView"}" package="${APP}" content-desc="" checkable="false" checked="false" clickable="${extra.clickable === true}" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[${at.left},${at.top}][${at.right},${at.bottom}]" drawing-order="${order}" hint="" />`;
  }

  /** The home page: a banner that turns over, two rows of an Arabic page (right to left), a tab. */
  function home(
    n: number,
    options: {
      banner?: boolean;
      cta?: boolean;
      /** Three rows of a ticker, laid out left to right, whose words change on every dump. */
      ticker?: boolean;
      scrollable?: boolean;
      /** The chips (stable, one id): two of them, or one from the dump numbered `chipGoneAt`. */
      chipGoneAt?: number;
    } = {},
  ): string {
    const { banner = true, cta = false, ticker = false, scrollable = false } = options;
    const rows =
      leaf(2, "الرئيسية", "row_a1", box(600, 600, 1000, 700)) +
      leaf(3, "التصنيفات", "row_a2", box(100, 600, 500, 700)) +
      leaf(4, "السلة", "row_b1", box(600, 800, 1000, 900)) +
      leaf(5, "حسابي", "row_b2", box(100, 800, 500, 900));
    const turning = banner ? leaf(1, `عرض ${n}`, "banner", box(0, 100, 1080, 500)) : "";
    // Rows that are laid out the other way and keep changing: counted, they would say the page is left to right.
    const marquee = ticker
      ? [1300, 1400, 1500]
          .map(
            (top, index) =>
              leaf(20 + index * 2, `خبر ${n}-${index}a`, "", box(100, top, 400, top + 80)) +
              leaf(21 + index * 2, `خبر ${n}-${index}b`, "", box(600, top, 900, top + 80)),
          )
          .join("")
      : "";
    // Two stable leaves that are not side by side, so that the moving ones stay under half of the nodes.
    const stacked = ticker
      ? leaf(30, "ثابت ١", "", box(100, 1600, 500, 1680)) +
        leaf(31, "ثابت ٢", "", box(100, 1700, 500, 1780))
      : "";
    const chips =
      options.chipGoneAt === undefined
        ? ""
        : leaf(40, "رقاقة", "chip", box(100, 1800, 300, 1880)) +
          (n >= options.chipGoneAt ? "" : leaf(41, "رقاقة", "chip", box(400, 1800, 600, 1880)));
    // A button with no words of its own: its label is the text of the child, which is the banner's offer, turning over.
    const button = cta
      ? `<node index="7" text="" resource-id="cta" class="android.widget.Button" package="${APP}" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,1000][900,1200]" drawing-order="7" hint="">${leaf(8, `اشتر ${n}`, "", box(120, 1020, 880, 1180))}</node>`
      : "";
    return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]" drawing-order="0" hint=""><node index="0" text="" resource-id="content" class="android.view.View" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="${scrollable}" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2000]" drawing-order="1" hint="">${turning}${rows}${marquee}${stacked}${chips}${button}</node>${leaf(6, "الرئيسية", "tab_home", box(0, 2200, 270, 2400), { clickable: true })}</node></hierarchy>`;
  }

  function rig(frames: (n: number) => string) {
    let at = 1_000_000;
    const clock: Clock = {
      now: () => at,
      sleep: (ms: number) => {
        at += ms;
        return Promise.resolve();
      },
    };
    let dumps = 0;
    let swipes = 0;
    const adb = {
      dump: async () => {
        dumps += 1;
        const frame = frames(dumps);
        at += 300;
        return frame;
      },
      swipe: async () => {
        swipes += 1;
        at += 300;
      },
    } as unknown as Adb;
    const surface = new AndroidSurface({ adb, app: APP, clock, wait: () => Promise.resolve() });
    return { surface, dumps: () => dumps, swipes: () => swipes };
  }

  const mapped = (find: AndroidFind) => ({ find }) as unknown as FoundMapElement;

  it("reads the direction of the page from the rows that hold still, not from a ticker laid out the other way", async () => {
    const { surface } = rig((n) => home(n, { ticker: true }));
    const result = await surface.candidates(mapped(container), { layout: true });
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    // Counted with the ticker's three rows the page would read left to right (0): only the rows that hold still are read.
    expect(await surface.readLayout(result.handleOf(0))).toEqual({ direction: 1 });
  });

  it("reads the direction of the page from the rows that hold still", async () => {
    const { surface } = rig((n) => home(n));
    const result = await surface.candidates(mapped(container), { layout: true });
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(await surface.readLayout(result.handleOf(0))).toEqual({ direction: 1 });
  });

  it("does not read a container's text or name when a part under it keeps changing", async () => {
    const { surface } = rig((n) => home(n));
    expect((await surface.candidates(mapped(container))).state).toBe("not_settled");
  });

  it("finds an element that holds still, and says so for the screen", async () => {
    const { surface } = rig((n) => home(n));
    const result = await surface.candidates(mapped({ id: "tab_home" }));
    expect(result.state).toBe("ok");
    if (result.state === "ok") expect(result.items).toMatchObject([{ visible: true }]);
    expect(await surface.settle()).toBe("settled");
  });

  it("reads the label of an element without the words that keep changing", async () => {
    const { surface } = rig((n) => home(n));
    const result = await surface.candidates(mapped({ id: "tab_home" }));
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    // Its label is the text of the node before it, the content, which holds the banner: the banner's words are left out.
    expect(result.items[0]?.label).toContain("التصنيفات");
    expect(result.items[0]?.label).not.toContain("عرض");
  });

  it("does not take a button whose name is made of the words that keep changing", async () => {
    const { surface } = rig((n) => home(n, { cta: true }));
    expect((await surface.candidates(mapped({ id: "cta" }))).state).toBe("not_settled");
  });

  it("does not find the banner: a value on the part that keeps changing is not measured", async () => {
    const { surface } = rig((n) => home(n));
    expect((await surface.candidates(mapped({ id: "banner" }))).state).toBe("not_settled");
  });

  it("does not call an element absent: it may be on the part that keeps changing", async () => {
    const { surface } = rig((n) => home(n));
    expect((await surface.candidates(mapped({ id: "not_there" }))).state).toBe("not_settled");
  });

  it("does not read a direction from nothing: when only moving rows are labelled the layout is not_settled", async () => {
    // Two leaves side by side whose words change on every dump, and nothing else with words: read, they would say a
    // direction; set aside, there is none to read.
    const onlyMoving = (n: number) =>
      `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]" drawing-order="0" hint=""><node index="0" text="" resource-id="content" class="android.view.View" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2000]" drawing-order="1" hint="">${leaf(1, `عرض ${n}`, "", box(600, 100, 1000, 200))}${leaf(2, `عرض ${n}-b`, "", box(100, 100, 500, 200))}</node>${leaf(3, "", "", box(0, 2200, 270, 2400))}${leaf(4, "", "", box(300, 2200, 570, 2400))}</node></hierarchy>`;
    const { surface } = rig(onlyMoving);
    expect((await surface.candidates(mapped(container), { layout: true })).state).toBe(
      "not_settled",
    );
  });

  it("says in the outline how many nodes kept changing, and lists the rest", async () => {
    const { surface } = rig((n) => home(n));
    const read = await surface.outlineRead();
    expect(read.state).toBe("read");
    expect(read.moving).toBe(1);
    expect(read.items.length).toBeGreaterThan(0);
  });

  it("marks in the outline what a run reads nothing from: the banner, and the button that shows its words", async () => {
    const { surface } = rig((n) => home(n, { cta: true }));
    const read = await surface.outlineRead();
    const marked = read.items.filter((item) => item.moving === true).map((item) => item.find);
    expect(marked).toEqual(expect.arrayContaining([{ id: "banner" }, { id: "cta" }]));
    // What holds still is not marked, and a label is given without the words that keep changing.
    const tab = read.items.find(
      (item) => JSON.stringify(item.find) === JSON.stringify({ id: "tab_home" }),
    );
    expect(tab?.moving).toBeUndefined();
    expect(read.items.some((item) => /عرض|اشتر/u.test(item.label))).toBe(false);
  });

  it("reads once for the whole screen: a second element does not wait for the dumps again", async () => {
    const { surface, dumps } = rig((n) => home(n));
    await surface.candidates(mapped({ id: "tab_home" }));
    const afterFirst = dumps();
    await surface.candidates(mapped(container), { layout: true });
    await surface.candidates(mapped({ id: "banner" }));
    expect(dumps()).toBe(afterFirst);
  });

  it("swipes once at most to look for an element on a screen with a moving part, and ends not_settled", async () => {
    const { surface, swipes } = rig((n) => home(n, { scrollable: true }));
    const result = await surface.candidates(mapped({ id: "not_there" }));
    expect(result.state).toBe("not_settled");
    // Each swipe settles the screen again, about 20 s of dumps on the iBrand app: four swipes would run out the step.
    expect(swipes()).toBe(1);
  });

  it("does not read a list in full on a screen with a moving part, and swipes nothing for it", async () => {
    const { surface, swipes } = rig((n) => home(n, { scrollable: true }));
    const result = await surface.candidates(mapped({ id: "tab_home" }));
    if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
    expect(await surface.listIsPartial(result.handleOf(0))).toBeNull();
    expect(swipes()).toBe(0);
  });

  it("does not use a label that the caller needs when it is made of the words that keep changing", async () => {
    const needed = rig((n) => home(n));
    expect(
      (await needed.surface.candidates(mapped({ id: "tab_home" }), { label: true })).state,
    ).toBe("not_settled");
    const unused = rig((n) => home(n));
    expect(
      (await unused.surface.candidates(mapped({ id: "tab_home" }), { label: false })).state,
    ).toBe("ok");
  });

  it("does not count matches when one has left the screen while it was read", async () => {
    // The rig reads 15 dumps; the second chip is on the first fourteen and gone from the fifteenth.
    const counted = rig((n) => home(n, { chipGoneAt: 15 }));
    expect((await counted.surface.candidates(mapped({ id: "chip" }), { all: true })).state).toBe(
      "not_settled",
    );
    const single = rig((n) => home(n, { chipGoneAt: 15 }));
    const one = await single.surface.candidates(mapped({ id: "chip" }));
    expect(one.state).toBe("ok");
    if (one.state === "ok") expect(one.items).toHaveLength(1);
  });

  it("glances at the screen without a swipe, for telling which page it is", async () => {
    const glance = rig((n) => home(n, { banner: false, scrollable: true }));
    const result = await glance.surface.candidates(mapped({ id: "not_there" }), { glance: true });
    expect(result.state).toBe("ok");
    expect(glance.swipes()).toBe(0);
    const search = rig((n) => home(n, { banner: false, scrollable: true }));
    await search.surface.candidates(mapped({ id: "not_there" }));
    expect(search.swipes()).toBeGreaterThan(0);
  });

  it("a page that holds still is read as it always was, with no moving part", async () => {
    const { surface } = rig((n) => home(n, { banner: false }));
    expect((await surface.candidates(mapped(container))).state).toBe("ok");
    expect((await surface.outlineRead()).moving).toBe(0);
  });
});
