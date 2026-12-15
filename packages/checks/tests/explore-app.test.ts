import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messageBackendConfirmProduction } from "../src/android/device.js";
import { parseCommand } from "../src/cli/args.js";
import { type ExploreDeps, exploreCommand } from "../src/cli/explore.js";
import type { Io } from "../src/cli/io.js";
import { createFakeDevice } from "./support/fake-adb.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";
import { loadGraph } from "./support/screens.js";

const PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const IOS_MAP = path.join(IOS_FIXTURES, "map");
const APP = "dev.meyar.demo.store";

/** A builder project with an Android app on the local demo store, not production. */
const ANDROID_CONFIG = `version: 1
mode: builder
countries: [SA]
languages: [ar]
stage: pre_launch
flags: [vat_registered]
android:
  app: ${APP}
  backend:
    url: http://10.0.2.2:4100
    confirmed_not_production: 2026-12-06
  signed_in: false
`;

/** The same app against a production backend, permitted at the read-only level only. */
const PRODUCTION_CONFIG = `version: 1
mode: builder
countries: [SA]
languages: [ar]
stage: live
flags: [vat_registered]
apps:
  production: read_only
android:
  app: ${APP}
  backend:
    url: https://shop.example
    confirmed_production: 2026-12-06
  signed_in: false
`;

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-explore-app-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The explore arguments of a project in `dir`, with its files named, and the extra options. */
function argv(platform: string, extra: readonly string[] = []): string[] {
  return [
    "explore",
    "--platform",
    platform,
    "--config",
    path.join(dir, "meyar.config.yaml"),
    "--pack",
    PACK,
    "--map",
    path.join(dir, "meyar.map.json"),
    "--scenarios",
    path.join(dir, "meyar.scenarios.yaml"),
    "--out",
    path.join(dir, "meyar-explore"),
    "--proposal-out",
    path.join(dir, "meyar.scenarios.proposed.yaml"),
    ...extra,
  ];
}

interface Run {
  readonly code: number;
  readonly out: string;
}

async function explore(args: readonly string[], deps: Partial<ExploreDeps> = {}): Promise<Run> {
  const parsed = parseCommand([...args]);
  if (parsed.command !== "explore") {
    throw new Error(parsed.command === "error" ? parsed.message : `not explore: ${parsed.command}`);
  }
  let out = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: () => undefined,
  };
  const code = await exploreCommand(parsed.args, io, {
    version: "0.0.0",
    today: "2026-12-10",
    interactive: false,
    pauseMs: 0,
    ...deps,
  });
  return { code, out };
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

function exploration(): Record<string, unknown> {
  return readJson(path.join(dir, "meyar-explore", "explore.json"));
}

/** Whether any argument of any call holds the text (a link is passed as one argument, possibly quoted). */
function callsHold(calls: readonly (readonly string[])[], text: string): boolean {
  return calls.some((call) => call.some((arg) => arg.includes(text)));
}

describe("meyar explore --platform android (story 5, T037)", () => {
  it("proposes the app's part from the start screen and the declared deep links, with no tap, type or swipe", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), ANDROID_CONFIG);
    const device = createFakeDevice(loadGraph(MINI));
    const run = await explore(argv("android", ["--first", "meyardemo://product/dates"]), {
      connect: () => device.adb,
    });
    expect(run.code).toBe(0);
    expect(callsHold(device.calls, "meyardemo://product/dates")).toBe(true);
    for (const verb of ["tap", "text", "swipe", "keyevent"]) {
      expect(
        device.calls.some((call) => call.includes(verb)),
        verb,
      ).toBe(false);
    }
    expect(exploration().platform).toBe("android");
    const proposed = readJson(path.join(dir, "meyar.map.proposed.json"));
    expect(proposed.android).toBeDefined();
    // The web part is empty, as the map file requires it to be present (MapFileSchema).
    expect(proposed.elements).toEqual({});
  });

  it("does not open a link whose scheme is refused", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), ANDROID_CONFIG);
    const device = createFakeDevice(loadGraph(MINI));
    // `tel` is one of the schemes REFUSED_SCHEMES names (android/types.ts): the dialler is never opened.
    const run = await explore(argv("android", ["--first", "tel:0500000000"]), {
      connect: () => device.adb,
    });
    expect(run.code).toBe(0);
    expect(callsHold(device.calls, "tel:")).toBe(false);
    const skipped = exploration().skipped as { counts: Record<string, number> };
    expect(skipped.counts.off_site).toBeGreaterThanOrEqual(1);
  });

  it("skips a deep link whose path names the cart, checkout, payment or account", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), ANDROID_CONFIG);
    const device = createFakeDevice(loadGraph(MINI));
    const run = await explore(argv("android", ["--first", "meyardemo://cart"]), {
      connect: () => device.adb,
    });
    expect(run.code).toBe(0);
    expect(callsHold(device.calls, "meyardemo://cart")).toBe(false);
    const skipped = exploration().skipped as { counts: Record<string, number> };
    expect(skipped.counts.action).toBe(1);
  });

  it("reads only the start screen when no deep link is declared, and says what would let it see more", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), ANDROID_CONFIG);
    const device = createFakeDevice(loadGraph(MINI));
    const run = await explore(argv("android"), { connect: () => device.adb });
    expect(run.code).toBe(0);
    expect((exploration().pages as unknown[]).length).toBe(1);
    expect(run.out).toMatch(/Only the start screen was read/u);
    expect(run.out).toMatch(/Declaring deep links/u);
  });

  it("refuses production without --confirm-production, as a run does", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), PRODUCTION_CONFIG);
    const device = createFakeDevice(loadGraph(MINI));
    await expect(explore(argv("android"), { connect: () => device.adb })).rejects.toThrow(
      messageBackendConfirmProduction("https://shop.example", "read-only"),
    );
    expect(device.calls.length).toBe(0);
  });

  it("with --confirm-production, records that the backend was production, at the read-only level", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), PRODUCTION_CONFIG);
    const device = createFakeDevice(loadGraph(MINI));
    const run = await explore(argv("android", ["--confirm-production"]), {
      connect: () => device.adb,
    });
    expect(run.code).toBe(0);
    const backend = exploration().backend as { kind?: string; scope?: string };
    expect(backend.kind).toBe("production");
    expect(backend.scope).toBe("read_only");
  });

  it("refuses an address on an app platform, as a run does", () => {
    const parsed = parseCommand(["explore", "https://shop.example", "--platform", "android"]);
    expect(parsed.command).toBe("error");
    if (parsed.command === "error") {
      expect(parsed.message).toMatch(/takes no address/u);
    }
  });

  it("refuses --confirm-production on the web", () => {
    const parsed = parseCommand(["explore", "https://shop.example", "--confirm-production"]);
    expect(parsed.command).toBe("error");
  });
});

describe("meyar explore --platform ios (story 5, T037)", () => {
  /** The iOS fixture's project: its app declares the `meyardemo` scheme. */
  function iosProject(): void {
    fs.copyFileSync(path.join(IOS_MAP, "meyar.config.yaml"), path.join(dir, "meyar.config.yaml"));
  }

  const SIMULATOR_INPUTS = ["tap", "typeDigits", "clearField", "leaveField", "swipe", "activate"];

  it("refuses a deep link whose scheme the app does not declare, and opens none on the Simulator", async () => {
    iosProject();
    const sim = new FakeSim(loadIosGraph(IOS_MAP));
    const run = await explore(argv("ios", ["--first", "otherapp://home"]), {
      platform: "darwin",
      iosConnect: () => sim,
    });
    expect(run.code).toBe(0);
    expect(sim.calls.some((call) => JSON.stringify(call.args).includes("otherapp"))).toBe(false);
    const skipped = exploration().skipped as { counts: Record<string, number> };
    expect(skipped.counts.off_site).toBeGreaterThanOrEqual(1);
    expect(exploration().platform).toBe("ios");
  });

  it("proposes the ios part with no tap, type or swipe on the Simulator", async () => {
    iosProject();
    const sim = new FakeSim(loadIosGraph(IOS_MAP));
    const run = await explore(argv("ios", ["--first", "meyardemo://product/dates-sukkari"]), {
      platform: "darwin",
      iosConnect: () => sim,
    });
    expect(run.code).toBe(0);
    const proposed = readJson(path.join(dir, "meyar.map.proposed.json"));
    expect(proposed.ios).toBeDefined();
    const inputs = sim.calls.filter((call) => SIMULATOR_INPUTS.includes(call.operation));
    expect(inputs).toEqual([]);
    expect(exploration().platform).toBe("ios");
  });

  it("reads the start screen once the app is in front, when the launch returns before it is (run 49625276710)", async () => {
    iosProject();
    /** A Simulator whose app is still in the background for the first readings after each launch, as on a slow Mac. */
    class SlowToFront extends FakeSim {
      #behind = 0;
      override launchApp(): Promise<"ok" | "failed"> {
        this.#behind = 3;
        return super.launchApp();
      }
      override state(): ReturnType<FakeSim["state"]> {
        const reading = super.state();
        if (this.#behind === 0) return reading;
        this.#behind -= 1;
        return reading.then((answer) => ({ ...answer, app: "background" as const }));
      }
    }
    const sim = new SlowToFront(loadIosGraph(IOS_MAP));
    const run = await explore(argv("ios", ["--first", "meyardemo://product/dates-sukkari"]), {
      platform: "darwin",
      iosConnect: () => sim,
    });
    expect(run.code).toBe(0);
    expect(exploration().platform).toBe("ios");
  });

  it("refuses an iOS exploration on a host that is not macOS", async () => {
    iosProject();
    await expect(
      explore(argv("ios"), {
        platform: "linux",
        iosConnect: () => new FakeSim(loadIosGraph(IOS_MAP)),
      }),
    ).rejects.toThrow(/Mac/u);
  });
});
