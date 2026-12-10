import { describe, expect, it } from "vitest";
import { DumpError, parseDump } from "../src/android/dump.js";
import {
  ANDROID_SETTLE_MIN_READS,
  type Clock,
  displayOf,
  isPartialList,
  listEndsOnScreen,
  listStartsOnScreen,
  SnapshotSource,
  sameScreen,
  scrollables,
  scrollBack,
  scrollUp,
  settle,
  swipeRegion,
} from "../src/android/screen.js";
import { type Adb, AdbError, type Snapshot } from "../src/android/types.js";

const DEFAULTS: Readonly<Record<string, string>> = {
  index: "0",
  text: "",
  "resource-id": "",
  class: "android.widget.TextView",
  package: "com.demo",
  "content-desc": "",
  hint: "",
  checkable: "false",
  checked: "false",
  clickable: "false",
  enabled: "true",
  focusable: "false",
  focused: "false",
  scrollable: "false",
  "long-clickable": "false",
  password: "false",
  selected: "false",
  bounds: "[0,0][1080,2400]",
  "drawing-order": "0",
};

function node(overrides: Readonly<Record<string, string>> = {}, children: string[] = []): string {
  const attrs = { ...DEFAULTS, ...overrides };
  const rendered = Object.entries(attrs)
    .map(([key, value]) => `${key}="${value}"`)
    .join(" ");
  return children.length === 0
    ? `<node ${rendered} />`
    : `<node ${rendered}>${children.join("")}</node>`;
}

function dump(root: string): string {
  return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${root}</hierarchy>`;
}

function snapshotOf(xml: string): Snapshot {
  return parseDump(xml, 1, 0);
}

/** A clock that only moves when it is asked to sleep. */
function fakeClock(): { clock: Clock; sleeps: number[]; elapsed: () => number } {
  const start = 1000;
  let time = start;
  const sleeps: number[] = [];
  const clock: Clock = {
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
    },
  };
  return { clock, sleeps, elapsed: () => time - start };
}

/** Answers each dump with the next item; the last item repeats. Records the clock reading of every call. */
function scripted(
  items: readonly (string | Error)[],
  now: () => number,
): { adb: Pick<Adb, "dump">; times: number[] } {
  const times: number[] = [];
  const adb = {
    dump: async () => {
      const index = Math.min(times.length, items.length - 1);
      times.push(now());
      const item = items[index];
      if (item === undefined) throw new Error("no scripted dump");
      if (item instanceof Error) throw item;
      return item;
    },
  } satisfies Pick<Adb, "dump">;
  return { adb, times };
}

/** A screen that never settles: every dump differs from the one before. */
function changing(now: () => number): { adb: Pick<Adb, "dump">; times: number[] } {
  const times: number[] = [];
  const adb = {
    dump: async () => {
      times.push(now());
      return dump(node({ text: `frame ${times.length}` }));
    },
  } satisfies Pick<Adb, "dump">;
  return { adb, times };
}

function swipeStub(failOn?: number): {
  adb: Pick<Adb, "swipe">;
  calls: [number, number, number, number][];
} {
  const calls: [number, number, number, number][] = [];
  const adb = {
    swipe: async (x1: number, y1: number, x2: number, y2: number) => {
      calls.push([x1, y1, x2, y2]);
      if (failOn === calls.length) throw new AdbError("timeout", "swipe timed out");
    },
  } satisfies Pick<Adb, "swipe">;
  return { adb, calls };
}

const FULL = { left: 0, top: 0, right: 1080, bottom: 2400 };

/** A screen whose root holds one scrollable list (order 1) of rows. */
function listScreen(rows: string[]): string {
  const rowNodes = rows.map((text) => node({ text, bounds: "[0,200][1080,300]" }));
  const list = node(
    {
      class: "androidx.recyclerview.widget.RecyclerView",
      "resource-id": "com.demo:id/list",
      scrollable: "true",
      bounds: "[0,200][1080,2000]",
    },
    rowNodes,
  );
  return dump(node({}, [list]));
}

describe("sameScreen", () => {
  const base = snapshotOf(dump(node({ text: "Hello" }, [node({ text: "Child" })])));

  const compared: [string, Record<string, string>][] = [
    ["class", { class: "android.widget.Button" }],
    ["package", { package: "com.other" }],
    ["resource-id", { "resource-id": "com.demo:id/x" }],
    ["text", { text: "Bye" }],
    ["content-desc", { "content-desc": "label" }],
    ["hint", { hint: "type here" }],
    ["bounds", { bounds: "[0,0][500,500]" }],
    ["checked", { checked: "true" }],
    ["enabled", { enabled: "false" }],
    ["focused", { focused: "true" }],
    ["scrollable", { scrollable: "true" }],
    ["selected", { selected: "true" }],
    ["password", { password: "true" }],
  ];

  for (const [field, override] of compared) {
    it(`a changed ${field} is a different screen`, () => {
      const other = snapshotOf(
        dump(node({ text: "Hello", ...override }, [node({ text: "Child" })])),
      );
      expect(sameScreen(base, other)).toBe(false);
    });
  }

  it("a changed text in a child node is a different screen", () => {
    const other = snapshotOf(dump(node({ text: "Hello" }, [node({ text: "Other" })])));
    expect(sameScreen(base, other)).toBe(false);
  });

  it("a different number of nodes is a different screen", () => {
    const other = snapshotOf(dump(node({ text: "Hello" })));
    expect(sameScreen(base, other)).toBe(false);
  });

  it("ignores drawing order, index, and the id and time of the snapshot", () => {
    const other = snapshotOf(
      dump(
        node({ text: "Hello", index: "7", "drawing-order": "9" }, [
          node({ text: "Child", index: "3" }),
        ]),
      ),
    );
    const later: Snapshot = { ...other, id: 42, takenAt: 99999 };
    expect(sameScreen(base, later)).toBe(true);
  });
});

describe("settle", () => {
  const screen = snapshotOf(dump(node({ text: "Stable" })));
  const screenXml = dump(node({ text: "Stable" }));

  it("settles on the second dump when the two are equal", async () => {
    const { clock, sleeps } = fakeClock();
    const { adb, times } = scripted([screenXml], clock.now);
    const source = new SnapshotSource(adb, clock);
    const result = await settle(source, clock);
    expect(result.state).toBe("settled");
    expect(times).toHaveLength(2);
    expect(sleeps).toEqual([400]);
    if (result.state === "settled") expect(sameScreen(result.snapshot, screen)).toBe(true);
  });

  it("settles after three changes", async () => {
    const { clock } = fakeClock();
    const items = [
      dump(node({ text: "one" })),
      dump(node({ text: "two" })),
      dump(node({ text: "three" })),
      dump(node({ text: "four" })),
      dump(node({ text: "four" })),
    ];
    const { adb, times } = scripted(items, clock.now);
    const result = await settle(new SnapshotSource(adb, clock), clock);
    expect(result.state).toBe("settled");
    expect(times).toHaveLength(5);
  });

  it("gives not_settled after about 10 s of fake time, with a bounded number of dumps", async () => {
    const { clock, elapsed } = fakeClock();
    const { adb, times } = changing(clock.now);
    const result = await settle(new SnapshotSource(adb, clock), clock);
    expect(result).toEqual({ state: "not_settled" });
    expect(elapsed()).toBeGreaterThanOrEqual(10000);
    expect(elapsed()).toBeLessThanOrEqual(10400);
    expect(times.length).toBeGreaterThan(2);
    expect(times.length).toBeLessThanOrEqual(30);
  });

  it("retries dumps that report not_settled, unreadable, or a DumpError", async () => {
    const { clock } = fakeClock();
    const items: (string | Error)[] = [
      new AdbError("not_settled", "could not get idle state"),
      new AdbError("unreadable", "no xml"),
      new DumpError("malformed"),
      screenXml,
      screenXml,
    ];
    const { adb, times } = scripted(items, clock.now);
    const result = await settle(new SnapshotSource(adb, clock), clock);
    expect(result.state).toBe("settled");
    expect(times).toHaveLength(5);
  });

  it("propagates a timeout AdbError", async () => {
    const { clock } = fakeClock();
    const { adb } = scripted([new AdbError("timeout", "killed")], clock.now);
    await expect(settle(new SnapshotSource(adb, clock), clock)).rejects.toMatchObject({
      name: "AdbError",
      kind: "timeout",
    });
  });

  it("respects minGapMs between two dumps", async () => {
    const { clock } = fakeClock();
    const { adb, times } = scripted([screenXml], clock.now);
    const result = await settle(new SnapshotSource(adb, clock), clock, { minGapMs: 1000 });
    expect(result.state).toBe("settled");
    expect(times).toHaveLength(2);
    expect((times[1] ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(1000);
  });

  it("with maxMs 0 still takes one dump and gives not_settled", async () => {
    const { clock } = fakeClock();
    const { adb, times } = scripted([screenXml], clock.now);
    const result = await settle(new SnapshotSource(adb, clock), clock, { maxMs: 0 });
    expect(result).toEqual({ state: "not_settled" });
    expect(times).toHaveLength(1);
  });
});

/**
 * The emulator of the Mac took 4.7 s for one dump of the iBrand app (2026-12-09). With the 10 s limit alone a screen
 * that was still drawing got two dumps, they differed, and the screen was called empty.
 */
describe("settle with slow dumps", () => {
  const DUMP_MS = 4700;

  /** Dumps that each cost `DUMP_MS` of the clock; the Nth answer is `frames[N]`, the last one repeats. */
  function slow(frames: readonly string[]) {
    const { clock, elapsed } = fakeClock();
    const times: number[] = [];
    const adb = {
      dump: async () => {
        times.push(clock.now());
        const frame = frames[Math.min(times.length - 1, frames.length - 1)] ?? "";
        await clock.sleep(DUMP_MS);
        return frame;
      },
    } satisfies Pick<Adb, "dump">;
    return { clock, adb, times, elapsed };
  }

  const frame = (text: string) => dump(node({ text }));
  const READS = { minReads: ANDROID_SETTLE_MIN_READS };

  it("reads the Android minimum as four dumps", () => {
    expect(ANDROID_SETTLE_MIN_READS).toBe(4);
  });

  it("with the plain limit gives up after two slow dumps that differ (the defect)", async () => {
    const { clock, adb, times } = slow([frame("a"), frame("b"), frame("c"), frame("c")]);
    const result = await settle(new SnapshotSource(adb, clock), clock);
    expect(result).toEqual({ state: "not_settled" });
    expect(times.length).toBeLessThanOrEqual(3);
  });

  it("with minReads 4 keeps reading and settles on the third and fourth dumps", async () => {
    const { clock, adb, times } = slow([frame("a"), frame("b"), frame("c"), frame("c")]);
    const result = await settle(new SnapshotSource(adb, clock), clock, READS);
    expect(result.state).toBe("settled");
    expect(times).toHaveLength(4);
  });

  it("with minReads 4 gives not_settled after exactly four dumps of a screen that never stops", async () => {
    const { clock, adb, times, elapsed } = slow([
      frame("a"),
      frame("b"),
      frame("c"),
      frame("d"),
      frame("e"),
      frame("f"),
    ]);
    const result = await settle(new SnapshotSource(adb, clock), clock, READS);
    expect(result).toEqual({ state: "not_settled" });
    expect(times).toHaveLength(4);
    // Four dumps and the three pauses between them: about 20 s, not the 10 s of the plain limit.
    expect(elapsed()).toBeGreaterThanOrEqual(4 * DUMP_MS);
    expect(elapsed()).toBeLessThanOrEqual(4 * DUMP_MS + 3 * 400 + 1);
  });

  it("counts a dump that reports a busy screen as a read, so a busy screen cannot be waited for for ever", async () => {
    const { clock, elapsed } = fakeClock();
    let reads = 0;
    const source = {
      take: async () => {
        reads += 1;
        await clock.sleep(DUMP_MS);
        throw new AdbError("not_settled", "could not get idle state");
      },
    };
    const result = await settle(source as unknown as SnapshotSource, clock, READS);
    expect(result).toEqual({ state: "not_settled" });
    expect(reads).toBe(4);
    expect(elapsed()).toBeLessThan(25000);
  });

  it("does not ask for more reads from a screen that is fast and still", async () => {
    const { clock, adb, times } = slow([frame("a")]);
    const result = await settle(new SnapshotSource(adb, clock), clock, READS);
    expect(result.state).toBe("settled");
    expect(times).toHaveLength(2);
  });
});

describe("scrollUp and scrollBack", () => {
  it("scrollUp swipes once from 70% to 30% of the height at the centre, inside the display", async () => {
    const { clock, sleeps } = fakeClock();
    const swipes = swipeStub();
    await scrollUp(swipes.adb, FULL, clock);
    expect(swipes.calls).toEqual([[540, 1680, 540, 720]]);
    expect(sleeps).toEqual([300]);
  });

  it("scrollBack swipes from 30% to 70%", async () => {
    const { clock } = fakeClock();
    const swipes = swipeStub();
    await scrollBack(swipes.adb, FULL, clock);
    expect(swipes.calls).toEqual([[540, 720, 540, 1680]]);
  });

  it("clamps the points so they lie strictly inside a tiny display", async () => {
    const { clock } = fakeClock();
    const swipes = swipeStub();
    const tiny = { left: 0, top: 0, right: 4, bottom: 4 };
    await scrollUp(swipes.adb, tiny, clock);
    const [x1, y1, x2, y2] = swipes.calls[0] ?? [0, 0, 0, 0];
    for (const x of [x1, x2]) expect(x).toBeGreaterThanOrEqual(tiny.left + 1);
    for (const x of [x1, x2]) expect(x).toBeLessThanOrEqual(tiny.right - 2);
    for (const y of [y1, y2]) expect(y).toBeGreaterThanOrEqual(tiny.top + 1);
    for (const y of [y1, y2]) expect(y).toBeLessThanOrEqual(tiny.bottom - 2);
  });
});

describe("scrollables and displayOf", () => {
  it("returns the scrollable nodes of the app with an area, in document order", () => {
    const xml = dump(
      node({}, [
        node({ scrollable: "true", "resource-id": "a" }),
        node({ scrollable: "true", package: "com.other" }),
        node({ scrollable: "false" }),
        node({ scrollable: "true", bounds: "[5,5][5,50]" }),
        node({ scrollable: "true", "resource-id": "b" }),
      ]),
    );
    expect(scrollables(snapshotOf(xml), "com.demo")).toEqual([1, 5]);
  });

  it("gives the root bounds, and null for an empty snapshot", () => {
    expect(displayOf(snapshotOf(dump(node())))).toEqual(FULL);
    expect(displayOf(snapshotOf('<hierarchy rotation="0"/>'))).toBeNull();
  });
});

describe("swipeRegion", () => {
  it("is the whole display when the app has no scrollable node", () => {
    expect(swipeRegion(snapshotOf(dump(node({}, [node({})]))), "com.demo")).toEqual(FULL);
  });

  it("is the largest scrollable node of the app, so a page made room for the keyboard is swiped above the keys", () => {
    const xml = dump(
      node({}, [
        node({ scrollable: "true", bounds: "[0,0][1080,1400]" }),
        node({ scrollable: "true", bounds: "[0,300][1080,500]" }),
        node({ scrollable: "true", package: "com.other", bounds: "[0,0][1080,2400]" }),
      ]),
    );
    expect(swipeRegion(snapshotOf(xml), "com.demo")).toEqual({
      left: 0,
      top: 0,
      right: 1080,
      bottom: 1400,
    });
  });

  it("is cut to the display, and a node outside it is not a region", () => {
    const xml = dump(
      node({}, [
        node({ scrollable: "true", bounds: "[0,1000][1080,3000]" }),
        node({ scrollable: "true", bounds: "[0,2500][1080,3500]" }),
      ]),
    );
    expect(swipeRegion(snapshotOf(xml), "com.demo")).toEqual({
      left: 0,
      top: 1000,
      right: 1080,
      bottom: 2400,
    });
  });

  it("is null when the dump holds no display", () => {
    expect(swipeRegion(snapshotOf('<hierarchy rotation="0"/>'), "com.demo")).toBeNull();
  });
});

describe("listEndsOnScreen", () => {
  /** A scrolling list in [0,200][1080,2000] with one line at each of the given [top, bottom] pairs. */
  function listWith(lines: ReadonlyArray<readonly [number, number]>): Snapshot {
    const rows = lines.map(([top, bottom]) =>
      node({ text: "10.00", "resource-id": "line", bounds: `[0,${top}][1080,${bottom}]` }),
    );
    const list = node(
      { scrollable: "true", "resource-id": "list", bounds: "[0,200][1080,2000]" },
      rows,
    );
    return snapshotOf(dump(node({}, [list])));
  }

  function linesOf(snapshot: Snapshot): Snapshot["nodes"] {
    return snapshot.nodes.filter((item) => item.resourceId === "line");
  }

  it("is true when the lines end with room for another line and a quarter of the container below them", () => {
    const snapshot = listWith([
      [300, 400],
      [500, 600],
    ]);
    expect(listEndsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(true);
  });

  it("is false when the last line runs down to the container's lower edge", () => {
    const snapshot = listWith([
      [300, 400],
      [1900, 2000],
    ]);
    expect(listEndsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(false);
  });

  it("is false when the room left is less than one more line, or less than a quarter of the container", () => {
    const tall = listWith([[1500, 1900]]);
    expect(listEndsOnScreen(tall, 1, linesOf(tall))).toBe(false);
    const nearEdge = listWith([[1500, 1600]]);
    expect(listEndsOnScreen(nearEdge, 1, linesOf(nearEdge))).toBe(false);
  });

  it("looks at the lowest line, not the first", () => {
    const snapshot = listWith([
      [1850, 1950],
      [300, 400],
    ]);
    expect(listEndsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(false);
  });

  it("cannot tell with no lines, a line with no height, or no container", () => {
    const snapshot = listWith([[300, 300]]);
    expect(listEndsOnScreen(snapshot, 1, [])).toBe(false);
    expect(listEndsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(false);
    expect(listEndsOnScreen(snapshot, 99, linesOf(snapshot))).toBe(false);
  });
});

describe("listStartsOnScreen", () => {
  /** A scrolling list in [0,200][1080,2000] with one line at each of the given [top, bottom] pairs. */
  function listWith(lines: ReadonlyArray<readonly [number, number]>): Snapshot {
    const rows = lines.map(([top, bottom]) =>
      node({ text: "10.00", "resource-id": "line", bounds: `[0,${top}][1080,${bottom}]` }),
    );
    const list = node(
      { scrollable: "true", "resource-id": "list", bounds: "[0,200][1080,2000]" },
      rows,
    );
    return snapshotOf(dump(node({}, [list])));
  }

  function linesOf(snapshot: Snapshot): Snapshot["nodes"] {
    return snapshot.nodes.filter((item) => item.resourceId === "line");
  }

  it("is true when there is room for two more lines of that height above the first line", () => {
    const snapshot = listWith([
      [500, 600],
      [600, 700],
    ]);
    expect(listStartsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(true);
  });

  it("is false when the first line is at the container's upper edge, or has less room than two lines", () => {
    const atEdge = listWith([[200, 300]]);
    expect(listStartsOnScreen(atEdge, 1, linesOf(atEdge))).toBe(false);
    const close = listWith([[350, 450]]);
    expect(listStartsOnScreen(close, 1, linesOf(close))).toBe(false);
    const scrolledUp = listWith([[-40, 60]]);
    expect(listStartsOnScreen(scrolledUp, 1, linesOf(scrolledUp))).toBe(false);
  });

  it("looks at the highest line, not the first in the dump", () => {
    const snapshot = listWith([
      [900, 1000],
      [210, 310],
    ]);
    expect(listStartsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(false);
  });

  it("cannot tell with no lines, a line with no height, or no container", () => {
    const snapshot = listWith([[500, 500]]);
    expect(listStartsOnScreen(snapshot, 1, [])).toBe(false);
    expect(listStartsOnScreen(snapshot, 1, linesOf(snapshot))).toBe(false);
    expect(listStartsOnScreen(snapshot, 99, linesOf(snapshot))).toBe(false);
  });
});

describe("isPartialList", () => {
  const rows = ["Apple", "Pear"];
  const original = snapshotOf(listScreen(rows));
  const listOrder = 1;

  it("returns true when the swipe changes the rows, and restores the list", async () => {
    const { clock } = fakeClock();
    const scrolled = listScreen(["Fig", "Plum"]);
    const { adb } = scripted([scrolled], clock.now);
    const swipes = swipeStub();
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      original,
      listOrder,
    );
    expect(verdict).toBe(true);
    expect(swipes.calls).toEqual([
      [540, 1460, 540, 740],
      [540, 740, 540, 1460],
    ]);
  });

  /** A list that holds every row in the dump, shown or not (an iOS tree): a row is `[text, top, bottom]` on a 2400-tall display. */
  function wholeList(rowsAt: ReadonlyArray<readonly [string, number, number]>): string {
    const rowNodes = rowsAt.map(([text, top, bottom]) =>
      node({ text, bounds: `[0,${top}][1080,${bottom}]` }),
    );
    const list = node(
      {
        class: "androidx.recyclerview.widget.RecyclerView",
        "resource-id": "com.demo:id/list",
        scrollable: "true",
        bounds: "[0,200][1080,2000]",
      },
      rowNodes,
    );
    return dump(node({ bounds: "[0,0][1080,2400]" }, [list]));
  }

  it("counts only the rows on the display, so a list whose tree holds every row still shows a scroll", async () => {
    // Before: rows 3 and 4 are shown, 1 and 2 above the display, 5 below. After the swipe the same five rows are in the
    // tree, but rows 1 and 2 are shown and 3 to 5 are not.
    const shown = snapshotOf(
      wholeList([
        ["Row 1", -300, -200],
        ["Row 2", -150, -50],
        ["Row 3", 300, 400],
        ["Row 4", 450, 550],
        ["Row 5", 2500, 2600],
      ]),
    );
    const scrolled = wholeList([
      ["Row 1", 300, 400],
      ["Row 2", 450, 550],
      ["Row 3", 2500, 2600],
      ["Row 4", 2650, 2750],
      ["Row 5", 2800, 2900],
    ]);
    const { clock } = fakeClock();
    const { adb } = scripted([scrolled], clock.now);
    const verdict = await isPartialList(
      swipeStub().adb,
      new SnapshotSource(adb, clock),
      clock,
      shown,
      listOrder,
    );
    expect(verdict).toBe(true);
  });

  it("is false when only rows outside the display differ after the swipe", async () => {
    const shown = snapshotOf(
      wholeList([
        ["Row 1", 300, 400],
        ["Row 2", 450, 550],
        ["Row 3", 2500, 2600],
      ]),
    );
    const same = wholeList([
      ["Row 1", 300, 400],
      ["Row 2", 450, 550],
      ["Row 3", 2700, 2800],
    ]);
    const { clock } = fakeClock();
    const { adb } = scripted([same], clock.now);
    const verdict = await isPartialList(
      swipeStub().adb,
      new SnapshotSource(adb, clock),
      clock,
      shown,
      listOrder,
    );
    expect(verdict).toBe(false);
  });

  it("swipes down first when asked about what is above, and back up to restore", async () => {
    const { clock } = fakeClock();
    const scrolled = listScreen(["Cherry", "Apple"]);
    const { adb } = scripted([scrolled], clock.now);
    const swipes = swipeStub();
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      original,
      listOrder,
      "above",
    );
    expect(verdict).toBe(true);
    expect(swipes.calls).toEqual([
      [540, 740, 540, 1460],
      [540, 1460, 540, 740],
    ]);
  });

  it("returns false when the swipe changes nothing, and restores the list", async () => {
    const { clock } = fakeClock();
    const { adb } = scripted([listScreen(rows)], clock.now);
    const swipes = swipeStub();
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      original,
      listOrder,
    );
    expect(verdict).toBe(false);
    expect(swipes.calls).toHaveLength(2);
    expect(swipes.calls[0]).toEqual([540, 1460, 540, 740]);
    expect(swipes.calls[1]).toEqual([540, 740, 540, 1460]);
  });

  it("returns null when the screen never settles, and still restores the list", async () => {
    const { clock } = fakeClock();
    const { adb } = changing(clock.now);
    const swipes = swipeStub();
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      original,
      listOrder,
    );
    expect(verdict).toBeNull();
    expect(swipes.calls).toHaveLength(2);
    expect(swipes.calls[1]).toEqual([540, 740, 540, 1460]);
  });

  it("returns null when the container cannot be found after the swipe, and still restores", async () => {
    const { clock } = fakeClock();
    const moved = dump(node({}, [node({ "resource-id": "com.demo:id/banner", text: "Ad" })]));
    const { adb } = scripted([moved], clock.now);
    const swipes = swipeStub();
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      original,
      listOrder,
    );
    expect(verdict).toBeNull();
    expect(swipes.calls).toHaveLength(2);
  });

  it("swallows an error of the restore step and keeps the verdict", async () => {
    const { clock } = fakeClock();
    const { adb } = scripted([listScreen(["Fig", "Plum"])], clock.now);
    const swipes = swipeStub(2);
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      original,
      listOrder,
    );
    expect(verdict).toBe(true);
    expect(swipes.calls).toHaveLength(2);
  });

  it("restores the list and then rethrows when the first swipe fails", async () => {
    const { clock } = fakeClock();
    const { adb } = scripted([listScreen(rows)], clock.now);
    const swipes = swipeStub(1);
    await expect(
      isPartialList(swipes.adb, new SnapshotSource(adb, clock), clock, original, listOrder),
    ).rejects.toMatchObject({ kind: "timeout" });
    expect(swipes.calls).toHaveLength(2);
  });

  it("returns null without swiping for an empty snapshot", async () => {
    const { clock } = fakeClock();
    const { adb } = scripted([listScreen(rows)], clock.now);
    const swipes = swipeStub();
    const empty = snapshotOf('<hierarchy rotation="0"/>');
    const verdict = await isPartialList(
      swipes.adb,
      new SnapshotSource(adb, clock),
      clock,
      empty,
      0,
    );
    expect(verdict).toBeNull();
    expect(swipes.calls).toHaveLength(0);
  });
});
