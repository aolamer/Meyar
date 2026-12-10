import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AskRequest, ModelClient } from "../src/ai/client/client.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { broken, type FakeModel, recordedByHash, silent } from "./support/fake-model.js";

const GOLDEN = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);

const LOCAL_CHAT = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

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

const SILENT = { nothing_wrong: true, findings: [] };

const LAST_LINE =
  "These counts describe this model on this day on the demo's cases. They are not a guarantee for your own project.";
const TODAY = "2026-12-07";
const UNKNOWN_OPTION = "An option is not known or is missing its value. See meyar --help.";

let root: string;
let cases: string;
let before: string;

beforeEach(() => {
  before = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-measure-"));
  cases = path.join(root, "cases");
  fs.mkdirSync(cases);
});

afterEach(() => {
  process.chdir(before);
  fs.rmSync(root, { recursive: true, force: true });
});

const sha = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");

/** A small PNG whose pixels depend on `seed`, so every picture has its own hash. */
function png(seed: number): Buffer {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

/** One case folder: a report as a run writes it, plus expected.json, under the cases folder. */
function makeCase(id: string, picture: string, bytes: Buffer, expected: string): void {
  const dir = path.join(cases, id);
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  report.evidence = [{ element: "layout.page", page: "home", file: picture }];
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  const pathRecord = {
    version: "1.0",
    platform: "web",
    startedAt: "2026-12-07T05:40:00.000Z",
    screens: [
      {
        id: "s1",
        scenario: "arabic-pages",
        page: "home",
        picture,
        size: { width: 8, height: 8 },
        contactTyped: false,
      },
    ],
    presses: [],
  };
  fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(pathRecord, null, 2));
  fs.writeFileSync(path.join(dir, picture), bytes);
  fs.writeFileSync(path.join(dir, "expected.json"), expected);
}

const PLANTED_PICTURE = png(11);
const CLEAN_PICTURE = png(13);

/** One planted case (a cut-off label) and one clean case. */
function makeCases(): void {
  makeCase(
    "planted-clipped",
    "evidence/clipped-1.png",
    PLANTED_PICTURE,
    JSON.stringify({
      planted: { category: "cut_off_or_overlap", picture: "evidence/clipped-1.png" },
    }),
  );
  makeCase("clean-one", "evidence/clean-1.png", CLEAN_PICTURE, '{ "planted": null }');
}

/** The model that flags the planted picture and says the clean one is fine. */
function rightModel(): FakeModel {
  return recordedByHash({ [sha(PLANTED_PICTURE)]: CUT_OFF, [sha(CLEAN_PICTURE)]: SILENT });
}

/** Every file under `dir` with the sha256 of its bytes, keyed by the path relative to `dir`. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.set(path.relative(dir, full), sha(fs.readFileSync(full)));
    }
  };
  walk(dir);
  return out;
}

/** A settings file (meyar.config.yaml shaped) holding the given `ai` block, under the temporary root. */
function configFile(block: string, name = "meyar.config.yaml", dir = root): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `languages: [en]\n${block}`);
  return file;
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
  /** How many times the command made a model client. */
  made: number;
}

/** Test deps whose client is the stand-in; the clock is fixed so the date line is the same on every day. */
function depsWith(model: FakeModel, probe: Probe = { made: 0 }): MainDeps {
  return {
    makeAiClient: (_settings, readKey) => {
      probe.made += 1;
      const client: ModelClient = {
        interface: "chat",
        ask(request: AskRequest) {
          readKey();
          return model.ask(request);
        },
      };
      return client;
    },
    today: TODAY,
  };
}

function lines(text: string): string[] {
  return text.trimEnd().split("\n");
}

const measureArgs = (...extra: string[]): string[] => ["ai", "measure", ...extra];

describe("meyar ai measure: its words and options", () => {
  it("takes the defaults when no option is given", () => {
    expect(parseCommand(["ai", "measure"])).toEqual({
      command: "ai",
      args: {
        action: "measure",
        config: "meyar.config.yaml",
        cases: "fixtures/ai/cases",
        dryRun: false,
        maxMinutes: null,
      },
    });
  });

  it("takes each of its options", () => {
    expect(
      parseCommand([
        "ai",
        "measure",
        "--config",
        "c.yaml",
        "--cases",
        "my/cases",
        "--dry-run",
        "--max-minutes",
        "7",
      ]),
    ).toEqual({
      command: "ai",
      args: {
        action: "measure",
        config: "c.yaml",
        cases: "my/cases",
        dryRun: true,
        maxMinutes: 7,
      },
    });
  });

  it("takes the same whole minutes from 1 to 60 as the other ai actions", () => {
    for (const value of ["0", "61", "x", "1.5"]) {
      const measure = parseCommand(["ai", "measure", "--max-minutes", value]);
      const review = parseCommand(["ai", "review", "r", "--max-minutes", value]);
      expect(measure, value).toEqual({
        command: "error",
        message: "--max-minutes must be a whole number from 1 to 60.",
      });
      expect(review, value).toEqual(measure);
    }
    expect(parseCommand(["ai", "measure", "--max-minutes", "60"])).toMatchObject({
      command: "ai",
      args: { maxMinutes: 60 },
    });
  });

  it("refuses an operand", () => {
    expect(parseCommand(["ai", "measure", "extra"])).toEqual({
      command: "error",
      message: "meyar ai measure takes no operand. See meyar --help.",
    });
  });

  it("refuses --cases on every other command", () => {
    expect(parseCommand(["ai", "review", "r", "--cases", "c"])).toEqual({
      command: "error",
      message: "meyar ai review does not take --cases. See meyar --help.",
    });
    expect(parseCommand(["ai", "suggest", "--cases", "c"])).toEqual({
      command: "error",
      message: "meyar ai suggest does not take --cases. See meyar --help.",
    });
    expect(parseCommand(["run", "https://store.example.test", "--cases", "c"])).toEqual({
      command: "error",
      message: UNKNOWN_OPTION,
    });
  });

  it("refuses an option of another ai action", () => {
    expect(parseCommand(["ai", "measure", "--dismissed", "x"])).toEqual({
      command: "error",
      message: "meyar ai measure does not take --dismissed. See meyar --help.",
    });
  });

  it("names measure in the list of ai actions", () => {
    expect(parseCommand(["ai", "bogus"])).toEqual({
      command: "error",
      message:
        "meyar ai takes review, choose, import, dismiss, suggest, regress or measure. See meyar --help.",
    });
  });
});

describe("meyar ai measure: whether the layer may run", () => {
  it("is off when the settings have no ai block, and sends nothing", async () => {
    makeCases();
    const config = configFile("");
    const model = rightModel();
    const probe = { made: 0 };
    const result = await cli(
      measureArgs("--config", config, "--cases", cases),
      depsWith(model, probe),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      `The AI layer is off. Set ai.enabled: true in ${config} to use it. Nothing was sent.\n`,
    );
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });
});

describe("meyar ai measure: the counts", () => {
  it("prints the model, the table with the exact counts, and the fixed last line; exits 0", async () => {
    makeCases();
    const config = configFile(LOCAL_CHAT);
    const model = rightModel();
    const result = await cli(measureArgs("--config", config, "--cases", cases), depsWith(model));
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(lines(result.out)).toEqual([
      "Model: llava:13b (local, 127.0.0.1:11434)",
      `Date: ${TODAY}`,
      "Cases: 2 (1 with a planted problem, 1 clean)",
      "  cut_off_or_overlap  planted 1  caught 1  missed 0  falsely flagged 0",
      "  all  planted 1  caught 1  missed 0  falsely flagged 0",
      LAST_LINE,
    ]);
    expect(result.out.endsWith("\n")).toBe(true);
  });

  it("still exits 0 when every plant is missed, and prints the misses", async () => {
    makeCases();
    const config = configFile(LOCAL_CHAT);
    const result = await cli(measureArgs("--config", config, "--cases", cases), depsWith(silent()));
    expect(result.code).toBe(0);
    expect(lines(result.out)).toEqual([
      "Model: llava:13b (local, 127.0.0.1:11434)",
      `Date: ${TODAY}`,
      "Cases: 2 (1 with a planted problem, 1 clean)",
      "  cut_off_or_overlap  planted 1  caught 0  missed 1  falsely flagged 0",
      "  all  planted 1  caught 0  missed 1  falsely flagged 0",
      LAST_LINE,
    ]);
  });

  it("still exits 0 when a clean case is falsely flagged", async () => {
    makeCases();
    const config = configFile(LOCAL_CHAT);
    const model = recordedByHash({
      [sha(PLANTED_PICTURE)]: SILENT,
      [sha(CLEAN_PICTURE)]: CUT_OFF,
    });
    const result = await cli(measureArgs("--config", config, "--cases", cases), depsWith(model));
    expect(result.code).toBe(0);
    expect(lines(result.out)).toContain(
      "  cut_off_or_overlap  planted 1  caught 0  missed 1  falsely flagged 1",
    );
  });

  it("takes --max-minutes and runs to the end", async () => {
    makeCases();
    const config = configFile(LOCAL_CHAT);
    const result = await cli(
      measureArgs("--config", config, "--cases", cases, "--max-minutes", "1"),
      depsWith(rightModel()),
    );
    expect(result.code).toBe(0);
    expect(lines(result.out).at(-1)).toBe(LAST_LINE);
  });
});

describe("meyar ai measure: the dry run and the cases folder", () => {
  it("lists the cases and pictures, says nothing was sent, sends nothing and changes no case", async () => {
    makeCases();
    const config = configFile(LOCAL_CHAT);
    const casesBefore = snapshot(cases);
    const model = rightModel();
    const probe = { made: 0 };
    const result = await cli(
      measureArgs("--config", config, "--cases", cases, "--dry-run"),
      depsWith(model, probe),
    );
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(lines(result.out)).toEqual([
      "Model: llava:13b (chat, local machine)",
      `Cases: ${cases} (1 with a planted problem, 1 clean), 2 pictures would be sent`,
      "Nothing was sent.",
    ]);
    expect(model.calls).toHaveLength(0);
    expect(snapshot(cases)).toEqual(casesBefore);
  });

  it("refuses a cases folder with no case, names it, and sends nothing", async () => {
    const config = configFile(LOCAL_CHAT);
    const missing = path.join(root, "missing");
    const model = rightModel();
    const result = await cli(measureArgs("--config", config, "--cases", missing), depsWith(model));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      `No case was found in ${missing}. Run this from a Meyar checkout, or give --cases <folder>. Nothing was sent.\n`,
    );
    expect(result.out).toBe("");
    expect(model.calls).toHaveLength(0);
  });

  it("writes nothing in the current folder", async () => {
    makeCases();
    const project = path.join(root, "project");
    fs.mkdirSync(project);
    configFile(LOCAL_CHAT, "meyar.config.yaml", project);
    process.chdir(project);
    const casesBefore = snapshot(cases);
    const projectBefore = snapshot(project);
    const result = await cli(measureArgs("--cases", cases), depsWith(rightModel()));
    expect(result.code).toBe(0);
    expect(snapshot(project)).toEqual(projectBefore);
    expect(snapshot(cases)).toEqual(casesBefore);
  });
});

describe("meyar ai measure: a model that fails", () => {
  it("still exits 0 with every answer broken: the counts are information, not a gate", async () => {
    makeCases();
    const config = configFile(LOCAL_CHAT);
    const result = await cli(
      measureArgs("--config", config, "--cases", cases),
      depsWith(broken("unreadable")),
    );
    expect(result.code).toBe(0);
    expect(lines(result.out).at(-1)).toBe(LAST_LINE);
  });
});
