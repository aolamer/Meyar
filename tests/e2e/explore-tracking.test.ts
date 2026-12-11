import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import {
  PLANTED_CLIENT_ID,
  PLANTED_EMAIL_HASH,
  PLANTED_PHONE_HASH,
  PLANTED_SHOPPER_ID,
  PLANTED_USER_ID,
  STORE_TEXT_MARKER,
} from "../../fixtures/demo-store/src/tags.js";
import { TRACKING_SEEN_FILE } from "../../packages/checks/src/explore/explore.js";
import {
  BUILT_IN_IDENTIFYING,
  isIdentifying,
} from "../../packages/checks/src/signals/identifying.js";
import { TrackingSeenFileSchema } from "../../packages/checks/src/signals/propose.js";
import {
  acceptAll,
  approveJourneys,
  cli,
  type ExploreRun,
  NO_PAUSE,
  newWorkspace,
  readJson,
  removeWorkspaces,
  type Workspace,
} from "./explore-helpers.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, expectNoTrackingTraffic, PACK_DIR } from "./helpers.js";

/** The demo project's own folder: its config file and its meyar-rules sit side by side in it. */
const DEMO_PROJECT_DIR = path.dirname(DEMO_CONFIG_FILE);

/**
 * T038: the explorer records the store's tracking requests, always refused (research 19), and
 * writes them to its folder as names for `meyar tracking propose`; SC-008 (T039's e2e part): the
 * proposal from an exploration of both passes names the same events the demo store sent during the
 * same journeys in `send` mode on `pre_launch`.
 *
 * The explorations run with the demo project's own config file, so its `meyar-rules/tracking.yaml`
 * joins the pack's endpoints, as a run of the demo project gets them.
 */

const JOURNEYS = ["search-arabic-spelling", "sort-by-price", "product-to-checkout"] as const;
const TIMEOUT = 300_000;
const SEND_TIMEOUT = 240_000;

/** The planted values of T-S3, in the demo tags, plus the store-text marker of T-S6. */
const PLANTED = [
  PLANTED_CLIENT_ID,
  PLANTED_USER_ID,
  PLANTED_SHOPPER_ID,
  PLANTED_EMAIL_HASH,
  PLANTED_PHONE_HASH,
  STORE_TEXT_MARKER,
];

/** Every file of a folder, at any depth. */
function filesOf(folder: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.push(full);
    }
  };
  walk(folder);
  return found;
}

/**
 * An exploration run with the demo project's own config, so the demo project's tracking endpoints
 * are on the explorer's session. The report goes to `outName` in the workspace.
 */
async function exploreDemo(address: string, ws: Workspace, outName: string): Promise<ExploreRun> {
  const folder = path.join(ws.dir, outName);
  const run = await cli(
    [
      "explore",
      address,
      "--pack",
      PACK_DIR,
      "--config",
      DEMO_CONFIG_FILE,
      "--map",
      ws.map,
      "--scenarios",
      ws.scenarios,
      "--out",
      folder,
      "--proposal-out",
      ws.proposal,
      "--no-sandbox",
    ],
    NO_PAUSE,
  );
  return { ...run, folder };
}

/** The event names the sink log shows: one per GA4 body line and per Meta query. */
function sinkNames(requests: readonly { url: string; body: string }[]): string[] {
  const names: string[] = [];
  for (const request of requests) {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/g/collect") {
      for (const line of request.body.split("\n").filter((text) => text.trim() !== "")) {
        const name = new URLSearchParams(line).get("en") ?? "";
        if (name !== "") names.push(`ga4 ${name}`);
      }
    } else if (url.pathname === "/tr") {
      const name = url.searchParams.get("ev") ?? "";
      if (name !== "") names.push(`meta ${name}`);
    }
  }
  return names;
}

afterAll(() => {
  removeWorkspaces();
});

/** The workspace and the two explorations, shared by both describes (a describe's beforeAll fills them). */
let ws: Workspace;
let first: ExploreRun;
let second: ExploreRun;

describe("T038: the explorer records tracking, always blocked", () => {
  let store: RunningDemoStore;

  beforeAll(async () => {
    store = await startDemoStore();
    ws = newWorkspace();
    // The first pass alone, then the accepted map and the approved journeys, then both passes.
    first = await exploreDemo(store.address, ws, "meyar-explore");
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, [...JOURNEYS]);
    second = await exploreDemo(store.address, ws, "meyar-explore-2");
    expect(second.code, second.err).toBe(0);
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("T-S1 and T-S2: the sink stays 0 and Meyar's own code made no request", async () => {
    await expectNoTrackingTraffic(store.address);
  });

  it("writes tracking-seen.json with the events of both passes", () => {
    const seen = TrackingSeenFileSchema.parse(
      readJson(path.join(second.folder, TRACKING_SEEN_FILE)),
    );
    const scenarios = [...new Set(seen.steps.map((step) => step.scenario))].sort();
    expect(scenarios).toEqual([...JOURNEYS, "explore"].sort());
    // The look pass and the walks each recorded events.
    expect(seen.steps.some((step) => step.scenario === "explore" && step.events.length > 0)).toBe(
      true,
    );
    expect(seen.steps.some((step) => step.scenario !== "explore" && step.events.length > 0)).toBe(
      true,
    );
  });

  it("holds no value: every event is a name and a list of names, nothing else", () => {
    const raw = readJson(path.join(second.folder, TRACKING_SEEN_FILE)) as {
      steps: { events: Record<string, unknown>[] }[];
    };
    expect(raw.steps.length).toBeGreaterThan(0);
    for (const step of raw.steps) {
      for (const event of step.events) {
        expect(Object.keys(event).sort()).toEqual([
          "endpoint",
          "identifying",
          "name",
          "paramNames",
          "platform",
        ]);
      }
    }
  });

  it("holds none of the planted identifying values or the store-text marker", () => {
    const raw = fs.readFileSync(path.join(second.folder, TRACKING_SEEN_FILE), "utf8");
    for (const value of PLANTED) expect(raw, value).not.toContain(value);
  });

  it("T-S3: no file of either exploration folder holds a planted value", () => {
    for (const folder of [first.folder, second.folder]) {
      for (const file of filesOf(folder)) {
        const bytes = fs.readFileSync(file);
        for (const value of PLANTED) {
          expect(bytes.includes(value), `${path.relative(folder, file)} holds ${value}`).toBe(
            false,
          );
        }
      }
    }
  });
});

describe("SC-008: proposing from the exploration equals what the same journeys sent", () => {
  let store: RunningDemoStore;
  let sendFolder: string;
  let sinkHits: number;
  const proposalFile = (): string => path.join(ws.dir, "meyar.tracking.proposed.yaml");

  beforeAll(async () => {
    // The proposal from the exploration folder that holds both passes.
    const propose = await cli(["tracking", "propose", second.folder, "--out", proposalFile()]);
    expect(propose.code, propose.err).toBe(0);

    // The same journeys in send mode on pre_launch (the demo profile's stage): the tags' requests
    // go out, so the sink log and the run's own recording show what the store sent. The send
    // config sits in a project folder of its own, with the demo project's tracking endpoints in
    // meyar-rules/, as a project of the demo store has them.
    store = await startDemoStore();
    const sendDir = path.join(ws.dir, "send-project");
    fs.mkdirSync(path.join(sendDir, "meyar-rules"), { recursive: true });
    fs.copyFileSync(
      path.join(DEMO_PROJECT_DIR, "meyar-rules", "tracking.yaml"),
      path.join(sendDir, "meyar-rules", "tracking.yaml"),
    );
    const base = fs.readFileSync(DEMO_CONFIG_FILE, "utf8");
    const sendConfig = path.join(sendDir, "meyar.config.yaml");
    fs.writeFileSync(
      sendConfig,
      `${base.endsWith("\n") ? base : `${base}\n`}tracking:\n  send: true\n`,
    );
    sendFolder = path.join(ws.dir, "send-run");
    const run = await cli([
      "run",
      store.address,
      "--pack",
      PACK_DIR,
      "--config",
      sendConfig,
      "--map",
      DEMO_MAP_FILE,
      "--scenarios",
      ws.scenarios,
      "--report-dir",
      sendFolder,
      "--no-sandbox",
    ]);
    expect(run.code, run.err).toBe(0);
    sinkHits = store.trackingSink.requests().length;
  }, SEND_TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("delivered the tags' requests to the sink, and the sink log holds only tag requests", () => {
    const requests = store.trackingSink.requests();
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      const url = new URL(request.url, "http://127.0.0.1");
      expect(["/g/collect", "/tr"], request.url).toContain(url.pathname);
    }
  });

  it("meyar run wrote tracking-seen.json beside its signals.json, the same shape", () => {
    const seen = TrackingSeenFileSchema.parse(readJson(path.join(sendFolder, TRACKING_SEEN_FILE)));
    expect(seen.steps.some((step) => step.events.length > 0)).toBe(true);
    for (const value of PLANTED) {
      expect(
        fs.readFileSync(path.join(sendFolder, TRACKING_SEEN_FILE), "utf8"),
        value,
      ).not.toContain(value);
    }
  });

  it("the sink log's names are the delivered GA4 and Meta events the run recorded", () => {
    const signals = readJson(path.join(sendFolder, "signals.json")) as {
      steps: { tracking: { platform: string; name: string; delivered: boolean }[] }[];
    };
    const events = signals.steps.flatMap((step) => step.tracking);
    expect(events.length).toBeGreaterThan(0);
    const decoded = sinkNames(store.trackingSink.requests());
    for (const platform of ["ga4", "meta"]) {
      expect(decoded.filter((name) => name.startsWith(`${platform} `)).length).toBe(
        events.filter((event) => event.platform === platform && event.delivered).length,
      );
    }
  });

  it("the proposal's event names equal the names the store sent on the same journeys (SC-008)", () => {
    const proposal = parse(fs.readFileSync(proposalFile(), "utf8")) as {
      events: { platform: string; name: string }[];
    };
    expect(proposal.events.length).toBeGreaterThan(0);
    const signals = readJson(path.join(sendFolder, "signals.json")) as {
      steps: { tracking: { platform: string; name: string }[] }[];
    };
    // What the store sent during the same journeys: the sink log shows the GA4 and Meta requests
    // that were delivered; the first-party tag posts to the store's own /api/track, and the events
    // Meyar refused after the payment latch (FR-014) never reach the sink, so the run's own
    // recording of the same requests names all of them. The sink's names are checked against it in
    // the test above.
    const sent = [
      ...new Set(
        signals.steps
          .flatMap((step) => step.tracking)
          .map((event) => `${event.platform} ${event.name}`),
      ),
    ].sort();
    const proposed = [
      ...new Set(proposal.events.map((event) => `${event.platform} ${event.name}`)),
    ].sort();
    expect(
      proposed,
      `proposal vs sent:\nproposed: ${proposed.join(", ")}\nsent: ${sent.join(", ")}`,
    ).toEqual(sent);
  });

  it("marks every parameter as present and names no identifying parameter", () => {
    const proposal = parse(fs.readFileSync(proposalFile(), "utf8")) as {
      events: { params?: Record<string, unknown> }[];
    };
    for (const event of proposal.events) {
      for (const [name, expectation] of Object.entries(event.params ?? {})) {
        expect(expectation, name).toBe("present");
        expect(isIdentifying(name, BUILT_IN_IDENTIFYING), name).toBe(false);
      }
    }
  });

  it("T-S3: the proposal file holds none of the planted values", () => {
    const raw = fs.readFileSync(proposalFile(), "utf8");
    for (const value of PLANTED) expect(raw, value).not.toContain(value);
  });

  it("T-S2: the send-mode run made no request of its own, and the sink counted exactly its log", async () => {
    // The sink's hits were read after the run above and every one of its requests was shown to be
    // a demo tag request (the tests above); the foreign-request list must still be page reads only.
    await expectNoTrackingTraffic(store.address, { sinkHits });
  });
});
