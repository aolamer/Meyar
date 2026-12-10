import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { createFakeDevice, expectNoDisallowedCalls } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

const DEMO = path.resolve(import.meta.dirname, "..", "..", "..", "fixtures", "demo-app");
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");

/** The mini graph, with the demo's product link (the demo map's `product` slot) in place of its own. */
function demoGraph() {
  const graph = loadGraph(MINI);
  return {
    ...graph,
    transitions: graph.transitions.map((transition) =>
      "link" in transition.on && transition.on.link === "meyardemo://product/dates"
        ? { ...transition, on: { link: "meyardemo://product/dates-sukkari" } }
        : transition,
    ),
  };
}

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-android-tools-"));
  for (const file of ["meyar.config.yaml", "meyar.map.json", "meyar.scenarios.yaml"]) {
    fs.copyFileSync(path.join(DEMO, file), path.join(dir, file));
  }
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function files(): string[] {
  return [
    "--config",
    path.join(dir, "meyar.config.yaml"),
    "--map",
    path.join(dir, "meyar.map.json"),
    "--scenarios",
    path.join(dir, "meyar.scenarios.yaml"),
  ];
}

async function runCli(
  argv: readonly string[],
  device = createFakeDevice(loadGraph(MINI)),
): Promise<{
  code: number;
  out: string;
  err: string;
  device: ReturnType<typeof createFakeDevice>;
}> {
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
  const code = await main(argv, io, { connect: () => device.adb });
  return { code, out, err, device };
}

describe("the arguments of an Android inspect and map check", () => {
  it("parses inspect with --open and --serial, and no address", () => {
    const parsed = parseCommand([
      "inspect",
      "--platform",
      "android",
      "--open",
      "product",
      "--serial",
      "emulator-5554",
    ]);
    expect(parsed.command).toBe("android-inspect");
    if (parsed.command === "android-inspect") {
      expect(parsed.args).toMatchObject({
        platform: "android",
        open: "product",
        serial: "emulator-5554",
      });
    }
  });

  it("parses map-check (both spellings) with its folder", () => {
    for (const argv of [
      ["map-check", "--platform", "android", "--out", "photos"],
      ["map", "check", "--platform", "android", "--out", "photos"],
    ]) {
      const parsed = parseCommand(argv);
      expect(parsed.command).toBe("android-map-check");
      if (parsed.command === "android-map-check") expect(parsed.args.out).toBe("photos");
    }
  });

  it.each([
    [["inspect", "https://shop.example", "--platform", "android"], /takes no address/u],
    [["map-check", "https://shop.example", "--platform", "android"], /takes no address/u],
    [["inspect", "--platform", "android", "--headed"], /no meaning on Android/u],
    [["map-check", "--platform", "android", "--no-sandbox"], /no meaning on Android/u],
    [["inspect", "--platform", "android", "--serial", "R58M123"], /emulator serial/u],
    [
      ["inspect", "--platform", "android", "--scenario", "x", "--pack", "sa-commerce"],
      /not available on Android/u,
    ],
    [["inspect", "--platform", "windows"], /--platform is one of web, android, ios/u],
  ])("refuses %j", (argv, message) => {
    const parsed = parseCommand(argv);
    expect(parsed.command).toBe("error");
    if (parsed.command === "error") expect(parsed.message).toMatch(message);
  });

  it("refuses --open and --serial where they mean nothing", () => {
    for (const argv of [
      ["inspect", "https://shop.example", "--open", "product"],
      ["map-check", "--platform", "android", "--open", "product"],
      ["inspect", "https://shop.example", "--serial", "emulator-5554"],
    ]) {
      expect(parseCommand(argv).command).toBe("error");
    }
  });

  it("keeps the web inspect and map check as they were", () => {
    expect(parseCommand(["inspect", "https://shop.example"]).command).toBe("inspect");
    expect(
      parseCommand(["map", "check", "https://shop.example", "--pack", "sa-commerce"]).command,
    ).toBe("map-check");
  });
});

describe("meyar inspect --platform android", () => {
  it("outlines the screen in front, labelled untrusted, and sends no input", async () => {
    const { code, out, err, device } = await runCli([
      "inspect",
      "--platform",
      "android",
      ...files(),
    ]);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out.startsWith("UNTRUSTED APP CONTENT.")).toBe(true);
    expect(out).toContain("screen: current   (app: dev.meyar.demo.store)");
    expect(out).toContain("find:");
    // Reads only: nothing is tapped, typed, started or stopped.
    const changing = device.calls.filter((call) =>
      call.some((part) => ["input", "start", "force-stop"].includes(part)),
    );
    expect(changing).toEqual([]);
    expectNoDisallowedCalls(device);
  });

  it("says the screen did not settle, not that it is empty, when it keeps changing while it is read", async () => {
    const graph = loadGraph(MINI);
    const start = graph.screens[graph.start];
    if (start === undefined) throw new Error("the mini graph has no start screen");
    const moving = {
      ...graph,
      screens: {
        ...graph.screens,
        [graph.start]: { ...start, unstableDumps: 99, churn: "all" as const },
      },
    };
    const { code, out, err } = await runCli(
      ["inspect", "--platform", "android", ...files()],
      createFakeDevice(moving),
    );
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out).toContain("(the screen did not settle: it kept changing while it was read");
    expect(out).not.toContain("no element of the app is on the screen");
  });

  it("opens a slot of the map first, and says which", async () => {
    const { code, out, device } = await runCli(
      ["inspect", "--platform", "android", "--open", "product", ...files()],
      createFakeDevice(demoGraph()),
    );
    expect(code).toBe(0);
    expect(out).toContain("screen: product");
    expect(device.screen()).toBe("product");
    expectNoDisallowedCalls(device);
  });

  it("opens a deep link given as it is", async () => {
    const { code, device } = await runCli([
      "inspect",
      "--platform",
      "android",
      "--open",
      "meyardemo://cart",
      ...files(),
    ]);
    expect(code).toBe(0);
    expect(device.screen()).toBe("cart");
  });

  it("outlines the screen of a project that has no map file yet: inspect is how a map starts", async () => {
    fs.rmSync(path.join(dir, "meyar.map.json"));
    const { code, out, err } = await runCli(["inspect", "--platform", "android", ...files()]);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out.startsWith("UNTRUSTED APP CONTENT.")).toBe(true);
  });

  it("still needs the map file for map-check, which reads it", async () => {
    fs.rmSync(path.join(dir, "meyar.map.json"));
    const { code, err } = await runCli([
      "map-check",
      "--platform",
      "android",
      "--pack",
      "sa-commerce",
      ...files(),
    ]);
    expect(code).toBe(2);
    expect(err).toContain("The map file cannot be read");
  });

  it("names a slot the map does not have", async () => {
    const { code, err } = await runCli([
      "inspect",
      "--platform",
      "android",
      "--open",
      "nowhere",
      ...files(),
    ]);
    expect(code).toBe(2);
    expect(err).toContain("--open takes a slot of the android part of the map");
  });
});

describe("meyar scenarios propose --platform android", () => {
  it("writes a proposal of Android journeys and never touches a device", async () => {
    // No approved journeys yet, so every template that fits Android is proposed.
    fs.rmSync(path.join(dir, "meyar.scenarios.yaml"));
    let connected = 0;
    let err = "";
    const io: Io = {
      out: () => {},
      err: (text) => {
        err += text;
      },
    };
    const proposed = path.join(dir, "meyar.scenarios.proposed.yaml");
    const code = await main(
      [
        "scenarios",
        "propose",
        "--platform",
        "android",
        "--config",
        path.join(dir, "meyar.config.yaml"),
        "--map",
        path.join(dir, "meyar.map.json"),
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
        "--out",
        proposed,
      ],
      io,
      {
        connect: () => {
          connected += 1;
          return createFakeDevice(loadGraph(MINI)).adb;
        },
      },
    );
    expect(err).toBe("");
    expect(connected).toBe(0);
    expect(code).toBe(0);
    expect(fs.existsSync(proposed)).toBe(true);
    const text = fs.readFileSync(proposed, "utf8");
    // Whatever is proposed is for Android, and none of the web-only templates is.
    expect(text).toMatch(/platform: android/u);
    expect(text).not.toMatch(/two-products-to-checkout|search-arabic-spelling/u);
    expect(text).toMatch(/product-to-checkout/u);
  });
});
