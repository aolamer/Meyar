import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { parseWorklistFile } from "../src/report/ai-files.js";
import { CASES_DIR } from "./support/ai-cases.js";

/** The agent route's settings: no address and no key, so nothing in this file can reach the network. */
const AGENT_CONFIG = [
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: agent",
  "  model: claude-code",
  "  where: hosted",
  "",
].join("\n");

const CHAT_CONFIG = [
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

const NOTHING_WRONG = { nothing_wrong: true, findings: [] };
const CUT_OFF = {
  nothing_wrong: false,
  findings: [
    {
      category: "cut_off_or_overlap",
      has_region: true,
      x: 0.1,
      y: 0.2,
      w: 0.3,
      h: 0.1,
      note: "The label is cut off.",
    },
  ],
};

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-ai-import-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function configFile(text: string): string {
  const file = path.join(root, "meyar.config.yaml");
  fs.writeFileSync(file, text);
  return file;
}

/** A copy of the web-clean case as a report folder under the temporary root. */
function reportFolder(name = "run"): string {
  const dir = path.join(root, name);
  fs.cpSync(path.join(CASES_DIR, "web-clean"), dir, { recursive: true });
  return dir;
}

interface Result {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function cli(argv: readonly string[], deps: MainDeps = {}): Promise<Result> {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(argv, io, deps);
  return { code, out, err };
}

interface Probe {
  /** How many times the command made a model client, or read a key. */
  made: number;
}

/** Deps whose client maker throws: the import must never call it. */
function throwingDeps(probe: Probe): MainDeps {
  return {
    makeAiClient: () => {
      probe.made += 1;
      throw new Error("the import must not make a client");
    },
  };
}

/** `meyar ai review` over the folder, through the CLI, with the agent config. */
async function review(dir: string, config: string, probe: Probe): Promise<Result> {
  return cli(["ai", "review", dir, "--config", config], throwingDeps(probe));
}

function readWorklist(dir: string) {
  const parsed = parseWorklistFile(fs.readFileSync(path.join(dir, "ai", "worklist.json"), "utf8"));
  if (parsed === null) throw new Error("the worklist does not parse");
  return parsed;
}

function writeAnswers(dir: string, answers: readonly { file: string; answer: unknown }[]): void {
  fs.writeFileSync(
    path.join(dir, "ai", "answers.json"),
    `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
  );
}

/** An answer for every listed picture, nothing wrong on each. */
function answersFor(dir: string, answer: unknown = NOTHING_WRONG) {
  return readWorklist(dir).pictures.map((picture) => ({ file: picture.file, answer }));
}

describe("meyar ai import: the happy path", () => {
  it("prints the counts and the files written, and writes the three outputs", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    const reviewed = await review(dir, config, probe);
    expect(reviewed.code).toBe(0);
    writeAnswers(dir, answersFor(dir));

    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps(probe));

    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    const worklist = readWorklist(dir);
    const lines = result.out.split("\n");
    expect(lines[0]).toBe("Model: claude-code (agent, elsewhere)");
    expect(lines[1]).toBe(
      `Pictures read: ${worklist.pictures.length}, not listed: ${worklist.notListed.length}`,
    );
    expect(lines[2]).toBe("Findings: none");
    expect(lines[3]).toBe("Answers dropped: 0 (not on the list 0, changed picture 0, repeated 0)");
    expect(lines[4]).toBe("Answers that could not be used: 0");
    expect(lines[5]).toBe("Findings dismissed by the team: 0");
    expect(lines[6]).toBe(`Written: ${path.join(dir, "ai", "disclosure.json")}`);
    expect(lines[7]).toBe(`Written: ${path.join(dir, "ai", "findings.json")}`);
    expect(lines[8]).toBe(`Written: ${path.join(dir, "report.html")}`);
    expect(fs.existsSync(path.join(dir, "ai", "disclosure.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "ai", "findings.json"))).toBe(true);
    expect(probe.made).toBe(0);
  });

  it("prints the findings per category and the dropped counts, and never a note's text", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await review(dir, config, probe);
    const answers = answersFor(dir);
    const first = answers[0];
    if (first === undefined) throw new Error("no listed picture");
    writeAnswers(dir, [
      { file: first.file, answer: CUT_OFF },
      ...answers.slice(1),
      { file: "evidence/not-on-the-list.png", answer: NOTHING_WRONG },
    ]);

    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps(probe));

    expect(result.code).toBe(0);
    const lines = result.out.split("\n");
    expect(lines[2]).toBe("Findings: cut_off_or_overlap=1");
    expect(lines[3]).toBe("Answers dropped: 1 (not on the list 1, changed picture 0, repeated 0)");
    expect(result.out).not.toContain("The label is cut off.");
    expect(probe.made).toBe(0);
  });
});

describe("meyar ai import: the stops", () => {
  it("exits 2 for a folder that is not a report", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = path.join(root, "empty");
    fs.mkdirSync(dir);
    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps({ made: 0 }));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "The folder is not a report: report.json is missing or cannot be read.\n",
    );
    expect(result.out).toBe("");
  });

  it("exits 2 when there is no worklist", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps({ made: 0 }));
    expect(result.code).toBe(2);
    expect(result.err).toBe("no ai/worklist.json: run meyar ai review first\n");
    expect(result.out).toBe("");
    expect(fs.existsSync(path.join(dir, "ai", "findings.json"))).toBe(false);
  });

  it("exits 2 when there is no answers file", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await review(dir, config, probe);
    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps(probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe("no ai/answers.json: ask your agent to write it\n");
    expect(result.out).toBe("");
  });

  it("exits 2 with the agent block's message when the config is not interface: agent", async () => {
    const config = configFile(CHAT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps(probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe("meyar ai import needs interface: agent in the ai block\n");
    expect(result.out).toBe("");
    expect(probe.made).toBe(0);
  });

  it("exits 3 and still writes the files when not one answer was usable", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await review(dir, config, probe);
    writeAnswers(
      dir,
      answersFor(dir).map((entry) => ({ ...entry, answer: "not an answer" })),
    );

    const result = await cli(["ai", "import", dir, "--config", config], throwingDeps(probe));

    expect(result.code).toBe(3);
    const lines = result.out.split("\n");
    expect(lines[2]).toBe("Findings: none");
    expect(lines[4]).toBe(`Answers that could not be used: ${readWorklist(dir).pictures.length}`);
    expect(fs.existsSync(path.join(dir, "ai", "findings.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "ai", "disclosure.json"))).toBe(true);
    expect(probe.made).toBe(0);
  });
});

describe("meyar ai import: the parser", () => {
  it("refuses a missing report folder and an unknown option", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const missing = await cli(["ai", "import", "--config", config]);
    expect(missing.code).toBe(2);
    expect(missing.err).toBe("meyar ai import takes one report folder. See meyar --help.\n");
    const extra = await cli(["ai", "import", dir, "another", "--config", config]);
    expect(extra.code).toBe(2);
    const unknown = await cli(["ai", "import", dir, "--config", config, "--dry-run"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toBe("meyar ai import does not take --dry-run. See meyar --help.\n");
  });

  it("takes --dismissed like review does, and never makes a client", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await review(dir, config, probe);
    writeAnswers(dir, answersFor(dir));
    const dismissed = path.join(root, "meyar.dismissed.yaml");
    const result = await cli(
      ["ai", "import", dir, "--config", config, "--dismissed", dismissed],
      throwingDeps(probe),
    );
    expect(result.code).toBe(0);
    expect(probe.made).toBe(0);
  });

  it("exits 2 when the dismissals file is not valid", async () => {
    const config = configFile(AGENT_CONFIG);
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await review(dir, config, probe);
    writeAnswers(dir, answersFor(dir));
    const dismissed = path.join(root, "bad.yaml");
    fs.writeFileSync(dismissed, "dismissed: [not closed\n");
    const result = await cli(
      ["ai", "import", dir, "--config", config, "--dismissed", dismissed],
      throwingDeps(probe),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe("the dismissals file is not valid\n");
    expect(probe.made).toBe(0);
  });
});
