import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import type { ElementCheck } from "../../packages/checks/src/map/check.js";
import { MapFileSchema, type MeyarMap } from "../../packages/checks/src/map/schema.js";
import {
  type Exploration,
  parseExplorationFile,
} from "../../packages/checks/src/report/explore-file.js";
import { DEMO_CONFIG_FILE, PACK_DIR } from "./helpers.js";

/** The pause between page loads, set to zero so a test does not wait a second per page (FR-004). */
export const NO_PAUSE = { explorePauseMs: 0 } as MainDeps;

/** The date a test confirms an element absent on; the same date the demo map helper uses. */
export const CONFIRMED = "2026-12-06";

/** The six slots story 1 proposes on the demo store. */
export const STORY_SLOTS = [
  "arabic_home",
  "category",
  "product",
  "second_product",
  "search_page",
  "search_term",
] as const;

/** The elements story 1 proposes on the clean demo store, each with a find that resolves. */
export const STORY_ELEMENTS = [
  "layout.page",
  "search.input",
  "catalogue.sort_price_asc",
  "catalogue.sort_price_desc",
  "product.add_to_cart",
] as const;

/** A journey file with no approved journey: the first pass of a new user walks nothing. */
const NO_JOURNEYS = "version: 1\nscenarios: []\n";

/** Keys whose values are times or durations: they differ between two explorations of one store. */
const TIME_KEY = /_at$|duration|seconds/u;

/** The exploration's own start and end times, named as the data model names them. */
const TIME_NAMES: ReadonlySet<string> = new Set(["started", "finished"]);

const folders: string[] = [];

/** The files of one scratch project: the profile, the journeys and the map, with their proposals. */
export interface Workspace {
  /** The scratch folder; deleted by removeWorkspaces. */
  readonly dir: string;
  readonly config: string;
  /** The accepted map: absent until `map accept` writes it. */
  readonly map: string;
  readonly mapProposed: string;
  readonly scenarios: string;
  readonly proposal: string;
}

/** What a command line printed and the code it exited with. */
export interface CliRun {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** An explore run, with the folder its report went to. */
export interface ExploreRun extends CliRun {
  readonly folder: string;
}

/** A new scratch project: the demo store's profile and no approved journey, as a new user starts. */
export function newWorkspace(): Workspace {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-explore-"));
  folders.push(dir);
  const config = path.join(dir, "meyar.config.yaml");
  const scenarios = path.join(dir, "meyar.scenarios.yaml");
  fs.copyFileSync(DEMO_CONFIG_FILE, config);
  fs.writeFileSync(scenarios, NO_JOURNEYS);
  return {
    dir,
    config,
    map: path.join(dir, "meyar.map.json"),
    mapProposed: path.join(dir, "meyar.map.proposed.json"),
    scenarios,
    proposal: path.join(dir, "meyar.scenarios.proposed.yaml"),
  };
}

/** Deletes every scratch folder made so far; each test file calls it in afterAll. */
export function removeWorkspaces(): void {
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}

/** Runs the command line with these arguments, capturing what it prints; nobody is asked anything. */
export async function cli(argv: readonly string[], deps?: MainDeps): Promise<CliRun> {
  let out = "";
  let err = "";
  const code = await main(
    [...argv],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    deps,
  );
  return { code, out, err };
}

/** Runs a command that must succeed; a failure throws with the command's error output. */
async function must(argv: readonly string[]): Promise<CliRun> {
  const run = await cli(argv);
  if (run.code !== 0) {
    throw new Error(
      `meyar ${argv.slice(0, 2).join(" ")} stopped with exit code ${run.code}: ${run.err}`,
    );
  }
  return run;
}

/** Runs `meyar explore` on the store with the workspace's files; the report goes to `outName` in the workspace. */
export async function explore(
  address: string,
  ws: Workspace,
  extra: readonly string[] = [],
  outName = "meyar-explore",
): Promise<ExploreRun> {
  const folder = path.join(ws.dir, outName);
  const run = await cli(
    [
      "explore",
      address,
      "--pack",
      PACK_DIR,
      "--config",
      ws.config,
      "--map",
      ws.map,
      "--scenarios",
      ws.scenarios,
      "--out",
      folder,
      "--proposal-out",
      ws.proposal,
      "--no-sandbox",
      ...extra,
    ],
    NO_PAUSE,
  );
  return { ...run, folder };
}

/** Reads and validates the explore.json of an exploration folder; a file the schema refuses throws. */
export function readExploration(folder: string): Exploration {
  return parseExplorationFile(fs.readFileSync(path.join(folder, "explore.json"), "utf8"));
}

/** Reads a JSON file as it is written, with no schema applied. */
export function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
}

/** Reads the proposed map and checks it against the map schema; a file the schema refuses throws. */
export function readProposedMap(ws: Workspace): MeyarMap {
  return MapFileSchema.parse(readJson(ws.mapProposed));
}

/** The SHA-256 of a file's bytes, to tell whether the file changed. */
export function hashOf(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/** Accepts every proposed element and the proposed slots, as `meyar map accept --all --slots` does. */
export async function acceptAll(ws: Workspace): Promise<void> {
  await must(["map", "accept", "--all", "--slots", "--from", ws.mapProposed, "--map", ws.map]);
}

/** Approves the named journeys of the proposal into the workspace's journey file, as a developer does. */
export async function approveJourneys(ws: Workspace, ids: readonly string[]): Promise<void> {
  await must([
    "scenarios",
    "approve",
    ...ids,
    "--from",
    ws.proposal,
    "--scenarios",
    ws.scenarios,
    "--yes",
  ]);
}

/** Runs `meyar map check --json` on the proposed map, with every proposed journey approved, and returns the checks. */
export async function checkProposedMap(address: string, ws: Workspace): Promise<ElementCheck[]> {
  const scenarios = path.join(ws.dir, "meyar.scenarios.check.yaml");
  await must(["scenarios", "approve", "--from", ws.proposal, "--scenarios", scenarios, "--yes"]);
  const run = await cli([
    "map",
    "check",
    address,
    "--pack",
    PACK_DIR,
    "--map",
    ws.mapProposed,
    "--scenarios",
    scenarios,
    "--out",
    path.join(ws.dir, "check"),
    "--json",
    "--no-sandbox",
  ]);
  if (!run.out.startsWith("[")) throw new Error(`map check did not report: ${run.err}`);
  return JSON.parse(run.out) as ElementCheck[];
}

/** A copy of the map at `from` with each id confirmed absent on its page, as a developer confirms what a page does not show. */
export function withAbsent(from: string, ids: readonly string[], to: string): string {
  const map = readJson(from) as { elements: Record<string, unknown> };
  for (const id of ids) {
    const mapped = map.elements[id] as { page?: unknown } | undefined;
    const page = typeof mapped?.page === "string" ? mapped.page : "home";
    map.elements[id] = { page, state: "absent", confirmed: CONFIRMED };
  }
  fs.writeFileSync(to, JSON.stringify(map));
  return to;
}

/** The JSON value with every time and duration removed, at any depth, so two explorations can be compared. */
export function withoutTimes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => withoutTimes(item));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !TIME_KEY.test(key) && !TIME_NAMES.has(key))
        .map(([key, item]) => [key, withoutTimes(item)]),
    );
  }
  return value;
}

/** How many requests the demo store received for a route, with the given method or with any method. */
export function loadsOf(
  counts: Readonly<Record<string, number>>,
  route: string,
  method?: string,
): number {
  let total = 0;
  for (const [key, count] of Object.entries(counts)) {
    const [keyMethod, keyRoute] = key.split(" ");
    if (keyRoute === route && (method === undefined || keyMethod === method)) total += count;
  }
  return total;
}
