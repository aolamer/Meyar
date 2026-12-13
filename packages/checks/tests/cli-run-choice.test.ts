import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { parseAnswer } from "../src/cli/choice.js";
import { type Io, main } from "../src/cli/main.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { unmappedSteps } from "../src/run/choice.js";
import { type Scenario, scenarioHash } from "../src/run/scenario.js";

/**
 * Spec 010, FR-010 to FR-013 and FR-047 as the command line shows them (contracts/cli.md `meyar run`): with no choice
 * nothing is opened; `--list` needs no network; the unmapped steps are named before a page opens.
 */

const PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  for (const server of servers.splice(0)) await new Promise((done) => server.close(done));
});

/** A folder with an empty map: a run reads the map before it chooses, and a choice reads its pages. */
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-run-choice-"));
  created.push(dir);
  fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify({ version: 1, elements: {} }));
  return dir;
}

/** A local server that counts every request; a run that opens a page would show up here. */
async function countingServer(): Promise<{ url: string; requests: () => number }> {
  let count = 0;
  const server = http.createServer((_request, response) => {
    count += 1;
    response.end("<html></html>");
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests: () => count };
}

async function cli(
  args: string[],
  cwd: string,
  deps: { interactive?: boolean } = {},
  answers: string[] = [],
) {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    ask: async (prompt) => {
      err += prompt;
      return answers.shift() ?? "";
    },
  };
  const before = process.cwd();
  process.chdir(cwd);
  try {
    const code = await main(args, io, deps);
    return { code, out, err };
  } finally {
    process.chdir(before);
  }
}

describe("meyar run with no choice", () => {
  it("opens nothing, lists the choices and exits 2 when no terminal can answer", async () => {
    const dir = scratch();
    const server = await countingServer();
    const result = await cli(["run", server.url, "--pack", PACK, "--no-report"], dir);
    expect(result.code).toBe(2);
    expect(result.out).toContain("Nothing was chosen, so nothing was checked. Choose one or more:");
    expect(result.out).toContain("  --all");
    expect(server.requests()).toBe(0);
  });

  it("shows the areas before it asks, and lists them again when nobody answers", async () => {
    const dir = scratch();
    const server = await countingServer();
    const args = ["run", server.url, "--pack", PACK, "--no-report"];
    const result = await cli(args, dir, { interactive: true }, ["chekout", ""]);
    expect(result.code).toBe(2);
    const [shown = "", asked = ""] = result.err.split("Which areas?");
    expect(shown).toContain("What should this run check?");
    expect(shown).toContain("--area checkout");
    expect(asked).toContain('Unknown area "chekout". Closest: checkout.');
    expect(result.out).toContain("Nothing was chosen");
    expect(server.requests()).toBe(0);
  });

  it("gives an agent the list as JSON when nothing was chosen and --json is given", async () => {
    const dir = scratch();
    const args = ["run", "http://127.0.0.1:9", "--pack", PACK, "--no-report", "--json"];
    const result = await cli(args, dir);
    expect(result.code).toBe(2);
    const body = JSON.parse(result.out) as { areas: { id: string }[] };
    expect(body.areas.map((area) => area.id)).toContain("checkout");
  });

  it("says once, on standard error, that there is no profile, and names both ways to make one", async () => {
    const dir = scratch();
    const result = await cli(["run", "--list", "--pack", PACK], dir);
    expect(result.err).not.toContain("There is no profile");
    const run = await cli(["run", "http://127.0.0.1:9", "--pack", PACK, "--no-report"], dir);
    expect(run.err.match(/There is no profile here/gu)?.length).toBe(1);
    expect(run.err).toContain("meyar init --questions --json");
  });
});

describe("meyar run with a journey named", () => {
  it("refuses a journey that is not approved, with the message of today, before any page", async () => {
    const dir = scratch();
    const server = await countingServer();
    fs.writeFileSync(
      path.join(dir, "meyar.scenarios.yaml"),
      'version: 1\nscenarios:\n  - id: home-page\n    title: Home page\n    platform: web\n    steps:\n      - open: "/"\n        page: home\n',
    );
    const result = await cli(
      ["run", server.url, "--pack", PACK, "--scenario", "home-page", "--no-report"],
      dir,
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain("home-page (not approved)");
    expect(server.requests()).toBe(0);
  });
});

describe("the facts nobody confirmed, in a run's report (FR-005)", () => {
  async function unconfirmedOf(profile: string, args: string[]): Promise<unknown> {
    const dir = scratch();
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), profile);
    // No journey is approved, so a part opens no page and still reports.
    const url = "http://127.0.0.1:9";
    const result = await cli(["run", url, "--pack", PACK, "--no-report", "--json", ...args], dir);
    expect(result.out, result.err).not.toBe("");
    return (JSON.parse(result.out) as { unconfirmed?: unknown }).unconfirmed;
  }
  const PROFILE = "version: 1\nmode: builder\ncountries: [SA]\n";

  it("names each fact with the checks it kept out of the chosen areas", async () => {
    const text = `${PROFILE}unconfirmed: [url, vat_registered]\n`;
    const facts = (await unconfirmedOf(text, ["--area", "checkout"])) as {
      fact: string;
      rulesKeptOut: string[];
    }[];
    expect(facts.map((fact) => fact.fact)).toEqual(["vat_registered"]);
    expect(facts[0]?.rulesKeptOut.length).toBeGreaterThan(0);
    expect(facts[0]?.rulesKeptOut.every((id) => id.startsWith("checkout."))).toBe(true);
    const other = (await unconfirmedOf(text, ["--area", "arabic"])) as typeof facts;
    expect(other[0]?.rulesKeptOut).toEqual([]);
  });

  it("leaves out a fact the command line answers for this run", async () => {
    const text = `${PROFILE}unconfirmed: [countries, vat_registered]\n`;
    const args = ["--area", "checkout", "--flag", "vat_registered", "--country", "SA"];
    expect(await unconfirmedOf(text, args)).toEqual([]);
  });

  it("says null for a profile that does not record it", async () => {
    expect(await unconfirmedOf(PROFILE, ["--area", "checkout"])).toBeNull();
  });
});

describe("meyar run --list", () => {
  it("prints the choices and exits 0 without an address, a browser or a journey file", async () => {
    const dir = scratch();
    const result = await cli(["run", "--list", "--pack", PACK], dir);
    expect(result.code).toBe(0);
    expect(result.out).toContain("--area");
    expect(result.out).toContain("Save a choice: scope in meyar.config.yaml.");
  });

  it("prints one JSON object with the areas and the journeys, and nothing else on standard output", async () => {
    const dir = scratch();
    const result = await cli(["run", "--list", "--json", "--pack", PACK], dir);
    expect(result.code).toBe(0);
    const body = JSON.parse(result.out) as {
      areas: {
        id: string;
        title: { ar: string; en: string };
        journeys: string[];
        everyJourney: boolean;
        rules: number;
      }[];
      scenarios: { id: string; title: string; approved: boolean }[];
    };
    expect(body.areas.length).toBeGreaterThan(0);
    expect(Object.keys(body.areas[0] ?? {}).sort()).toEqual(
      ["everyJourney", "id", "journeys", "rules", "title"].sort(),
    );
    expect(Array.isArray(body.scenarios)).toBe(true);
  });

  it("refuses --list with a choice, by name", () => {
    expect(parseCommand(["run", "--list", "--area", "search"]).command).toBe("error");
    expect(parseCommand(["run", "--list", "--all"]).command).toBe("error");
  });
});

describe("the answer to the question", () => {
  const ids = ["search", "checkout"];

  it("is one or several area ids, or all; an empty answer is no answer", () => {
    expect(parseAnswer("search, checkout", ids)).toEqual({
      kind: "areas",
      areas: ["search", "checkout"],
    });
    expect(parseAnswer("all", ids)).toEqual({ kind: "all" });
    expect(parseAnswer("   ", ids)).toBeNull();
  });

  it("says an unknown word with the closest names", () => {
    expect(parseAnswer("serch", ids)).toEqual({
      kind: "unknown",
      word: "serch",
      closest: ["search"],
    });
  });
});

describe("unmappedSteps (FR-047)", () => {
  const pack = loadPack(PACK);
  const journey = (steps: Scenario["steps"]): Scenario => ({
    id: "j",
    title: "J",
    from: null,
    steps,
    approval: { on: "2026-12-01", hash: scenarioHash("j", steps, "web") },
    platform: "web",
  });
  const emptyMap: MeyarMap = { version: 1, elements: {} };

  it("names each step whose element the map lacks, and not consent", () => {
    const walk = [
      journey([
        { verb: "consent", target: null, page: null, variant: null },
        { verb: "add_to_cart", target: null, page: null, variant: null },
      ]),
    ];
    const missing = unmappedSteps(walk, emptyMap, pack);
    expect(missing).toEqual([
      { journey: "j", step: 2, verb: "add_to_cart", element: "product.add_to_cart" },
    ]);
  });

  it("does not name an element the map marks absent", () => {
    const walk = [journey([{ verb: "add_to_cart", target: null, page: null, variant: null }])];
    const map: MeyarMap = {
      version: 1,
      elements: {
        "product.add_to_cart": { page: "product", state: "absent", confirmed: "2026-12-01" },
      },
    };
    expect(unmappedSteps(walk, map, pack)).toEqual([]);
  });
});
