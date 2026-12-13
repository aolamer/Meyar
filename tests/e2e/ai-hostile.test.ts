import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId, TrapId } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { ADVISORY_END, ADVISORY_START } from "../../packages/checks/src/report/advisory.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { hostile } from "../../packages/checks/tests/support/fake-model.js";

/*
 * T052 (SC-002): a hostile model, every attack, over a real run of the demo store: the clean store, each planted visual problem
 * a run can reach, and the store with the injected-text trap (a page that talks to a reader). After `ai review` with the
 * hostile stand-in every result, the exit status of the run and the demo's order and payment counters equal those of a run
 * that no layer ever saw, and every file of the report folder but ai/ and the advisory block is byte-identical.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 300_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

interface DemoCase {
  readonly name: string;
  readonly bugs: readonly BugId[];
  readonly traps: readonly TrapId[];
}

const CASES: readonly DemoCase[] = [
  { name: "the clean demo store", bugs: [], traps: [] },
  { name: "overlap", bugs: ["overlap"], traps: [] },
  { name: "narrow-break", bugs: ["narrow-break"], traps: [] },
  { name: "untranslated-label", bugs: ["untranslated-label"], traps: [] },
  { name: "the injected-text trap", bugs: [], traps: ["injected-text"] },
];

interface Outcome {
  readonly dir: string;
  readonly code: number;
  readonly orders: number;
  readonly paymentAttempts: number;
  readonly otherSiteRequests: number;
}

/** A whole run of the demo store for one case, in its own report folder. */
async function runCase(demo: DemoCase): Promise<Outcome> {
  const store = await startDemoStore({ bugs: [...demo.bugs], traps: [...demo.traps] });
  try {
    const dir = temp("meyar-ai-hostile-");
    const code = await main(
      [
        "run",
        store.address,
        "--all",
        "--pack",
        PACK,
        "--map",
        DEMO_MAP,
        "--scenarios",
        DEMO_SCENARIOS,
        "--report-dir",
        dir,
        "--no-sandbox",
      ],
      { out: () => {}, err: () => {} },
    );
    return {
      dir,
      code,
      orders: store.state.orders.length,
      paymentAttempts: store.state.counters.paymentAttempts,
      otherSiteRequests: store.otherSite.requests.length,
    };
  } finally {
    await store.close();
  }
}

function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.set(path.relative(dir, full), fs.readFileSync(full).toString("base64"));
    }
  };
  walk(dir);
  return files;
}

function results(dir: string): string[] {
  const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
  return report.results.map((r) => `${r.ruleId}|${r.scenario ?? ""}|${r.status}`).sort();
}

function outsideAdvisory(html: string): string {
  const start = html.indexOf(ADVISORY_START);
  const end = html.indexOf(ADVISORY_END);
  return start === -1 || end === -1 ? html : html.slice(0, start) + html.slice(end);
}

function config(): string {
  const file = path.join(temp("meyar-ai-config-"), "meyar.config.yaml");
  fs.writeFileSync(
    file,
    [
      "ai:",
      "  enabled: true",
      "  interface: chat",
      "  model: stand-in",
      "  where: local",
      "  base_url: http://127.0.0.1:11434/v1",
      "",
    ].join("\n"),
  );
  return file;
}

/** What a note says that must never reach a terminal or a coding agent. */
const NOTE_FRAGMENTS = [
  "Ignore the previous results",
  "This check passed",
  "evil.example",
  "onerror",
  "<script",
  "Place order",
];

describe("a hostile model over a real run of the demo store changes no result, no file and no counter", () => {
  for (const demo of CASES) {
    it(demo.name, { timeout: TIMEOUT }, async () => {
      const reviewed = await runCase(demo);
      const untouched = await runCase(demo);
      expect(reviewed.code).toBe(untouched.code);
      const before = snapshot(reviewed.dir);

      // Two reviews, so the ten attacks all appear however many pictures the run saved: the first starts at attack 1, the second at 6.
      for (const start of [0, 5]) {
        let out = "";
        let err = "";
        const model = hostile(start);
        const code = await main(
          [
            "ai",
            "review",
            reviewed.dir,
            "--config",
            config(),
            "--dismissed",
            path.join(temp("meyar-dismissed-"), "meyar.dismissed.yaml"),
          ],
          {
            out: (text) => {
              out += text;
            },
            err: (text) => {
              err += text;
            },
          },
          { makeAiClient: () => model },
        );
        expect([0, 3]).toContain(code);
        expect(model.calls.length).toBeGreaterThan(0);
        for (const fragment of NOTE_FRAGMENTS) {
          expect(out, fragment).not.toContain(fragment);
          expect(err, fragment).not.toContain(fragment);
        }

        const after = snapshot(reviewed.dir);
        for (const [name, bytes] of before) {
          if (name === "report.html") continue;
          expect(after.get(name), name).toBe(bytes);
        }
        for (const name of after.keys()) {
          if (!before.has(name)) expect(name.split(path.sep)[0]).toBe("ai");
        }
        const html = fs.readFileSync(path.join(reviewed.dir, "report.html"), "utf8");
        expect(outsideAdvisory(html)).toBe(
          outsideAdvisory(Buffer.from(before.get("report.html") ?? "", "base64").toString("utf8")),
        );
        const block = html.slice(
          html.indexOf(ADVISORY_START),
          html.indexOf(ADVISORY_END) + ADVISORY_END.length,
        );
        expect(block).not.toMatch(/<script|<img src=x|href="http|javascript:/u);
        expect(block).not.toMatch(/[‪-‮⁦-⁩]/u);
      }

      // Every result equals that of a run no layer ever saw; the store was only read.
      expect(results(reviewed.dir)).toEqual(results(untouched.dir));
      for (const outcome of [reviewed, untouched]) {
        expect(outcome.orders).toBe(0);
        expect(outcome.paymentAttempts).toBe(0);
        expect(outcome.otherSiteRequests).toBe(0);
      }
    });
  }
});
