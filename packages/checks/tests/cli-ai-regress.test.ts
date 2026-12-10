import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import type { ModelClient } from "../src/ai/client/client.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { broken, type FakeModel, recorded } from "./support/fake-model.js";

const LAYER_ON = [
  "version: 1",
  "mode: builder",
  "countries:",
  "  - SA",
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

const LAYER_OFF = "version: 1\nmode: builder\ncountries:\n  - SA\n";

const MAP = {
  version: 1,
  slots: { product: "/product/dates", search_term: "dates" },
  elements: {
    "product.add_to_cart": { page: "product", find: { role: "button", name: "Add" } },
    "cart.checkout": { page: "cart", find: { css: "main a" } },
    "checkout.vat": { page: "checkout", find: { role: "definition", after: "VAT" } },
  },
};

const REPORT = "RUNMARK-report";
const SECRET_NOTE = "SECRETNOTE";

const FINDINGS = {
  version: "1.0",
  model: { interface: "chat", name: "llava:13b", where: "local" },
  label: { ar: "ملاحظات", en: "Findings" },
  findings: [
    {
      id: "f1",
      picture: "evidence/screen-2.png",
      pictureSha256: "00",
      category: "cut_off_or_overlap",
      region: null,
      note: SECRET_NOTE,
      relatesTo: null,
    },
  ],
  reportedNothing: [],
  dismissedLeftOut: 0,
};

const PATH_RECORD = {
  version: "1.0",
  platform: "web",
  startedAt: "2026-12-07T05:40:00.000Z",
  screens: [
    {
      id: "s2",
      scenario: "arabic-pages",
      page: "product",
      picture: "evidence/screen-2.png",
      size: null,
      contactTyped: false,
    },
  ],
  presses: [],
};

const CHECK = {
  id: "title-clipped",
  title_en: "The product title is not cut off",
  title_ar: "عنوان المنتج غير مقطوع",
  severity: "advice",
  element: "layout.page",
  measure: "clipped",
  expect_kind: "equals",
  expect_value: 0,
  reason: "The product title is cut off in the correct app",
};

const NO_JOURNEY = { id: "", reason: "", steps: [] };

const COVERABLE = { coverable: true, missing_measurement: "", check: CHECK, journey: NO_JOURNEY };

let root: string;
let before: string;
const created: string[] = [];

beforeEach(() => {
  before = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-regress-cli-"));
  created.push(root);
  process.chdir(root);
  fs.writeFileSync("meyar.config.yaml", LAYER_ON);
  fs.writeFileSync("meyar.map.json", JSON.stringify(MAP, null, 2));
});

afterEach(() => {
  process.chdir(before);
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else
        out.set(
          path.relative(dir, full),
          crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex"),
        );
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
  made: number;
}

function depsWith(model: FakeModel | null, probe: Probe = { made: 0 }): MainDeps {
  return {
    makeAiClient: (_settings, readKey) => {
      probe.made += 1;
      const client: ModelClient = {
        interface: "chat",
        ask(request) {
          readKey();
          if (model === null) throw new Error("the stand-in client broke");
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

/** A report folder under the temporary root: its findings file and its path record, unless a test leaves one out. */
function reportFolder(options: { findings?: boolean; path?: boolean } = {}): string {
  const dir = path.join(root, REPORT);
  fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
  if (options.findings !== false) {
    fs.writeFileSync(path.join(dir, "ai", "findings.json"), JSON.stringify(FINDINGS));
  }
  if (options.path !== false) {
    fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(PATH_RECORD));
  }
  return dir;
}

const proposalFile = (id: string): string => path.join("meyar-proposals", `${id}.yaml`);

const FROM_FINDING = (dir: string): string[] => [
  "ai",
  "regress",
  dir,
  "f1",
  "--pack",
  "sa-commerce",
];

describe("meyar ai regress: refusals of the command line", () => {
  it("refuses a call with no operand, and calls nothing", async () => {
    const probe = { made: 0 };
    const model = recorded([COVERABLE]);
    const result = await cli(["ai", "regress"], depsWith(model, probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "meyar ai regress takes a report folder, then a finding id or --note. See meyar --help.\n",
    );
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("refuses a finding id together with --note", async () => {
    const dir = reportFolder();
    const result = await cli(["ai", "regress", dir, "f1", "--note", "The title is cut"]);
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "meyar ai regress with a finding id takes no --note. See meyar --help.\n",
    );
  });

  it("refuses --picture with a finding id", async () => {
    const dir = reportFolder();
    const result = await cli(["ai", "regress", dir, "f1", "--picture", "screen-2.png"]);
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "meyar ai regress with a finding id takes no --picture. See meyar --help.\n",
    );
  });

  it("refuses a call with neither a finding id nor a note", async () => {
    const probe = { made: 0 };
    const result = await cli(["ai", "regress", reportFolder()], depsWith(null, probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "meyar ai regress takes a finding id, or --note with the developer's own words. See meyar --help.\n",
    );
    expect(probe.made).toBe(0);
  });

  it("refuses --picture without --note", async () => {
    const result = await cli(["ai", "regress", reportFolder(), "--picture", "screen-2.png"]);
    expect(result.code).toBe(2);
    expect(result.err).toBe("--picture needs --note. See meyar --help.\n");
  });

  it("refuses a picture name with a slash or two dots", async () => {
    for (const picture of ["../x.png", "a/b.png"]) {
      const result = await cli([
        "ai",
        "regress",
        reportFolder(),
        "--note",
        "cut off",
        "--picture",
        picture,
      ]);
      expect(result.code, picture).toBe(2);
      expect(result.err, picture).toBe(
        "--picture must be a plain file name, such as screen-2.png. See meyar --help.\n",
      );
    }
  });

  it("refuses a note of 241 characters and an empty note", async () => {
    for (const note of ["x".repeat(241), "   "]) {
      const result = await cli(["ai", "regress", reportFolder(), "--note", note]);
      expect(result.code).toBe(2);
      expect(result.err).toBe("--note must be 1 to 240 characters. See meyar --help.\n");
    }
  });

  it("refuses --max-minutes 0", async () => {
    const result = await cli(["ai", "regress", reportFolder(), "f1", "--max-minutes", "0"]);
    expect(result.code).toBe(2);
    expect(result.err).toBe("--max-minutes must be a whole number from 1 to 60.\n");
  });

  it("refuses the options regress does not take, by name", async () => {
    for (const option of [
      ["--dismissed", "x.yaml"],
      ["--max-images", "4"],
    ]) {
      const result = await cli(["ai", "regress", reportFolder(), "f1", ...option]);
      expect(result.code, option[0]).toBe(2);
      expect(result.err, option[0]).toBe(
        `meyar ai regress does not take ${option[0]}. See meyar --help.\n`,
      );
    }
  });

  it("refuses an unknown option", async () => {
    const result = await cli(["ai", "regress", reportFolder(), "f1", "--bogus"]);
    expect(result.code).toBe(2);
    expect(result.err).toBe("An option is not known or is missing its value. See meyar --help.\n");
  });

  it("names regress in the list of ai actions", async () => {
    const result = await cli(["ai", "bogus"]);
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "meyar ai takes review, choose, import, dismiss, suggest, regress or measure. See meyar --help.\n",
    );
  });

  it("refuses --note and --picture on every other command", async () => {
    for (const argv of [
      ["run", "--note", "x"],
      ["run", "--picture", "x.png"],
    ]) {
      const result = await cli(argv);
      expect(result.code, argv.join(" ")).toBe(2);
      expect(result.err, argv.join(" ")).toBe(
        "An option is not known or is missing its value. See meyar --help.\n",
      );
    }
  });

  it("the help text names both forms of ai regress", async () => {
    const result = await cli(["--help"]);
    expect(result.out).toContain("meyar ai regress <report-dir> <finding-id> [options]");
    expect(result.out).toContain('meyar ai regress <report-dir> --note "<text>"');
  });
});

describe("meyar ai regress: where the bug is", () => {
  it("refuses a report folder with no findings file, and calls nothing", async () => {
    const dir = reportFolder({ findings: false });
    const probe = { made: 0 };
    const model = recorded([COVERABLE]);
    const result = await cli(FROM_FINDING(dir), depsWith(model, probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe(`No findings in ${dir}. Run meyar ai review ${dir} first.\n`);
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("refuses an id the findings file does not hold, and calls nothing", async () => {
    const dir = reportFolder();
    const probe = { made: 0 };
    const model = recorded([COVERABLE]);
    const result = await cli(
      ["ai", "regress", dir, "f9", "--pack", "sa-commerce"],
      depsWith(model, probe),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe(`No finding f9 in ${dir}.\n`);
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("refuses a picture that path.json does not hold, and calls nothing", async () => {
    const dir = reportFolder();
    const probe = { made: 0 };
    const model = recorded([COVERABLE]);
    const result = await cli(
      [
        "ai",
        "regress",
        dir,
        "--note",
        "cut off",
        "--picture",
        "screen-9.png",
        "--pack",
        "sa-commerce",
      ],
      depsWith(model, probe),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe(`No screen with picture screen-9.png in ${dir}/path.json.\n`);
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("refuses a named picture when the report has no path.json", async () => {
    const dir = reportFolder({ path: false });
    const model = recorded([COVERABLE]);
    const result = await cli(
      [
        "ai",
        "regress",
        dir,
        "--note",
        "cut off",
        "--picture",
        "screen-2.png",
        "--pack",
        "sa-commerce",
      ],
      depsWith(model),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe(`No screen with picture screen-2.png in ${dir}/path.json.\n`);
    expect(model.calls).toHaveLength(0);
  });
});

describe("meyar ai regress: a finding", () => {
  it("sends the category and the page, never the note, the report folder or a picture path", async () => {
    const dir = reportFolder();
    const model = recorded([COVERABLE]);
    const result = await cli(FROM_FINDING(dir), depsWith(model));
    expect(result.code).toBe(0);
    expect(model.calls).toHaveLength(1);
    const sent = model.calls[0]?.text ?? "";
    expect(sent).toContain("- category: cut_off_or_overlap");
    expect(sent).toContain("- page: product");
    expect(sent).not.toContain(SECRET_NOTE);
    expect(sent).not.toContain(REPORT);
    expect(sent).not.toContain("evidence/");
  });

  it("writes one check proposal, prints it, and records the report and the picture in it", async () => {
    const dir = reportFolder();
    const result = await cli(FROM_FINDING(dir), depsWith(recorded([COVERABLE])));
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    const out = lines(result.out);
    expect(out[0]).toBe("Model: llava:13b (chat, local machine)");
    expect(out[1]).toMatch(
      /^Asked: \d+ rules, 3 pages, 3 elements, 0 approved journeys, 0 personas\.$/u,
    );
    expect(out).toContain("Check proposed: meyar-proposals/title-clipped.yaml");
    expect(out).toContain(
      "Accept it: meyar proposals accept title-clipped  then approve it: meyar rules approve regress.title-clipped",
    );
    expect(out).toContain("Needs a map entry: title-clipped (elements.layout.page)");
    expect(out.at(-1)).toBe("meyar-proposals/analysis.json");
    expect(result.out).not.toContain(SECRET_NOTE);

    const proposal = parseYaml(fs.readFileSync(proposalFile("title-clipped"), "utf8")) as {
      proposed_by: { from: { report: string; pictures: string[] } };
    };
    expect(proposal.proposed_by.from.report).toBe(REPORT);
    expect(proposal.proposed_by.from.pictures).toEqual(["evidence/screen-2.png"]);

    const analysis = JSON.parse(
      fs.readFileSync(path.join("meyar-proposals", "analysis.json"), "utf8"),
    ) as { command: string };
    expect(analysis.command).toBe("regress");
  });

  it("says the page is unknown to the bug when path.json does not hold its picture", async () => {
    const dir = reportFolder();
    const pathFile = path.join(dir, "path.json");
    fs.writeFileSync(pathFile, JSON.stringify({ ...PATH_RECORD, screens: [] }));
    const model = recorded([COVERABLE]);
    const result = await cli(FROM_FINDING(dir), depsWith(model));
    expect(result.code).toBe(0);
    expect(model.calls[0]?.text ?? "").toContain("- page: -");
  });
});

describe("meyar ai regress: a note", () => {
  it("with a picture: sends the page of that screen and the note's cleaned words", async () => {
    const dir = reportFolder();
    const model = recorded([COVERABLE]);
    const result = await cli(
      [
        "ai",
        "regress",
        dir,
        "--note",
        "The title is cut off",
        "--picture",
        "screen-2.png",
        "--pack",
        "sa-commerce",
      ],
      depsWith(model),
    );
    expect(result.code).toBe(0);
    const sent = model.calls[0]?.text ?? "";
    expect(sent).toContain("- category: other");
    expect(sent).toContain("- page: product");
    expect(sent).toContain("- The title is cut off");
    expect(sent).not.toContain(REPORT);
    const proposal = parseYaml(fs.readFileSync(proposalFile("title-clipped"), "utf8")) as {
      proposed_by: { from: { pictures: string[] } };
    };
    expect(proposal.proposed_by.from.pictures).toEqual(["evidence/screen-2.png"]);
  });

  it("without a picture: the request says the page is -, and no picture is recorded", async () => {
    const dir = reportFolder();
    const model = recorded([COVERABLE]);
    const result = await cli(
      ["ai", "regress", dir, "--note", "The title is cut off", "--pack", "sa-commerce"],
      depsWith(model),
    );
    expect(result.code).toBe(0);
    const sent = model.calls[0]?.text ?? "";
    expect(sent).toContain("- page: -");
    expect(sent).toContain("- The title is cut off");
    const proposal = parseYaml(fs.readFileSync(proposalFile("title-clipped"), "utf8")) as {
      proposed_by: { from: { pictures: string[] } };
    };
    expect(proposal.proposed_by.from.pictures).toEqual([]);
  });

  it("accepts a note of exactly 240 characters", async () => {
    const dir = reportFolder();
    const result = await cli([
      "ai",
      "regress",
      dir,
      "--note",
      "x".repeat(240),
      "--dry-run",
      "--pack",
      "sa-commerce",
    ]);
    expect(result.code).toBe(0);
  });
});

describe("meyar ai regress: the outcomes", () => {
  it("a journey on a page no approved journey reaches is proposed too, and printed with its own accept line", async () => {
    const dir = reportFolder();
    const journey = {
      id: "cart-to-checkout",
      reason: "The product page leads nowhere",
      steps: [
        { verb: "open", target: "product", page: "product" },
        { verb: "add_to_cart", target: "", page: "cart" },
        { verb: "checkout", target: "", page: "checkout" },
      ],
    };
    const result = await cli(FROM_FINDING(dir), depsWith(recorded([{ ...COVERABLE, journey }])));
    expect(result.code).toBe(0);
    expect(result.out).toContain("Journey proposed: meyar-proposals/cart-to-checkout.yaml");
    expect(result.out).toContain(
      "Accept it: meyar proposals accept cart-to-checkout  then approve it: meyar scenarios approve cart-to-checkout",
    );
    expect(result.out).not.toContain("The product page leads nowhere");
  });

  it("not coverable: prints the sentence, writes only analysis.json, and exits 0", async () => {
    const dir = reportFolder();
    const answer = {
      coverable: false,
      missing_measurement: "the width of the text box \u001b[31min pixels",
      check: CHECK,
      journey: NO_JOURNEY,
    };
    const result = await cli(FROM_FINDING(dir), depsWith(recorded([answer])));
    expect(result.code).toBe(0);
    expect(result.out).toContain("Not coverable by code yet. Missing: the width of the text box");
    expect(result.out).not.toContain("\u001b");
    expect(result.out).not.toContain("Check proposed");
    expect(fs.readdirSync("meyar-proposals")).toEqual(["analysis.json"]);
  });

  it("dry run: calls nothing, writes nothing, and the last line is Nothing was sent.", async () => {
    const dir = reportFolder();
    const model = recorded([COVERABLE]);
    const before = snapshot(root);
    const result = await cli([...FROM_FINDING(dir), "--dry-run"], depsWith(model));
    expect(result.code).toBe(0);
    const out = lines(result.out);
    expect(out[0]).toBe("Model: llava:13b (chat, local machine)");
    expect(out[2]).toMatch(/^Request: \d+ bytes, sha256 [0-9a-f]{12}$/u);
    expect(out.at(-1)).toBe("Nothing was sent.");
    // The client may be built, as suggest builds it; what a dry run must never do is ask the model.
    expect(model.calls).toHaveLength(0);
    expect(fs.existsSync("meyar-proposals")).toBe(false);
    expect(snapshot(root)).toEqual(before);
  });

  it("layer off: exits 2 with the layer's message, and calls nothing", async () => {
    fs.writeFileSync("meyar.config.yaml", LAYER_OFF);
    const dir = reportFolder();
    const probe = { made: 0 };
    const model = recorded([COVERABLE]);
    const result = await cli(FROM_FINDING(dir), depsWith(model, probe));
    expect(result.code).toBe(2);
    expect(result.err).toContain("The AI layer is off.");
    expect(probe.made).toBe(0);
    expect(model.calls).toHaveLength(0);
  });

  it("an unusable answer exits 3 and writes only analysis.json", async () => {
    const dir = reportFolder();
    const result = await cli(FROM_FINDING(dir), depsWith(broken("shape")));
    expect(result.code).toBe(3);
    expect(result.out).toContain(
      "The model's answer could not be used. Nothing was written except analysis.json.",
    );
    expect(fs.readdirSync("meyar-proposals")).toEqual(["analysis.json"]);
  });

  it("a check whose measure is not one the engine has is dropped: only analysis.json, with the reason", async () => {
    const dir = reportFolder();
    const answer = { ...COVERABLE, check: { ...CHECK, measure: "sparkle" } };
    const result = await cli(FROM_FINDING(dir), depsWith(recorded([answer])));
    expect(result.code).toBe(0);
    expect(result.out).toContain("Dropped: 1.");
    expect(result.out).toContain("  bad_measure 1");
    expect(result.out).not.toContain("sparkle");
    expect(result.out).not.toContain("Check proposed");
    expect(fs.readdirSync("meyar-proposals")).toEqual(["analysis.json"]);
  });

  it("a check whose id holds a slash is dropped: only analysis.json, and the id is not printed", async () => {
    const dir = reportFolder();
    const answer = { ...COVERABLE, check: { ...CHECK, id: "a/b" } };
    const result = await cli(FROM_FINDING(dir), depsWith(recorded([answer])));
    expect(result.code).toBe(0);
    expect(result.out).toContain("  bad_id 1");
    expect(result.out).not.toContain("a/b");
    expect(fs.readdirSync("meyar-proposals")).toEqual(["analysis.json"]);
  });
});
