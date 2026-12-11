import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { withProjectRules } from "../src/pack/overlay.js";
import { normalizeProfile } from "../src/profile.js";
import { evaluateRule } from "../src/run/evaluate.js";
import type { Observation, RuleResult } from "../src/run/types.js";
import {
  callObservations,
  failedCallEvidence,
  MAX_FAILED_EVIDENCE,
  matchesCall,
  SIGNALS_PAGE,
  type SignalElement,
  signalObservations,
} from "../src/signals/calls.js";
import type { StoreCall, VisitRecord } from "../src/signals/recorder.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const pack = withProjectRules(loadPack(path.join(ROOT, "packs", "sa-commerce")), DEMO);
const map: MeyarMap = loadMap(path.join(DEMO, "meyar.map.json"));
const profile = normalizeProfile(profileOf(loadConfig(path.join(DEMO, "meyar.config.yaml"))));
const SIGNALS: SignalElement[] = [
  { id: "signals.failed_calls", signal: "failed_calls" },
  { id: "signals.console_errors", signal: "console_errors" },
];

function call(fields: Partial<StoreCall> = {}): StoreCall {
  return {
    method: "GET",
    pattern: "/api/delivery-estimate?product",
    status: 200,
    outcome: "answered",
    answerMs: 40,
    ...fields,
  };
}

function visit(fields: Partial<VisitRecord> = {}): VisitRecord {
  return {
    scenario: "buy",
    step: 0,
    page: "product",
    openedAtMs: 0,
    consent: "not_asked",
    recordable: true,
    calls: [],
    consoleErrors: 0,
    tracking: [],
    unreadable: {},
    dropped: { calls: 0, tracking: 0 },
    ...fields,
  };
}

function decide(ruleId: string, visits: readonly VisitRecord[], onMap: MeyarMap = map): RuleResult {
  const rule = pack.rules.find((candidate) => candidate.id === ruleId);
  if (rule === undefined) throw new Error(`no rule ${ruleId}`);
  const observations = new Map<string, Map<string, Observation>>();
  const counts = signalObservations(visits, SIGNALS);
  if (counts.size > 0) observations.set(SIGNALS_PAGE, counts);
  for (const [page, seen] of callObservations(visits, onMap.calls ?? {})) {
    observations.set(page, seen);
  }
  return evaluateRule(rule, {
    map: onMap,
    constants: pack.constants,
    profile,
    observations,
    blocking: null,
  });
}

describe("signal elements: sums over every visit of the run", () => {
  it("counts failed calls (no answer, or 400 and above) and console errors across visits", () => {
    const visits = [
      visit({ calls: [call(), call({ status: 500 })], consoleErrors: 1 }),
      visit({
        step: 1,
        page: "cart",
        calls: [
          call({ status: null, outcome: "failed" }),
          call({ status: null, outcome: "cancelled" }),
          call({ status: null, outcome: "refused" }),
        ],
        consoleErrors: 2,
      }),
    ];
    const read = signalObservations(visits, SIGNALS);
    expect(read.get("signals.failed_calls")).toEqual({
      state: "found",
      value: 2,
      readings: { failed_calls: 2 },
    });
    expect(read.get("signals.console_errors")).toMatchObject({ value: 3 });
  });

  it("passes with no failed call, and fails with one, carrying the measured count", () => {
    const clean = decide("signals.failed-calls", [visit({ calls: [call()] })]);
    expect(clean).toMatchObject({ status: "pass", measured: { value: 0, as: "failed_calls" } });
    const broken = decide("signals.failed-calls", [visit({ calls: [call({ status: 503 })] })]);
    expect(broken).toMatchObject({ status: "fail", measured: { value: 1 } });
    expect(broken.expected).toMatchObject({ comparison: "at_most", value: 0 });
  });

  it("is could not test, page_not_reached, when the run made no visit", () => {
    expect(signalObservations([], SIGNALS).size).toBe(0);
    expect(decide("signals.console-errors", [])).toMatchObject({
      status: "could_not_test",
      reason: "page_not_reached",
    });
  });
});

describe("named calls: read on visits to their page", () => {
  it("matches by method and path, and under a final *", () => {
    expect(matchesCall(call(), { method: "GET", path: "/api/delivery-estimate" })).toBe(true);
    expect(matchesCall(call(), { method: "POST", path: "/api/delivery-estimate" })).toBe(false);
    expect(matchesCall(call(), { method: "GET", path: "/api/delivery" })).toBe(false);
    expect(matchesCall(call(), { method: "GET", path: "/api/*" })).toBe(true);
  });

  it("reads made, status, answer_ms and shape_errors from the first matching call", () => {
    const visits = [
      visit({ page: "home", calls: [call({ status: 404 })] }),
      visit({
        step: 1,
        calls: [call({ status: 200, answerMs: 35, shape: { errors: 1, paths: ["$.days"] } })],
      }),
      visit({ step: 2, calls: [call({ status: 500 })] }),
    ];
    const read = callObservations(visits, map.calls ?? {})
      .get("product")
      ?.get("call.delivery_estimate");
    expect(read).toEqual({
      state: "found",
      value: null,
      readings: { made: 1, status: 200, answer_ms: 35, shape_errors: 1 },
    });
  });

  it("passes the project rule on a 200 and fails it on a 500", () => {
    expect(decide("project.delivery-estimate", [visit({ calls: [call()] })])).toMatchObject({
      status: "pass",
      measured: { element: "call.delivery_estimate", value: 200, as: "status" },
    });
    expect(
      decide("project.delivery-estimate", [visit({ calls: [call({ status: 500 })] })]),
    ).toMatchObject({ status: "fail", measured: { value: 500 } });
  });

  it("reads made 0 and nothing else when the page was reached without the call", () => {
    const read = callObservations([visit()], map.calls ?? {})
      .get("product")
      ?.get("call.delivery_estimate");
    expect(read).toMatchObject({ readings: { made: 0 } });
    expect(decide("project.delivery-estimate", [visit()])).toMatchObject({
      status: "could_not_test",
      reason: "unreadable_value",
    });
  });

  it("gives page_not_reached when no visit reached the call's page", () => {
    expect(decide("project.delivery-estimate", [visit({ page: "cart" })])).toMatchObject({
      status: "could_not_test",
      reason: "page_not_reached",
    });
  });

  it("gives not_mapped when the map lacks the call, and the other rules are still decided", () => {
    const { calls: _calls, ...withoutCalls } = map;
    expect(
      decide("project.delivery-estimate", [visit({ calls: [call()] })], withoutCalls),
    ).toMatchObject({
      status: "could_not_test",
      reason: "not_mapped",
    });
    expect(
      decide("signals.failed-calls", [visit({ calls: [call()] })], withoutCalls),
    ).toMatchObject({
      status: "pass",
    });
  });
});

describe("failed calls as evidence, for signals.json", () => {
  it("lists the first twenty failed calls with step, method, pattern and status", () => {
    const visits = [
      visit({ calls: [call(), call({ status: 500 })] }),
      visit({
        step: 1,
        calls: Array.from({ length: 30 }, () => call({ status: null, outcome: "failed" })),
      }),
    ];
    const evidence = failedCallEvidence(visits);
    expect(evidence).toHaveLength(MAX_FAILED_EVIDENCE);
    expect(evidence[0]).toEqual({
      scenario: "buy",
      step: 0,
      method: "GET",
      pattern: "/api/delivery-estimate?product",
      status: 500,
    });
    expect(evidence[1]).toMatchObject({ step: 1, status: null });
  });
});
