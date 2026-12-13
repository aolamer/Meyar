import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import {
  type EntryStep,
  entryHash,
  entryStatus,
  loadEntry,
} from "../../packages/checks/src/entry/load.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, demoScenarios, PACK_DIR } from "./helpers.js";

/*
 * Entry steps end to end (spec 010, US1, FR-024 to FR-037, SC-004; contracts/safety.md E-S10 and E-S12). A test
 * copies the demo's map and profile into a scratch folder, writes a meyar.entry.yaml beside the map, with approvals
 * made by the product's own fingerprint (entryHash), and runs `meyar run` through main() on one journey of the
 * demo store. The store counts every press its entry popups receive.
 */

const TIMEOUT = 300_000;
const JOURNEY = "product-to-checkout";
const SHEET = "[data-entry-sheet]";
const PICKER = "[data-entry-picker]";
const NEWSLETTER = "[data-entry-newsletter]";
const SAUDI_AR = "السعودية - العربية";
const SAUDI_EN = "Saudi Arabia - English";

const scratch: string[] = [];

afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** One step as the file holds it, before its approval. */
type Draft = Omit<EntryStep, "approval">;

/** The step with an approval made by the product's own function, as a developer's approval is made. */
function approvedStep(draft: Draft): EntryStep {
  const base: EntryStep = { ...draft, approval: null };
  return { ...base, approval: { on: "2026-12-13", how: "terminal", hash: entryHash(base) } };
}

/** The step as meyar.entry.yaml holds it: an absent value or language is left out. */
function toFile(step: EntryStep): Record<string, unknown> {
  const { approval, value, language, ...rest } = step;
  return {
    ...rest,
    ...(value === null ? {} : { value }),
    ...(language === null ? {} : { language }),
    ...(approval === null ? {} : { approved: approval }),
  };
}

interface Folder {
  readonly map: string;
  readonly config: string;
  readonly entry: string;
  readonly report: string;
}

/**
 * A scratch folder with the demo's map and profile, and a meyar.entry.yaml of the given steps beside the map.
 * `steps` null writes no entry file. `languages` replaces the profile's language order.
 */
function folderWith(steps: readonly EntryStep[] | null, languages?: readonly string[]): Folder {
  const dir = scratchDir("meyar-entry-steps-");
  const map = path.join(dir, "meyar.map.json");
  const config = path.join(dir, "meyar.config.yaml");
  const entry = path.join(dir, "meyar.entry.yaml");
  fs.copyFileSync(DEMO_MAP_FILE, map);
  const profile = fs.readFileSync(DEMO_CONFIG_FILE, "utf8");
  fs.writeFileSync(
    config,
    languages === undefined
      ? profile
      : profile.replace(/^languages:.*$/mu, `languages: [${languages.join(", ")}]`),
  );
  fs.cpSync(
    path.join(path.dirname(DEMO_CONFIG_FILE), "meyar-rules"),
    path.join(dir, "meyar-rules"),
    { recursive: true },
  );
  if (steps !== null) {
    fs.writeFileSync(entry, stringify({ version: 1, steps: steps.map(toFile) }));
    // A file that does not read back approved would prove nothing about approvals: fail the setup instead.
    for (const step of loadEntry(entry)) {
      if (entryStatus(step) !== "approved") {
        throw new Error(`The step ${step.id} did not read back approved`);
      }
    }
  }
  return { map, config, entry, report: path.join(dir, "report") };
}

interface Cli {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** One `meyar run` of the journey on a store, its report written to the folder's report folder. */
async function runJourney(
  address: string,
  folder: Folder,
): Promise<Cli & { readonly report: RunReport }> {
  let out = "";
  let err = "";
  const scenarios = await demoScenarios([JOURNEY]);
  const code = await main(
    [
      "run",
      address,
      "--config",
      folder.config,
      "--pack",
      PACK_DIR,
      "--map",
      folder.map,
      "--scenarios",
      scenarios,
      "--no-sandbox",
      "--report-dir",
      folder.report,
    ],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
  );
  const report = JSON.parse(
    fs.readFileSync(path.join(folder.report, "report.json"), "utf8"),
  ) as RunReport;
  return { code, out, err, report };
}

/** Every rule's id, status, reason, expected and measured: what the rules decided, with nothing about the run's folder. */
function decisions(report: RunReport) {
  return report.results.map((result) => ({
    ruleId: result.ruleId,
    status: result.status,
    reason: result.reason ?? null,
    expected: result.expected ?? null,
    measured: result.measured ?? null,
  }));
}

/** The same journey on a store with no popup at all: the rules' decisions every entry step must leave as they are. */
async function plainDecisions(): Promise<ReturnType<typeof decisions>> {
  const plain = await startDemoStore();
  try {
    const run = await runJourney(plain.address, folderWith(null));
    expect(run.code).toBe(0);
    return decisions(run.report);
  } finally {
    await plain.close();
  }
}

describe("each kind of entry step works once", () => {
  it("close: a newsletter closed by its approved step; the journey ends as on the plain store", {
    timeout: TIMEOUT,
  }, async () => {
    const plain = await plainDecisions();
    const store = await startDemoStore({ variants: ["newsletter-late"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "close-newsletter",
          kind: "close",
          value: null,
          language: null,
          pages: "any",
          expect: { css: `${NEWSLETTER} .entry-sheet` },
          do: [{ press: { css: "[data-entry-close]" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.closed).toBe(1);
      expect(decisions(run.report)).toEqual(plain);

      const entry = run.report.entry ?? [];
      expect(entry).toHaveLength(1);
      expect(entry[0]).toMatchObject({
        id: "close-newsletter",
        kind: "close",
        outcome: "done",
        value: null,
      });
      expect(entry[0]?.control).toBe("إغلاق");
    } finally {
      await store.close();
    }
  });

  it("country: the sheet's Saudi Arabia choice; the head of the HTML names the country", {
    timeout: TIMEOUT,
  }, async () => {
    const plain = await plainDecisions();
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "country-sa",
          kind: "country",
          value: "SA",
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { role: "button", name: SAUDI_AR } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual(["sa-ar"]);
      expect(decisions(run.report)).toEqual(plain);

      const entry = run.report.entry ?? [];
      expect(entry).toHaveLength(1);
      expect(entry[0]).toMatchObject({
        id: "country-sa",
        kind: "country",
        outcome: "done",
        value: "SA",
      });
      const html = fs.readFileSync(path.join(folder.report, "report.html"), "utf8");
      expect(html).toContain('<bdi dir="ltr">SA</bdi>');
    } finally {
      await store.close();
    }
  });

  it("language: the sheet's English choice; the head of the HTML names the language", {
    timeout: TIMEOUT,
  }, async () => {
    const plain = await plainDecisions();
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "language-en",
          kind: "language",
          value: "en",
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { role: "button", name: SAUDI_EN } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual(["sa-en"]);
      expect(decisions(run.report)).toEqual(plain);

      const entry = run.report.entry ?? [];
      expect(entry).toHaveLength(1);
      expect(entry[0]).toMatchObject({
        id: "language-en",
        kind: "language",
        outcome: "done",
        value: "en",
      });
      const html = fs.readFileSync(path.join(folder.report, "report.html"), "utf8");
      expect(html).toContain('<bdi dir="ltr">en</bdi>');
    } finally {
      await store.close();
    }
  });

  it("store: the picker's branch is chosen and confirmed; the head of the HTML names the store", {
    timeout: TIMEOUT,
  }, async () => {
    const plain = await plainDecisions();
    const store = await startDemoStore({ variants: ["store-picker"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "store-jeddah",
          kind: "store",
          value: "jeddah",
          language: null,
          pages: "any",
          expect: { css: PICKER },
          do: [
            { choose: { find: { css: "#entry-branch" }, option: "جدة" } },
            { press: { role: "button", name: "متابعة التسوق" } },
          ],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual(["jeddah"]);
      expect(decisions(run.report)).toEqual(plain);

      const entry = run.report.entry ?? [];
      expect(entry).toHaveLength(1);
      expect(entry[0]).toMatchObject({
        id: "store-jeddah",
        kind: "store",
        outcome: "done",
        value: "jeddah",
      });
      const html = fs.readFileSync(path.join(folder.report, "report.html"), "utf8");
      expect(html).toContain('<bdi dir="ltr">jeddah</bdi>');
    } finally {
      await store.close();
    }
  });
});

describe("without an entry file, what a popup hides is could-not-test, covered", () => {
  // These two open 0.8 and 1.5 seconds after the page. With no approved step Meyar does not wait for a popup, so a page
  // may be read before it opens. What was read is then the store's own result, and what was not is covered.
  for (const variant of ["language-sheet", "newsletter-late"] as const) {
    it(`${variant}: a late popup changes no result except to covered`, {
      timeout: TIMEOUT,
    }, async () => {
      const plain = await plainDecisions();
      const store = await startDemoStore({ variants: [variant] });
      try {
        const run = await runJourney(store.address, folderWith(null));
        expect(run.code).toBe(0);
        const seen = decisions(run.report);
        expect(seen).toHaveLength(plain.length);
        for (const [index, decision] of seen.entries()) {
          if (decision.reason === "covered") {
            expect(decision.status, decision.ruleId).toBe("could_not_test");
          } else {
            expect(decision).toEqual(plain[index]);
          }
        }
        expect(store.state.entry.choices).toEqual([]);
        expect(store.state.entry.closed).toBe(0);
      } finally {
        await store.close();
      }
    });
  }

  it("store-picker: the rules hiding behind it say covered, with a photo of the cover", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: ["store-picker"] });
    try {
      const folder = folderWith(null);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(fs.existsSync(folder.entry)).toBe(false);
      expect(run.report.entry).toBeUndefined();

      const covered = run.report.results.filter((result) => result.reason === "covered");
      expect(covered.length, "a rule must be hidden by the popup").toBeGreaterThan(0);
      for (const result of covered) {
        expect(result.status, result.ruleId).toBe("could_not_test");
      }
      // A cover is never a stale map and never a failure: the popup is in front, not the store wrong.
      expect(run.report.results.filter((result) => result.status === "map_stale")).toEqual([]);
      expect(run.report.results.filter((result) => result.status === "fail")).toEqual([]);

      const covers = run.report.covers ?? [];
      expect(covers.length).toBeGreaterThan(0);
      const photo = covers[0]?.photo;
      expect(photo, "the cover has a photo file").toEqual(expect.any(String));
      expect(fs.existsSync(path.join(folder.report, photo ?? "")), `the photo ${photo}`).toBe(true);
    } finally {
      await store.close();
    }
  });
});

/** Every request a fetch makes and every socket a node connect opens, recorded while the work runs. */
interface Traffic {
  readonly fetches: string[];
  readonly connects: string[];
}

/** Runs `work` with fetch and socket connects recorded; every request still goes through (as run-makes-no-model-request does). */
async function withTraffic<T>(work: () => Promise<T>): Promise<{ value: T; traffic: Traffic }> {
  const traffic: Traffic = { fetches: [], connects: [] };
  const realFetch = globalThis.fetch;
  const realConnect = net.Socket.prototype.connect;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    traffic.fetches.push(input instanceof Request ? input.url : String(input));
    return realFetch(input, init);
  }) as typeof globalThis.fetch;
  net.Socket.prototype.connect = function recordingConnect(this: net.Socket, ...args: unknown[]) {
    // Node hands connect one normalised [options, callback] array, or the plain arguments: both are read.
    const first = Array.isArray(args[0]) ? (args[0][0] as unknown) : args[0];
    const target =
      typeof first === "object" && first !== null && "port" in first
        ? `${String((first as { host?: unknown }).host ?? "localhost")}:${String((first as { port?: unknown }).port)}`
        : `${String(args[1] ?? "localhost")}:${String(first)}`;
    traffic.connects.push(target);
    return (realConnect as (...rest: unknown[]) => net.Socket).apply(this, args);
  } as typeof realConnect;
  try {
    return { value: await work(), traffic };
  } finally {
    globalThis.fetch = realFetch;
    net.Socket.prototype.connect = realConnect;
  }
}

describe("ten runs with the approved steps give the same results", () => {
  it("SC-004: equal decisions and entry records in ten runs, and nothing leaves for another host", {
    timeout: TIMEOUT * 4,
  }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "country-sa",
          kind: "country",
          value: "SA",
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { role: "button", name: SAUDI_AR } }],
        }),
      ]);
      const origin = new URL(store.address);
      const runs: { code: number; body: string }[] = [];
      const { traffic } = await withTraffic(async () => {
        for (let index = 0; index < 10; index += 1) {
          const run = await runJourney(store.address, folder);
          runs.push({
            code: run.code,
            body: JSON.stringify({
              decisions: decisions(run.report),
              entry: run.report.entry ?? [],
            }),
          });
        }
      });

      expect(runs.map((run) => run.code)).toEqual(Array(10).fill(0));
      const [first, ...rest] = runs;
      expect(first?.body).toContain("country-sa");
      for (const run of rest) expect(run.body).toBe(first?.body);

      expect(traffic.fetches.length).toBeGreaterThan(0);
      for (const url of traffic.fetches) {
        expect(new URL(url).origin, url).toBe(origin.origin);
      }
      for (const target of traffic.connects) {
        expect(target, "a socket to another host").toMatch(
          new RegExp(`^(127\\.0\\.0\\.1|localhost):${origin.port}$`, "u"),
        );
      }
      expect(store.otherSite.requests).toEqual([]);
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("a journey in English picks the English step when both are approved", () => {
  it("FR-034: the en step acts, the ar step is not pressed", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = folderWith(
        [
          approvedStep({
            id: "language-ar",
            kind: "language",
            value: "ar",
            language: "ar",
            pages: "any",
            expect: { css: SHEET },
            do: [{ press: { role: "button", name: "الإمارات - العربية" } }],
          }),
          approvedStep({
            id: "language-en",
            kind: "language",
            value: "en",
            language: "en",
            pages: "any",
            expect: { css: SHEET },
            do: [{ press: { role: "button", name: SAUDI_EN } }],
          }),
        ],
        ["en", "ar"],
      );
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual(["sa-en"]);
      const entry = run.report.entry ?? [];
      expect(entry.map((record) => [record.id, record.outcome])).toEqual([["language-en", "done"]]);
    } finally {
      await store.close();
    }
  });
});
