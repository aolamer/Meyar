import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadRobots } from "../../packages/checks/src/explore/robots.js";
import { bundledPackIds, resolvePackReference } from "../../packages/checks/src/pack/bundled.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import type { ResearchDeps } from "../../packages/checks/src/research/deps.js";
import type { Egress } from "../../packages/checks/src/research/egress.js";
import { openResearchSession, runResearch } from "../../packages/checks/src/research/visit.js";
import {
  checksVersion,
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  startForeignSite,
} from "./helpers.js";

/*
 * What the egress point costs a visit (spec 011, T016; SC-005): the same visit of the foreign site, through it and past
 * it, five of each in turn. The way past it lives in this test's dependencies alone (its own session and robots reader):
 * no option, command or tool can ask for it.
 */

const TIMEOUT = 300_000;
const RUNS = 5;

let site: ForeignSite;
let harness: ResearchHarness;
const scratch: string[] = [];

beforeAll(async () => {
  site = await startForeignSite();
  harness = createResearchHarness(site);
  harness.confirm(site.address);
}, TIMEOUT);

afterAll(async () => {
  await harness.close();
  await site.close();
  for (const folder of scratch) fs.rmSync(folder, { recursive: true, force: true });
});

/** The visit's time in milliseconds, and how many connections its egress point made. */
async function timed(direct: boolean): Promise<{ ms: number; connections: number; pages: number }> {
  const started: Egress[] = [];
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-time-"));
  scratch.push(outDir);
  const deps: ResearchDeps = {
    pack: loadPack(resolvePackReference(bundledPackIds()[0] as string)),
    policy: harness.policy,
    pauseMs: 0,
    stateDir: harness.stateDir,
    now: () => new Date(),
    writeReport: async () => {},
    version: checksVersion(),
    launchArgs: harness.launchArgs,
    startEgress: async (options) => {
      const egress = await harness.startEgress(options);
      started.push(egress);
      return egress;
    },
    ...(direct
      ? {
          openSession: (args) =>
            openResearchSession({
              ...args,
              launchArgs: [
                ...(args.launchArgs ?? []),
                "--proxy-server=direct://",
                `--host-resolver-rules=MAP *.example.test 127.0.0.1:${site.port}, MAP *.algolia.net 127.0.0.1:${site.port}`,
              ],
              // The pages now come from the site's own port, which is what "through the egress point" is judged by.
              egress: { ...args.egress, port: site.port },
            }),
          // The robots reader with its own connection, which the fixture's names lead to the site.
          load: (origin, { request: _, ...options }) => loadRobots(origin, options),
        }
      : {}),
  };
  const before = performance.now();
  const outcome = await runResearch({ address: site.address, outDir, lang: "en", pages: 8 }, deps);
  const ms = performance.now() - before;
  if (outcome.kind !== "visited") throw new Error(`the visit was refused: ${outcome.code}`);
  return {
    ms,
    connections: started[0]?.log().length ?? 0,
    pages: outcome.record.pages.length,
  };
}

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;

describe("the egress point's cost", () => {
  it(
    "slows a visit by at most 15%, median of five",
    async () => {
      const through: number[] = [];
      const past: number[] = [];
      for (let run = 0; run < RUNS; run += 1) {
        const direct = await timed(true);
        const proxied = await timed(false);
        // Both visits are the same one, and only one of them used the egress point for its pages.
        expect(direct.connections).toBe(0);
        expect(proxied.connections).toBeGreaterThan(0);
        expect(proxied.pages).toBe(direct.pages);
        expect(proxied.pages).toBeGreaterThan(3);
        past.push(direct.ms);
        through.push(proxied.ms);
      }
      console.log(
        `egress: ${median(through).toFixed(0)} ms, direct: ${median(past).toFixed(0)} ms`,
      );
      expect(median(through)).toBeLessThanOrEqual(median(past) * 1.15);
    },
    TIMEOUT,
  );
});
