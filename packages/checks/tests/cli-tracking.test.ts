import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { checkTracking } from "../src/cli/tracking.js";
import { type RawStep, scenarioHash } from "../src/run/scenario.js";

/** `meyar tracking check` on made-up project folders, against the bundled sa-commerce pack. */
const PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A temp folder with the given files written into it; returns the folder. */
function project(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-tracking-check-"));
  created.push(dir);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

function capture(): Io & { stdout: () => string; stderr: () => string } {
  let out = "";
  let err = "";
  return {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    stdout: () => out,
    stderr: () => err,
  };
}

/** The 1-based line of the nth occurrence of a text in a file. */
function lineOf(text: string, needle: string): number {
  const index = text.indexOf(needle);
  if (index < 0) throw new Error(`${needle} is not in the file`);
  return text.slice(0, index).split("\n").length;
}

/** One journey of the made-up store, approved with the fingerprint its approval would carry. */
const JOURNEY_STEPS: RawStep[] = [
  { verb: "open", target: "/product/example", page: "product", variant: null },
  { verb: "add_to_cart", target: null, page: "cart", variant: null },
];

function scenariosText(): string {
  return [
    "version: 1",
    "scenarios:",
    "  - id: browse",
    "    title: Browse",
    "    steps:",
    "      - open: /product/example",
    "        page: product",
    "      - add_to_cart: true",
    "        page: cart",
    "    approved:",
    "      on: 2026-12-01",
    `      hash: ${scenarioHash("browse", JOURNEY_STEPS, "web")}`,
    "",
  ].join("\n");
}

const VALID_PLAN = `version: 1
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on:
      step: add_to_cart
  - id: ga4-purchase
    platform: ga4
    name: purchase
    on:
      step: checkout
  - id: firebase-view
    platform: firebase
    name: view_item
    on:
      page: product
`;

/** The argv a developer types in the project folder, with every file named by its full path. */
function argvFor(dir: string, plan: string | null): string[] {
  return [
    "tracking",
    "check",
    ...(plan === null ? [] : ["--tracking", path.join(dir, plan)]),
    "--pack",
    PACK,
    "--scenarios",
    path.join(dir, "meyar.scenarios.yaml"),
  ];
}

describe("meyar tracking check: a valid plan", () => {
  it("exits 0 and lists the events out of reach without calling the plan invalid", async () => {
    const dir = project({
      "meyar.tracking.yaml": VALID_PLAN,
      "meyar.scenarios.yaml": scenariosText(),
    });
    const io = capture();
    const code = await main([...argvFor(dir, "meyar.tracking.yaml")], io);
    expect(code).toBe(0);
    expect(io.stdout()).toContain("is valid: 3 events.");
    expect(io.stdout()).toContain("  tracking.ga4-add-to-cart  ok\n");
    expect(io.stdout()).toContain("  tracking.ga4-purchase  out of reach: not_reachable_order\n");
    expect(io.stdout()).toContain(
      "  tracking.firebase-view  out of reach: platform_not_on_surface\n",
    );
    expect(io.stderr()).toBe("");
  });

  it("prints the same as an object with --json, one entry per event with its state and reason", async () => {
    const dir = project({
      "meyar.tracking.yaml": VALID_PLAN,
      "meyar.scenarios.yaml": scenariosText(),
    });
    const io = capture();
    const code = await main([...argvFor(dir, "meyar.tracking.yaml"), "--json"], io);
    expect(code).toBe(0);
    expect(JSON.parse(io.stdout())).toEqual({
      valid: true,
      events: [
        { id: "tracking.ga4-add-to-cart", state: "ok", reason: null },
        { id: "tracking.ga4-purchase", state: "out_of_reach", reason: "not_reachable_order" },
        {
          id: "tracking.firebase-view",
          state: "out_of_reach",
          reason: "platform_not_on_surface",
        },
      ],
    });
  });

  it("lists the app surfaces too when the config names the app, and the web only otherwise", () => {
    const dir = project({
      "meyar.tracking.yaml": VALID_PLAN,
      "meyar.scenarios.yaml": scenariosText(),
      "meyar.config.yaml":
        "version: 1\nmode: builder\ncountries: [SA]\nandroid:\n  app: dev.meyar.demo.store\n",
    });
    const result = checkTracking(
      {
        tracking: path.join(dir, "meyar.tracking.yaml"),
        pack: PACK,
        scenarios: path.join(dir, "meyar.scenarios.yaml"),
        json: false,
      },
      dir,
    );
    expect(result?.valid).toBe(true);
    expect(result?.surfaces.map((surface) => surface.platform)).toEqual(["web", "android"]);
    // A web journey reaches no app, and a web-only event is not on the app.
    const android = result?.surfaces[1]?.events ?? [];
    expect(android.find((event) => event.id === "tracking.ga4-add-to-cart")).toMatchObject({
      state: "out_of_reach",
      reason: "platform_not_on_surface",
    });
  });
});

describe("meyar tracking check: a plan that is not valid", () => {
  it("exits 2 and names the file and the line of each problem", async () => {
    const text = `version: 1
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on:
      step: add_to_cart
  - id: ga4-lost
    platform: ga4
    name: lost
    on:
      page: nowhere
`;
    const dir = project({ "meyar.tracking.yaml": text, "meyar.scenarios.yaml": scenariosText() });
    const io = capture();
    const code = await main([...argvFor(dir, "meyar.tracking.yaml")], io);
    const file = path.join(dir, "meyar.tracking.yaml");
    expect(code).toBe(2);
    expect(io.stdout()).toContain(
      `${file}:${lineOf(text, "- id: ga4-lost")}: tracking.ga4-lost: page nowhere is neither`,
    );
    expect(io.stdout()).toContain("is not valid: 1 problem.");
  });

  it("gives the same problems in the --json object, with their lines and no path", async () => {
    const text = `version: 1
events:
  - id: ga4-lost
    platform: ga4
    name: lost
    on:
      page: nowhere
`;
    const dir = project({ "meyar.tracking.yaml": text, "meyar.scenarios.yaml": scenariosText() });
    const io = capture();
    const code = await main([...argvFor(dir, "meyar.tracking.yaml"), "--json"], io);
    expect(code).toBe(2);
    const body = JSON.parse(io.stdout()) as {
      valid: boolean;
      problems: { line: number; event: string; message: string }[];
    };
    expect(body.valid).toBe(false);
    expect(body.problems).toEqual([
      {
        line: lineOf(text, "- id: ga4-lost"),
        event: "tracking.ga4-lost",
        message: expect.stringContaining("page nowhere is neither"),
      },
    ]);
  });
});

describe("meyar tracking check: no plan", () => {
  it("exits 2 and says there is no plan, when none is named and none is in the folder", async () => {
    const dir = project({ "meyar.scenarios.yaml": scenariosText() });
    const io = capture();
    // The command looks for meyar.tracking.yaml in the folder it runs in, which holds none in a test.
    const code = await main(
      ["tracking", "check", "--pack", PACK, "--scenarios", path.join(dir, "meyar.scenarios.yaml")],
      io,
    );
    expect(code).toBe(2);
    expect(io.stderr()).toContain("There is no tracking plan");
    expect(io.stdout()).toBe("");
  });
});
