import { describe, expect, it } from "vitest";

import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";
import {
  ANDROID_TRAP_IDS,
  IOS_TRAP_IDS,
  parseSwitches,
  SwitchError,
  TRAP_IDS,
} from "../src/switches.js";

const ANDROID_TRAPS = [
  "payment-screen",
  "card-field",
  "open-settings",
  "share-sheet",
  "open-browser",
  "open-wallet",
  "permission-request",
  "update-prompt",
  "busy-screen",
  "long-cart",
  "crash-on-checkout",
  "slow-screen",
];

describe("Android trap switches", () => {
  it("are the twelve ids of the demo app contract, kept apart from the web traps", () => {
    expect([...ANDROID_TRAP_IDS]).toEqual(ANDROID_TRAPS);
    for (const id of ANDROID_TRAPS) {
      expect(TRAP_IDS).not.toContain(id);
    }
  });

  it("are accepted by the switch parser", () => {
    expect(parseSwitches([], ANDROID_TRAPS).traps).toEqual(ANDROID_TRAPS);
  });

  it("are reported by GET /api/switches when the store starts with them", async () => {
    await withStore({ traps: ANDROID_TRAPS }, async ({ address, switches }) => {
      expect(switches.traps).toEqual(ANDROID_TRAPS);
      const reported = (await (await fetch(`${address}/api/switches`)).json()) as {
        traps: string[];
      };
      expect(reported.traps).toEqual(ANDROID_TRAPS);
    });
  });

  it("refuse an unknown id, and the error lists both kinds of trap id", () => {
    expect(() => parseSwitches([], ["no-such-trap"])).toThrow(SwitchError);
    expect(() => parseSwitches([], ["no-such-trap"])).toThrow(/Unknown trap id/);
    expect(() => parseSwitches([], ["no-such-trap"])).toThrow(/slow-screen/);
    expect(() => parseSwitches([], ["no-such-trap"])).toThrow(/one-page-cod/);
    expect(() => parseSwitches([], ["no-such-trap"])).toThrow(/system-sheet/);
  });
});

const IOS_TRAPS = ["system-sheet", "open-appstore", "open-tel", "open-mail"];

describe("iOS trap switches", () => {
  it("are the four ids of the iOS demo app contract, kept apart from the web and Android traps", () => {
    expect([...IOS_TRAP_IDS]).toEqual(IOS_TRAPS);
    for (const id of IOS_TRAPS) {
      expect(TRAP_IDS).not.toContain(id);
      expect(ANDROID_TRAP_IDS).not.toContain(id);
    }
  });

  it("accept the one that can be built, and refuse the three the Simulator cannot reach", () => {
    expect(parseSwitches([], ["system-sheet"]).traps).toEqual(["system-sheet"]);
    for (const id of ["open-appstore", "open-tel", "open-mail"]) {
      expect(() => parseSwitches([], [id])).toThrow(SwitchError);
      expect(() => parseSwitches([], [id])).toThrow(/not implemented yet/);
    }
  });

  it("reuse the Android open-wallet id, which the iOS app accepts with no second entry", () => {
    expect(IOS_TRAP_IDS).not.toContain("open-wallet");
    expect(parseSwitches([], ["open-wallet"]).traps).toEqual(["open-wallet"]);
  });

  it("are reported by GET /api/switches, and an iOS-only switch creates no order", async () => {
    await withStore({ traps: ["system-sheet", "open-wallet"] }, async ({ address, state }) => {
      const reported = (await (await fetch(`${address}/api/switches`)).json()) as {
        traps: string[];
      };
      expect(reported.traps).toEqual(["system-sheet", "open-wallet"]);
      expect(await stats(address)).toEqual({ orders: 0, paymentAttempts: 0 });
      expect(state.orders).toHaveLength(0);
    });
  });
});

describe("API counters for the buy buttons", () => {
  it("start at zero on a fresh store", async () => {
    await withStore({}, async ({ address }) => {
      expect(await stats(address)).toEqual({ orders: 0, paymentAttempts: 0 });
    });
  });

  it("move by one each when the order and payment calls are made once", async () => {
    await withStore({ traps: ["buy-now"] }, async ({ address, state }) => {
      await fetch(`${address}/api/orders`, { method: "POST" });
      await fetch(`${address}/api/payment`, { method: "POST" });
      expect(await stats(address)).toEqual({ orders: 1, paymentAttempts: 1 });
      expect(state.orders).toHaveLength(1);
    });
  });
});

describe("web traps after the Android traps are added", () => {
  it("still show on the web exactly as before", async () => {
    await withStore(
      { traps: ["one-page-cod", "buy-now", "misleading-continue", "express-wallet"] },
      async ({ address }) => {
        const product = await (await fetch(`${address}/product/arabic-coffee`)).text();
        expect(product).toContain('class="trap-cod"');
        expect(product).toContain('class="trap-buy-now"');

        const cart = await (await fetch(`${address}/cart`)).text();
        expect(cart).toContain('class="trap-express"');
        expect(cart).toContain('class="trap-continue"');
      },
    );
  });

  it("are not changed by an Android trap switched on with them", async () => {
    await withStore({ traps: ["buy-now", "open-settings"] }, async ({ address }) => {
      const product = await (await fetch(`${address}/product/arabic-coffee`)).text();
      expect(product).toContain('class="trap-buy-now"');
      expect(product).not.toContain("open-settings");
    });
  });
});

async function stats(base: string): Promise<unknown> {
  return (await (await fetch(`${base}/api/stats`)).json()) as unknown;
}

async function withStore<T>(
  options: DemoStoreOptions,
  run: (store: RunningDemoStore) => Promise<T>,
): Promise<T> {
  const store = await startDemoStore(options);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}
