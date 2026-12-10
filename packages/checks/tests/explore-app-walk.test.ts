import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type ExploreDeps, exploreCommand } from "../src/cli/explore.js";
import type { Io } from "../src/cli/io.js";
import { loadScenarios, scenarioHash } from "../src/run/scenario.js";
import { createFakeDevice } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

const PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const APP = "dev.meyar.demo.store";

const BUILDER = `version: 1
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
const PRODUCTION = `version: 1
mode: builder
countries: [SA]
languages: [ar]
stage: pre_launch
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

interface Journey {
  readonly id: string;
  /** Each step as YAML flow text, as the scenarios file writes it. */
  readonly steps: readonly string[];
  readonly approved: boolean;
}

/** The approved app journeys, and one that is not approved. Steps are on the Android mini graph's own links. */
const JOURNEYS: readonly Journey[] = [
  {
    id: "see-product",
    steps: ['{open: "meyardemo://product/dates", page: product}'],
    approved: true,
  },
  {
    id: "sort-products",
    steps: [
      '{open: "meyardemo://product/dates", page: product}',
      "{sort: price_asc, page: sorted}",
    ],
    approved: true,
  },
  {
    id: "buy-product",
    steps: [
      '{open: "meyardemo://product/dates", page: product}',
      "{add_to_cart: true, page: cart}",
      // The page is named, so the checkout screen is read after the step (a bare `checkout` names no page).
      "{checkout: true, page: checkout}",
    ],
    approved: true,
  },
  {
    id: "unapproved-cart",
    steps: ['{open: "meyardemo://cart", page: cart}'],
    approved: false,
  },
];

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-explore-walk-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function render(journeys: readonly Journey[], hashes: ReadonlyMap<string, string>): string {
  const out = ["version: 1", "scenarios:"];
  for (const journey of journeys) {
    out.push(
      `  - id: ${journey.id}`,
      `    title: ${journey.id}`,
      "    platform: android",
      `    steps: [${journey.steps.join(", ")}]`,
    );
    const hash = hashes.get(journey.id);
    if (hash !== undefined) out.push(`    approved: {on: 2026-12-10, hash: "${hash}"}`);
  }
  return `${out.join("\n")}\n`;
}

/**
 * Writes the journeys, approving the ones marked so. The hash is taken from the loaded journey, so it is the one the
 * loader and the approval check compute.
 */
function writeJourneys(file: string, journeys: readonly Journey[]): void {
  fs.writeFileSync(file, render(journeys, new Map()));
  const loaded = loadScenarios(file, "android");
  const hashes = new Map<string, string>();
  for (const journey of journeys) {
    if (!journey.approved) continue;
    const found = loaded.find((scenario) => scenario.id === journey.id);
    hashes.set(journey.id, scenarioHash(journey.id, found?.steps ?? [], "android"));
  }
  fs.writeFileSync(file, render(journeys, hashes));
}

function argv(extra: readonly string[] = []): string[] {
  return [
    "explore",
    "--platform",
    "android",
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
    "--cart",
    "yes",
    ...extra,
  ];
}

async function explore(args: readonly string[], deps: Partial<ExploreDeps>): Promise<number> {
  const parsed = parseCommand([...args]);
  if (parsed.command !== "explore") {
    throw new Error(parsed.command === "error" ? parsed.message : `not explore: ${parsed.command}`);
  }
  const io: Io = { out: () => undefined, err: () => undefined };
  return await exploreCommand(parsed.args, io, {
    version: "0.0.0",
    today: "2026-12-10",
    interactive: false,
    pauseMs: 0,
    ...deps,
  });
}

interface Exploration {
  readonly walks: readonly {
    readonly journey: string;
    readonly walked: boolean;
    readonly why_not: string | null;
    readonly steps: readonly unknown[];
  }[];
  readonly pages: readonly { readonly hints: readonly string[] }[];
}

function exploration(): Exploration {
  return JSON.parse(
    fs.readFileSync(path.join(dir, "meyar-explore", "explore.json"), "utf8"),
  ) as Exploration;
}

describe("meyar explore --platform android: the second pass (story 5, T038)", () => {
  it("walks each approved app journey once, through the runner, and not an unapproved one", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), BUILDER);
    writeJourneys(path.join(dir, "meyar.scenarios.yaml"), JOURNEYS);
    const device = createFakeDevice(loadGraph(MINI));
    const code = await explore(argv(), { connect: () => device.adb });
    expect(code).toBe(0);

    const walks = exploration().walks;
    const ids = walks.map((walk) => walk.journey).sort();
    expect(ids).toEqual(["buy-product", "see-product", "sort-products", "unapproved-cart"]);
    for (const id of ["see-product", "sort-products", "buy-product"]) {
      expect(
        walks.filter((walk) => walk.journey === id),
        id,
      ).toHaveLength(1);
      expect(walks.find((walk) => walk.journey === id)?.walked, id).toBe(true);
    }
    // The unapproved journey is recorded as such, and its link is never opened.
    const unapproved = walks.find((walk) => walk.journey === "unapproved-cart");
    expect(unapproved?.walked).toBe(false);
    expect(unapproved?.why_not).toBe("not_approved");
    expect(unapproved?.steps).toHaveLength(0);
    expect(device.calls.some((call) => call.some((arg) => arg.includes("meyardemo://cart")))).toBe(
      false,
    );
    // The pages a journey lands on come from the runner's afterPage hook.
    expect(exploration().pages.some((page) => page.hints.includes("journey see-product"))).toBe(
      true,
    );
  });

  it("proposes a money element with the id its outline item carries", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), BUILDER);
    // The mini app's cart opens by its link and has the checkout button; a journey from it reaches the checkout screen.
    writeJourneys(path.join(dir, "meyar.scenarios.yaml"), [
      {
        id: "see-checkout",
        steps: ['{open: "meyardemo://cart", page: cart}', "{checkout: true, page: checkout}"],
        approved: true,
      },
    ]);
    const device = createFakeDevice(loadGraph(MINI));
    const code = await explore(argv(), { connect: () => device.adb });
    expect(code).toBe(0);

    // The walk pressed checkout with the button the cart screen offered, then read the checkout screen.
    const walk = exploration().walks.find((item) => item.journey === "see-checkout");
    const steps = (walk?.steps ?? []) as readonly {
      readonly verb: string;
      readonly outcome: string;
    }[];
    expect(steps.map((step) => [step.verb, step.outcome])).toEqual([
      ["open", "done"],
      ["checkout", "done"],
    ]);
    // The VAT amount on the checkout screen has the resource id summary_vat_value: its find is that id.
    const text = fs.readFileSync(path.join(dir, "meyar.map.proposed.json"), "utf8");
    const proposed = JSON.parse(text) as { android?: { elements: Record<string, unknown> } };
    expect(proposed.android?.elements["checkout.vat"]).toEqual({
      screen: "checkout",
      find: { id: "summary_vat_value" },
    });
  });

  it("at the read-only production level walks only the journeys that open and sort", async () => {
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), PRODUCTION);
    writeJourneys(path.join(dir, "meyar.scenarios.yaml"), JOURNEYS);
    const device = createFakeDevice(loadGraph(MINI));
    const code = await explore(argv(["--confirm-production"]), { connect: () => device.adb });
    expect(code).toBe(0);

    const walks = exploration().walks;
    const walked = walks
      .filter((walk) => walk.walked)
      .map((walk) => walk.journey)
      .sort();
    expect(walked).toEqual(["see-product", "sort-products"]);
    // A journey that adds to the cart and checks out is not walked at this level, so it is not recorded either.
    expect(walks.some((walk) => walk.journey === "buy-product")).toBe(false);
  });
});
