import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import type { AdbFactory } from "../src/run/android.js";
import { createFakeDevice } from "./support/fake-adb.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";
import { loadGraph } from "./support/screens.js";

/**
 * The list of what a plan cannot reach is printed before an app run opens its first page (contracts/cli.md), with the
 * app's own platform: a GA4 event of an app is out of reach as `platform_not_on_surface` (spec 008, T044).
 */

const DEMO = path.resolve(import.meta.dirname, "..", "..", "..", "fixtures", "demo-app");
const DEMO_IOS = path.join(IOS_FIXTURES, "journey");
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const APP = "dev.meyar.demo.store";

/** One GA4 event (not an app's) and one Firebase event (an app's): only the first is out of reach on an app. */
const PLAN = `version: 1
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on:
      step: add_to_cart
  - id: fb-view-item
    platform: firebase
    name: view_item
    on:
      page: product
`;
const OUT_OF_REACH = "Tracking: 1 planned event is out of reach: platform_not_on_surface\n";

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-tracking-app-"));
  fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
  fs.copyFileSync(path.join(DEMO, "meyar.scenarios.yaml"), path.join(dir, "meyar.scenarios.yaml"));
  fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), PLAN);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

async function runCli(
  argv: readonly string[],
  deps: Parameters<typeof main>[2] = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(argv, io, deps);
  return { code, out, err };
}

describe("meyar run: the pre-run list of what the plan cannot reach, by platform", () => {
  it("lists the out-of-reach events before an Android run opens a page", async () => {
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\nandroid:\n  app: ${APP}\n  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n`,
    );
    const device = createFakeDevice(loadGraph(MINI));
    const connect: AdbFactory = () => device.adb;
    const result = await runCli(
      [
        "run",
        "--platform",
        "android",
        "--config",
        path.join(dir, "meyar.config.yaml"),
        "--map",
        path.join(dir, "meyar.map.json"),
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
        "--tracking",
        path.join(dir, "meyar.tracking.yaml"),
        "--all",
      ],
      { connect },
    );
    expect(result.err).toContain(OUT_OF_REACH);
  });

  it("lists the same out-of-reach events before an iOS run opens a page", async () => {
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\nios:\n  app: ${APP}\n  backend:\n    url: http://127.0.0.1:4100\n    confirmed_not_production: 2026-12-06\n`,
    );
    const sim = new FakeSim(loadIosGraph(path.join(DEMO_IOS, "clean")));
    const result = await runCli(
      [
        "run",
        "--platform",
        "ios",
        "--config",
        path.join(dir, "meyar.config.yaml"),
        "--map",
        path.join(dir, "meyar.map.json"),
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
        "--tracking",
        path.join(dir, "meyar.tracking.yaml"),
        "--all",
      ],
      { platform: "darwin", iosConnect: () => sim },
    );
    expect(result.err).toContain(OUT_OF_REACH);
  });
});
