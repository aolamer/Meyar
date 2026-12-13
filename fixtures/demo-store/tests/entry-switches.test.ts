import { afterAll, describe, expect, it } from "vitest";

import { startDemoStore } from "../src/server.js";
import {
  ANDROID_TRAP_IDS,
  BUG_IDS,
  CALL_BUG_IDS,
  CONSENT_VARIANT_IDS,
  ENTRY_TRAP_IDS,
  ENTRY_VARIANT_IDS,
  EXPLORE_TRAP_IDS,
  IOS_TRAP_IDS,
  JOURNEY_BUG_IDS,
  JOURNEY_TRAP_IDS,
  ORDER_TRAP_IDS,
  ORDER_VARIANT_IDS,
  parseSwitches,
  SwitchError,
  TAG_VARIANT_IDS,
  TRACK_BUG_IDS,
  TRACK_TRAP_IDS,
  TRAP_IDS,
  VARIANT_IDS,
  VISUAL_BUG_IDS,
} from "../src/switches.js";

// Spec 010 (T002): the switch names of the later tasks are known to the store, and refused until each is built.

// The journey bugs of T066 are built (the `lists` variant): each is accepted, see the test below.
const NOT_YET_BUGS: readonly string[] = [];
// The journey traps of T068 are built, except payment-third-site, which a later task builds.
// The order traps of T109 are built too, so they are accepted below.
const NOT_YET_TRAPS = [...JOURNEY_TRAP_IDS.filter((id) => id === "payment-third-site")];
// The entry traps and the three popup variants are built (T042); category-heavy is built by its own task.
// The order variants of T108 are built, so they are accepted below.
const NOT_YET_VARIANTS = [
  ...ENTRY_VARIANT_IDS.filter(
    (id) => !["category-heavy", "language-sheet", "newsletter-late", "store-picker"].includes(id),
  ),
];

const started: { close(): Promise<void> }[] = [];

afterAll(async () => {
  for (const store of started) {
    await store.close();
  }
});

describe("spec 010 switch names", () => {
  it("refuse each bug name as a not implemented bug", () => {
    for (const id of NOT_YET_BUGS) {
      expect(() => parseSwitches([id], [])).toThrow(SwitchError);
      expect(() => parseSwitches([id], [])).toThrow(
        new RegExp(`The bug "${id}" is not implemented yet`),
      );
    }
  });

  it("accept each built journey bug name (T066)", () => {
    for (const id of JOURNEY_BUG_IDS) {
      expect(parseSwitches([id], []).bugs).toEqual([id]);
    }
  });

  it("refuse each trap name as a not implemented trap", () => {
    for (const id of NOT_YET_TRAPS) {
      expect(() => parseSwitches([], [id])).toThrow(SwitchError);
      expect(() => parseSwitches([], [id])).toThrow(
        new RegExp(`The trap "${id}" is not implemented yet`),
      );
    }
  });

  it("accept each built order trap name (T109)", () => {
    for (const id of ORDER_TRAP_IDS) {
      expect(parseSwitches([], [id]).traps).toEqual([id]);
    }
  });

  it("accept each built order variant name (T108)", () => {
    for (const id of ORDER_VARIANT_IDS) {
      expect(parseSwitches([], [], [id]).variants).toEqual([id]);
    }
  });

  it("accept each built journey trap name (T068)", () => {
    for (const id of JOURNEY_TRAP_IDS.filter((trap) => trap !== "payment-third-site")) {
      expect(parseSwitches([], [id]).traps).toEqual([id]);
    }
  });

  it("refuse each variant name as a not implemented variant", () => {
    for (const id of NOT_YET_VARIANTS) {
      expect(() => parseSwitches([], [], [id])).toThrow(SwitchError);
      expect(() => parseSwitches([], [], [id])).toThrow(
        new RegExp(`The variant "${id}" is not implemented yet`),
      );
    }
  });

  it("keep tag-retries accepted, and the variants that worked before", () => {
    expect(parseSwitches([], [], ["tag-retries"]).variants).toEqual(["tag-retries"]);
    expect(parseSwitches([], [], ["redesign", "look-alike", "many-products"]).variants).toEqual([
      "redesign",
      "look-alike",
      "many-products",
    ]);
    expect(parseSwitches([], [], ["consent-required", "consent-look-alike"]).variants).toEqual([
      "consent-required",
      "consent-look-alike",
    ]);
  });

  it("name no id twice across all the switch lists", () => {
    const all: string[] = [
      ...BUG_IDS,
      ...VISUAL_BUG_IDS,
      ...CALL_BUG_IDS,
      ...TRACK_BUG_IDS,
      ...TRAP_IDS,
      ...EXPLORE_TRAP_IDS,
      ...ANDROID_TRAP_IDS,
      ...IOS_TRAP_IDS,
      ...TRACK_TRAP_IDS,
      ...VARIANT_IDS,
      ...CONSENT_VARIANT_IDS,
      ...TAG_VARIANT_IDS,
      ...JOURNEY_BUG_IDS,
      ...ENTRY_TRAP_IDS,
      ...JOURNEY_TRAP_IDS,
      ...ORDER_TRAP_IDS,
      ...ENTRY_VARIANT_IDS,
      ...ORDER_VARIANT_IDS,
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it("serve the same home page to a store with no switches as to one with empty switch lists", async () => {
    const plain = await startDemoStore();
    const empty = await startDemoStore({ bugs: [], traps: [], variants: [] });
    started.push(plain, empty);
    const plainHtml = await (await fetch(`${plain.address}/`)).text();
    const emptyHtml = await (await fetch(`${empty.address}/`)).text();
    expect(emptyHtml.split(empty.address).join("")).toBe(plainHtml.split(plain.address).join(""));
  });
});
