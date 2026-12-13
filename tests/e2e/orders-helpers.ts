import fs from "node:fs";
import path from "node:path";
import {
  DECLINED_CARD,
  GATEWAY_CODE,
  SAVED_ADDRESS,
  TEST_CARDS,
} from "../../fixtures/demo-store/src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { type Io, type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import { parseScenarios, scenarioHash } from "../../packages/checks/src/run/scenario.js";
import { type Captured, capture, watchProject } from "./watch-helpers.js";

// Spec 010 (T118, contracts/orders.md, SC-017, SC-018, O-S1 to O-S12): the helpers of the order tests on the demo store's
// sandbox. Every order goes through `main(["orders", "run", ...])`, as CI would run it. Each project is a folder of its own
// with a copy of the bundled sa-commerce pack, so nothing touches the real settings folder.

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const DEMO = path.join(ROOT, "fixtures", "demo-store");
export const PACK = path.join(ROOT, "packs", "sa-commerce");

/** The names of the environment variables the sandbox's account is read from (values are set per test). */
export const USER_NAME = "MEYAR_TEST_USER";
export const PASSWORD_NAME = "MEYAR_TEST_PASSWORD";
/** The test account's values: invented for the demo store, planted so that O-S10 can search for them. */
export const ACCOUNT = { email: "tester@example.test", password: "invented-for-this-store" };
/** The page where the gateway publishes its test cards: a reserved example name. */
const DOCS = "https://docs.example.com/test-cards";
const READ = "2026-12-13";

const SUCCEEDING_CARD = {
  number: TEST_CARDS.succeeds,
  result: "succeeds",
  three_d_secure: "no",
  brand: "visa",
  published: true,
  source: DOCS,
  read: READ,
};
const DECLINING_CARD = { ...SUCCEEDING_CARD, number: DECLINED_CARD, result: "declined" };
// Mada takes only a card of its own brand (pack card.ts), so the gateway publishes the invented succeeding card as mada too.
// A pack refuses the same number, expiry and code listed twice, so the mada row names its own expiry (invented).
const MADA_EXPIRY = "12/39";
const MADA_CODE = "7319";
const MADA_CARD = { ...SUCCEEDING_CARD, brand: "mada", expiry: MADA_EXPIRY, cvc: MADA_CODE };

/** The demo gateway, with the published test cards and a test key's evidence (as orders-run.test.ts gives it). */
export const DEMO_GATEWAY = {
  version: 1,
  gateways: [
    {
      id: "demo",
      name: "demo",
      handover_only: false,
      evidence: {
        hosts: ["127.0.0.1"],
        test_key: { prefix: "pk_test_", length: 31 },
        live_key: { prefix: "pk_live_", least_length: 9 },
        frame: null,
        source: DOCS,
        read: READ,
      },
      sources: [{ url: DOCS, read: READ }],
      cards: [SUCCEEDING_CARD, DECLINING_CARD, MADA_CARD],
      codes: [],
    },
  ],
};

/** Every value that must be in no file, log, picture or printed line (O-S10). */
export const PLANTED_VALUES: readonly string[] = [
  ACCOUNT.email,
  ACCOUNT.password,
  TEST_CARDS.succeeds,
  TEST_CARDS.needsCode,
  DECLINED_CARD,
  SAVED_ADDRESS.buildingNumber,
  SAVED_ADDRESS.street,
  SAVED_ADDRESS.district,
  SAVED_ADDRESS.city,
  SAVED_ADDRESS.postalCode,
  SAVED_ADDRESS.additionalNumber,
  SAVED_ADDRESS.mobile,
  GATEWAY_CODE,
  MADA_EXPIRY,
  MADA_CODE,
];

/** A card number as a person writes it: in groups of four, with a space between. */
export function groupedOf(number: string): string {
  return number.replace(/(.{4})(?=.)/gu, "$1 ");
}

/** The sandbox's own switches, as a test sets them: variants and order traps are both `startDemoStore` switches. */
export interface StoreOptions {
  readonly mark?: "own" | "none" | "other";
  readonly variants?: readonly string[];
  readonly traps?: readonly string[];
}

/** A demo store with its sandbox switched on: the mark (own by default), the test account, and any switches given. */
export async function sandboxStore(
  closers: (() => Promise<void>)[],
  options: StoreOptions = {},
): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["lists", "sandbox", ...(options.variants ?? [])],
    traps: [...(options.traps ?? [])],
    sandbox: { mark: options.mark ?? "own", account: { ...ACCOUNT } },
  });
  closers.push(() => store.close());
  return store;
}

/** The requests the store has received, in all: a refusal must leave this at zero. */
export function requestsAt(store: RunningDemoStore): number {
  return Object.values(store.state.requestCounts).reduce((sum, count) => sum + count, 0);
}

/** One step of a journey: the inline YAML of its verb, and the page it is on (or null). */
export interface JourneyStep {
  readonly inline: string;
  readonly page: string | null;
}

/** A journey as the scenario file gives it. */
export interface Journey {
  readonly id: string;
  readonly title: string;
  readonly steps: readonly JourneyStep[];
}

export function step(inline: string, page: string | null = null): JourneyStep {
  return { inline, page };
}

/** A journey's YAML lines, with its approval written in when a hash is given (before its steps). */
function journeyLines(journey: Journey, hash: string | null): string[] {
  const lines = [`  - id: ${journey.id}`, `    title: ${JSON.stringify(journey.title)}`];
  if (hash !== null) lines.push("    approved:", '      on: "2026-12-01"', `      hash: ${hash}`);
  lines.push("    steps:");
  for (const item of journey.steps) {
    lines.push(`      - ${item.inline}`);
    if (item.page !== null) lines.push(`        page: ${item.page}`);
  }
  return lines;
}

/**
 * The scenario file of the journeys, approved as `meyar scenarios approve` writes it: each journey's hash is the one the
 * product computes from its steps, so a change to a step after approval would stop the run.
 */
export function approvedJourneysText(journeys: readonly Journey[]): string {
  const plain = ["version: 1", "scenarios:", ...journeys.flatMap((j) => journeyLines(j, null))];
  const parsed = parseScenarios("meyar.scenarios.yaml", `${plain.join("\n")}\n`, "web", true);
  const hashes = new Map(
    parsed.map((scenario) => [scenario.id, scenarioHash(scenario.id, scenario.steps, "web")]),
  );
  const lines = ["version: 1", "scenarios:"];
  for (const journey of journeys) {
    lines.push(...journeyLines(journey, hashes.get(journey.id) ?? null));
  }
  return `${lines.join("\n")}\n`;
}

export interface Project {
  readonly dir: string;
  readonly config: string;
  readonly map: string;
  readonly scenarios: string;
  readonly pack: string;
  readonly report: string;
}

/** The orders block of the profile: the sandbox's address, its methods and the names of the account's variables. */
export function ordersBlock(storeAddress: string, methods: readonly string[]): string {
  return [
    "orders:",
    "  sandbox:",
    `    address: ${storeAddress}/`,
    `    methods: [${methods.join(", ")}]`,
    `    account: { user: ${USER_NAME}, password: ${PASSWORD_NAME} }`,
  ].join("\n");
}

/**
 * A project folder for the journeys: the watch helper's folder (the profile pointed at the store, the map with the examples'
 * elements, the tracking plan with a purchase event), the orders block, the pack with the demo gateway, and the journeys,
 * approved unless `approve` is false. Nothing outside the folder is written.
 */
export async function projectFor(
  storeAddress: string,
  scratch: string[],
  journeys: readonly Journey[],
  options: {
    readonly methods: readonly string[];
    readonly tracking?: string;
    readonly approve?: boolean;
  } = {
    methods: ["cash_on_delivery"],
  },
): Promise<Project> {
  const watched = await watchProject(storeAddress, scratch);
  const dir = path.dirname(watched.config);
  // The demo profile's contact block holds the address the checkout types for a form with no saved address. An order
  // test takes its address from the store's account, so the block is left out: O-S10 holds the project to that.
  const profile = fs.readFileSync(watched.config, "utf8").replace(/^contact:[\s\S]*?(?=^\S)/mu, "");
  fs.writeFileSync(
    watched.config,
    [profile, ordersBlock(storeAddress, options.methods), options.tracking ?? ""].join("\n"),
  );
  // The tracking plan names the pages of the ten examples, and the CLI refuses a plan that names a page no approved journey
  // has: so the examples stay in the file, approved as the watch helper approved them, and the order journeys follow.
  const scenarios = path.join(dir, "orders.scenarios.yaml");
  const orderLines =
    options.approve === false
      ? journeys.flatMap((j) => journeyLines(j, null))
      : approvedJourneysText(journeys).split("\n").slice(2);
  fs.writeFileSync(
    scenarios,
    `${fs.readFileSync(watched.scenarios, "utf8")}${orderLines.join("\n")}\n`,
  );
  const pack = path.join(dir, "pack");
  fs.cpSync(PACK, pack, { recursive: true });
  // JSON is YAML: the same shape the pack's gateways file reads.
  fs.writeFileSync(path.join(pack, "gateways.yaml"), JSON.stringify(DEMO_GATEWAY, null, 2));
  return {
    dir,
    config: watched.config,
    map: watched.map,
    scenarios,
    pack,
    report: path.join(dir, "report"),
  };
}

export interface OrdersRun {
  readonly code: number;
  readonly io: Captured;
}

/** Runs `meyar orders run` with the project's files; `argv` are the options given (scenario ids, --on, --json and so on). */
export async function ordersRun(
  project: Project,
  argv: readonly string[],
  ordersDir: string,
  deps: Partial<MainDeps> = {},
): Promise<OrdersRun> {
  const io = capture();
  const full: MainDeps & { readonly ordersDir: string } = {
    interactive: false,
    ordersDir,
    ...deps,
  };
  const code = await main(
    [
      "orders",
      "run",
      "--config",
      project.config,
      "--map",
      project.map,
      "--scenarios",
      project.scenarios,
      "--pack",
      project.pack,
      "--report-dir",
      project.report,
      // The browser of the test runs without its own sandbox, as the other CLI tests do.
      "--no-sandbox",
      ...argv,
    ],
    io as Io,
    full,
  );
  return { code, io };
}

/** Every file under a folder, at any depth (the report, the settings folder and the project alike). */
export function filesIn(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(full) : [full];
  });
}

/** The planted values that a text holds, by value: the search O-S10 runs over every file and every printed line. */
export function plantedIn(text: string, values: readonly string[] = PLANTED_VALUES): string[] {
  const hits: string[] = [];
  for (const value of values) {
    if (text.includes(value)) hits.push(value);
    const grouped = groupedOf(value);
    if (grouped !== value && text.includes(grouped)) hits.push(grouped);
  }
  return hits;
}

// ---- the live store (T126): the same demo store, with no mark, read through `orders run --on live` --------------------

/** The live profile's address: a reserved example name, which the run replaces with the demo store's address (liveOrdersAddress). */
export const LIVE_PROFILE_ADDRESS = "https://live.example.test/";
/** The names of the environment variables the live account is read from, and the account's values (invented). */
export const LIVE_USER_NAME = "MEYAR_LIVE_USER";
export const LIVE_PASSWORD_NAME = "MEYAR_LIVE_PASSWORD";
export const LIVE_ACCOUNT = {
  email: "live-tester@example.test",
  password: "invented-for-this-store",
};

/** The live store's switches: a demo store with no mark by default, the live test account, and the switches given. */
export async function liveStore(
  closers: (() => Promise<void>)[],
  options: StoreOptions = {},
): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["lists", "sandbox", ...(options.variants ?? [])],
    traps: [...(options.traps ?? [])],
    sandbox: {
      mark: options.mark ?? "none",
      account: { email: LIVE_ACCOUNT.email, password: LIVE_ACCOUNT.password },
    },
  });
  closers.push(() => store.close());
  return store;
}

/** The live block as the profile writes it; the limits are riyals. `automatic` and `handover` are method ids. */
export interface LiveProfile {
  readonly automatic: readonly string[];
  readonly handover: readonly string[];
  readonly products: readonly string[];
  readonly limits: {
    readonly per_order: number;
    readonly per_day: number;
    readonly orders_per_day: number;
  };
  /** Lines appended after the live block, such as a tracking block. */
  readonly tail?: string;
}

/**
 * A project for the live store: the watch helper's folder, the live block in place of the sandbox block, the pack, and the
 * journeys approved. The contact block is left out for the same reason as projectFor: the account's saved address is used.
 */
export async function liveProjectFor(
  storeAddress: string,
  scratch: string[],
  journeys: readonly Journey[],
  profile: LiveProfile,
): Promise<Project> {
  const watched = await watchProject(storeAddress, scratch);
  const dir = path.dirname(watched.config);
  const base = fs.readFileSync(watched.config, "utf8").replace(/^contact:[\s\S]*?(?=^\S)/mu, "");
  const block = [
    "orders:",
    "  live:",
    `    address: ${LIVE_PROFILE_ADDRESS}`,
    `    handover: [${profile.handover.join(", ")}]`,
    `    automatic: [${profile.automatic.join(", ")}]`,
    `    account: { user: ${LIVE_USER_NAME}, password: ${LIVE_PASSWORD_NAME} }`,
    `    products: [${profile.products.join(", ")}]`,
    `    limits: { per_order: ${profile.limits.per_order}, per_day: ${profile.limits.per_day}, orders_per_day: ${profile.limits.orders_per_day} }`,
    "",
  ].join("\n");
  fs.writeFileSync(watched.config, [base, block, profile.tail ?? ""].join("\n"));
  const scenarios = path.join(dir, "orders.scenarios.yaml");
  const orderLines = approvedJourneysText(journeys).split("\n").slice(2);
  fs.writeFileSync(
    scenarios,
    `${fs.readFileSync(watched.scenarios, "utf8")}${orderLines.join("\n")}\n`,
  );
  const pack = path.join(dir, "pack");
  fs.cpSync(PACK, pack, { recursive: true });
  fs.writeFileSync(path.join(pack, "gateways.yaml"), JSON.stringify(DEMO_GATEWAY, null, 2));
  return {
    dir,
    config: watched.config,
    map: watched.map,
    scenarios,
    pack,
    report: path.join(dir, "report"),
  };
}
