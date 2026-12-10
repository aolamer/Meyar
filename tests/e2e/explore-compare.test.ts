import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId, VariantId } from "../../fixtures/demo-store/src/switches.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import {
  acceptAll,
  approveJourneys,
  explore,
  newWorkspace,
  removeWorkspaces,
  withAbsent,
} from "./explore-helpers.js";
import {
  DEMO_CONFIG_FILE,
  DEMO_MAP_FILE,
  demoMapWithAbsent,
  demoScenarios,
  runDemo,
} from "./helpers.js";

const TIMEOUT = 120_000;
const CONFIG = ["--config", DEMO_CONFIG_FILE];

/** One store to compare on: the planted bugs or variant it is started with, and what the rules need. */
interface Case {
  readonly name: string;
  readonly bugs: readonly BugId[];
  readonly variants: readonly VariantId[];
  /** Elements the developer confirms absent on the store, the same way the hand-built map does. */
  readonly absent: readonly string[];
  /** The rule the planted bug makes fail on both maps; null when the store is correct. */
  readonly fails: string | null;
}

const CASES: readonly Case[] = [
  { name: "the clean store", bugs: [], variants: [], absent: [], fails: null },
  {
    name: "the ltr-layout bug",
    bugs: ["ltr-layout"],
    variants: [],
    absent: [],
    fails: "arabic.direction",
  },
  {
    name: "the overflow bug",
    bugs: ["overflow"],
    variants: [],
    absent: [],
    fails: "arabic.overflow",
  },
  {
    name: "the clipped-text bug",
    bugs: ["clipped-text"],
    variants: [],
    absent: [],
    fails: "arabic.clipped",
  },
  {
    name: "the no-returns-policy bug",
    bugs: ["no-returns-policy"],
    variants: [],
    absent: ["trust.returns"],
    fails: "trust.returns",
  },
  { name: "the redesign variant", bugs: [], variants: ["redesign"], absent: [], fails: null },
];

/** The (rule, status) pairs of the Arabic layout rules and the returns rule, in the pack's order. */
function comparedPairs(report: RunReport): [string, string][] {
  return report.results
    .filter((result) => result.ruleId.startsWith("arabic.") || result.ruleId === "trust.returns")
    .map((result): [string, string] => [result.ruleId, result.status]);
}

afterAll(() => {
  removeWorkspaces();
});

describe("an explored map gives the Arabic and returns rules the same results as the hand-built map", () => {
  for (const testCase of CASES) {
    it(`${testCase.name}: the same (rule, status) pairs on both maps`, {
      timeout: TIMEOUT,
    }, async () => {
      const store = await startDemoStore({ bugs: testCase.bugs, variants: testCase.variants });
      try {
        // Explore with no map, accept the proposal, and approve the Arabic home page journey.
        const ws = newWorkspace();
        const exploration = await explore(store.address, ws);
        expect(exploration.code, exploration.err).toBe(0);
        await acceptAll(ws);
        await approveJourneys(ws, ["arabic-pages"]);

        // The developer confirms the same absences on the explored map as on the hand-built one.
        const explored = await runDemo(
          store.address,
          ws.scenarios,
          CONFIG,
          testCase.absent.length > 0
            ? withAbsent(ws.map, testCase.absent, path.join(ws.dir, "meyar.map.confirmed.json"))
            : ws.map,
        );
        const hand = await runDemo(
          store.address,
          await demoScenarios(["arabic-pages"]),
          CONFIG,
          testCase.absent.length > 0 ? demoMapWithAbsent(testCase.absent) : DEMO_MAP_FILE,
        );

        const pairs = comparedPairs(hand.report);
        expect(pairs.length, "no Arabic or returns result on the hand-built map").toBeGreaterThan(
          0,
        );
        expect(comparedPairs(explored.report)).toEqual(pairs);
        if (testCase.fails !== null) expect(pairs).toContainEqual([testCase.fails, "fail"]);
        expect(store.state.orders).toEqual([]);
      } finally {
        await store.close();
      }
    });
  }
});
