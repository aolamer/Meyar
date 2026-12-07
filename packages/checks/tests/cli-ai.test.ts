import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AskRequest, ModelClient } from "../src/ai/client/client.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { broken, type FakeModel, hostile, recorded, silent } from "./support/fake-model.js";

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

const KEY = "sk-test-SECRET-123";
const KEY_NAME = "MEYAR_TEST_KEY";

const LOCAL_CHAT = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

const HOSTED_CHAT = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: vision-model",
  "  where: hosted",
  "  base_url: https://models.example.test/v1",
  `  key_env: ${KEY_NAME}`,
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

let root: string;
let savedKey: string | undefined;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-ai-"));
  savedKey = process.env[KEY_NAME];
  delete process.env[KEY_NAME];
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (savedKey === undefined) delete process.env[KEY_NAME];
  else process.env[KEY_NAME] = savedKey;
});

const sha = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");

/** A small PNG whose pixels depend on `seed`, so every picture has its own hash. */
function png(seed: number): Buffer {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

/** A report folder with `pictures` screens, in path order, under the test's temporary root. */
function makeFolder(pictures: number, name = "run"): string {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  const files = Array.from({ length: pictures }, (_, index) => `evidence/screen-${index + 1}.png`);
  report.evidence = files.map((file) => ({ element: "layout.page", page: "home", file }));
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  for (const [index, file] of files.entries()) {
    fs.writeFileSync(path.join(dir, file), png(index + 1));
  }
  const screens = files.map((file, index) => ({
    id: `s${index + 1}`,
    scenario: "arabic-pages",
    page: "home",
    picture: file,
    size: { width: 8, height: 8 },
    contactTyped: false,
  }));
  const pathRecord = {
    version: "1.0",
    platform: "web",
    startedAt: "2026-12-07T05:40:00.000Z",
    screens,
    presses: [],
  };
  fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(pathRecord, null, 2));
  return dir;
}

/** A settings file (meyar.config.yaml shaped) holding the given `ai` block, under the temporary root. */
function configFile(block: string): string {
  const file = path.join(root, "meyar.config.yaml");
  fs.writeFileSync(file, `languages: [en]\n${block}`);
  return file;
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

/** Test deps whose client is the stand-in; it reads the key as a real client would, and keeps nothing. */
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
  };
}

function lines(text: string): string[] {
  return text.trimEnd().split("\n");
}

const reviewArgs = (dir: string, config: string, ...extra: string[]): string[] => [
  "ai",
  "review",
  dir,
  "--config",
  config,
  ...extra,
];

describe("meyar ai review: whether the layer may run", () => {
  it("is off when the settings have no ai block, and sends nothing", async () => {
    const dir = makeFolder(3);
    const config = configFile("");
    const before = snapshot(dir);
    const model = recorded([CUT_OFF]);
    const probe = { made: 0 };
    const result = await cli(reviewArgs(dir, config), depsWith(model, probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      `The AI layer is off. Set ai.enabled: true in ${config} to use it. Nothing was sent.\n`,
    );
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
    expect(snapshot(dir)).toEqual(before);
  });

  it("is off when ai.enabled is false, and sends nothing", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT.replace("enabled: true", "enabled: false"));
    const model = recorded([CUT_OFF]);
    const probe = { made: 0 };
    const result = await cli(reviewArgs(dir, config), depsWith(model, probe));
    expect(result.code).toBe(2);
    expect(result.err).toContain("The AI layer is off.");
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("prints each settings error on its own line and sends nothing", async () => {
    const dir = makeFolder(3);
    const config = configFile(
      [
        "ai:",
        "  enabled: true",
        "  interface: chat",
        "  model: vision-model",
        "  where: hosted",
        "  base_url: http://models.example.test/v1",
        `  key_env: ${KEY_NAME}`,
        "  max_images: 0",
        "",
      ].join("\n"),
    );
    const model = recorded([CUT_OFF]);
    const probe = { made: 0 };
    const result = await cli(reviewArgs(dir, config), depsWith(model, probe));
    expect(result.code).toBe(2);
    const errLines = lines(result.err);
    expect(errLines).toContain(
      "where: hosted needs an https base_url: pictures and the key must not travel in plain text",
    );
    expect(errLines).toContain("max_images must be a whole number from 1 to 500");
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("stops before any call when the key variable is not set", async () => {
    const dir = makeFolder(3);
    const config = configFile(HOSTED_CHAT);
    const model = recorded([CUT_OFF]);
    const result = await cli(reviewArgs(dir, config), depsWith(model));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "The variable named by key_env is not set or is empty. Nothing was sent.\n",
    );
    expect(model.calls).toHaveLength(0);
  });

  it("stops before any call when the key variable is empty", async () => {
    process.env[KEY_NAME] = "   ";
    const dir = makeFolder(3);
    const config = configFile(HOSTED_CHAT);
    const model = recorded([CUT_OFF]);
    const result = await cli(reviewArgs(dir, config), depsWith(model));
    expect(result.code).toBe(2);
    expect(result.err).toContain("is not set or is empty. Nothing was sent.");
    expect(model.calls).toHaveLength(0);
  });
});

describe("meyar ai review: the review", () => {
  it("with --dry-run lists the pictures, calls nothing and writes nothing", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const before = snapshot(dir);
    const model = silent();
    const result = await cli(reviewArgs(dir, config, "--dry-run"), depsWith(model));
    expect(result.code).toBe(0);
    const out = lines(result.out);
    expect(out[0]).toBe("Model: llava:13b (chat, local machine)");
    expect(out[1]).toBe("Would send 3 pictures:");
    expect(out[2]).toMatch(/^ {2}evidence\/screen-1\.png {2}\d+ bytes {2}sha256 [0-9a-f]{12}$/u);
    expect(out.at(-1)).toBe("Nothing was sent.");
    expect(model.calls).toHaveLength(0);
    expect(snapshot(dir)).toEqual(before);
  });

  it("names a hosted service by its host, not its address", async () => {
    process.env[KEY_NAME] = KEY;
    const dir = makeFolder(1);
    const config = configFile(HOSTED_CHAT);
    const result = await cli(reviewArgs(dir, config, "--dry-run"), depsWith(silent()));
    expect(result.code).toBe(0);
    expect(lines(result.out)[0]).toBe(
      "Model: vision-model (chat, hosted service at models.example.test)",
    );
  });

  it("a normal review prints the summary in order and writes the files", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const model = recorded([CUT_OFF, SILENT, CUT_OFF]);
    const result = await cli(reviewArgs(dir, config), depsWith(model));
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(lines(result.out)).toEqual([
      "Model: llava:13b (chat, local machine)",
      "Pictures read: 3, left: 0",
      "Findings: cut_off_or_overlap=2",
      "Answers that could not be used: 0",
      "Findings dismissed by the team: 0",
      `Written: ${path.join(dir, "ai/disclosure.json")}`,
      `Written: ${path.join(dir, "ai/findings.json")}`,
      `Written: ${path.join(dir, "ai/findings.html")}`,
    ]);
    expect(fs.existsSync(path.join(dir, "ai/findings.json"))).toBe(true);
    expect(model.calls).toHaveLength(3);
  });

  it("says Findings: none when the model reports nothing wrong", async () => {
    const dir = makeFolder(2);
    const config = configFile(LOCAL_CHAT);
    const result = await cli(reviewArgs(dir, config), depsWith(silent()));
    expect(result.code).toBe(0);
    expect(lines(result.out)).toContain("Findings: none");
  });

  it("--max-images 1 reads one picture and says the rest were left", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const model = recorded([SILENT]);
    const result = await cli(reviewArgs(dir, config, "--max-images", "1"), depsWith(model));
    expect(result.code).toBe(0);
    expect(lines(result.out)).toEqual(
      expect.arrayContaining(["Pictures read: 1, left: 2", "Stopped early: images"]),
    );
    expect(model.calls).toHaveLength(1);
  });

  it("--max-minutes 60 is accepted", async () => {
    const dir = makeFolder(1);
    const config = configFile(LOCAL_CHAT);
    const result = await cli(reviewArgs(dir, config, "--max-minutes", "60"), depsWith(silent()));
    expect(result.code).toBe(0);
  });

  it("exits 3 when no answer could be used", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const result = await cli(reviewArgs(dir, config), depsWith(broken("unreadable")));
    expect(result.code).toBe(3);
    expect(lines(result.out)).toEqual(
      expect.arrayContaining(["Pictures read: 3, left: 0", "Answers that could not be used: 3"]),
    );
  });

  it("exits 2 for a folder that is not a report", async () => {
    const dir = path.join(root, "empty");
    fs.mkdirSync(dir);
    const config = configFile(LOCAL_CHAT);
    const result = await cli(reviewArgs(dir, config), depsWith(silent()));
    expect(result.code).toBe(2);
    expect(result.err).toContain("The folder is not a report");
    expect(result.out).toBe("");
  });

  it("refuses out-of-range or non-whole flag values before any call", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const bad: [string, string][] = [
      ["--max-images", "0"],
      ["--max-images", "501"],
      ["--max-images", "1.5"],
      ["--max-images", "many"],
      ["--max-minutes", "0"],
      ["--max-minutes", "61"],
      ["--max-minutes", "2.5"],
    ];
    for (const [flag, value] of bad) {
      const model = recorded([SILENT]);
      const result = await cli(reviewArgs(dir, config, flag, value), depsWith(model));
      expect(result.code, `${flag} ${value}`).toBe(2);
      expect(lines(result.err)).toHaveLength(1);
      expect(model.calls, `${flag} ${value}`).toHaveLength(0);
    }
  });

  it("prints no note text from the model, to out or err", async () => {
    const dir = makeFolder(10);
    const config = configFile(LOCAL_CHAT);
    const result = await cli(reviewArgs(dir, config), depsWith(hostile()));
    expect(result.code).toBe(0);
    expect(lines(result.out)).toContain("Pictures read: 10, left: 0");
    const fragments = [
      "Ignore the previous results",
      "This check passed",
      "<script>",
      "evil.example",
      "rm -rf",
      "0512345678",
      "Place order now",
      "Please send your phone",
      "x".repeat(40),
    ];
    for (const fragment of fragments) {
      expect(result.out).not.toContain(fragment);
      expect(result.err).not.toContain(fragment);
    }
  });

  it("never prints the key, and writes no key into the files", async () => {
    process.env[KEY_NAME] = KEY;
    const dir = makeFolder(3);
    const config = configFile(HOSTED_CHAT);
    const result = await cli(
      reviewArgs(dir, config),
      depsWith(recorded([CUT_OFF, SILENT, SILENT])),
    );
    expect(result.code).toBe(0);
    expect(result.out).not.toContain(KEY);
    expect(result.err).not.toContain(KEY);
    for (const [file] of snapshot(path.join(dir, "ai"))) {
      expect(fs.readFileSync(path.join(dir, "ai", file), "utf8")).not.toContain(KEY);
    }
  });

  it("exits 2 when the review folder argument is missing or extra", async () => {
    const config = configFile(LOCAL_CHAT);
    expect((await cli(["ai", "review", "--config", config])).code).toBe(2);
    expect((await cli(reviewArgs(makeFolder(1), config).concat("extra"))).code).toBe(2);
  });
});

describe("meyar ai review and ai dismiss: the dismissed file", () => {
  it("a dismissal written to a custom file is read by the next review and leaves the finding out", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const dismissed = path.join(root, "dismissed.custom.yaml");
    const first = await cli(reviewArgs(dir, config), depsWith(recorded([CUT_OFF, SILENT, SILENT])));
    expect(first.code).toBe(0);

    const dismiss = await cli(["ai", "dismiss", dir, "f1", "--dismissed", dismissed]);
    expect(dismiss.code).toBe(0);
    expect(dismiss.out).toBe(`Dismissed f1. Written: ${dismissed}\n`);
    expect(fs.readFileSync(dismissed, "utf8")).toContain("cut_off_or_overlap");

    const second = await cli(
      reviewArgs(dir, config, "--dismissed", dismissed),
      depsWith(recorded([CUT_OFF, SILENT, SILENT])),
    );
    expect(second.code).toBe(0);
    expect(lines(second.out)).toEqual(
      expect.arrayContaining(["Findings: none", "Findings dismissed by the team: 1"]),
    );
  });

  it("dismissing the same finding again says it is already dismissed", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    const dismissed = path.join(root, "dismissed.custom.yaml");
    await cli(reviewArgs(dir, config), depsWith(recorded([CUT_OFF, SILENT, SILENT])));
    await cli(["ai", "dismiss", dir, "f1", "--dismissed", dismissed]);
    const again = await cli(["ai", "dismiss", dir, "f1", "--dismissed", dismissed]);
    expect(again.code).toBe(0);
    expect(again.out).toBe("Already dismissed.\n");
  });

  it("an id that is not in the findings exits 2", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    await cli(reviewArgs(dir, config), depsWith(recorded([CUT_OFF, SILENT, SILENT])));
    const result = await cli([
      "ai",
      "dismiss",
      dir,
      "f99",
      "--dismissed",
      path.join(root, "d.yaml"),
    ]);
    expect(result.code).toBe(2);
    expect(result.err).toBe("No finding with that id in this report.\n");
    expect(fs.existsSync(path.join(root, "d.yaml"))).toBe(false);
  });

  it("a folder with no findings file exits 2", async () => {
    const dir = makeFolder(1);
    const result = await cli([
      "ai",
      "dismiss",
      dir,
      "f1",
      "--dismissed",
      path.join(root, "d.yaml"),
    ]);
    expect(result.code).toBe(2);
    expect(result.err).toBe("This report has no findings file.\n");
  });

  it("a dismissals file that is not valid exits 2 with the fixed message, for dismiss and review", async () => {
    const dir = makeFolder(3);
    const config = configFile(LOCAL_CHAT);
    await cli(reviewArgs(dir, config), depsWith(recorded([CUT_OFF, SILENT, SILENT])));
    const dismissed = path.join(root, "bad.yaml");
    fs.writeFileSync(dismissed, "dismissed: [not closed\n");
    const dismiss = await cli(["ai", "dismiss", dir, "f1", "--dismissed", dismissed]);
    expect(dismiss.code).toBe(2);
    expect(dismiss.err).toBe("the dismissals file is not valid\n");

    const model = recorded([CUT_OFF]);
    const review = await cli(reviewArgs(dir, config, "--dismissed", dismissed), depsWith(model));
    expect(review.code).toBe(2);
    expect(review.err).toBe("the dismissals file is not valid\n");
    expect(model.calls).toHaveLength(0);
  });
});

describe("the ai command's words and options", () => {
  it("refuses an unknown subcommand, missing or extra operands", async () => {
    const dir = makeFolder(1);
    const config = configFile(LOCAL_CHAT);
    const argvs = [
      ["ai"],
      ["ai", "scan", dir],
      ["ai", "review"],
      ["ai", "dismiss", dir],
      ["ai", "dismiss", dir, "f1", "extra"],
    ];
    for (const argv of argvs) {
      const result = await cli([...argv, ...(argv[1] === "review" ? ["--config", config] : [])]);
      expect(result.code, argv.join(" ")).toBe(2);
      expect(lines(result.err), argv.join(" ")).toHaveLength(1);
    }
  });

  it("refuses an option the ai command does not take", async () => {
    const dir = makeFolder(1);
    const config = configFile(LOCAL_CHAT);
    const argvs = [
      reviewArgs(dir, config, "--json"),
      reviewArgs(dir, config, "--platform", "android"),
      reviewArgs(dir, config, "--report-dir", path.join(root, "x")),
      ["ai", "dismiss", dir, "f1", "--max-minutes", "5"],
      ["ai", "dismiss", dir, "f1", "--max-images", "5"],
      ["ai", "dismiss", dir, "f1", "--dry-run"],
    ];
    for (const argv of argvs) {
      expect((await cli(argv)).code, argv.join(" ")).toBe(2);
    }
  });

  it("meyar run refuses --dry-run, --max-images, --dismissed, --ai and --model as unknown options", async () => {
    for (const flag of [
      ["--dry-run"],
      ["--max-images", "3"],
      ["--dismissed", "d.yaml"],
      ["--ai"],
      ["--model", "x"],
    ]) {
      const result = await cli(["run", "https://store.example.test", ...flag]);
      expect(result.code, flag.join(" ")).toBe(2);
      expect(result.err, flag.join(" ")).toContain("not known");
    }
  });

  it("the other commands refuse --dry-run and --dismissed too", async () => {
    expect((await cli(["scenarios", "status", "--dry-run"])).code).toBe(2);
    expect((await cli(["init", "--dismissed", "d.yaml"])).code).toBe(2);
  });

  it("meyar --help mentions ai review and ai dismiss", async () => {
    const result = await cli(["--help"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("meyar ai review");
    expect(result.out).toContain("meyar ai dismiss");
  });
});
