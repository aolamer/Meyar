import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_RESEARCH_DIR, parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { type ResearchCommandDeps, runResearchCommand } from "../src/cli/research.js";
import type { PublicAddressPolicy } from "../src/research/address-policy.js";
import { writeConfirmationForTests } from "../src/research/confirmation.js";
import type { ResearchFile } from "../src/research/schema.js";
import { RESEARCH_LABEL } from "../src/research/text.js";
import type { ResearchOptions, ResearchOutcome, runResearch } from "../src/research/visit.js";
import { recorded } from "./support/fake-model.js";

/*
 * The `meyar research` command (spec 009, T026): the args of contracts/cli.md, the exit codes, the
 * JSON summary, the first message before the visit, and the confirm form that only a person in a
 * terminal can give. No test here opens a page: the visit is a stand-in, the policy answers without
 * DNS, and the confirmations live in a temporary directory.
 */

const SITE = "shop.example.test";
const ADDRESS = `https://${SITE}`;
/** What the confirmation remembers: the site's registrable domain (siteOf of the host). */
const SITE_DOMAIN = "example.test";

const ALLOW_ALL: PublicAddressPolicy = {
  checkShape: () => ({ ok: true }),
  checkAddress: async () => ({ ok: true }),
  checkHost: async () => ({ ok: true }),
  addresses: async () => ({ ok: true, addresses: ["93.184.216.34"] }),
  checkIp: () => ({ ok: true }),
};

const REFUSE_ALL: PublicAddressPolicy = {
  ...ALLOW_ALL,
  checkAddress: async () => ({ ok: false, reason: "ip_range" }),
};

/** The day every clock in these tests stands still on, so a fresh confirmation is valid. */
const TODAY = "2026-12-12";
const now = () => new Date(`${TODAY}T09:00:00.000Z`);

/** A visited record, exactly as the schema shapes it, for the stand-in visit to return. */
function recordOf(endedBecause: ResearchFile["ended_because"]): ResearchFile {
  const zero = { not_get: 0, not_public: 0, off_scope: 0 };
  const linksOut = {
    off_site: 0,
    robots: 0,
    variant: 0,
    action: 0,
    file: 0,
    never: 0,
    budget: 0,
  };
  return {
    schema: 1,
    tool_version: "0.0.0-test",
    label: RESEARCH_LABEL,
    profile: null,
    own_site_hint: false,
    user_agent: "Mozilla/5.0 X; Meyar/0.0.0-test",
    address: ADDRESS,
    host: SITE,
    scope: { domain: SITE, shared_platform: false },
    confirmation: { date: TODAY, valid_until: "2027-01-11" },
    started: `${TODAY}T09:00:00.000Z`,
    ended: `${TODAY}T09:00:03.000Z`,
    ended_because: endedBecause,
    budgets: {
      pages: 25,
      minutes: 6,
      pause_ms: 0,
      page_timeout_ms: 20000,
      ceilings: { pages: 60, minutes: 15 },
    },
    pictures: "deleted",
    hosts: [{ host: SITE, robots: "missing", pages: 1 }],
    subresource_hosts: [],
    pages: [
      {
        id: "p1",
        address: ADDRESS,
        host: SITE,
        kind: "home",
        kind_basis: "",
        steps_from_start: 0,
        links_to: [],
        links_out: linksOut,
        wall: null,
        refused_requests: zero,
        tracking: [],
        own_calls: [],
        consent: { seen: false, buttons: [] },
        picture: null,
        title: "Home",
      },
    ],
    reach: [{ kind: "home", reached: true, first_page: "p1", steps: 0 }],
    walls: [],
    skipped: { kept: [], total: 0 },
    refused_requests: zero,
    stories: null,
  };
}

// Built with path.join, as the command builds the report path: a Windows run prints backslashes.
const VISIT_FOLDER = path.join(
  "/tmp",
  "never-written",
  "meyar-research",
  "shop.example.test-2026-12-12",
);
const VISIT_REPORT = path.join(VISIT_FOLDER, "research.html");

const visited = (endedBecause: ResearchFile["ended_because"] = "done"): ResearchOutcome => ({
  kind: "visited",
  record: recordOf(endedBecause),
  folder: VISIT_FOLDER,
});

interface Result {
  readonly out: string;
  readonly err: string;
}

function recorder(): { io: Io; result: () => Result } {
  const seen = { out: "", err: "" };
  return {
    io: {
      out: (text) => {
        seen.out += text;
      },
      err: (text) => {
        seen.err += text;
      },
    },
    result: () => ({ out: seen.out, err: seen.err }),
  };
}

interface Probe {
  calls: number;
  options: ResearchOptions[];
  /** What stdout held when the visit was entered. */
  outAtCall: string[];
}

function probeWith(
  outcome: ResearchOutcome,
  out: () => string,
): { probe: Probe; run: typeof runResearch } {
  const probe: Probe = { calls: 0, options: [], outAtCall: [] };
  const run: typeof runResearch = async (options) => {
    probe.calls += 1;
    probe.options.push(options);
    probe.outAtCall.push(out());
    return outcome;
  };
  return { probe, run };
}

let scratch: string;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-research-"));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

function stateDir(): { dir: string } {
  return { dir: path.join(scratch, "state") };
}

/** A state directory with a valid confirmation for the fixture site, as a person's terminal leaves it. */
function confirmedState(): { dir: string } {
  const state = stateDir();
  fs.mkdirSync(state.dir, { recursive: true });
  writeConfirmationForTests(SITE_DOMAIN, now(), state, "0.0.0-test");
  return state;
}

function depsWith(overrides: Partial<ResearchCommandDeps>): ResearchCommandDeps {
  return { version: "0.0.0-test", now, ...overrides };
}

const visitArgs = {
  action: "visit" as const,
  address: ADDRESS,
  maxPages: null,
  maxMinutes: null,
  readPostsPerPage: null,
  readPostsPerVisit: null,
  keepPictures: false,
  stories: false,
  reportDir: DEFAULT_RESEARCH_DIR,
  lang: null,
  json: false,
};

const confirmArgs = {
  action: "confirm" as const,
  address: SITE,
  maxPages: null,
  maxMinutes: null,
  readPostsPerPage: null,
  readPostsPerVisit: null,
  keepPictures: false,
  stories: false,
  reportDir: DEFAULT_RESEARCH_DIR,
  lang: null,
  json: false,
};

describe("meyar research: parsing", () => {
  it("takes one address, with the contract's defaults", () => {
    expect(parseCommand(["research", ADDRESS])).toEqual({
      command: "research",
      args: { ...visitArgs },
    });
    expect(parseCommand(["research", SITE])).toMatchObject({
      command: "research",
      args: { address: SITE, action: "visit" },
    });
  });

  it("reads every option of contracts/cli.md", () => {
    expect(
      parseCommand([
        "research",
        ADDRESS,
        "--max-pages",
        "30",
        "--max-minutes",
        "10",
        "--keep-pictures",
        "--stories",
        "--report-dir",
        "out",
        "--lang",
        "ar",
        "--json",
      ]),
    ).toEqual({
      command: "research",
      args: {
        ...visitArgs,
        maxPages: 30,
        maxMinutes: 10,
        keepPictures: true,
        stories: true,
        reportDir: "out",
        lang: "ar",
        json: true,
      },
    });
  });

  it("takes the ceilings themselves, and refuses a value above one instead of lowering it", () => {
    expect(
      parseCommand(["research", ADDRESS, "--max-pages", "60", "--max-minutes", "15"]),
    ).toMatchObject({
      command: "research",
      args: { maxPages: 60, maxMinutes: 15 },
    });
    for (const argv of [
      ["research", ADDRESS, "--max-pages", "61"],
      ["research", ADDRESS, "--max-minutes", "16"],
      ["research", ADDRESS, "--max-pages", "0"],
      ["research", ADDRESS, "--max-pages", "abc"],
      ["research", ADDRESS, "--max-pages", "6.5"],
      ["research", ADDRESS, "--lang", "fr"],
    ]) {
      expect(parseCommand(argv).command, argv.join(" ")).toBe("error");
    }
  });

  it("refuses an unknown option, a missing address, extra addresses, and any option on confirm", () => {
    for (const argv of [
      ["research", ADDRESS, "--robot-off"],
      ["research", ADDRESS, "--pack", "sa-commerce"],
      ["research"],
      ["research", "--json"],
      ["research", ADDRESS, "https://other.test"],
      ["research", "confirm"],
      ["research", "confirm", SITE, ADDRESS],
      ["research", "confirm", SITE, "--json"],
      ["research", "confirm", SITE, "--max-pages", "5"],
    ]) {
      expect(parseCommand(argv).command, argv.join(" ")).toBe("error");
    }
  });

  it("refuses the research options on every other command, by name", () => {
    const cases: readonly [readonly string[], string][] = [
      [["run", "http://x.test", "--keep-pictures"], "keep-pictures"],
      [["inspect", "http://x.test", "--max-pages", "5"], "max-pages"],
      [["dashboard", "report", "--lang", "ar"], "lang"],
      [["ai", "measure", "--stories"], "stories"],
    ];
    for (const [argv, option] of cases) {
      expect(parseCommand(argv), argv.join(" ")).toEqual({
        command: "error",
        message: `--${option} goes with research.`,
      });
    }
  });
});

describe("meyar research: exit codes and messages", () => {
  it("a refused address exits 2 with the visit's words and never enters a visit", async () => {
    const { io, result } = recorder();
    const { probe, run } = probeWith(visited(), () => "");
    const code = await runResearchCommand(
      visitArgs,
      io,
      depsWith({ policy: REFUSE_ALL, stateDir: confirmedState(), run }),
    );
    expect(code).toBe(2);
    expect(result().err).toContain("This address is not public");
    expect(result().err).toContain("(ip_range)");
    expect(probe.calls).toBe(0);
    expect(result().out).toBe("");
  });

  it("no confirmation exits 2, names the confirm command, and enters no visit", async () => {
    const { io, result } = recorder();
    const { probe, run } = probeWith(visited(), () => "");
    const code = await runResearchCommand(
      visitArgs,
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: stateDir(), run }),
    );
    expect(code).toBe(2);
    expect(result().err).toContain("meyar research confirm <address>");
    expect(probe.calls).toBe(0);
  });

  it("the visit's own refusal exits 2 with its words", async () => {
    const { io, result } = recorder();
    const { probe, run } = probeWith(
      { kind: "refused", code: "robots_closes_start", detail: "robots_unreadable" },
      () => "",
    );
    const code = await runResearchCommand(
      visitArgs,
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
    );
    expect(code).toBe(2);
    expect(result().err).toContain("The site gave no robots file that can be read");
    expect(result().err).toContain("(robots_unreadable)");
    expect(probe.calls).toBe(1);
  });

  it("a visit that ran exits 0, with the summary and the report line", async () => {
    const { io, result } = recorder();
    const { run } = probeWith(visited("budget_pages"), () => "");
    const code = await runResearchCommand(
      visitArgs,
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
    );
    expect(code).toBe(0);
    expect(result().out).toContain("Visited shop.example.test");
    expect(result().out).toContain(
      "Every line above was observed from public pages by an automated visit.",
    );
    expect(result().out).toContain(`Report: ${VISIT_REPORT}`);
    expect(result().err).toBe("");
  });

  it("a wall or a budget is not a failure; a visit that opened no page is", async () => {
    for (const [ended, expected] of [
      ["wall", 0],
      ["budget_time", 0],
      ["robots_unreadable", 0],
      ["done", 0],
      ["nothing_opened", 2],
    ] as const) {
      const { io, result } = recorder();
      const { run } = probeWith(visited(ended), () => "");
      const code = await runResearchCommand(
        visitArgs,
        io,
        depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
      );
      expect(code, ended).toBe(expected);
      expect(result().out).toContain("Report: ");
    }
  });

  it("a slow-down is a failure only when no page without a wall was read first", async () => {
    const readSome = visited("site_refused");
    const readNone: ResearchOutcome =
      readSome.kind === "visited"
        ? { ...readSome, record: { ...readSome.record, pages: [] } }
        : readSome;
    for (const [outcome, expected] of [
      [readSome, 0],
      [readNone, 2],
    ] as const) {
      const { io } = recorder();
      const { run } = probeWith(outcome, () => "");
      const code = await runResearchCommand(
        visitArgs,
        io,
        depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
      );
      expect(code).toBe(expected);
    }
  });

  it("prints the first message before the visit enters", async () => {
    const { io, result } = recorder();
    const { probe, run } = probeWith(visited(), () => result().out);
    await runResearchCommand(
      { ...visitArgs, address: SITE },
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
    );
    expect(probe.calls).toBe(1);
    const atCall = probe.outAtCall[0] ?? "";
    expect(atCall).toContain("Research visit to shop.example.test (a site that is not yours).");
    expect(atCall).toContain("Confirmed 2026-12-12, valid until 2027-01-11.");
    expect(atCall).toContain("Folder: ");
    expect(atCall).not.toContain("Report:");
    // The visit is given the address with its scheme, even when the command left it out.
    expect(probe.options[0]?.address).toBe(ADDRESS);
  });

  it("speaks the chosen language: --lang ar prints the Arabic first message", async () => {
    const { io, result } = recorder();
    const { run } = probeWith(visited(), () => "");
    await runResearchCommand(
      { ...visitArgs, lang: "ar" },
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
    );
    expect(result().out).toContain("زيارة بحثية إلى shop.example.test");
    expect(result().out).not.toContain("Research visit to");
  });

  it("--json prints the summary object on stdout and the first message on stderr, and nothing else", async () => {
    const { io, result } = recorder();
    const { run } = probeWith(visited(), () => "");
    const code = await runResearchCommand(
      { ...visitArgs, maxPages: 30, json: true },
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
    );
    expect(code).toBe(0);
    const summary = JSON.parse(result().out) as Record<string, unknown>;
    expect(summary).toMatchObject({
      host: SITE,
      address: ADDRESS,
      pages: 1,
      budgets: { pages: 25, minutes: 6 },
      ended_because: "done",
      refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
      pictures: "deleted",
      report: VISIT_REPORT,
    });
    expect(Array.isArray(summary.reach)).toBe(true);
    expect(Array.isArray(summary.walls)).toBe(true);
    expect(typeof summary.links_not_followed).toBe("number");
    expect(result().err).toContain("Research visit to shop.example.test");
    expect(result().err).not.toContain("Visited shop.example.test");
  });
});

describe("meyar research confirm", () => {
  /** The deps every confirm test shares; the state dir is fresh, so nothing is written before a test asks. */
  const nonTerminal = (): Partial<ResearchCommandDeps> => ({
    policy: ALLOW_ALL,
    stateDir: stateDir(),
  });

  it("outside a terminal it refuses, says so, and writes nothing", async () => {
    const { io, result } = recorder();
    const state = stateDir();
    const code = await runResearchCommand(
      confirmArgs,
      io,
      depsWith({
        ...nonTerminal(),
        stdin: { isTTY: false },
        stdout: { isTTY: true, write: () => true },
      }),
    );
    expect(code).toBe(2);
    expect(result().err).toContain("A confirmation can only be given by a person, in a terminal.");
    expect(result().out).toBe("");
    expect(fs.existsSync(state.dir)).toBe(false);
  });

  it("a non-terminal output refuses too", async () => {
    const { io, result } = recorder();
    const code = await runResearchCommand(
      confirmArgs,
      io,
      depsWith({
        ...nonTerminal(),
        stdin: { isTTY: true },
        stdout: { isTTY: false, write: () => true },
      }),
    );
    expect(code).toBe(2);
    expect(result().err).toContain("A confirmation can only be given by a person, in a terminal.");
  });

  it("in a terminal with the right answer it writes through confirmInTerminal and exits 0", async () => {
    const { io, result } = recorder();
    const state = stateDir();
    const written: string[] = [];
    const prompts: string[] = [];
    const code = await runResearchCommand(
      confirmArgs,
      io,
      depsWith({
        ...nonTerminal(),
        stdin: { isTTY: true },
        stdout: {
          isTTY: true,
          write: (text: string) => {
            written.push(text);
            return true;
          },
        },
        prompt: async (question) => {
          prompts.push(question);
          // The person types the site's domain, in any case (the check is case-insensitive).
          return SITE_DOMAIN.toUpperCase();
        },
      }),
    );
    expect(code).toBe(0);
    expect(result().err).toBe("");
    expect(written.join("")).toContain("You alone are responsible for respecting the site's terms");
    expect(prompts[0] ?? "").toContain("Type the site's domain to confirm");
    expect(written.join("")).toContain("Confirmed. It holds until 2027-01-11.");
    expect(prompts).toHaveLength(1);
    // The record is the terminal flow's own writer's: the same state files confirmInTerminal makes.
    const records = fs.readFileSync(path.join(state.dir, "research-confirmations.json"), "utf8");
    expect(records).toContain(`"site": "${SITE_DOMAIN}"`);
    expect(fs.existsSync(path.join(state.dir, "research.key"))).toBe(true);
  });

  it("the wrong answer exits 2 and writes no record", async () => {
    const { io } = recorder();
    const state = stateDir();
    const code = await runResearchCommand(
      confirmArgs,
      io,
      depsWith({
        ...nonTerminal(),
        stdin: { isTTY: true },
        stdout: { isTTY: true, write: () => true },
        prompt: async () => "elsewhere.test",
      }),
    );
    expect(code).toBe(2);
    expect(fs.existsSync(state.dir)).toBe(false);
  });
});

describe("meyar research never writes a confirmation itself", () => {
  it("no file under cli/ names the test writer or the state file", () => {
    const cli = path.resolve(import.meta.dirname, "..", "src", "cli");
    for (const name of fs.readdirSync(cli)) {
      if (!name.endsWith(".ts")) continue;
      const text = fs.readFileSync(path.join(cli, name), "utf8");
      expect(text.includes("writeConfirmationForTests"), name).toBe(false);
      expect(text.includes("research-confirmations.json"), name).toBe(false);
    }
  });
});

describe("meyar research through main", () => {
  it("the command is dispatched, and the MainDeps seams reach it", async () => {
    const { io, result } = recorder();
    const state = stateDir();
    const code = await main(["research", ADDRESS], io, {
      researchPolicy: REFUSE_ALL,
      researchStateDir: state,
      researchPauseMs: 0,
    });
    expect(code).toBe(2);
    expect(result().err).toContain("This address is not public");
    expect(result().out).toBe("");
    expect(fs.existsSync(state.dir)).toBe(false);
  });
});

describe("meyar run in a research-mode project", () => {
  const before = process.cwd();

  afterEach(() => {
    process.chdir(before);
  });

  function writeProject(config: string): void {
    fs.writeFileSync(path.join(scratch, "meyar.config.yaml"), config);
    process.chdir(scratch);
  }

  it("is stopped with the research command named, before any rule is resolved", async () => {
    writeProject("version: 1\nmode: research\ncountries: [SA]\n");
    const { io, result } = recorder();
    const code = await main(["run", "http://x.test"], io);
    expect(code).toBe(2);
    expect(result().err).toContain("meyar research <address>");
    expect(result().err).not.toContain("coming soon");
    expect(result().out).toBe("");
  });

  it("speaks Arabic when the project's first language is Arabic", async () => {
    writeProject("version: 1\nmode: research\ncountries: [SA]\nlanguages: [ar]\n");
    const { io, result } = recorder();
    const code = await main(["run"], io);
    expect(code).toBe(2);
    expect(result().err).toContain("meyar research <address>");
    expect(result().err).toContain("وضع المشروع");
  });

  it("any other mode goes the usual way, without the research words", async () => {
    writeProject("version: 1\nmode: builder\ncountries: [SA]\n");
    const { io, result } = recorder();
    const code = await main(["run", "http://x.test"], io);
    expect(code).toBe(2);
    expect(result().err).not.toContain("meyar research");
  });

  it("inside a project, the visit carries the project's profile and its own target", async () => {
    writeProject(
      'version: 1\nmode: research\ncountries: [SA]\npacks: [sa-commerce]\ntarget: { url: "https://www.shop.example.test/" }\n',
    );
    const { io, result } = recorder();
    const { probe, run } = probeWith(visited(), () => "");
    const code = await runResearchCommand(
      visitArgs,
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run }),
    );
    expect(code).toBe(0);
    expect(probe.calls).toBe(1);
    expect(probe.options[0]?.projectProfile).toContain("research");
    expect(probe.options[0]?.projectTarget).toBe("https://www.shop.example.test/");
    expect(result().out).not.toContain("meyar research <address>");
  });
});

/*
 * The command's stories step (spec 009, T044): `--stories` builds the hook the visit calls; the hook
 * reads the project's AI settings the way `meyar ai` does, sends only pictures through the client
 * seam, and never fails the visit.
 */

const CHAT_CONFIG = [
  "version: 1",
  "mode: builder",
  "countries: [SA]",
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: stand-in-model",
  "  where: local",
  "  base_url: http://127.0.0.1:11434",
  "",
].join("\n");

const AGENT_CONFIG = [
  "version: 1",
  "mode: builder",
  "countries: [SA]",
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: agent",
  "  model: agent-stand-in",
  "  where: hosted",
  "",
].join("\n");

/** The bytes of a tiny JPEG: enough for the layer's reader to accept the file as a picture. */
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

describe("meyar research: the --stories step", () => {
  it("is built only when --stories is given", async () => {
    const withFlag = probeWith(visited(), () => "");
    await runResearchCommand(
      { ...visitArgs, stories: true },
      recorder().io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run: withFlag.run }),
    );
    expect(withFlag.probe.calls).toBe(1);
    expect(typeof withFlag.probe.options[0]?.storiesStep).toBe("function");

    const withoutFlag = probeWith(visited(), () => "");
    await runResearchCommand(
      visitArgs,
      recorder().io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run: withoutFlag.run }),
    );
    expect(withoutFlag.probe.options[0]?.storiesStep).toBeUndefined();
  });

  it("with no project config, the step says nothing was sent and keeps stories null", async () => {
    const { io, result } = recorder();
    const { probe, run } = probeWith(visited(), () => "");
    await runResearchCommand(
      { ...visitArgs, stories: true },
      io,
      depsWith({
        policy: ALLOW_ALL,
        stateDir: confirmedState(),
        run,
        configFile: null,
      }),
    );
    const step = probe.options[0]?.storiesStep;
    if (step === undefined) throw new Error("no stories step was built");
    const outcome = await step({
      folder: scratch,
      pages: [{ id: "p1", kind: "home", file: "evidence/screen-1.jpg" }],
    });
    expect(outcome).toEqual({ stories: null });
    expect(result().err).toContain("No model is named");
    expect(result().err).toContain("Nothing was sent");
    expect(fs.existsSync(path.join(scratch, "research-stories.json"))).toBe(false);
  });

  it("with no picture at all, the step says stories need pictures", async () => {
    const { io, result } = recorder();
    const { probe, run } = probeWith(visited(), () => "");
    await runResearchCommand(
      { ...visitArgs, stories: true },
      io,
      depsWith({ policy: ALLOW_ALL, stateDir: confirmedState(), run, configFile: null }),
    );
    const step = probe.options[0]?.storiesStep;
    if (step === undefined) throw new Error("no stories step was built");
    const outcome = await step({ folder: scratch, pages: [] });
    expect(outcome).toEqual({ stories: null });
    expect(result().out).toContain("Stories need a visit that saved pictures");
  });

  it("with the stand-in model, the step sends the picture and the fixed text only, and writes the file", async () => {
    const config = path.join(scratch, "chat.yaml");
    fs.writeFileSync(config, CHAT_CONFIG);
    const model = recorded([
      { items: [{ kind: "story", text: "As a shopper, I want the total, so that I can budget." }] },
    ]);
    let made = 0;
    const folder = path.join(scratch, "visit");
    const { io, result } = recorder();
    const run: typeof runResearch = async (options) => {
      const step = options.storiesStep;
      if (step === undefined) throw new Error("no stories step was built");
      fs.mkdirSync(path.join(folder, "evidence"), { recursive: true });
      fs.writeFileSync(path.join(folder, "evidence", "screen-1.jpg"), JPEG_BYTES);
      const stepResult = await step({
        folder,
        pages: [{ id: "p1", kind: "home", file: "evidence/screen-1.jpg" }],
      });
      return {
        kind: "visited",
        record: { ...recordOf("done"), stories: stepResult.stories },
        folder,
      };
    };
    const code = await runResearchCommand(
      { ...visitArgs, stories: true },
      io,
      depsWith({
        policy: ALLOW_ALL,
        stateDir: confirmedState(),
        run,
        configFile: config,
        makeAiClient: (_settings, readKey) => {
          made += 1;
          readKey();
          return model;
        },
      }),
    );
    expect(code).toBe(0);
    expect(made).toBe(1);
    // The disclosure came before the send, and names the pictures-only rule.
    const out = result().out;
    expect(out.indexOf("pictures only, no page text")).toBeGreaterThan(-1);
    expect(out.indexOf("pictures only, no page text")).toBeLessThan(out.indexOf("Stories written"));
    expect(out).toContain("stand-in-model");
    expect(result().out).toContain("Stories written");
    // Only the picture and the fixed text left, one call, the answer cleaned into the file.
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]?.text).toBe("page p1, kind home");
    expect(model.calls[0]?.picture?.bytes.length).toBeGreaterThan(0);
    const stories = JSON.parse(
      fs.readFileSync(path.join(folder, "research-stories.json"), "utf8"),
    ) as { model: string; items: { id: string; page: string }[] };
    expect(stories.model).toBe("stand-in-model");
    expect(stories.items).toEqual([
      {
        id: "s1",
        kind: "story",
        page: "p1",
        text: "As a shopper, I want the total, so that I can budget.",
      },
    ]);
  });

  it("with interface agent and no --keep-pictures, the step prepares nothing and says so", async () => {
    const config = path.join(scratch, "agent.yaml");
    fs.writeFileSync(config, AGENT_CONFIG);
    const { io, result } = recorder();
    let made = 0;
    const { probe, run } = probeWith(visited(), () => "");
    await runResearchCommand(
      { ...visitArgs, stories: true },
      io,
      depsWith({
        policy: ALLOW_ALL,
        stateDir: confirmedState(),
        run,
        configFile: config,
        makeAiClient: () => {
          made += 1;
          return recorded([]);
        },
      }),
    );
    const step = probe.options[0]?.storiesStep;
    if (step === undefined) throw new Error("no stories step was built");
    const outcome = await step({
      folder: scratch,
      pages: [{ id: "p1", kind: "home", file: "evidence/screen-1.jpg" }],
    });
    expect(outcome).toEqual({ stories: null });
    expect(made).toBe(0);
    expect(result().out).toContain("--keep-pictures");
    expect(fs.existsSync(path.join(scratch, "research-worklist.json"))).toBe(false);
    expect(fs.existsSync(path.join(scratch, "research-stories.json"))).toBe(false);
  });

  it("with interface agent and --keep-pictures, the step writes the worklist of the pictures on disk", async () => {
    const config = path.join(scratch, "agent.yaml");
    fs.writeFileSync(config, AGENT_CONFIG);
    const folder = path.join(scratch, "agent-visit");
    fs.mkdirSync(path.join(folder, "evidence"), { recursive: true });
    fs.writeFileSync(path.join(folder, "evidence", "screen-1.jpg"), JPEG_BYTES);
    fs.writeFileSync(path.join(folder, "evidence", "stray.txt"), "not a picture");
    const { io, result } = recorder();
    let made = 0;
    const { probe, run } = probeWith(visited(), () => "");
    await runResearchCommand(
      { ...visitArgs, stories: true, keepPictures: true },
      io,
      depsWith({
        policy: ALLOW_ALL,
        stateDir: confirmedState(),
        run,
        configFile: config,
        makeAiClient: () => {
          made += 1;
          return recorded([]);
        },
      }),
    );
    const step = probe.options[0]?.storiesStep;
    if (step === undefined) throw new Error("no stories step was built");
    const outcome = await step({
      folder,
      pages: [{ id: "p1", kind: "home", file: "evidence/screen-1.jpg" }],
    });
    expect(outcome).toEqual({ stories: null });
    expect(made).toBe(0);
    expect(result().out).toContain("research-worklist.json");
    const worklist = JSON.parse(
      fs.readFileSync(path.join(folder, "research-worklist.json"), "utf8"),
    ) as { model: { interface: string }; pictures: { file: string }[] };
    expect(worklist.model.interface).toBe("agent");
    // Only the pictures are listed, and every listed file is really on disk.
    expect(worklist.pictures.map((picture) => picture.file)).toEqual(["evidence/screen-1.jpg"]);
    expect(
      fs.existsSync(path.join(folder, worklist.pictures[0]?.file ?? "evidence/none.jpg")),
    ).toBe(true);
  });
});
