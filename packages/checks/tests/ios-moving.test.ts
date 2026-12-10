import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import type { ExpectedElement, HelperElement, HelperSnapshot } from "../src/ios/types.js";
import type { AndroidFind } from "../src/map/schema.js";
import type { FoundMapElement } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import type { IosGraph, IosScreen } from "./support/ios-screens.js";

/**
 * The iOS surface reads a screen with a part that never holds still (a banner that turns over, a ticker) as the
 * Android surface does: the part is set aside and the rest is read, and nothing is measured from the part (contract S5,
 * `android/moving.ts`). The screens are a home page of an Arabic app drawn by the helper's elements.
 */

type Frame = HelperElement["frame"];

const CONTAINER: AndroidFind = { id: "content" };

/** One element of the helper's tree. The order, the parent and the depth are given by `tree`. */
interface Part {
  readonly type: string;
  readonly identifier: string;
  readonly label: string;
  readonly frame: Frame;
  readonly children?: readonly Part[];
}

function part(
  type: string,
  identifier: string,
  label: string,
  frame: Frame,
  children: readonly Part[] = [],
): Part {
  return { type, identifier, label, frame, children };
}

function at(x: number, y: number, width: number, height: number): Frame {
  return { x, y, width, height };
}

/** The helper's elements for a tree of parts, numbered in order under one application root. */
function tree(parts: readonly Part[]): HelperElement[] {
  const elements: HelperElement[] = [];
  const add = (item: Part, parent: number | null, depth: number): number => {
    const order = elements.length;
    const element: HelperElement = {
      order,
      depth,
      parent,
      children: [],
      type: item.type,
      identifier: item.identifier,
      label: item.label,
      value: null,
      placeholder: null,
      frame: item.frame,
      enabled: true,
      selected: false,
      focused: false,
      hittable: true,
      secure: false,
    };
    elements.push(element);
    const children = (item.children ?? []).map((child) => add(child, order, depth + 1));
    elements[order] = { ...element, children };
    return order;
  };
  add(part("application", "", "Test app", at(0, 0, 390, 844), parts), null, 0);
  return elements;
}

interface HomeOptions {
  readonly banner?: boolean;
  readonly cta?: boolean;
  /** Three rows of a ticker, laid out left to right, whose words change on every read. */
  readonly ticker?: boolean;
  readonly scrollable?: boolean;
  /** Two chips (one id) on the reads before this one, and one from it on. */
  readonly chipGoneAt?: number;
  /** A mobile number field with a title above it; `focused` names the element that has the focus. */
  readonly field?: boolean;
  readonly focused?: string | null;
  /** A line that holds still between swipes and says how many swipes there were: the page moved. */
  readonly page?: number;
}

/** The home page at its `n`th read: a banner that turns over, two rows of an Arabic page (right to left), a tab. */
function home(n: number, options: HomeOptions = {}): HelperElement[] {
  const { banner = true, cta = false, ticker = false, scrollable = false } = options;
  const content: Part[] = [];
  if (banner) content.push(part("staticText", "banner", `عرض ${n}`, at(0, 40, 390, 140)));
  content.push(
    part("staticText", "row_a1", "الرئيسية", at(210, 200, 150, 30)),
    part("staticText", "row_a2", "التصنيفات", at(30, 200, 150, 30)),
    part("staticText", "row_b1", "السلة", at(210, 260, 150, 30)),
    part("staticText", "row_b2", "حسابي", at(30, 260, 150, 30)),
  );
  if (ticker) {
    // Rows that are laid out the other way and keep changing: counted, they would say the page is left to right.
    for (const [index, y] of [460, 500, 540].entries()) {
      content.push(
        part("staticText", "", `خبر ${n}-${index}a`, at(30, y, 120, 24)),
        part("staticText", "", `خبر ${n}-${index}b`, at(220, y, 120, 24)),
      );
    }
    // Stable leaves that are not side by side, so that the moving ones stay under half of the elements.
    content.push(
      part("staticText", "", "ثابت ١", at(30, 580, 150, 24)),
      part("staticText", "", "ثابت ٢", at(30, 620, 150, 24)),
      part("staticText", "", "ثابت ٣", at(30, 660, 150, 24)),
      part("staticText", "", "ثابت ٤", at(30, 700, 150, 24)),
    );
  }
  if (options.chipGoneAt !== undefined) {
    content.push(part("button", "chip", "رقاقة", at(30, 330, 70, 30)));
    if (n < options.chipGoneAt) content.push(part("button", "chip", "رقاقة", at(130, 330, 70, 30)));
  }
  if (options.page !== undefined) {
    content.push(part("staticText", "page", `صفحة ${options.page}`, at(30, 420, 330, 30)));
  }
  if (options.field === true) {
    content.push(
      part("staticText", "title", "بيانات التوصيل", at(30, 470, 330, 30)),
      part("textField", "field_mobile", "الجوال", at(30, 520, 330, 44)),
    );
  }
  if (cta) {
    // A button with no words of its own: its name is the text of the child, which is the banner's offer, turning over.
    content.push(
      part("button", "cta", "", at(30, 380, 330, 60), [
        part("staticText", "", `اشتر ${n}`, at(40, 390, 310, 40)),
      ]),
    );
  }
  const elements = tree([
    part(scrollable ? "scrollView" : "other", "content", "", at(0, 0, 390, 760), content),
    part("button", "tab_home", "الرئيسية", at(0, 780, 97, 64)),
  ]);
  const focused = options.focused ?? null;
  return focused === null
    ? elements
    : elements.map((item) => (item.identifier === focused ? { ...item, focused: true } : item));
}

/** One foreground screen with no transitions: every read is drawn by `frames`. */
function graphOf(elements: readonly HelperElement[]): IosGraph {
  const screen: IosScreen = {
    snapshot: { truncated: false, elements: [...elements] },
    picture: null,
    state: {
      app: "foreground",
      modal: "none",
      keyboardUp: false,
      screen: { width: 390, height: 844, scale: 3 },
    },
    readings: { contentSize: "large", appearance: "light", languages: ["ar"] },
    transitions: [],
  };
  return { start: "screen", screens: { screen } };
}

/** The screen at a read: by the number of the read, the element that has the focus, and the swipes made so far. */
type Frames = (n: number, focused: string | null, swipes: number) => HelperElement[];

/**
 * A Simulator whose screen is drawn afresh for each read, from the number of the read and the element a tap left
 * focused (as a text field is on the device).
 */
class TurningSim extends FakeSim {
  reads = 0;
  swipes = 0;
  #focused: string | null = null;

  constructor(private readonly frames: Frames) {
    super(graphOf(frames(0, null, 0)));
  }

  override async swipe(x1: number, y1: number, x2: number, y2: number): Promise<void> {
    await super.swipe(x1, y1, x2, y2);
    this.swipes += 1;
  }

  override async tap(x: number, y: number, expect: ExpectedElement): Promise<void> {
    await super.tap(x, y, expect);
    this.#focused = expect.identifier;
  }

  override async snapshot(): Promise<HelperSnapshot> {
    const answer = await super.snapshot();
    this.reads += 1;
    return { ...answer, elements: this.frames(this.reads, this.#focused, this.swipes) };
  }
}

/** A clock that moves only when it sleeps, so a settle costs no real time. */
function fakeClock(): Clock {
  let now = 1_000_000;
  return {
    now: () => now,
    sleep: (ms: number) => {
      now += ms;
      return Promise.resolve();
    },
  };
}

function rig(frames: Frames) {
  const sim = new TurningSim(frames);
  const surface = new IosSurface({
    sim,
    app: FAKE_APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
  });
  return { sim, surface };
}

const mapped = (find: AndroidFind) => ({ find }) as unknown as FoundMapElement;

/** How many reads one settle of the home page takes on the rig (the fake clock makes it the same every time). */
async function readsOfOneSettle(): Promise<number> {
  const { sim, surface } = rig((n) => home(n));
  await surface.settle();
  return sim.reads;
}

describe("the iOS surface reads a screen with a banner that keeps turning", () => {
  it("finds an element that holds still, presses it, and says the screen settled", async () => {
    const { sim, surface } = rig((n) => home(n));
    const result = await surface.candidates(mapped({ id: "tab_home" }));
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.items).toMatchObject([{ visible: true }]);
    expect(await surface.settle()).toBe("settled");
    await surface.press(result.handleOf(0));
    expect(sim.pressCount()).toBe(1);
  });

  it("does not find the banner: a value on the part that keeps changing is not measured", async () => {
    const { surface } = rig((n) => home(n));
    expect((await surface.candidates(mapped({ id: "banner" }))).state).toBe("not_settled");
  });

  it("does not read a container's text or name when a part under it keeps changing", async () => {
    const { surface } = rig((n) => home(n));
    expect((await surface.candidates(mapped(CONTAINER))).state).toBe("not_settled");
  });

  it("does not take a button whose name is made of the words that keep changing", async () => {
    const { surface } = rig((n) => home(n, { cta: true }));
    expect((await surface.candidates(mapped({ id: "cta" }))).state).toBe("not_settled");
  });

  it("does not call an element absent: it may be on the part that keeps changing", async () => {
    const { sim, surface } = rig((n) => home(n));
    expect((await surface.candidates(mapped({ id: "not_there" }))).state).toBe("not_settled");
    // The looks for an absent element cost one read each: a screen with a moving part is not settled again for each.
    const settle = await readsOfOneSettle();
    expect(sim.reads).toBeLessThanOrEqual(settle + 6);
  });

  it("reads the direction of the page from the rows that hold still", async () => {
    const { surface } = rig((n) => home(n));
    const result = await surface.candidates(mapped(CONTAINER), { layout: true });
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(await surface.readLayout(result.handleOf(0))).toEqual({ direction: 1 });
  });

  it("reads the direction from the rows that hold still, not from a ticker laid out the other way", async () => {
    const { surface } = rig((n) => home(n, { ticker: true }));
    const result = await surface.candidates(mapped(CONTAINER), { layout: true });
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    // Counted with the ticker's three rows the page would read left to right (0): only the rows that hold still are read.
    expect(await surface.readLayout(result.handleOf(0))).toEqual({ direction: 1 });
  });

  it("does not use a label that the caller needs when it is made of the words that keep changing", async () => {
    const needed = rig((n) => home(n, { cta: true }));
    // The label of the tab is the text before it, the button's child, which turns over with the banner.
    expect(
      (await needed.surface.candidates(mapped({ id: "tab_home" }), { label: true })).state,
    ).toBe("not_settled");
    const unused = rig((n) => home(n, { cta: true }));
    const read = await unused.surface.candidates(mapped({ id: "tab_home" }), { label: false });
    expect(read.state).toBe("ok");
    if (read.state === "ok") expect(read.items[0]?.label ?? "").not.toContain("اشتر");
  });

  it("does not count matches when one has left the screen while it was read", async () => {
    // The second chip is on every read of the settle but the last.
    const last = await readsOfOneSettle();
    const counted = rig((n) => home(n, { chipGoneAt: last }));
    expect((await counted.surface.candidates(mapped({ id: "chip" }), { all: true })).state).toBe(
      "not_settled",
    );
    const single = rig((n) => home(n, { chipGoneAt: last }));
    const one = await single.surface.candidates(mapped({ id: "chip" }));
    expect(one.state).toBe("ok");
    if (one.state === "ok") expect(one.items).toHaveLength(1);
  });

  it("swipes once at most to look for an element on a screen with a moving part, and ends not_settled", async () => {
    const { sim, surface } = rig((n) => home(n, { scrollable: true }));
    expect((await surface.candidates(mapped({ id: "not_there" }))).state).toBe("not_settled");
    expect(sim.count("swipe")).toBe(1);
  });

  it("swipes once at most even when each swipe moves the page: each costs a settle of the whole screen", async () => {
    const { sim, surface } = rig((n, _focused, swipes) =>
      home(n, { scrollable: true, page: swipes }),
    );
    expect((await surface.candidates(mapped({ id: "not_there" }))).state).toBe("not_settled");
    expect(sim.count("swipe")).toBe(1);
  });

  it("stops swiping when the swipe moved nothing but the part that kept changing", async () => {
    // The banner is there before the swipe and gone after it; nothing else moved, so the page is at its end.
    const { sim, surface } = rig((n, _focused, swipes) =>
      home(n, { scrollable: true, banner: swipes === 0 }),
    );
    const result = await surface.candidates(mapped({ id: "not_there" }));
    expect(result.state).toBe("ok");
    if (result.state === "ok") expect(result.items).toHaveLength(0);
    expect(sim.count("swipe")).toBe(1);
  });

  it("does not read a list in full on a screen with a moving part, and swipes nothing for it", async () => {
    const { sim, surface } = rig((n) => home(n, { scrollable: true }));
    const result = await surface.candidates(mapped({ id: "tab_home" }));
    if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
    expect(await surface.listIsPartial(result.handleOf(0))).toBeNull();
    expect(sim.count("swipe")).toBe(0);
  });

  it("does not say that the store's message is missing: it may be on the part that keeps changing", async () => {
    const message = mapped({ id: "error_mobile" });
    const moving = rig((n, focused) => home(n, { field: true, focused }));
    const field = await moving.surface.candidates(mapped({ id: "field_mobile" }));
    if (field.state !== "ok") throw new Error(`candidates: ${field.state}`);
    await moving.surface.fill(field.handleOf(0), "0512345678");
    await moving.surface.leaveField(field.handleOf(0));
    // The focus is taken away by a tap on a text that held still, never on the banner that turns over.
    const left = moving.sim.calls.filter((call) => call.operation === "leaveField");
    expect(left.map((call) => (call.args[2] as ExpectedElement).identifier)).toEqual(["row_a1"]);
    expect(await moving.surface.rejects(field.handleOf(0), message)).toBeNull();
    // On a page that holds still the same field is read as before: no message, the value is taken.
    const still = rig((n, focused) => home(n, { banner: false, field: true, focused }));
    const steady = await still.surface.candidates(mapped({ id: "field_mobile" }));
    if (steady.state !== "ok") throw new Error(`candidates: ${steady.state}`);
    await still.surface.fill(steady.handleOf(0), "0512345678");
    await still.surface.leaveField(steady.handleOf(0));
    expect(await still.surface.rejects(steady.handleOf(0), message)).toBe(false);
  });

  it("says in the outline how many elements kept changing, and lists the rest", async () => {
    const { surface } = rig((n) => home(n));
    const read = await surface.outlineRead();
    expect(read.state).toBe("read");
    expect(read.moving).toBe(1);
    expect(read.items.length).toBeGreaterThan(0);
  });

  it("reads once for the whole screen: a second element does not wait for the reads again", async () => {
    const { sim, surface } = rig((n) => home(n));
    await surface.candidates(mapped({ id: "tab_home" }));
    const afterFirst = sim.reads;
    await surface.candidates(mapped(CONTAINER), { layout: true });
    await surface.candidates(mapped({ id: "banner" }));
    expect(sim.reads).toBe(afterFirst);
  });

  it("gives not_settled, for the screen and for every element, when the whole screen keeps changing", async () => {
    const { surface } = rig((n) =>
      home(n).map((element) =>
        element.label === "" ? element : { ...element, label: `${element.label} ${n}` },
      ),
    );
    expect((await surface.candidates(mapped({ id: "tab_home" }))).state).toBe("not_settled");
    expect(await surface.settle()).toBe("not_settled");
    expect((await surface.outlineRead()).state).toBe("not_settled");
  });

  it("a page that holds still is read as it always was, with no moving part", async () => {
    const { surface } = rig((n) => home(n, { banner: false }));
    expect((await surface.candidates(mapped(CONTAINER))).state).toBe("ok");
    expect((await surface.outlineRead()).moving).toBe(0);
  });
});

describe("a glance at the screen, for telling which page it is", () => {
  it("looks once, as the screen is: no second look for what is not there and no swipe", async () => {
    const glance = rig((n) => home(n, { banner: false, scrollable: true }));
    const result = await glance.surface.candidates(mapped({ id: "not_there" }), { glance: true });
    expect(result.state).toBe("ok");
    if (result.state === "ok") expect(result.items).toHaveLength(0);
    expect(glance.sim.count("swipe")).toBe(0);
    const settleOnly = glance.sim.reads;
    // Without it, the same search looks again six times and swipes.
    const search = rig((n) => home(n, { banner: false, scrollable: true }));
    await search.surface.candidates(mapped({ id: "not_there" }));
    expect(search.sim.reads).toBeGreaterThan(settleOnly);
    expect(search.sim.count("swipe")).toBeGreaterThan(0);
  });
});
