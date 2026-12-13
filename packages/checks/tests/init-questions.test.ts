import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { main } from "../src/cli/main.js";
import { detectProject } from "../src/config/detect.js";
import {
  type Answers,
  type Ask,
  buildConfig,
  interview,
  MAX_QUESTIONS,
  openQuestions,
  QUESTIONS,
  renderConfig,
} from "../src/config/init.js";
import type { Area } from "../src/pack/areas.js";
import { AVAILABLE_MODES } from "../src/profile.js";
import { RunError } from "../src/scan/errors.js";

/** Spec 010, FR-001, FR-002 and the contract of `meyar init` (contracts/cli.md): questions read and answered in a chat. */
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A new folder for a project, holding the named folders (android, ios). */
function tempProject(folders: readonly string[] = []): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-questions-"));
  created.push(dir);
  for (const folder of folders) fs.mkdirSync(path.join(dir, folder), { recursive: true });
  return dir;
}

/** Runs the command in this folder and collects what it prints. */
async function run(args: readonly string[], dir: string, ask?: Ask) {
  let out = "";
  let err = "";
  const before = process.cwd();
  process.chdir(dir);
  try {
    const code = await main(args, {
      out: (line) => {
        out += line;
      },
      err: (line) => {
        err += line;
      },
      ...(ask === undefined ? {} : { ask }),
    });
    return { code, out, err };
  } finally {
    process.chdir(before);
  }
}

/** Answers the lines in order, then nobody: the input ends. */
function scripted(replies: readonly string[]): Ask {
  const queue = [...replies];
  return async () => queue.shift() ?? null;
}

const AREAS: readonly Area[] = [
  { id: "search", title: { ar: "بحث", en: "searching in other spellings" }, rules: ["search"] },
  { id: "checkout", title: { ar: "الدفع", en: "VAT, totals, mada" }, rules: ["checkout"] },
];
const areasOf = (): readonly Area[] => AREAS;

/** The eight answers a terminal takes, in order, before the scope question. */
const EIGHT = ["builder", "", "SA", "b2c", "ar en", "mada", "pre_launch", "yes"];

describe("meyar init --questions", () => {
  it("writes nothing, exits 0 and lists the open questions, even with a config file present", async () => {
    const dir = tempProject();
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), "version: 1\n");
    const result = await run(["init", "--questions"], dir);
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out).toContain("--mode <builder|audit>");
    expect(result.out).toContain("--scope <all|later|area ...>");
    expect(result.out).toContain("--confirm-permission");
    expect(fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8")).toBe("version: 1\n");
  });

  it("says Meyar's default when nothing was detected", async () => {
    const result = await run(["init", "--questions"], tempProject());
    expect(result.out).toContain("Meyar's default, nothing was detected");
  });

  it("prints the JSON contract with status, choices, suggestion, why, option and when", async () => {
    const result = await run(["init", "--questions", "--json"], tempProject());
    expect(result.code).toBe(0);
    const body = JSON.parse(result.out) as {
      status: string;
      questions: { id: string; choices: string[] | null; option: string; when: string | null }[];
    };
    expect(body.status).toBe("unanswered");
    const mode = body.questions.find((question) => question.id === "mode");
    expect(mode?.choices).toEqual(["builder", "audit"]);
    expect(mode?.option).toBe("--mode <builder|audit>");
    expect(mode?.when).toBeNull();
  });

  it("leaves out a question an option already answered", async () => {
    const result = await run(
      ["init", "--questions", "--json", "--vat-registered", "yes"],
      tempProject(),
    );
    const body = JSON.parse(result.out) as { questions: { id: string }[] };
    expect(body.questions.map((question) => question.id)).not.toContain("vatRegistered");
  });

  it("lists the audit confirmation last, for audit mode only, and the app question only with an app", async () => {
    const without = JSON.parse(
      (await run(["init", "--questions", "--json"], tempProject())).out,
    ) as {
      questions: { id: string; when: string | null; suggestion: string | null }[];
    };
    const last = without.questions.at(-1);
    expect(last?.id).toBe("permissionConfirmed");
    expect(last?.when).toBe("mode is audit");
    expect(last?.suggestion).toBeNull();
    expect(without.questions.map((question) => question.id)).not.toContain("apps");

    const withApp = JSON.parse(
      (await run(["init", "--questions", "--json"], tempProject(["android"]))).out,
    ) as { questions: { id: string; suggestion: string | null }[] };
    const apps = withApp.questions.find((question) => question.id === "apps");
    expect(apps?.suggestion).toBeNull();
  });

  it("reports answered when every question has an option", async () => {
    const dir = tempProject();
    const result = await run(
      [
        "init",
        "--questions",
        "--json",
        "--mode",
        "builder",
        "--url",
        "http://localhost:3000",
        "--country",
        "SA",
        "--customer",
        "b2c",
        "--language",
        "ar",
        "--payment",
        "mada",
        "--stage",
        "live",
        "--vat-registered",
        "no",
        "--scope",
        "all",
        "--confirm-permission",
      ],
      dir,
    );
    const body = JSON.parse(result.out) as { status: string; questions: unknown[] };
    expect(body.status).toBe("answered");
    expect(body.questions).toEqual([]);
  });

  it("is refused with --json alone, and with --defaults or --force", async () => {
    const dir = tempProject();
    const alone = await run(["init", "--json"], dir);
    expect(alone.code).toBe(2);
    expect(alone.err).toContain("--json goes with --questions.");
    expect((await run(["init", "--questions", "--defaults"], dir)).code).toBe(2);
    expect((await run(["init", "--questions", "--force"], dir)).code).toBe(2);
  });
});

describe("meyar init --defaults", () => {
  it("records the facts that took a default, names them, and leaves scope out", async () => {
    const dir = tempProject();
    const result = await run(["init", "--defaults", "--out", "meyar.config.yaml"], dir);
    expect(result.code).toBe(0);
    const written = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
    expect(written).toContain("unconfirmed:");
    expect(written).toContain("- vat_registered");
    expect(written).not.toMatch(/^scope:/mu);
    expect(result.out).toContain("mode");
    expect(result.out).toContain("meyar init --force");
    expect(result.out).toContain("plain meyar run will ask what to check");
  });

  it("does not record a field an option gave", async () => {
    const dir = tempProject();
    await run(["init", "--defaults", "--mode", "builder", "--vat-registered", "no"], dir);
    const written = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
    expect(written).not.toContain("- mode");
    expect(written).not.toContain("- vat_registered");
    expect(written).toContain("- stage");
  });

  it("writes scope when an option gives it", async () => {
    const dir = tempProject();
    await run(["init", "--defaults", "--scope", "all"], dir);
    expect(fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8")).toMatch(/^scope: all$/mu);
  });

  it("refuses a scope that is not an area of the countries, and names the known ones", async () => {
    const result = await run(["init", "--defaults", "--scope", "no-such-area"], tempProject());
    expect(result.code).toBe(2);
    expect(result.err).toContain("no-such-area");
  });

  it("takes later as an answer: the file has no scope, and nothing counts as taken by default (SC-001)", async () => {
    const dir = tempProject();
    const given =
      "--mode builder --url http://127.0.0.1:4100 --country SA --customer b2c --language ar --payment mada --stage pre_launch --vat-registered yes";
    const result = await run(["init", ...given.split(" "), "--scope", "later"], dir);
    expect(result.code, result.err).toBe(0);
    const file = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
    expect(file).not.toContain("scope:");
    expect(file).toContain("unconfirmed: []");
  });

  it("does not name the audit permission as open once the mode is builder", async () => {
    const result = await run(["init", "--mode", "builder", "--country", "SA"], tempProject());
    expect(result.code).toBe(2);
    expect(`${result.out}${result.err}`).not.toContain("--confirm-permission");
  });

  it("refuses all with an area", async () => {
    const result = await run(
      ["init", "--defaults", "--scope", "all", "--scope", "search"],
      tempProject(),
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain("all goes alone");
  });
});

describe("interview questions", () => {
  it("offers only the modes the run supports", () => {
    const mode = QUESTIONS.find((question) => question.id === "mode");
    expect(mode?.choices).toEqual(AVAILABLE_MODES);
  });

  it("asks scope after the eight answers, with the areas of the countries", async () => {
    const prompts: string[] = [];
    const ask: Ask = async (prompt) => {
      prompts.push(prompt);
      return prompts.length <= EIGHT.length
        ? (EIGHT[prompts.length - 1] ?? null)
        : "search, checkout";
    };
    const answers = await interview(detectProject(tempProject()), {}, ask, areasOf);
    expect(prompts.at(-1)).toContain("search (searching in other spellings)");
    expect(prompts.at(-1)).toContain("checkout (VAT, totals, mada)");
    expect(answers.scope).toEqual(["search", "checkout"]);
  });

  it("takes all as the scope", async () => {
    const answers = await interview(
      detectProject(tempProject()),
      {},
      scripted([...EIGHT, "all"]),
      areasOf,
    );
    expect(answers.scope).toBe("all");
  });

  it("asks again after an empty line or an unknown area, and names the known areas", async () => {
    const answers = await interview(
      detectProject(tempProject()),
      {},
      scripted([...EIGHT, "", "nope", "all"]),
      areasOf,
    );
    expect(answers.scope).toBe("all");
    await expect(
      interview(detectProject(tempProject()), {}, scripted([...EIGHT, "nope", "", "x"]), areasOf),
    ).rejects.toThrow(/nope.*search, checkout|search, checkout/su);
  });

  it("refuses a preset scope with an unknown area, as an error that names the known ones", async () => {
    await expect(
      interview(detectProject(tempProject()), { scope: ["nope"] }, null, areasOf),
    ).rejects.toBeInstanceOf(RunError);
  });

  it("does not ask scope with --defaults, and records nothing as taken", async () => {
    const answers = await interview(detectProject(tempProject()), {}, null, areasOf);
    expect(answers.scope).toBeNull();
    expect(answers.unconfirmed).toEqual([
      "mode",
      "url",
      "countries",
      "customer_type",
      "languages",
      "payment_methods",
      "stage",
      "vat_registered",
    ]);
  });

  it("records no unconfirmed fact for a line a person typed", async () => {
    const answers = await interview(
      detectProject(tempProject()),
      {},
      scripted([...EIGHT, "all"]),
      areasOf,
    );
    expect(answers.unconfirmed).toEqual([]);
  });

  it("names the scope option when the input ends before it", async () => {
    await expect(
      interview(detectProject(tempProject()), {}, scripted(EIGHT), areasOf),
    ).rejects.toThrow("--scope <all|later|area ...>");
  });

  it("keeps every question within MAX_QUESTIONS, the app question counted, the audit consent not", () => {
    const open = openQuestions(detectProject(tempProject(["android"])), {}, areasOf);
    const questions = open.filter((question) => question.when === null);
    expect(questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(questions.length).toBe(10);
  });

  it("writes no scope key when scope was not answered", () => {
    const answers: Answers = {
      mode: "builder",
      url: null,
      countries: ["SA"],
      customerType: "b2c",
      languages: ["ar"],
      paymentMethods: ["mada"],
      stage: "live",
      vatRegistered: false,
      scope: null,
      unconfirmed: ["mode"],
      permissionConfirmed: false,
    };
    const config = buildConfig(answers, "2026-12-13");
    expect(config).not.toHaveProperty("scope");
    expect(config.unconfirmed).toEqual(["mode"]);
  });

  it("writes unconfirmed: [] when every fact was answered, so the file is not taken for an older one", () => {
    const answers: Answers = {
      mode: "builder",
      url: null,
      countries: ["SA"],
      customerType: "b2c",
      languages: ["ar"],
      paymentMethods: ["mada"],
      stage: "live",
      vatRegistered: false,
      scope: null,
      unconfirmed: [],
      permissionConfirmed: false,
    };
    const config = buildConfig(answers, "2026-12-13");
    expect(config.unconfirmed).toEqual([]);
    expect(renderConfig(config, null)).toMatch(/^unconfirmed: \[\]$/mu);
  });
});
