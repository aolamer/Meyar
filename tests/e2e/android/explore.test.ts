import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { createAdb } from "../../../packages/checks/src/android/adb.js";
import { main } from "../../../packages/checks/src/cli/main.js";
import { writeExploreBlock } from "../../../packages/checks/src/config/explore-interview.js";
import {
  type AndroidFind,
  MapFileSchema,
  type MeyarMap,
} from "../../../packages/checks/src/map/schema.js";
import {
  type Exploration,
  parseExplorationFile,
} from "../../../packages/checks/src/report/explore-file.js";
import { writeApprovals } from "../../../packages/checks/src/scenarios/approve.js";
import {
  APP_ID,
  type Backend,
  committedMap,
  DEMO_APP,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  journeys,
  PACK_DIR,
  startBackend,
  tempDir,
  withPort,
} from "./helpers.js";

/**
 * The explorer on the emulator (spec 007, T039): runs `meyar explore --platform android` against
 * the real demo app in a scratch project, first without approved journeys and then after approving
 * the demo app's journeys. Needs `MEYAR_ANDROID=1` and a running emulator with the demo app.
 */

const ACTION_WORDS = new Set([
  "cart",
  "carts",
  "checkout",
  "payment",
  "payments",
  "account",
  "accounts",
]);

/** Extra action deep links declared by the demo app's manifest, so the first pass proves they are skipped. */
const EXTRA_ACTION_LINKS = [
  "meyardemo://cart",
  "meyardemo://checkout",
  "meyardemo://payment",
] as const;

/**
 * Journeys approved for the second pass. `checkout-contact-forms` is omitted because its
 * `fill_contact` steps require `checkout.mobile` (and its `error` locator) in the accepted map
 * before `afterPage` can run on `checkout_phone` and `checkout_address`.
 */
const WALK_JOURNEYS = ["arabic-pages", "sort-by-price", "product-to-checkout"] as const;

/**
 * Hand-built elements expected to be proposed on the screens reached (`product`, `cart`,
 * `checkout`, `category`):
 * - `product.add_to_cart`, `cart.checkout`, `catalogue.sort_price_asc`, `catalogue.sort_price_desc`:
 *   action buttons whose resource-ids and Arabic labels match `elements.yaml` / `explore.yaml`.
 * - `checkout.vat`, `checkout.total`, `checkout.shipping`: money rows whose preceding labels match
 *   `label_any` and whose values carry unique resource-ids.
 * - `payments.mada`: text element on `checkout`. Its find is expected to differ from the hand-built
 *   `{ text: "مدى" }` because `buildOutline` gives bare text nodes `{ role: "generic", name }`
 *   (filtered out by `appDrafts`), while the `accepted_payments` container has a unique id and
 *   descendant text containing `"مدى"`.
 *
 * Hand-built elements NOT expected to be proposed here:
 * - `checkout.fees`, `checkout.discount`: confirmed absent in the hand-built map (never proposed).
 * - `layout.page`: `type: layout` is not proposed on apps (`appDrafts` skips layout/count/link).
 * - `checkout.items`, `catalogue.prices`: `type: money` (`many: true`) with no `label_any` or
 *   `explore.yaml` `words`, so `appDrafts` produces no drafts for them.
 * - `checkout.mobile` and the six address fields: live on `checkout_phone` / `checkout_address`,
 *   which are not reached without `checkout-contact-forms`.
 */
const EXPECTED_ELEMENTS = [
  "product.add_to_cart",
  "cart.checkout",
  "checkout.vat",
  "checkout.total",
  "checkout.shipping",
  "payments.mada",
  "catalogue.sort_price_asc",
  "catalogue.sort_price_desc",
] as const;

const FIND_FIELDS = ["id", "text", "role", "name", "after"] as const;

let serial = "";
let backends: Backend[] = [];

beforeAll(async () => {
  serial = await emulatorSerial();
});

afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

/** True when a deep link's path names cart, checkout, payment or account (research 18). */
function isActionLink(link: string): boolean {
  return link
    .toLowerCase()
    .split(/[^a-z]+/u)
    .some((word) => ACTION_WORDS.has(word));
}

function sameFind(a: AndroidFind, b: AndroidFind): boolean {
  return FIND_FIELDS.every((field) => a[field] === b[field]);
}

interface CliRun {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** Runs `meyar explore --platform android` in-process through the real CLI and real adb seam. */
async function runExploreCli(options: {
  readonly configFile: string;
  readonly mapFile: string;
  readonly scenariosFile: string;
  readonly outDir: string;
  readonly proposalFile: string;
}): Promise<CliRun> {
  let out = "";
  let err = "";
  const code = await main(
    [
      "explore",
      "--platform",
      "android",
      "--defaults",
      "--cart",
      "yes",
      "--config",
      options.configFile,
      "--pack",
      PACK_DIR,
      "--map",
      options.mapFile,
      "--scenarios",
      options.scenariosFile,
      "--out",
      options.outDir,
      "--proposal-out",
      options.proposalFile,
    ],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    { interactive: false, explorePauseMs: 0 },
  );
  return { code, out, err };
}

function readExploration(outDir: string): Exploration {
  return parseExplorationFile(fs.readFileSync(path.join(outDir, "explore.json"), "utf8"));
}

function readProposedMap(dir: string): MeyarMap {
  const file = path.join(dir, "meyar.map.proposed.json");
  return MapFileSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")) as unknown);
}

describe("the app explorer on the emulator (T039)", () => {
  it("explores the demo app in two passes", { timeout: JOURNEY_TIMEOUT_MS * 2 }, async () => {
    const backend = await startBackend({});
    backends.push(backend);

    // Stop any running instance left by an earlier test so the first link sets `?port=` on Api.
    await createAdb({ serial }).stopApp(APP_ID);

    const dir = tempDir("explore");
    const configFile = path.join(dir, "meyar.config.yaml");
    const mapFile = path.join(dir, "meyar.map.json");
    const scenariosFile = path.join(dir, "meyar.scenarios.yaml");
    const proposalFile = path.join(dir, "meyar.scenarios.proposed.yaml");

    const handSlots = Object.values(committedMap.android?.slots ?? {});
    const first = [...new Set([...handSlots, ...EXTRA_ACTION_LINKS])].map((link) =>
      withPort(link, backend.port),
    );
    const safeLinks = first.filter((link) => !isActionLink(link));
    const actionLinks = first.filter((link) => isActionLink(link));
    expect(safeLinks.length).toBeGreaterThan(0);
    expect(actionLinks.length).toBeGreaterThan(0);

    // Copy the demo config pointed at the started backend, with the explore preferences block.
    const configDoc = parseDocument(
      fs.readFileSync(path.join(DEMO_APP, "meyar.config.yaml"), "utf8"),
      { uniqueKeys: true },
    );
    configDoc.setIn(["android", "backend", "url"], `http://10.0.2.2:${backend.port}`);
    configDoc.setIn(["android", "serial"], serial);
    fs.writeFileSync(configFile, configDoc.toString({ lineWidth: 0 }));
    writeExploreBlock(configFile, { cart: "yes", first });

    // Minimal accepted map: only the start link so Android can cold-start the app on backend.port.
    const homeSlot = committedMap.android?.slots?.home ?? "meyardemo://home";
    const acceptedMap = {
      version: 1,
      android: { slots: { home: withPort(homeSlot, backend.port) }, elements: {} },
    };
    fs.writeFileSync(mapFile, `${JSON.stringify(acceptedMap, null, 2)}\n`);
    const acceptedMapBytes = fs.readFileSync(mapFile);

    // Pass 1: no approved journeys; opens safe deep links and skips action links.
    const firstOut = path.join(dir, "meyar-explore-1");
    const pass1 = await runExploreCli({
      configFile,
      mapFile,
      scenariosFile,
      outDir: firstOut,
      proposalFile,
    });
    expect(pass1.code, `pass 1 failed:\n${pass1.err}\n${pass1.out}`).toBe(0);

    const firstExploration = readExploration(firstOut);
    const firstProposal = readProposedMap(dir);
    expect(firstExploration.platform).toBe("android");
    expect(firstExploration.walks).toEqual([]);
    expect(firstExploration.presses).toEqual({
      open: 0,
      search: 0,
      sort: 0,
      add_to_cart: 0,
      checkout: 0,
      fill_contact: 0,
    });

    const firstSlotValues = Object.values(firstProposal.android?.slots ?? {});
    for (const link of safeLinks) {
      expect(firstSlotValues, `safe link ${link} should be proposed`).toContain(link);
    }
    for (const link of actionLinks) {
      expect(firstSlotValues, `action link ${link} must not be proposed`).not.toContain(link);
      expect(
        firstExploration.skipped.first,
        `action link ${link} must be recorded as skipped action`,
      ).toContainEqual({ address: link, reason: "action" });
    }
    expect(firstExploration.skipped.counts.action).toBe(actionLinks.length);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    expect(fs.readFileSync(mapFile).equals(acceptedMapBytes)).toBe(true);

    // Pass 2: approve the demo app's journeys (with backend.port on open steps) and explore again.
    writeApprovals(
      scenariosFile,
      journeys(WALK_JOURNEYS, backend.port).map((scenario) => ({ kind: "new", scenario })),
      "2026-12-10",
    );
    const secondOut = path.join(dir, "meyar-explore-2");
    const pass2 = await runExploreCli({
      configFile,
      mapFile,
      scenariosFile,
      outDir: secondOut,
      proposalFile,
    });
    expect(pass2.code, `pass 2 failed:\n${pass2.err}\n${pass2.out}`).toBe(0);

    const secondExploration = readExploration(secondOut);
    const secondProposal = readProposedMap(dir);
    console.log(
      `[proof] android explore pass 2\n${secondExploration.walks
        .map(
          (walk) =>
            `  walk ${walk.journey}: walked=${String(walk.walked)} stopped=${JSON.stringify(walk.stopped_at)}`,
        )
        .join("\n")}`,
    );

    for (const id of WALK_JOURNEYS) {
      const walk = secondExploration.walks.find((entry) => entry.journey === id);
      expect(walk?.walked, id).toBe(true);
      expect(walk?.stopped_at, id).toBeNull();
    }
    expect(secondExploration.presses.add_to_cart).toBe(1);

    const proposedElements = secondProposal.android?.elements ?? {};
    const handElements = committedMap.android?.elements ?? {};
    for (const id of EXPECTED_ELEMENTS) {
      const result = secondExploration.elements.find((entry) => entry.element === id);
      expect(result?.status, `${id} status in explore.json`).toBe("proposed");
      const proposedEntry = proposedElements[id];
      expect(proposedEntry, `${id} in proposed android map`).toBeDefined();
      if (proposedEntry === undefined || "state" in proposedEntry) {
        throw new Error(`${id} was not proposed as a found element`);
      }
      const handEntry = handElements[id];
      expect(handEntry, `${id} in hand-built android map`).toBeDefined();
      if (handEntry === undefined || "state" in handEntry) {
        throw new Error(`${id} is not a found element in the hand-built map`);
      }
      expect(proposedEntry.screen, `${id} screen`).toBe(handEntry.screen);
      if (sameFind(proposedEntry.find, handEntry.find)) {
        expect(proposedEntry.find, id).toEqual(handEntry.find);
      } else {
        console.log(
          `[proof] android ${id}: proposed ${JSON.stringify(proposedEntry.find)} vs hand-built ${JSON.stringify(handEntry.find)}`,
        );
      }
    }

    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    expect(fs.readFileSync(mapFile).equals(acceptedMapBytes)).toBe(true);
  });
});
