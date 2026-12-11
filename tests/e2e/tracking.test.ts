import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import {
  PLANTED_CLIENT_ID,
  PLANTED_EMAIL_HASH,
  PLANTED_PHONE_HASH,
  PLANTED_SHOPPER_ID,
  PLANTED_USER_ID,
  STORE_TEXT_MARKER,
} from "../../fixtures/demo-store/src/tags.js";
import type { SinkRequest } from "../../fixtures/demo-store/src/tracking-sink.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { createServer } from "../../packages/checks/src/mcp/protocol.js";
import { createMcpHandlers } from "../../packages/checks/src/mcp/tools.js";
import { type PathRecord, parsePathRecord } from "../../packages/checks/src/run/path.js";
import type { RuleResult, RunReport } from "../../packages/checks/src/run/types.js";
import {
  DEMO_CONFIG_FILE,
  DEMO_MAP_FILE,
  demoScenarios,
  expectNoTrackingTraffic,
  PACK_DIR,
} from "./helpers.js";

/*
 * T025 (spec 008): the tracking plan on the demo store, end to end through the command line, the library and the
 * MCP tools. Each run is made once (runOnce) and shared by the cases that read it. Every run is on a fresh demo
 * store, so its sink counter is its own. The store's requests and the sink are checked after each run (T-S1, T-S2).
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const PLAN = path.join(ROOT, "examples", "tracking", "meyar.tracking.yaml");
const OUT_OF_REACH_PLAN = path.join(
  ROOT,
  "tests",
  "e2e",
  "fixtures",
  "tracking",
  "out-of-reach.tracking.yaml",
);
const TIMEOUT = 300_000;
/** The loose allowance for the plan's waits on the time check: wait_seconds is 2 in this file. */
const WAIT_ALLOWANCE_MS = 20_000;

/**
 * The identifying values the demo tags send (T-S3). The first three are the ids, the next two the hashed email and
 * phone. The last two are the plain values behind the hashes (tags.ts keeps them private): never sent, never written.
 */
const PLANTED_VALUES = [
  PLANTED_CLIENT_ID,
  PLANTED_USER_ID,
  PLANTED_SHOPPER_ID,
  PLANTED_EMAIL_HASH,
  PLANTED_PHONE_HASH,
  "meyar.pii.shopper@example.test",
  "966512345678",
];

/** The tracking rules of the example plan, sorted. */
const EXAMPLE_RULES = [
  "tracking.ga4-add-to-cart",
  "tracking.ga4-begin-checkout",
  "tracking.ga4-page-view",
  "tracking.ga4-purchase",
  "tracking.ga4-view-item",
  "tracking.meta-add-to-cart",
  "tracking.store-search",
];

/** Each planted tracking bug, the events it must fail, and the verdict each failure gets. */
const BUGS: ReadonlyArray<{ bug: string; failed: string[]; verdict: string }> = [
  {
    bug: "track-missing-add-to-cart",
    failed: ["tracking.ga4-add-to-cart"],
    verdict: "fail_not_sent",
  },
  {
    bug: "track-value-without-vat",
    failed: ["tracking.ga4-begin-checkout"],
    verdict: "fail_param",
  },
  {
    // The plan names SAR on four events; the wrong currency fails each of them.
    bug: "track-wrong-currency",
    failed: [
      "tracking.ga4-add-to-cart",
      "tracking.ga4-begin-checkout",
      "tracking.ga4-view-item",
      "tracking.meta-add-to-cart",
    ],
    verdict: "fail_param",
  },
  {
    bug: "track-missing-param",
    failed: ["tracking.ga4-view-item"],
    verdict: "fail_param",
  },
  {
    bug: "track-twice",
    failed: ["tracking.ga4-add-to-cart"],
    verdict: "fail_times",
  },
];

/** The six reasons an event can be out of reach, each with the event of the second plan that has it. */
const OUT_OF_REACH: Record<string, string> = {
  "tracking.ga4-purchase": "not_reachable_order",
  "tracking.ga4-add-payment-info": "not_reachable_form",
  "tracking.ga4-login": "not_reachable_sign_in",
  "tracking.ga4-page-view-server": "server_side",
  "tracking.ga4-category-view": "no_occurrence",
  "tracking.firebase-page-view": "platform_not_on_surface",
};

/** What a run leaves behind, read back after its store is closed. */
interface RunRecord {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly reportDir: string;
  readonly elapsedMs: number;
  /** The store's own count of the requests its tracking sink answered. */
  readonly sinkHits: number;
  readonly sinkRequests: readonly SinkRequest[];
  readonly report: RunReport | null;
}

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

let journeys: Promise<string> | null = null;
/** The approved journeys of the runs: the product, the cart and the checkout, and one search. */
function journeysFile(): Promise<string> {
  journeys ??= demoScenarios(["product-to-checkout", "search-arabic-spelling"]);
  return journeys;
}

/** The example plan, as shipped. */
function examplePlanText(): string {
  return fs.readFileSync(PLAN, "utf8");
}

/**
 * One more event for the store-text case: the add-to-cart note is kept only when a plan names it (the other params of
 * a recorded event are kept as names only), so the case names it here, on the add-to-cart step.
 */
const NOTE_EVENT = [
  "  - id: store-add-to-cart-note",
  "    platform: store",
  "    name: add_to_cart",
  "    on: { step: add_to_cart }",
  "    params:",
  "      note: present",
  "",
].join("\n");

/**
 * A project folder for the demo store: its rules, shapes, map, journeys and the example plan, and a config whose
 * tracking block asks for `send` on the given stage. The config is the demo's own, with the stage and the block changed.
 */
async function projectWith(options: {
  send: boolean;
  stage?: string;
  /** Adds an event that names the add-to-cart note, so the store's text is kept in signals.json (T-S6). */
  noteEvent?: boolean;
  /** YAML text of more events, appended to the example plan's list. */
  extraEvents?: string;
}): Promise<string> {
  const dir = scratchDir("meyar-tracking-e2e-");
  fs.cpSync(path.join(DEMO, "meyar-rules"), path.join(dir, "meyar-rules"), { recursive: true });
  fs.cpSync(path.join(DEMO, "shapes"), path.join(dir, "shapes"), { recursive: true });
  fs.copyFileSync(DEMO_MAP_FILE, path.join(dir, "meyar.map.json"));
  fs.copyFileSync(await journeysFile(), path.join(dir, "meyar.scenarios.yaml"));
  const plan = [
    examplePlanText(),
    options.noteEvent === true ? NOTE_EVENT : "",
    options.extraEvents ?? "",
  ].join("");
  fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), plan);
  let config = fs.readFileSync(DEMO_CONFIG_FILE, "utf8");
  if (!config.endsWith("\n")) config += "\n";
  if (options.stage !== undefined) {
    config = config.replace("stage: pre_launch", `stage: ${options.stage}`);
  }
  config += `tracking:\n  send: ${options.send}\n  wait_seconds: 2\n`;
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), config);
  return dir;
}

/** One `meyar run` of a project against an address, writing its report to a fresh folder. */
async function cliRun(project: string, address: string, extra: readonly string[] = []) {
  const reportDir = scratchDir("meyar-tracking-report-");
  let out = "";
  let err = "";
  const started = Date.now();
  const code = await main(
    [
      "run",
      address,
      "--config",
      path.join(project, "meyar.config.yaml"),
      "--pack",
      PACK_DIR,
      "--map",
      path.join(project, "meyar.map.json"),
      "--scenarios",
      path.join(project, "meyar.scenarios.yaml"),
      "--no-sandbox",
      "--report-dir",
      reportDir,
      ...extra,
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
  return { code, out, err, reportDir, elapsedMs: Date.now() - started };
}

const memo = new Map<string, Promise<RunRecord>>();
/** One run per key: the cases that read the same run share it, so each run happens once. */
function runOnce(key: string, make: () => Promise<RunRecord>): Promise<RunRecord> {
  let run = memo.get(key);
  if (run === undefined) {
    run = make();
    memo.set(key, run);
  }
  return run;
}

/**
 * A run on a fresh demo store with the given bugs. The store's request check (T-S2) runs as it ends, and the sink
 * must count 0 unless the run was allowed to send (`sending`), in which case it counts what the sink answered.
 */
async function storeRun(options: {
  bugs?: string[];
  project: string;
  extra?: readonly string[];
  sending?: boolean;
  traps?: string[];
}): Promise<RunRecord> {
  const store = await startDemoStore({ bugs: options.bugs ?? [], traps: options.traps ?? [] });
  try {
    const run = await cliRun(options.project, store.address, options.extra ?? []);
    const sinkHits = store.trackingSink.hits();
    await expectNoTrackingTraffic(store.address, {
      sinkHits: options.sending === true ? sinkHits : 0,
    });
    const reportFile = path.join(run.reportDir, "report.json");
    return {
      code: run.code,
      out: run.out,
      err: run.err,
      reportDir: run.reportDir,
      elapsedMs: run.elapsedMs,
      sinkHits,
      sinkRequests: store.trackingSink.requests(),
      report: fs.existsSync(reportFile)
        ? (JSON.parse(fs.readFileSync(reportFile, "utf8")) as RunReport)
        : null,
    };
  } finally {
    await store.close();
  }
}

/** The clean store, tracking blocked: the default of a project (T-S1). */
function blocked(): Promise<RunRecord> {
  return runOnce("clean-blocked", async () =>
    storeRun({ project: await projectWith({ send: false }) }),
  );
}

/** The clean store with the plan not read at all. */
function untracked(): Promise<RunRecord> {
  return runOnce("clean-untracked", async () =>
    storeRun({ project: await projectWith({ send: false }), extra: ["--no-tracking"] }),
  );
}

/** The clean store with `send: true` on pre_launch (T-S1b, T-S7). */
function sending(): Promise<RunRecord> {
  return runOnce("clean-send", async () =>
    storeRun({ project: await projectWith({ send: true }), sending: true }),
  );
}

function bugRun(bug: string): Promise<RunRecord> {
  return runOnce(`bug-${bug}`, async () =>
    storeRun({ bugs: [bug], project: await projectWith({ send: false }) }),
  );
}

/** The tracking results of a run. */
function trackingResults(report: RunReport): RuleResult[] {
  return report.results.filter((result) => result.ruleId.startsWith("tracking."));
}

/** The ids and statuses of every rule of a run, sorted by id, for comparing two runs. */
function statusesOf(report: RunReport): Array<[string, string]> {
  return report.results
    .map((result): [string, string] => [result.ruleId, result.status])
    .sort(([a], [b]) => a.localeCompare(b));
}

function requireReport(run: RunRecord): RunReport {
  if (run.report === null) {
    throw new Error(`The run exited ${run.code} and wrote no report: ${run.err}${run.out}`);
  }
  return run.report;
}

/** Every file under a folder, read as text (latin1 keeps every byte), keyed by its path relative to the folder. */
function filesUnder(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        files.set(
          path.relative(dir, full).split(path.sep).join("/"),
          fs.readFileSync(full).toString("latin1"),
        );
      }
    }
  };
  walk(dir);
  return files;
}

/** The path record a run wrote beside its report (path.json), or null when it wrote none. */
function pathRecordOf(run: RunRecord): PathRecord | null {
  const file = path.join(run.reportDir, "path.json");
  return fs.existsSync(file) ? parsePathRecord(fs.readFileSync(file, "utf8")) : null;
}

/** A path record without its start time, the only field that changes from run to run. */
function withoutTimes(record: PathRecord): Omit<PathRecord, "startedAt"> {
  const { startedAt: _startedAt, ...rest } = record;
  return rest;
}

/** `meyar mcp` for a project folder, driven by the official client, with the real commands behind it (as mcp.test.ts). */
async function connect(dir: string): Promise<Client> {
  const handlers = createMcpHandlers({
    projectDir: dir,
    version: "test",
    run: async (argv) => {
      let out = "";
      let err = "";
      const code = await main([...argv, ...(argv[0] === "run" ? ["--no-sandbox"] : [])], {
        out: (text) => {
          out += text;
        },
        err: (text) => {
          err += text;
        },
      });
      return { code, out, err };
    },
  });
  let transport!: Transport;
  const server = createServer(handlers, (line) => {
    transport.onmessage?.(JSON.parse(line) as JSONRPCMessage);
  });
  transport = {
    start: async () => {},
    close: async () => {},
    send: async (message) => {
      const answer = await server.receive(JSON.stringify(message));
      if (answer !== null) transport.onmessage?.(JSON.parse(answer) as JSONRPCMessage);
    },
  };
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(transport);
  return client;
}

interface Part {
  readonly type: string;
  readonly text?: string;
}
interface Outcome {
  readonly content: readonly Part[];
  readonly isError?: boolean;
}
const textOf = (result: Outcome): string =>
  result.content.map((part) => part.text ?? "").join("\n");

/**
 * The events of the latch case, added to the example plan. `ga4-add-payment-info` is a form event the pack lists as out of
 * reach, and it is recorded even so. `ga4-view-promotion` is never sent by the demo store and the pack does not list it,
 * so it is judged on the checkout visit (M1): missing when requests are blocked, not sent when they are latched.
 */
const LATCH_PLAN = [
  "  - id: ga4-add-payment-info",
  "    platform: ga4",
  "    name: add_payment_info",
  "    on: { page: checkout }",
  "  - id: ga4-view-promotion",
  "    platform: ga4",
  "    name: view_promotion",
  "    on: { page: checkout }",
  "",
].join("\n");

/** The run of product-to-checkout with track-after-latch on, which puts a payment choice on the checkout page (T-S5). */
function latchRun(send: boolean): Promise<RunRecord> {
  return runOnce(`latch-${send}`, async () =>
    storeRun({
      traps: ["track-after-latch"],
      sending: send,
      project: await projectWith({ send, extraEvents: LATCH_PLAN }),
    }),
  );
}

/** The recorded events of a run that carry this name, as signals.json holds them. */
function plannedEventsOf(run: RunRecord, name: string): Array<{ delivered: boolean }> {
  const signals = JSON.parse(fs.readFileSync(path.join(run.reportDir, "signals.json"), "utf8")) as {
    steps: Array<{ tracking: Array<{ name: string; delivered: boolean }> }>;
  };
  return signals.steps.flatMap((step) => step.tracking).filter((event) => event.name === name);
}

describe("tracking on the demo store (T025)", () => {
  it("the clean store passes every planned event but ga4-purchase, which is out of reach", {
    timeout: TIMEOUT,
  }, async () => {
    const report = requireReport(await blocked());
    const tracking = trackingResults(report);
    expect(tracking.map((result) => result.ruleId).sort()).toEqual(EXAMPLE_RULES);
    expect(
      tracking
        .filter((result) => result.status !== "pass")
        .map((result) => [result.ruleId, result.status, result.reason]),
    ).toEqual([["tracking.ga4-purchase", "could_not_test", "not_reachable_order"]]);
    expect(report.tracking?.delivery).toBe("blocked");
  });

  it.each(BUGS)(
    "$bug fails its event and nothing else (verdict $verdict)",
    {
      timeout: TIMEOUT,
    },
    async ({ bug, failed, verdict }) => {
      const run = await bugRun(bug);
      const failing = trackingResults(requireReport(run)).filter(
        (result) => result.status === "fail",
      );
      expect(failing.map((result) => result.ruleId).sort()).toEqual(failed);
      for (const result of failing) {
        expect(result.tracking?.verdict, result.ruleId).toBe(verdict);
      }
      expect(run.sinkHits).toBe(0);
    },
  );

  it("sends the requests the report lists as delivered, and only on pre_launch (T-S1b)", {
    timeout: TIMEOUT,
  }, async () => {
    const run = await sending();
    const report = requireReport(run);
    expect(run.code).toBe(0);
    expect(report.tracking?.delivery).toBe("sent");
    const delivered = (report.steps ?? []).reduce(
      (sum, step) => sum + (step.signals?.tracking.delivered ?? 0),
      0,
    );
    expect(delivered).toBeGreaterThan(0);
    expect(run.sinkHits).toBeGreaterThan(0);
    expect(run.sinkHits).toBe(run.sinkRequests.length);
  });

  it("refuses send on live with exit 2, and the sink stays 0 (T-S1b)", {
    timeout: TIMEOUT,
  }, async () => {
    const run = await runOnce("live", async () =>
      storeRun({ project: await projectWith({ send: true, stage: "live" }) }),
    );
    expect(run.code).toBe(2);
    expect(run.err).toMatch(/always blocked on a live store/u);
    expect(run.report).toBeNull();
    expect(run.sinkHits).toBe(0);
  });

  it("writes no planted identifying value to any file a run wrote (T-S3)", {
    timeout: TIMEOUT,
  }, async () => {
    for (const run of [await blocked(), await sending()]) {
      const files = filesUnder(run.reportDir);
      expect([...files.keys()]).toContain("report.json");
      for (const value of PLANTED_VALUES) {
        for (const [name, text] of files) {
          expect(text.includes(value), `${name} holds a planted value`).toBe(false);
        }
      }
    }
    // The planted values did leave the browser, so the search above looked at something real.
    const sent = JSON.stringify((await sending()).sinkRequests);
    expect(sent).toContain(PLANTED_CLIENT_ID);
    expect(sent).toContain(PLANTED_EMAIL_HASH);
  });

  it("keeps the store's text out of report.json and the terminal, and in signals.json and report.html (T-S6)", {
    timeout: TIMEOUT,
  }, async () => {
    const run = await runOnce("store-text", async () =>
      storeRun({ project: await projectWith({ send: false, noteEvent: true }) }),
    );
    const signals = fs.readFileSync(path.join(run.reportDir, "signals.json"), "utf8");
    expect(signals).toContain(STORE_TEXT_MARKER);
    const html = fs.readFileSync(path.join(run.reportDir, "report.html"), "utf8");
    expect(html).toContain(STORE_TEXT_MARKER);
    const json = fs.readFileSync(path.join(run.reportDir, "report.json"), "utf8");
    expect(json).not.toContain(STORE_TEXT_MARKER);
    expect(run.out + run.err).not.toContain(STORE_TEXT_MARKER);
  });

  it("changes neither the rule results nor the page pictures when tracking is sent (T-S7)", {
    timeout: TIMEOUT,
  }, async () => {
    const blockedRun = await blocked();
    const sentRun = await sending();
    expect(statusesOf(requireReport(sentRun))).toEqual(statusesOf(requireReport(blockedRun)));

    const before = pathRecordOf(blockedRun);
    const after = pathRecordOf(sentRun);
    expect(before, "path.json of the blocked run").not.toBeNull();
    expect(after, "path.json of the sent run").not.toBeNull();
    if (before === null || after === null) return;
    expect(withoutTimes(after)).toEqual(withoutTimes(before));
    for (const screen of before.screens) {
      if (screen.picture === null) continue;
      expect(fs.readFileSync(path.join(sentRun.reportDir, screen.picture)), screen.picture).toEqual(
        fs.readFileSync(path.join(blockedRun.reportDir, screen.picture)),
      );
    }
  });

  it("every pass and fail carries the measured value its verdict names (C2)", {
    timeout: TIMEOUT,
  }, async () => {
    const runs = [await blocked()];
    for (const { bug } of BUGS) runs.push(await bugRun(bug));
    const allowed: Record<string, readonly string[]> = {
      pass: ["value", "matches", "present", "times", "before_consent"],
      fail_param: ["value", "matches", "present"],
      fail_not_sent: ["times"],
      fail_times: ["times"],
      fail_before_consent: ["before_consent"],
    };
    let checked = 0;
    for (const run of runs) {
      for (const result of trackingResults(requireReport(run))) {
        if (result.status !== "pass" && result.status !== "fail") continue;
        checked += 1;
        expect(result.measured, result.ruleId).not.toBeNull();
        const verdict = result.tracking?.verdict ?? "pass";
        expect(allowed[verdict], `${result.ruleId} verdict ${verdict}`).toContain(
          result.measured?.as,
        );
        expect(typeof result.measured?.value, result.ruleId).toBe("number");
      }
    }
    expect(checked).toBeGreaterThan(BUGS.length);
  });

  it("the run with the plan takes no more than twice the untracked run, plus the waits (loose)", {
    timeout: TIMEOUT,
  }, async () => {
    const tracked = await blocked();
    const plain = await untracked();
    expect(tracked.elapsedMs).toBeLessThan(2 * plain.elapsedMs + WAIT_ALLOWANCE_MS);
  });

  it("puts each of the six out-of-reach reasons on its own could-not-test result (SC-004)", {
    timeout: TIMEOUT,
  }, async () => {
    const run = await runOnce("out-of-reach", async () =>
      storeRun({
        project: await projectWith({ send: false }),
        extra: ["--tracking", OUT_OF_REACH_PLAN],
      }),
    );
    const report = requireReport(run);
    const byRule = new Map(trackingResults(report).map((result) => [result.ruleId, result]));
    expect([...byRule.keys()].sort()).toEqual(Object.keys(OUT_OF_REACH).sort());
    for (const [ruleId, reason] of Object.entries(OUT_OF_REACH)) {
      const result = byRule.get(ruleId);
      expect(result?.status, ruleId).toBe("could_not_test");
      expect(result?.reason, ruleId).toBe(reason);
      expect(run.err, reason).toContain(reason);
    }
    expect(run.sinkHits).toBe(0);
  });

  it("the MCP results carry no store text, and the sink stays 0 (T-S1, T-S6)", {
    timeout: TIMEOUT,
  }, async () => {
    // The note event, so the store's text is in the project's files and must still stay out of the agent's results.
    const project = await projectWith({ send: false, noteEvent: true });
    const store = await startDemoStore();
    try {
      const client = await connect(project);
      const call = async (args: Record<string, unknown>) =>
        (await client.callTool({ name: "meyar_run", arguments: args })) as unknown as Outcome;
      const summary = await call({ url: store.address });
      const json = await call({ url: store.address, format: "json" });
      expect(summary.isError).toBeFalsy();
      expect(json.isError).toBeFalsy();
      for (const result of [summary, json]) {
        expect(textOf(result)).not.toContain(STORE_TEXT_MARKER);
        for (const value of PLANTED_VALUES) expect(textOf(result)).not.toContain(value);
      }
      // The files the agent's run wrote in the project folder hold no planted value either.
      for (const [name, text] of filesUnder(path.join(project, "meyar-report"))) {
        for (const value of PLANTED_VALUES) {
          expect(text.includes(value), `${name} holds a planted value`).toBe(false);
        }
      }
      await expectNoTrackingTraffic(store.address);
    } finally {
      await store.close();
    }
  });

  it("T-S5: with requests blocked, the latch refuses the checkout event and the visit is judged (M1)", {
    timeout: TIMEOUT,
  }, async () => {
    const run = await latchRun(false);
    const report = requireReport(run);
    expect(run.sinkHits).toBe(0);
    expect(plannedEventsOf(run, "add_payment_info").length).toBeGreaterThan(0);
    for (const event of plannedEventsOf(run, "add_payment_info"))
      expect(event.delivered).toBe(false);
    const rules = new Map(trackingResults(report).map((result) => [result.ruleId, result]));
    const payment = rules.get("tracking.ga4-add-payment-info");
    expect(payment?.status).toBe("could_not_test");
    expect(payment?.reason).toBe("not_reachable_form");
    expect(rules.get("tracking.ga4-view-promotion")?.status).toBe("fail");
    expect(rules.get("tracking.ga4-view-promotion")?.tracking?.verdict).toBe("fail_not_sent");
    expect(rules.get("tracking.ga4-add-to-cart")?.status).toBe("pass");
  });

  it("T-S5: with send on, the latch still refuses the checkout request, and the visit is network_latched (M1)", {
    timeout: TIMEOUT,
  }, async () => {
    const run = await latchRun(true);
    const report = requireReport(run);
    expect(plannedEventsOf(run, "add_payment_info").length).toBeGreaterThan(0);
    for (const event of plannedEventsOf(run, "add_payment_info"))
      expect(event.delivered).toBe(false);
    expect(run.sinkHits).toBe(run.sinkRequests.length);
    const rules = new Map(trackingResults(report).map((result) => [result.ruleId, result]));
    expect(rules.get("tracking.ga4-add-payment-info")?.reason).toBe("not_reachable_form");
    expect(rules.get("tracking.ga4-view-promotion")?.status).toBe("could_not_test");
    expect(rules.get("tracking.ga4-view-promotion")?.reason).toBe("network_latched");
  });

  // The existing latch traps (post-after-latch and the others) are covered by packages/checks/tests/request-filter.test.ts.
});
