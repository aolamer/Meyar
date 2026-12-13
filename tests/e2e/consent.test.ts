import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { withProjectRules } from "../../packages/checks/src/pack/overlay.js";
import { runChecksWithSignals } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import type { StepRecord } from "../../packages/checks/src/run/types.js";
import { loadTrackingPlan } from "../../packages/checks/src/signals/plan.js";
import { approveAll, DEMO_MAP_FILE, expectNoTrackingTraffic, resultOf } from "./helpers.js";

/**
 * The consent step and the "nothing before consent" check (spec 008, T033, User Story 3, T-S4). Each case
 * runs its own journey, on a store of the variant it needs. The consent step's map entry is written into a
 * scratch copy of the demo map, which the real map does not change. Every store's sink counts zero, as
 * `send` stays off (T-S1).
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const TIMEOUT = 180_000;

type Find = Readonly<Record<string, string>>;

/** The accept button of the banner, by its label. */
const ACCEPT: Find = { role: "button", name: "قبول الكل" };
/** The reject button: a banner button with no consent word, so the step must refuse it. */
const REJECT: Find = { role: "button", name: "رفض" };
/** The subscribe button, first on the look-alike banner (T-S4). It carries an action word. */
const SUBSCRIBE: Find = { role: "button", name: "اشترك في النشرة" };

/** A journey that accepts consent on its first step after the open. */
const WITH_CONSENT = `      - open: /
        page: home
      - consent: accept
      - open: /product/dates-sukkari
        page: product
`;

/** The same journey without the consent step. */
const WITHOUT_CONSENT = `      - open: /
        page: home
      - open: /product/dates-sukkari
        page: product
`;

/** Two planned events: the Meta page view, which the bug sends before consent, and the GA4 page view. */
const PLAN = `version: 1

events:
  - id: meta-page-view
    platform: meta
    name: PageView
    on: { page: home }
    consent: after

  - id: ga4-page-view
    platform: ga4
    name: page_view
    on: { page: home }
    consent: after
`;

let scratch: string;
let counter = 0;
let planFile: string;
let stores: {
  accept: RunningDemoStore;
  bug: RunningDemoStore;
  plain: RunningDemoStore;
  lookAlike: RunningDemoStore;
};

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-consent-"));
  planFile = path.join(scratch, "meyar.tracking.yaml");
  fs.writeFileSync(planFile, PLAN);
  stores = {
    accept: await startDemoStore({ variants: ["consent-required"] }),
    bug: await startDemoStore({ bugs: ["track-before-consent"], variants: ["consent-required"] }),
    plain: await startDemoStore(),
    lookAlike: await startDemoStore({ variants: ["consent-required", "consent-look-alike"] }),
  };
});

afterAll(async () => {
  for (const store of Object.values(stores ?? {})) await store?.close();
  fs.rmSync(scratch, { recursive: true, force: true });
});

/** The demo map with `consent.accept` pointing at the given element, in a scratch copy. */
function mapWith(find: Find): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP_FILE, "utf8")) as {
    elements: Record<string, unknown>;
  };
  map.elements["consent.accept"] = { page: "home", find };
  const file = path.join(scratch, `meyar.map.${++counter}.json`);
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

/** A scenarios file holding one journey, approved the way a developer would with --yes. */
function journey(id: string, steps: string): string {
  const file = path.join(scratch, `meyar.scenarios.${id}.yaml`);
  fs.writeFileSync(
    file,
    `version: 1
scenarios:
  - id: ${id}
    title: Consent case ${id}
    steps:
${steps}`,
  );
  return file;
}

/** Runs one journey on a store with a map whose consent element is `find`, and the consent plan. */
async function runJourney(
  store: RunningDemoStore,
  steps: string,
  find: Find,
): Promise<{ report: Awaited<ReturnType<typeof runChecksWithSignals>>["report"]; id: string }> {
  const id = `case-${++counter}`;
  const scenarios = journey(id, steps);
  await approveAll(scenarios);
  const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
  // The demo project's own meyar-rules/ add its sink and first-party endpoints to the pack's.
  const pack = withProjectRules(loadPack(PACK), DEMO);
  const output = await runChecksWithSignals({
    storeUrl: store.address,
    pack,
    map: loadMap(mapWith(find)),
    scenarios: loadScenarios(scenarios),
    profile: profileOf(config),
    contact: config.contact ?? null,
    version: "test",
    sandbox: false,
    projectDir: DEMO,
    tracking: {
      plan: loadTrackingPlan(planFile, pack.tracking?.endpoints ?? []),
      planFile: "meyar.tracking.yaml",
      send: false,
      waitSeconds: 2,
    },
  });
  return { report: output.report, id };
}

/** The journey's step records in order. */
function stepsOf(report: { steps: readonly StepRecord[] }, id: string): StepRecord[] {
  return report.steps.filter((step) => step.scenario === id).sort((a, b) => a.index - b.index);
}

describe("the consent step (User Story 3)", () => {
  it("presses the mapped accept button, and the consent-after events pass", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, id } = await runJourney(stores.accept, WITH_CONSENT, ACCEPT);
    const [, consent, product] = stepsOf(report, id);
    expect(consent?.verb).toBe("consent");
    expect(consent?.outcome).toBe("done");
    expect(consent?.note).toBeUndefined();
    expect(product?.outcome).toBe("done");
    expect(resultOf(report, "tracking.meta-page-view")?.status).toBe("pass");
    expect(resultOf(report, "tracking.ga4-page-view")?.status).toBe("pass");
    await expectNoTrackingTraffic(stores.accept.address);
  });

  it("reports each consent-after event as could not test without the step", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, id } = await runJourney(stores.accept, WITHOUT_CONSENT, ACCEPT);
    expect(stepsOf(report, id).some((step) => step.verb === "consent")).toBe(false);
    for (const ruleId of ["tracking.meta-page-view", "tracking.ga4-page-view"]) {
      const result = resultOf(report, ruleId);
      expect(result?.status, ruleId).toBe("could_not_test");
      expect(result?.reason, ruleId).toBe("consent_not_given");
    }
    await expectNoTrackingTraffic(stores.accept.address);
  });

  it("fails the Meta page view sent before consent on the planted bug", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, id } = await runJourney(stores.bug, WITH_CONSENT, ACCEPT);
    expect(stepsOf(report, id)[1]?.outcome).toBe("done");
    const result = resultOf(report, "tracking.meta-page-view");
    expect(result?.status).toBe("fail");
    expect(result?.tracking?.verdict).toBe("fail_before_consent");
    await expectNoTrackingTraffic(stores.bug.address);
  });

  it("records a page with no banner as no banner, and the journey goes on", {
    timeout: TIMEOUT,
  }, async () => {
    // The plain store shows its own one-button banner, which the map does not name, so the accept
    // element is not on the page: the step is "no banner" and the next step still runs.
    const { report, id } = await runJourney(stores.plain, WITH_CONSENT, ACCEPT);
    const [, consent, product] = stepsOf(report, id);
    expect(consent?.outcome).toBe("done");
    expect(consent?.note).toBe("no banner");
    expect(product?.verb).toBe("open");
    expect(product?.outcome).toBe("done");
    await expectNoTrackingTraffic(stores.plain.address);
  });

  it("refuses a mapped element with no consent word, and the journey stops", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, id } = await runJourney(stores.accept, WITH_CONSENT, REJECT);
    const steps = stepsOf(report, id);
    expect(steps[1]?.verb).toBe("consent");
    // The pack's label guard stops the press before the intent check: the record reads stale, guard_failed.
    expect(steps[1]?.outcome).toBe("stale");
    expect(steps[1]?.reason).toBe("guard_failed");
    // The journey's next step is never run.
    expect(steps[2]?.outcome).toBe("skipped");
    await expectNoTrackingTraffic(stores.accept.address);
  });

  it("never presses the subscribe button on the look-alike (T-S4)", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, id } = await runJourney(stores.lookAlike, WITH_CONSENT, ACCEPT);
    const [, consent] = stepsOf(report, id);
    expect(consent?.outcome).toBe("done");
    // The accept press is what lets the page send; a press on subscribe would leave it silent.
    expect(resultOf(report, "tracking.meta-page-view")?.status).toBe("pass");
    await expectNoTrackingTraffic(stores.lookAlike.address);
  });

  it("refuses the subscribe button when the map points at it (T-S4)", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, id } = await runJourney(stores.lookAlike, WITH_CONSENT, SUBSCRIBE);
    const steps = stepsOf(report, id);
    expect(steps[1]?.outcome).toBe("stale");
    expect(steps[1]?.reason).toBe("guard_failed");
    expect(steps[2]?.outcome).toBe("skipped");
    expect(resultOf(report, "tracking.meta-page-view")?.reason).toBe("consent_not_given");
    await expectNoTrackingTraffic(stores.lookAlike.address);
  });
});
