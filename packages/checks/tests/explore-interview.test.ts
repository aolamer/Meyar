import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExploreArgs } from "../src/cli/args.js";
import { exploreCommand } from "../src/cli/explore.js";
import { exploreInterview, writeExploreBlock } from "../src/config/explore-interview.js";
import type { Ask } from "../src/config/init.js";
import { loadConfig } from "../src/config/load.js";
import type { ExploreOptions, ExploreOutcome } from "../src/explore/explore.js";
import { FileError } from "../src/files.js";
import { UNTRUSTED_NOTICE } from "../src/map/inspect.js";
import type { Exploration, ExplorePreferences } from "../src/report/explore-file.js";
import { RunError } from "../src/scan/errors.js";

const GROUPS = ["arabic", "catalogue", "checkout", "payments", "search", "trust"] as const;

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-explore-interview-"));
  created.push(dir);
  return dir;
}

function makeDefaults(
  overrides: Partial<{
    interests: string[];
    languages: string[];
    cart: "yes" | "no";
    pages: number;
    max_minutes: number;
    first: string[];
    never: string[];
  }> = {},
): ExplorePreferences {
  return {
    interests: { value: overrides.interests ?? [...GROUPS], source: "default" },
    languages: { value: overrides.languages ?? ["ar", "en"], source: "default" },
    cart: { value: overrides.cart ?? "yes", source: "default" },
    pages: { value: overrides.pages ?? 30, source: "default" },
    per_kind: { value: 3, source: "default" },
    max_minutes: { value: overrides.max_minutes ?? 10, source: "default" },
    first: { value: overrides.first ?? [], source: "default" },
    never: { value: overrides.never ?? [], source: "default" },
  };
}

function scripted(replies: readonly string[]): { ask: Ask; prompts: string[] } {
  const prompts: string[] = [];
  let index = 0;
  const ask: Ask = async (prompt) => {
    prompts.push(prompt);
    const reply = replies[index];
    index += 1;
    if (reply === undefined) throw new Error(`Unexpected extra question: ${prompt}`);
    return reply;
  };
  return { ask, prompts };
}

describe("exploreInterview", () => {
  it("takes every default on empty answers, shows each default in brackets, and omits per_kind", async () => {
    const { ask, prompts } = scripted(["", "", "", "", "", ""]);
    const answers = await exploreInterview(makeDefaults(), GROUPS, ask);

    expect(prompts).toHaveLength(6);
    expect(prompts[0]).toContain("[all]");
    expect(prompts[1]).toContain("[ar en]");
    expect(prompts[2]).toContain("[yes]");
    expect(prompts[3]).toContain("[30 10]");
    expect(prompts[4]).toContain("[none]");
    expect(prompts[5]).toContain("[none]");
    expect(answers).toEqual({
      interests: [...GROUPS],
      languages: ["ar", "en"],
      cart: "yes",
      pages: 30,
      max_minutes: 10,
      first: [],
      never: [],
    });
    expect("per_kind" in answers).toBe(false);
  });

  it("shows narrowed default interests when not every group is selected, and accepts 'all'", async () => {
    const narrowed = makeDefaults({ interests: ["arabic", "search"], cart: "no", languages: [] });
    const { ask, prompts } = scripted(["all", "", "", "50 15", "/offers", "/account /admin"]);
    const answers = await exploreInterview(narrowed, GROUPS, ask);

    expect(prompts[0]).toContain("[arabic search]");
    expect(prompts[1]).toContain("[ar en]");
    expect(prompts[2]).toContain("[no]");
    expect(answers).toEqual({
      interests: [...GROUPS],
      languages: ["ar", "en"],
      cart: "no",
      pages: 50,
      max_minutes: 15,
      first: ["/offers"],
      never: ["/account", "/admin"],
    });
  });

  it("accepts chosen groups, links in first, and explicit none", async () => {
    const { ask } = scripted([
      "arabic checkout",
      "ar",
      "no",
      "12 5",
      "/category/coffee https://shop.example/sale meyardemo://product/1",
      "none",
    ]);
    const answers = await exploreInterview(makeDefaults(), GROUPS, ask);

    expect(answers).toEqual({
      interests: ["arabic", "checkout"],
      languages: ["ar"],
      cart: "no",
      pages: 12,
      max_minutes: 5,
      first: ["/category/coffee", "https://shop.example/sale", "meyardemo://product/1"],
      never: [],
    });
  });

  it("retries after a bad answer and takes the next good answer", async () => {
    const { ask, prompts } = scripted([
      "unknown-group",
      "arabic search",
      "arabic",
      "ar",
      "maybe",
      "no",
      "300 10",
      "30 99",
      "40 20",
      "not-a-path",
      "/featured",
      "account",
      "/account",
    ]);
    const answers = await exploreInterview(makeDefaults(), GROUPS, ask);

    expect(prompts).toHaveLength(13);
    expect(answers).toEqual({
      interests: ["arabic", "search"],
      languages: ["ar"],
      cart: "no",
      pages: 40,
      max_minutes: 20,
      first: ["/featured"],
      never: ["/account"],
    });
  });

  it("throws a RunError after three bad answers on a question", async () => {
    const { ask } = scripted(["nope", "still-nope", "third-nope"]);
    await expect(exploreInterview(makeDefaults(), GROUPS, ask)).rejects.toMatchObject({
      name: "RunError",
      code: "invalid_options",
    });

    const badBudget = scripted(["", "", "", "0 10", "30 0", "only-one"]);
    await expect(exploreInterview(makeDefaults(), GROUPS, badBudget.ask)).rejects.toBeInstanceOf(
      RunError,
    );

    const tooManyNever = scripted([
      "",
      "",
      "",
      "",
      "",
      Array.from({ length: 51 }, (_, i) => `/p${i}`).join(" "),
      "no-slash",
      "still-no-slash",
    ]);
    await expect(exploreInterview(makeDefaults(), GROUPS, tooManyNever.ask)).rejects.toBeInstanceOf(
      RunError,
    );
  });
});

describe("writeExploreBlock", () => {
  const COMMENTED_CONFIG = `# Meyar project profile.
# Keep every comment and key order.
version: 1
mode: builder # local project
# Countries we sell to
countries: [SA]
languages: [ar, en]
stage: pre_launch
scope: all
`;

  it("writes the explore block while keeping comments and key order, and reloads with loadConfig", () => {
    const file = path.join(scratch(), "meyar.config.yaml");
    fs.writeFileSync(file, COMMENTED_CONFIG);
    const block = {
      interests: ["arabic", "search"],
      languages: ["ar"],
      cart: "no" as const,
      pages: 25,
      max_minutes: 8,
      first: ["/offers"],
      never: ["/account"],
    };

    writeExploreBlock(file, block);

    const written = fs.readFileSync(file, "utf8");
    expect(written).toContain("# Meyar project profile.");
    expect(written).toContain("# Keep every comment and key order.");
    expect(written).toContain("# local project");
    expect(written).toContain("# Countries we sell to");
    expect(written.indexOf("version: 1")).toBeLessThan(written.indexOf("mode: builder"));
    expect(written.indexOf("mode: builder")).toBeLessThan(written.indexOf("countries:"));
    expect(written.indexOf("scope: all")).toBeLessThan(written.indexOf("explore:"));

    const loaded = loadConfig(file);
    expect(loaded.mode).toBe("builder");
    expect(loaded.countries).toEqual(["SA"]);
    expect(loaded.languages).toEqual(["ar", "en"]);
    expect(loaded.stage).toBe("pre_launch");
    expect(loaded.explore).toEqual(block);
  });

  it("replaces an existing explore block without duplicating the key", () => {
    const file = path.join(scratch(), "meyar.config.yaml");
    fs.writeFileSync(
      file,
      `${COMMENTED_CONFIG}# Previous exploration preferences
explore:
  pages: 10
  cart: yes
flags: [vat_registered]
`,
    );

    const updated = {
      interests: ["arabic"],
      languages: ["ar", "en"],
      cart: "no" as const,
      pages: 45,
      max_minutes: 12,
      first: [],
      never: ["/private"],
    };
    writeExploreBlock(file, updated);

    const written = fs.readFileSync(file, "utf8");
    expect(written).toContain("# Previous exploration preferences");
    expect(written.indexOf("explore:")).toBeLessThan(written.indexOf("flags:"));
    expect(written.match(/^explore:/gmu)).toHaveLength(1);
    const loaded = loadConfig(file);
    expect(loaded.flags).toEqual(["vat_registered"]);
    expect(loaded.explore).toEqual(updated);
  });

  it("refuses a missing or invalid config file with FileError", () => {
    const missing = path.join(scratch(), "missing.yaml");
    expect(() => writeExploreBlock(missing, { pages: 10 })).toThrow(FileError);
  });
});

describe("exploreCommand interview path", () => {
  const BASE_CONFIG = `# Keep this header comment
version: 1
mode: builder
target:
  url: http://127.0.0.1:4100
  environment: local
countries: [SA]
languages: [ar, en]
stage: pre_launch
scope: all
`;

  function argsFor(dir: string, overrides: Partial<ExploreArgs> = {}): ExploreArgs {
    return {
      url: null,
      pack: null,
      config: path.join(dir, "meyar.config.yaml"),
      map: path.join(dir, "meyar.map.json"),
      scenarios: path.join(dir, "meyar.scenarios.yaml"),
      out: path.join(dir, "meyar-explore"),
      proposalOut: path.join(dir, "meyar.scenarios.proposed.yaml"),
      interests: [],
      languages: [],
      cart: null,
      pages: null,
      maxMinutes: null,
      first: [],
      never: [],
      defaults: false,
      json: false,
      sandbox: true,
      ...overrides,
    };
  }

  function stubRun(): {
    calls: ExploreOptions[];
    run: (options: ExploreOptions) => Promise<ExploreOutcome>;
  } {
    const calls: ExploreOptions[] = [];
    const run = async (options: ExploreOptions): Promise<ExploreOutcome> => {
      calls.push(options);
      const exploration: Exploration = {
        version: 1,
        notice: UNTRUSTED_NOTICE,
        meyar: { version: options.version },
        started: "2026-12-10T09:00:00.000Z",
        finished: "2026-12-10T09:00:01.000Z",
        store: options.url,
        platform: "web",
        mode: options.profile.mode,
        stage: options.profile.stage,
        pack: { id: options.pack.id, version: options.pack.version },
        preferences: options.preferences,
        pages: [],
        skipped: { counts: {}, first: [] },
        walks: [],
        presses: { open: 0, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
        elements: [],
        slots: {},
        journeys: { proposed: [], not_proposed: [] },
        findings: [],
        stopped_by: "done",
      };
      return {
        code: 0,
        exploration,
        seconds: 1,
        files: {
          map: path.join(path.dirname(options.mapFile), "meyar.map.proposed.json"),
          journeys: options.proposalFile,
          report: path.join(options.outDir, "explore.html"),
        },
      };
    };
    return { calls, run };
  }

  it("interviews on the first interactive run, saves the block, and reuses it without asking again", async () => {
    const dir = scratch();
    const configFile = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(configFile, BASE_CONFIG);

    const first = stubRun();
    let out = "";
    let err = "";
    const { ask } = scripted(["arabic search", "ar", "no", "20 6", "/offers", "/account"]);
    const code = await exploreCommand(
      argsFor(dir),
      {
        out: (text) => {
          out += text;
        },
        err: (text) => {
          err += text;
        },
        ask,
      },
      { version: "0.2.0", interactive: true, run: first.run },
    );

    expect(code).toBe(0);
    expect(err).toBe("");
    expect(out).toContain("Saved your answers in meyar.config.yaml (explore).\n");
    expect(fs.readFileSync(configFile, "utf8")).toContain("# Keep this header comment");
    expect(loadConfig(configFile).explore).toEqual({
      interests: ["arabic", "search"],
      languages: ["ar"],
      cart: "no",
      pages: 20,
      max_minutes: 6,
      first: ["/offers"],
      never: ["/account"],
    });
    expect(first.calls[0]?.preferences.pages).toEqual({ value: 20, source: "kept" });
    expect(first.calls[0]?.preferences.interests).toEqual({
      value: ["arabic", "search"],
      source: "kept",
    });

    // Second run: the explore block is now present, so it asks nothing and prints nothing extra.
    const second = stubRun();
    let out2 = "";
    let err2 = "";
    const code2 = await exploreCommand(
      argsFor(dir, { pages: 12 }),
      {
        out: (text) => {
          out2 += text;
        },
        err: (text) => {
          err2 += text;
        },
        ask: async () => {
          throw new Error("must not ask again");
        },
      },
      { version: "0.2.0", interactive: true, run: second.run },
    );

    expect(code2).toBe(0);
    expect(err2).toBe("");
    expect(out2).not.toContain("Saved your answers");
    expect(out2).not.toContain("No questions asked");
    expect(second.calls[0]?.preferences.interests).toEqual({
      value: ["arabic", "search"],
      source: "kept",
    });
    expect(second.calls[0]?.preferences.pages).toEqual({ value: 12, source: "option" });
  });

  it("asks nothing without a terminal and prints the no-questions line", async () => {
    const dir = scratch();
    const configFile = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(configFile, BASE_CONFIG);

    const stub = stubRun();
    let out = "";
    let err = "";
    const code = await exploreCommand(
      argsFor(dir),
      {
        out: (text) => {
          out += text;
        },
        err: (text) => {
          err += text;
        },
        ask: async () => {
          throw new Error("must not ask without a terminal");
        },
      },
      { version: "0.2.0", interactive: false, run: stub.run },
    );

    expect(code).toBe(0);
    expect(err).toBe("");
    expect(out).toContain(
      "No questions asked: using the defaults (no explore section in meyar.config.yaml).\n",
    );
    expect(loadConfig(configFile).explore).toBeUndefined();
    expect(stub.calls[0]?.preferences.pages).toEqual({ value: 30, source: "default" });
  });

  it("asks nothing with --defaults even on a terminal", async () => {
    const dir = scratch();
    const configFile = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(configFile, BASE_CONFIG);

    const stub = stubRun();
    let out = "";
    const code = await exploreCommand(
      argsFor(dir, { defaults: true }),
      {
        out: (text) => {
          out += text;
        },
        err: () => {},
        ask: async () => {
          throw new Error("must not ask with --defaults");
        },
      },
      { version: "0.2.0", interactive: true, run: stub.run },
    );

    expect(code).toBe(0);
    expect(out).toContain(
      "No questions asked: using the defaults (no explore section in meyar.config.yaml).\n",
    );
    expect(loadConfig(configFile).explore).toBeUndefined();
  });

  it("sends the notice to stderr when --json is given so stdout stays valid JSON", async () => {
    const dir = scratch();
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), BASE_CONFIG);

    const stub = stubRun();
    let out = "";
    let err = "";
    const code = await exploreCommand(
      argsFor(dir, { json: true }),
      {
        out: (text) => {
          out += text;
        },
        err: (text) => {
          err += text;
        },
      },
      { version: "0.2.0", interactive: false, run: stub.run },
    );

    expect(code).toBe(0);
    expect(err).toContain(
      "No questions asked: using the defaults (no explore section in meyar.config.yaml).\n",
    );
    expect(() => JSON.parse(out)).not.toThrow();
  });
});
