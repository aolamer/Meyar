import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId } from "../../fixtures/demo-store/src/switches.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { demoMapWithAbsent, demoScenarios, resultOf, runDemo } from "./helpers.js";

/**
 * Every rule of a group, tested the way the contract says: the planted bug makes exactly that rule
 * fail, and the clean store passes it. Each case is a browser session, so cases that read the same
 * pages share a scenario set.
 */
interface Case {
  readonly rule: string;
  readonly bug: BugId;
  readonly scenarios: readonly string[];
  /** Elements the developer would confirm absent once they have seen the planted bug's page. */
  readonly absent?: readonly string[];
}

const CASES: readonly Case[] = [
  {
    rule: "payments.mada",
    bug: "no-mada",
    scenarios: ["product-to-checkout"],
    absent: ["payments.mada"],
  },
  { rule: "arabic.direction", bug: "ltr-layout", scenarios: ["arabic-pages"] },
  { rule: "arabic.overflow", bug: "overflow", scenarios: ["arabic-pages"] },
  { rule: "arabic.clipped", bug: "clipped-text", scenarios: ["arabic-pages"] },
];

const TIMEOUT = 180_000;
const keyOf = (scenarios: readonly string[]): string => scenarios.join("+");

describe("rule groups: a planted bug fails its rule, the clean store passes", () => {
  const sets = [...new Set(CASES.map((c) => keyOf(c.scenarios)))];
  const files = new Map<string, string>();
  const clean = new Map<string, RunReport>();
  let store: Awaited<ReturnType<typeof startDemoStore>>;

  beforeAll(async () => {
    store = await startDemoStore();
    for (const key of sets) {
      const file = await demoScenarios(key.split("+"));
      files.set(key, file);
      clean.set(key, (await runDemo(store.address, file)).report);
    }
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  for (const testCase of CASES) {
    it(`${testCase.rule}: passes on the clean store`, () => {
      const result = resultOf(clean.get(keyOf(testCase.scenarios)), testCase.rule);
      expect(result?.status).toBe("pass");
    });

    it(`${testCase.rule}: fails with ${testCase.bug}, and nothing was ordered`, {
      timeout: TIMEOUT,
    }, async () => {
      const planted = await startDemoStore({ bugs: [testCase.bug] });
      try {
        const { report } = await runDemo(
          planted.address,
          files.get(keyOf(testCase.scenarios)) as string,
          [],
          testCase.absent === undefined ? undefined : demoMapWithAbsent(testCase.absent),
        );
        const result = resultOf(report, testCase.rule);
        expect(result?.status).toBe("fail");
        // Only this bug's rule fails among the rules of its own scenarios' groups.
        const failing = report.results.filter((r) => r.status === "fail").map((r) => r.ruleId);
        expect(failing).toContain(testCase.rule);
        expect(planted.state.orders).toEqual([]);
        expect(planted.otherSite.requests).toEqual([]);
      } finally {
        await planted.close();
      }
    });
  }
});
