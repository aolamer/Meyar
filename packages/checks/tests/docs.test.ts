import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { AI_DEFAULTS, AI_KEYS, parseAiBlock } from "../src/ai/config.js";
import {
  MAX_FINDINGS_PER_PICTURE,
  MAX_NOTE_CHARS,
  MAX_NOTE_CHARS_NON_OTHER,
} from "../src/ai/schema.js";
import { CATEGORY_NAMES } from "../src/ai/text.js";
import {
  messageAppNotInstalled,
  messageNoDevice,
  messageOnlyPhysical,
} from "../src/android/device.js";
import { AI_OPTIONS, HELP_TEXT, parseCommand } from "../src/cli/args.js";
import { BUILD_CAP_MS } from "../src/ios/helper-build.js";
import { IOS_SCREEN_TABLE, IOS_TEXT_SIZE_TABLE } from "../src/ios/persona.js";
import { REFUSED_SCHEMES, validateLink } from "../src/ios/scheme.js";
import { FIRST_CALL_MS } from "../src/ios/sim.js";
import { IOS_MESSAGE_TEMPLATES } from "../src/ios/types.js";
import { createMcpHandlers } from "../src/mcp/tools.js";
import { loadPack } from "../src/pack/load.js";
import { SCREEN_PRESETS, TEXT_SIZE_PIXELS } from "../src/personas/screens.js";
import { ANDROID_STEP_LIMIT_MS, DEFAULT_ANDROID_MAX_MINUTES } from "../src/run/android.js";
import { DEFAULT_IOS_MAX_MINUTES } from "../src/run/ios.js";
import { AVAILABLE_VERBS, verbsUnavailableOn } from "../src/run/scenario.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const read = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

const DOCS = [
  "README.md",
  "CONTRIBUTING.md",
  "CONTRIBUTING.ar.md",
  path.join("docs", "rule-guide.md"),
  path.join("docs", "android.md"),
  path.join("docs", "ios.md"),
  path.join("docs", "ai.md"),
  path.join("docs", "explore.md"),
  path.join("docs", "dashboard.md"),
  path.join("docs", "tracking.md"),
  path.join("docs", "journeys.md"),
  path.join("docs", "research.md"),
  path.join("agents", "README.md"),
  path.join("examples", "README.md"),
];

/** Things the documents name as not built yet: a command shown to say it does not exist. */
const NOT_BUILT = ["--static"];

/** Every `meyar <command> ...` the document shows, as the words after `meyar`, with placeholders filled. */
function commandsIn(text: string): string[][] {
  const found: string[][] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+#.*$/u, "");
    for (const match of line.matchAll(
      /(?<![\w@-])meyar ((?:init|scenarios|run|inspect|explore|map|pack|skill|mcp|ai|dashboard|proposals|rules|personas|watch|orders)\b[^`|\n]*)/gu,
    )) {
      // A double-quoted value is one word, so `--note "a b c"` is a option and its value.
      const words = ((match[1] as string).match(/"[^"]*"|\S+/gu) ?? []).map((word) =>
        word.startsWith("<") ? "x" : word,
      );
      // Stop at prose: an optional part in brackets, a sentence's end, a dash introducing an aside.
      const end = words.findIndex((word) => /^[[(.,;:—–-]$|^\[/u.test(word) || word.endsWith("."));
      const command = (
        end === -1 ? words : words.slice(0, end + (words[end]?.endsWith(".") ? 1 : 0))
      )
        .map((word) => word.replace(/[.,;:)]+$/u, ""))
        .filter((word) => word !== "");
      if (command.length > 0 && !NOT_BUILT.some((flag) => command.includes(flag)))
        found.push(command);
    }
  }
  return found;
}

describe("commands in the documents", () => {
  for (const file of DOCS) {
    it(`${file} names only commands and options the tool has`, () => {
      const commands = commandsIn(read(file));
      const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
      for (const command of commands) {
        // A bare mention in prose ("meyar map check") names a command; one with options is a whole command.
        const whole = command.some((word) => word === "x" || word.startsWith("--"));
        if (whole) {
          expect(parseCommand(command).command, `${file}: meyar ${command.join(" ")}`).not.toBe(
            "error",
          );
        }
        for (const word of command.filter((w) => w.startsWith("--"))) {
          expect(options.has(word), `${file}: ${word}`).toBe(true);
        }
      }
    });
  }

  it("are found in the first place", () => {
    expect(commandsIn(read("README.md")).length).toBeGreaterThan(5);
    expect(commandsIn(read("CONTRIBUTING.md")).length).toBeGreaterThan(0);
    // The layer's commands are read too, each of the five actions at least once.
    const ai = commandsIn(read("docs", "ai.md")).filter((command) => command[0] === "ai");
    for (const action of Object.keys(AI_OPTIONS)) {
      expect(
        ai.some((command) => command[1] === action),
        action,
      ).toBe(true);
    }
    expect(
      commandsIn(read("docs", "dashboard.md")).some((command) => command[0] === "dashboard"),
    ).toBe(true);
    // The explorer's guide shows whole explore commands, so their options are checked against the parser.
    expect(
      commandsIn(read("docs", "explore.md")).filter(
        (command) => command[0] === "explore" && command.some((word) => word.startsWith("--")),
      ).length,
    ).toBeGreaterThan(1);
  });
});

/** The options that name what a run checks (spec 010, FR-010). `--list` checks nothing, so it names no choice and needs none. */
const CHOICE_OPTIONS = ["--all", "--area", "--scenario", "--rule", "--list"];

/**
 * The runs of the demo store's profile, which saves `scope: all` (spec 010, FR-012). They start in a scratch folder that
 * copies that profile, so they name no choice. Add a line here only when its folder copies the demo's profile.
 */
const SAVED_SCOPE_RUNS = new Set([
  "run http://127.0.0.1:4155",
  "run http://127.0.0.1:4155 --pack sa-commerce",
  "run http://127.0.0.1:4155 --pack ../examples/starter-pack",
]);

/** The documents whose `meyar run` commands are read: code blocks and step lines in Markdown, every line of YAML. */
const RUN_MARKDOWN = [
  "README.md",
  path.join("examples", "README.md"),
  path.join("docs", "android.md"),
  path.join("docs", "ios.md"),
  path.join("docs", "explore.md"),
  path.join("docs", "tracking.md"),
  path.join("docs", "ai.md"),
  path.join("docs", "research.md"),
  ...fs
    .readdirSync(path.join(ROOT, "agents"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join("agents", name)),
  ...fs
    .readdirSync(path.join(ROOT, "plugins", "meyar", "skills", "check"), {
      recursive: true,
      encoding: "utf8",
    })
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join("plugins", "meyar", "skills", "check", name)),
];
const RUN_YAML = [
  ...fs
    .readdirSync(path.join(ROOT, "examples", "ci"))
    .filter((name) => name.endsWith(".yml"))
    .map((name) => path.join("examples", "ci", name)),
  path.join("examples", "starter-pack", "pack.yaml"),
];

/** The words after `meyar` of each `meyar run` line a document shows as a command; prose after the command is cut off. */
function runCommandsIn(text: string, markdown: boolean): string[][] {
  const found: string[][] = [];
  let fenced = false;
  for (const raw of text.split("\n")) {
    if (raw.trimStart().startsWith("```")) {
      fenced = !fenced;
      continue;
    }
    const line = raw.replace(/\s+#.*$/u, "");
    // Markdown: a line in a code block, or a list item that begins with the command ("9. `meyar run ...`").
    const isCommand = markdown
      ? fenced || /^\s*(?:\d+\.|[-*])\s+`?(?:npx\s+)?meyar run\b/u.test(line)
      : true;
    const match = isCommand ? /(?<![\w@-])meyar (run\b.*)$/u.exec(line.replace(/`/gu, "")) : null;
    if (match === null) continue;
    const words = ((match[1] as string).match(/"[^"]*"|\S+/gu) ?? []).map((word) =>
      word.startsWith("<") ? "x" : word,
    );
    const end = words.findIndex((word) => /^[[(.,;:—–-]$|^\[/u.test(word) || /[.:]$/u.test(word));
    const command = (end === -1 ? words : words.slice(0, end + 1))
      .map((word) => word.replace(/[.,;:)]+$/u, ""))
      .filter((word) => word !== "");
    found.push(command);
  }
  return found;
}

/** The message for a run line that names no choice and is not a saved-scope run, or null when it is fine (FR-010). */
function missingChoice(file: string, command: readonly string[]): string | null {
  if (command.some((word) => CHOICE_OPTIONS.includes(word))) return null;
  if (SAVED_SCOPE_RUNS.has(command.join(" "))) return null;
  return `${file}: "meyar ${command.join(" ")}" names no choice. Add --all, --area <id>, --scenario <id> or --rule <id>, or save scope in meyar.config.yaml (a demo folder that saves scope is listed in SAVED_SCOPE_RUNS).`;
}

describe("every meyar run a document shows names what it checks", () => {
  it("is read from the documents, and the test can fail on a line with no choice", () => {
    const made = runCommandsIn("```bash\nnpx meyar run https://your-store.example\n```", true);
    expect(made).toEqual([["run", "https://your-store.example"]]);
    expect(missingChoice("made-up.md", made[0] as string[])).toContain("made-up.md");
    expect(missingChoice("made-up.md", made[0] as string[])).toContain(
      '"meyar run https://your-store.example"',
    );
    expect(
      missingChoice("made-up.md", ["run", "https://your-store.example", "--area", "checkout"]),
    ).toBeNull();
    expect(missingChoice("made-up.md", ["run", "--list"])).toBeNull();
  });

  it("finds the runs in the documents, the examples and the skill", () => {
    expect(runCommandsIn(read("README.md"), true).length).toBeGreaterThan(3);
    expect(
      runCommandsIn(read("plugins", "meyar", "skills", "check", "SKILL.md"), true).length,
    ).toBeGreaterThan(0);
  });

  for (const file of [...RUN_MARKDOWN, ...RUN_YAML]) {
    it(`${file}: every run names a choice, and the tool parses it`, () => {
      const commands = runCommandsIn(read(file), file.endsWith(".md"));
      for (const command of commands) {
        expect(parseCommand(command).command, `${file}: meyar ${command.join(" ")}`).not.toBe(
          "error",
        );
        expect(missingChoice(file, command)).toBeNull();
      }
    });
  }
});

describe("the README", () => {
  it("lists every rule of the bundled pack, and no other", () => {
    const rules = fs
      .readdirSync(path.join(ROOT, "packs", "sa-commerce", "rules"))
      .map((file) => file.replace(/\.yaml$/u, ""))
      .sort();
    const text = read("README.md");
    const section = text.slice(
      text.indexOf("## The rules so far"),
      text.indexOf("## What Meyar will not do"),
    );
    const mentioned = [...section.matchAll(/`([a-z]+\.[a-z-]+)`/gu)]
      .map((m) => m[1] as string)
      .sort();
    expect(mentioned).toEqual(rules);
    expect(section).toContain(`holds ${rules.length === 17 ? "seventeen" : "NUMBER"} rules`);
  });

  it("says what the demo run prints, as it is printed", () => {
    const text = read("README.md");
    const catalogue = fs.readFileSync(
      path.join(ROOT, "packs", "sa-commerce", "rules", "checkout.vat.yaml"),
      "utf8",
    );
    const title = (parse(catalogue) as { title: { en: string } }).title.en;
    expect(text).toContain(`checkout.vat [blocker]  ${title}`);
    expect(text).toContain("measured 12.45 SAR, expected 10.83 SAR");
  });

  it("states the version it describes and the five results", () => {
    const text = read("README.md");
    const version = (JSON.parse(read("packages", "checks", "package.json")) as { version: string })
      .version;
    expect(text).toContain(`npx @aolamer/meyar@${version}`);
    for (const result of ["pass", "fail", "not applicable", "could not test", "map stale"]) {
      expect(text, result).toMatch(new RegExp(`\\|\\s*${result}\\s*\\|`, "u"));
    }
  });
});

describe("the animation in the README", () => {
  const svg = (name: string): string => read("docs", "media", name);
  const animated = svg("how-it-works.svg");

  it("is shown from files that exist, with a still one for people who asked for less motion", () => {
    const readme = read("README.md");
    expect(readme).toContain('srcset="docs/media/how-it-works-still.svg"');
    expect(readme).toContain('media="(prefers-reduced-motion: reduce)"');
    expect(readme).toContain('src="docs/media/how-it-works.svg"');
    expect(readme).toMatch(/<img [^>]*\balt="[^"]{40,}"/u);
    // GitHub shows an image with its own styles but runs no script and loads no other file.
    for (const name of ["how-it-works.svg", "how-it-works-still.svg"]) {
      expect(svg(name), name).not.toMatch(/<script|href=|@import|url\((?!#)/iu);
    }
    expect(svg("how-it-works-still.svg")).toMatch(/\*\{animation-delay:-[\d.]+s!important/u);
  });

  it("is what its script makes, so an edit to one is not forgotten in the other", () => {
    const run = spawnSync(process.execPath, ["docs/media/build-how-it-works.mjs", "--check"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });

  it("shows the commands and the numbers the tool prints, and no command it does not have", () => {
    const shown = [...animated.matchAll(/\$ npx meyar ([^<]+)</gu)].map((m) =>
      (m[1] as string).trim().split(/\s+/u),
    );
    // The journey is: init, map check, propose, approve, run (it fails), run again (it passes).
    expect(shown.map((words) => words[0])).toEqual([
      "init",
      "map",
      "scenarios",
      "scenarios",
      "run",
      "run",
    ]);
    for (const words of shown) {
      expect(parseCommand(words).command, `meyar ${words.join(" ")}`).not.toBe("error");
    }
    // The failing run and the fixed run of the demo store, as the README shows the first one.
    for (const text of [
      "13 passed, 1 failed, 1 not applicable,",
      "0 could not test, 0 map stale · score 91",
      "14 passed, 0 failed, 1 not applicable,",
      "0 could not test, 0 map stale · score 100",
      "measured 12.45 SAR, expected 10.83 SAR (within 0.05)",
      "VAT is 15% and equals the total × 15 ÷ 115",
    ]) {
      expect(animated, text).toContain(text);
    }
    expect(read("README.md")).toContain(
      "13 passed, 1 failed, 1 not applicable, 0 could not test, 0 map stale · score 91",
    );
  });

  it("lists every rule of the bundled pack in its run, and no other", () => {
    const rules = fs
      .readdirSync(path.join(ROOT, "packs", "sa-commerce", "rules"))
      .map((file) => file.replace(/\.yaml$/u, ""))
      .sort();
    const ledger = [...animated.matchAll(/>([a-z]+\.[a-z-]+)<\/tspan>/gu)].map(
      (m) => m[1] as string,
    );
    const shown = [...new Set(ledger)].filter((id) =>
      /^(?:arabic|catalogue|checkout|payments|search|trust)\./u.test(id),
    );
    // checkout.vat is named again in the finding and in the second run; the ledger names each once. The
    // recording predates the two signal rules of spec 008, which count over every journey.
    expect(shown.sort()).toEqual(rules.filter((id) => !id.startsWith("signals.")));
  });
});

describe("scenarios and examples in the README", () => {
  const readme = read("README.md");
  const between = (from: string, to: string): string =>
    readme.slice(readme.indexOf(from), readme.indexOf(to));
  const scenarios = between("## Scenarios", "## Examples");
  const examples = between("## Examples", "## How a result is decided");

  it("lists every journey the bundled pack ships, and no other", () => {
    const shipped = fs
      .readdirSync(path.join(ROOT, "packs", "sa-commerce", "scenarios"))
      .map((file) => file.replace(/\.yaml$/u, ""))
      .sort();
    const table = scenarios.slice(0, scenarios.indexOf("A journey is a list of steps"));
    const mentioned = [...table.matchAll(/^\| `([a-z-]+)`/gmu)].map((m) => m[1] as string).sort();
    expect(mentioned).toEqual(shipped);
    expect(table).toContain(`ships ${shipped.length === 8 ? "eight" : "NUMBER"}`);
  });

  it("names, for each journey, the rules it feeds, and every rule is fed by one of them", () => {
    const rules = fs
      .readdirSync(path.join(ROOT, "packs", "sa-commerce", "rules"))
      .map((file) => file.replace(/\.yaml$/u, ""))
      // trust.returns is read from the served HTML; no journey is needed for it. The signal rules count
      // over every journey, so no one journey feeds them.
      .filter((id) => id !== "trust.returns" && !id.startsWith("signals."))
      .sort();
    const table = scenarios.slice(0, scenarios.indexOf("A journey is a list of steps"));
    const fed = [...table.matchAll(/`([a-z]+\.[a-z-]+)`/gu)].map((m) => m[1] as string);
    expect([...new Set(fed)].sort()).toEqual(rules);
  });

  it("describes every step the engine runs, and only those", () => {
    const table = scenarios.slice(
      scenarios.indexOf("A journey is a list of steps"),
      scenarios.indexOf("### Approving them"),
    );
    const named = [...table.matchAll(/^\| `([a-z_]+)/gmu)].map((m) => m[1] as string).sort();
    expect(named).toEqual([...AVAILABLE_VERBS].sort());
  });

  it("shows the journey of examples/journeys, step for step", () => {
    const block = /```yaml\n([\s\S]*?)```/u.exec(scenarios)?.[1] ?? "";
    const shown = parse(block) as { scenarios: { id: string; steps: unknown[] }[] };
    const file = parse(read("examples", "journeys", "full-checkout.yaml")) as typeof shown;
    expect(shown.scenarios[0]?.id).toBe("full-checkout");
    expect(shown).toEqual({
      ...file,
      scenarios: [{ ...file.scenarios[0], title: expect.any(String) }],
    });
  });

  it("gives every folder of examples/ a row, and every row's link a folder", () => {
    const folders = fs
      .readdirSync(path.join(ROOT, "examples"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const folder of folders) expect(examples, folder).toContain(`(examples/${folder})`);
    for (const link of examples.matchAll(/\]\((examples\/[^)#\s]+)\)/gu)) {
      expect(fs.existsSync(path.join(ROOT, link[1] as string)), link[1]).toBe(true);
    }
  });
});

describe("the examples", () => {
  it("print what examples/README.md says they print", () => {
    const text = read("examples", "README.md");
    expect(text).toContain("measured 22.20 SAR, expected 19.30 SAR");
    expect(text).toContain("measured 25.00 SAR, expected at most 50.00 SAR");
  });

  it("run the same commands the CI example does", () => {
    const workflow = parse(read("examples", "ci", "github-actions.yml")) as {
      jobs: Record<string, { steps: { run?: string; with?: { path?: string } }[] }>;
    };
    const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);
    const run = steps.find((step) => step.run?.includes("npx meyar run"));
    const reportDir = /--report-dir (\S+)/u.exec(run?.run ?? "")?.[1];
    expect(reportDir).toBeDefined();
    // The folder the report is written to is the folder that is kept.
    expect(steps.some((step) => step.with?.path === reportDir)).toBe(true);
    const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
    for (const command of commandsIn(read("examples", "ci", "github-actions.yml"))) {
      expect(parseCommand(command).command, command.join(" ")).not.toBe("error");
      for (const word of command.filter((w) => w.startsWith("--")))
        expect(options.has(word)).toBe(true);
    }
  });
});

describe("the Android CI example", () => {
  const file = read("examples", "ci", "github-actions-android.yml");

  it("keeps the folder Meyar writes to, and uses only flags that exist", () => {
    const workflow = parse(file) as {
      jobs: Record<string, { steps: { with?: { path?: string; script?: string } }[] }>;
    };
    const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);
    const script = steps.find((step) => step.with?.script?.includes("npx meyar run"))?.with?.script;
    const reportDir = /--report-dir (\S+)/u.exec(script ?? "")?.[1];
    expect(reportDir).toBeDefined();
    expect(steps.some((step) => step.with?.path === reportDir)).toBe(true);
    const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
    for (const command of commandsIn(file)) {
      for (const word of command.filter((w) => w.startsWith("--"))) {
        expect(options.has(word), word).toBe(true);
      }
    }
  });

  it("installs the app before Meyar runs, and names the emulator image the proof uses", () => {
    const script = /script: \|\n([\s\S]*?)\n\n/u.exec(file)?.[1] ?? "";
    expect(script.indexOf("adb install")).toBeGreaterThanOrEqual(0);
    expect(script.indexOf("adb install")).toBeLessThan(script.indexOf("meyar run"));
    expect(file).toMatch(/api-level: 36/u);
  });
});

describe("the Android documents say what the code does", () => {
  const doc = read("docs", "android.md");
  const readme = read("README.md");
  const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
  const enabled = pack.rules
    .filter((rule) => rule.appliesTo.platforms.includes("android"))
    .map((rule) => rule.id)
    .sort();
  // The two signal rules (spec 008) read the page's calls and console, which only a browser has.
  const others = pack.rules
    .filter((rule) => !rule.appliesTo.platforms.includes("android"))
    .filter((rule) => !rule.id.startsWith("signals."))
    .map((rule) => rule.id)
    .sort();
  const COUNT_WORDS: Record<number, string> = { 4: "four", 11: "eleven" };

  it("names the rules enabled for Android as the pack marks them, and the others as not applicable", () => {
    const paragraph = /The rules enabled for Android are([\s\S]*?)The four others/u.exec(doc)?.[1];
    expect(paragraph, "the paragraph that lists the rules enabled for Android").toBeDefined();
    const named = [...(paragraph ?? "").matchAll(/`([a-z]+\.[a-z-]+)`/gu)].map((m) => m[1]).sort();
    expect(named).toEqual(enabled);
    for (const id of others) expect(doc, id).toContain(`\`${id}\``);
    expect(doc).toContain(`the ${COUNT_WORDS[enabled.length]} that the bundled`);
    expect(doc).toContain(`The ${COUNT_WORDS[others.length]} others`);
    expect(readme).toContain(
      `${COUNT_WORDS[enabled.length]?.replace(/^./u, (c) => c.toUpperCase())} of these rules`,
    );
  });

  it("gives the time cap and the step limit the code has", () => {
    expect(doc).toContain(`The time cap is ${DEFAULT_ANDROID_MAX_MINUTES} minutes by default`);
    expect(doc).toContain(`Each step is limited to ${ANDROID_STEP_LIMIT_MS / 1000} seconds`);
    expect(parseCommand(["run", "--platform", "android", "--max-minutes", "120"]).command).toBe(
      "run",
    );
    expect(parseCommand(["run", "--platform", "android", "--max-minutes", "121"]).command).toBe(
      "error",
    );
  });

  it("lists the exit codes the command returns, and no other", () => {
    const codes = [...doc.matchAll(/^\| (\d+)\s+\|/gmu)].map((m) => m[1]);
    expect(codes).toEqual(["0", "1", "2"]);
  });

  it("quotes the messages of a run that cannot start as the code words them", () => {
    const spans = [...doc.matchAll(/`([^`\n]+)`/gu)].map((m) =>
      (m[1] as string).replace(/ \.\.\.$/u, ""),
    );
    for (const message of [
      messageNoDevice(),
      messageOnlyPhysical(),
      messageAppNotInstalled("dev.meyar.demo.store", "emulator-5554"),
    ]) {
      expect(
        spans.some((span) => span.length > 40 && message.startsWith(span)),
        message,
      ).toBe(true);
    }
  });

  it("uses only flags that mean something on Android, and refuses the ones the page says it refuses", () => {
    expect(
      parseCommand(["run", "--platform", "android", "--serial", "emulator-5554"]).command,
    ).toBe("run");
    expect(parseCommand(["inspect", "--platform", "android", "--open", "product"]).command).toBe(
      "android-inspect",
    );
    expect(parseCommand(["map-check", "--platform", "android"]).command).toBe("android-map-check");
    for (const flag of ["--no-sandbox", "--headed"]) {
      expect(parseCommand(["run", "--platform", "android", flag]).command, flag).toBe("error");
    }
    // --serial means nothing on the web.
    expect(parseCommand(["run", "https://shop.example", "--serial", "emulator-5554"]).command).toBe(
      "error",
    );
  });

  it("says the app cannot search or press a consent banner, and no other verb is missing", () => {
    expect(doc).toContain("It cannot search");
    const steps = AVAILABLE_VERBS.map((verb) => ({
      verb,
      target: null,
      page: null,
      variant: null,
    }));
    expect(verbsUnavailableOn("android", steps)).toEqual([
      "search",
      "consent",
      "open_item",
      "choose",
      "open_cart",
      "set_quantity",
      "remove_from_cart",
      "apply_coupon",
      "press",
      "switch_language",
      "back",
    ]);
  });
});

describe("the iOS documents say what the code does", () => {
  const doc = read("docs", "ios.md");
  const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
  const enabled = pack.rules
    .filter((rule) => rule.appliesTo.platforms.includes("ios"))
    .map((rule) => rule.id)
    .sort();
  // The two signal rules (spec 008) read the page's calls and console, which only a browser has.
  const others = pack.rules
    .filter((rule) => !rule.appliesTo.platforms.includes("ios"))
    .filter((rule) => !rule.id.startsWith("signals."))
    .map((rule) => rule.id)
    .sort();
  const COUNT_WORDS: Record<number, string> = { 4: "four", 11: "eleven" };
  const UUID = "5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6";

  /** The cells of the table whose header line starts with `header`, each trimmed; the separator line is skipped. */
  const tableAfter = (header: string): string[][] => {
    const lines = doc.split("\n");
    const start = lines.findIndex((line) => line.startsWith(header));
    expect(start, header).toBeGreaterThanOrEqual(0);
    const rows: string[][] = [];
    for (const line of lines.slice(start + 2)) {
      if (!line.startsWith("|")) break;
      rows.push(
        line
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim().replace(/\s+/gu, " ")),
      );
    }
    return rows;
  };

  it("names the helper's routes, and only those, as the Swift source registers them", () => {
    const source = read("helper-ios", "Sources", "MeyarHelper", "Routes.swift");
    const registered = new Set(
      [...source.matchAll(/case \("(GET|POST)", "(\/[a-z-]+)"\):/gu)].map((m) => `${m[1]} ${m[2]}`),
    );
    expect(registered.size).toBe(11);
    const named = new Set(
      [...doc.matchAll(/`((?:GET|POST) \/[a-z-]+)`/gu)].map((m) => m[1] as string),
    );
    expect([...named].sort()).toEqual([...registered].sort());
  });

  it("lists the refused schemes, and they are the ones the link check refuses even when declared", () => {
    // The sentence wraps across lines in the document, so the match runs on the text with its white space collapsed.
    const sentence =
      /Meyar refuses these schemes[^.]*\./u.exec(doc.replace(/\s+/gu, " "))?.[0] ?? "";
    const named = [...sentence.matchAll(/`([a-z-]+)`/gu)].map((m) => m[1] as string);
    expect(named.sort()).toEqual([...REFUSED_SCHEMES].sort());
    for (const scheme of REFUSED_SCHEMES) {
      const check = validateLink(`${scheme}://example`, [scheme]);
      expect(check.ok, scheme).toBe(false);
      expect(check.ok ? "" : check.reason, scheme).toBe("refused_scheme");
    }
  });

  it("prints the text-size table and the screen table the code has", () => {
    expect(tableAfter("| Text size (persona)")).toEqual(
      Object.entries(IOS_TEXT_SIZE_TABLE).map(([text, row]) => [
        text,
        row.category,
        String(row.points),
      ]),
    );
    expect(tableAfter("| Preset")).toEqual(
      IOS_SCREEN_TABLE.map((row) => [
        row.preset,
        `${row.width} x ${row.height}`,
        String(row.scale),
        row.device,
        row.deviceClass,
      ]),
    );
  });

  it("gives the time cap, the build cap, the first-call cap and the exit codes the code has", () => {
    expect(doc).toContain(`The time cap is ${DEFAULT_IOS_MAX_MINUTES} minutes by default`);
    expect(doc).toContain(`its own cap of ${BUILD_CAP_MS / 60_000} minutes`);
    expect(doc).toContain(`within ${FIRST_CALL_MS / 1000} seconds`);
    expect(parseCommand(["run", "--platform", "ios", "--max-minutes", "120"]).command).toBe("run");
    expect(parseCommand(["run", "--platform", "ios", "--max-minutes", "121"]).command).toBe(
      "error",
    );
    const codes = [...doc.matchAll(/^\| (\d+)\s+\|/gmu)].map((m) => m[1]);
    expect(codes).toEqual(["0", "1", "2"]);
    // A refusal to start is an IosRunError, and it exits 2 (cli/main.ts).
    expect(read("packages", "checks", "src", "cli", "main.ts")).toMatch(
      /instanceof IosRunError[\s\S]{0,200}?return 2;/u,
    );
  });

  it("uses only commands and flags that parse on iOS, and refuses the ones the page says it refuses", () => {
    expect(parseCommand(["run", "--platform", "ios", "--udid", UUID]).command).toBe("run");
    expect(
      parseCommand(["inspect", "--platform", "ios", "--open", "meyardemo://home"]).command,
    ).not.toBe("error");
    expect(parseCommand(["map-check", "--platform", "ios"]).command).not.toBe("error");
    expect(parseCommand(["scenarios", "propose", "--platform", "ios"]).command).not.toBe("error");
    expect(parseCommand(["helper", "build"]).command).not.toBe("error");
    expect(parseCommand(["run", "https://shop.example", "--platform", "ios"]).command).toBe(
      "error",
    );
    for (const flag of ["--no-sandbox", "--headed", "--serial", "emulator-5554"]) {
      expect(parseCommand(["run", "--platform", "ios", flag]).command, flag).toBe("error");
    }
  });

  it("quotes every message a run that cannot start prints, as the code words it", () => {
    for (const template of Object.values(IOS_MESSAGE_TEMPLATES)) {
      expect(doc, template).toContain(template);
    }
    const args = read("packages", "checks", "src", "cli", "args.ts");
    for (const message of [
      "An iOS run takes no address. The app is named by ios.app.",
      "--no-sandbox and --headed have no meaning on iOS.",
      "--serial is the Android emulator flag and does not apply to iOS.",
    ]) {
      expect(doc, message).toContain(message);
      expect(args, message).toContain(message);
    }
    expect(doc).toContain(
      "The slot <name> in the ios part of the map uses the scheme <scheme>, which Meyar will not open.",
    );
    expect(read("packages", "checks", "src", "run", "ios.ts")).toContain(
      "in the ios part of the map uses the scheme",
    );
    expect(doc).toContain(
      "Journey <id> needs the slot <name>, which the ios part of the map does not define.",
    );
    expect(read("packages", "checks", "src", "cli", "resolve.ts")).toContain(
      "part of the map does not define.",
    );
    expect(doc).toContain(
      "was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform ios",
    );
    expect(read("packages", "checks", "src", "run", "scenario.ts")).toContain(
      "was changed after it was approved.",
    );
  });

  it("names the rules enabled for iOS as the pack marks them, and the others as not applicable", () => {
    const paragraph = /The rules enabled for iOS are([\s\S]*?)The four others/u.exec(doc)?.[1];
    expect(paragraph, "the paragraph that lists the rules enabled for iOS").toBeDefined();
    const named = [...(paragraph ?? "").matchAll(/`([a-z]+\.[a-z-]+)`/gu)].map((m) => m[1]).sort();
    expect(named).toEqual(enabled);
    for (const id of others) expect(doc, id).toContain(`\`${id}\``);
    expect(doc).toContain(`the ${COUNT_WORDS[enabled.length]} that the bundled`);
    expect(doc).toContain(`The ${COUNT_WORDS[others.length]} others`);
  });
});

describe("links between the documents", () => {
  for (const file of DOCS) {
    it(`${file}: every relative link points at a file that exists`, () => {
      const dir = path.dirname(path.join(ROOT, file));
      for (const link of read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/gu)) {
        const target = link[1] as string;
        if (/^[a-z]+:/u.test(target)) continue;
        expect(fs.existsSync(path.resolve(dir, target)), `${file} -> ${target}`).toBe(true);
      }
    });
  }
});

describe("CONTRIBUTING in two languages", () => {
  const english = read("CONTRIBUTING.md");
  const arabic = read("CONTRIBUTING.ar.md");

  it("point at each other and are written in their language", () => {
    expect(english).toContain("(CONTRIBUTING.ar.md)");
    expect(arabic).toContain("(CONTRIBUTING.md)");
    expect(arabic.match(/\p{Script=Arabic}/gu)?.length ?? 0).toBeGreaterThan(1000);
    expect(english.match(/\p{Script=Arabic}/gu)?.length ?? 0).toBeLessThan(40);
  });

  it("give the same setup commands, the same files to touch and the same list of what a change must not do", () => {
    const codes = (text: string): string[] =>
      [
        ...[...text.matchAll(/`([^`\n]+)`/gu)].map((m) => m[1] as string),
        // And the commands in a fenced block, one to a line, without a trailing comment.
        ...text.split("\n").map((line) => line.replace(/\s+#.*$/u, "").trim()),
      ]
        .filter((code) =>
          /^(npm |npx |packages\/|packs\/|fixtures\/|tests\/|specs\/|docs\/|\.specify)/u.test(code),
        )
        .sort();
    const shared = codes(english).filter((code) => codes(arabic).includes(code));
    // Whatever the English names to run or edit, the Arabic names too.
    for (const code of [
      "npm run typecheck",
      "npm run lint",
      "npm test",
      "npx playwright install chromium",
      "tests/e2e/rule-groups.test.ts",
      "fixtures/demo-store/src/switches.ts",
      "specs/002-qa-toolkit/contracts/demo-store.md",
      "docs/rule-guide.md",
    ]) {
      expect(shared, code).toContain(code);
    }
    const bullets = (text: string): number => {
      const section = text.slice(
        text.search(/## (What a change must not do|ما لا يجوز)/u),
        text.search(/## (Commits and pull|الإيداعات)/u),
      );
      return section.split("\n").filter((line) => line.startsWith("- **")).length;
    };
    expect(bullets(english)).toBeGreaterThan(5);
    expect(bullets(arabic)).toBe(bullets(english));
  });

  it("name the principles of the constitution that exist", () => {
    const constitution = read(".specify", "memory", "constitution.md");
    expect(fs.existsSync(path.join(ROOT, ".specify", "memory", "constitution.md"))).toBe(true);
    expect(constitution).toContain("Never Buy by Accident");
    expect(english).toContain(".specify/memory/constitution.md");
  });
});

describe("the CI workflow", () => {
  const workflow = parse(read(".github", "workflows", "ci.yml")) as {
    on: Record<string, unknown>;
    jobs: Record<
      string,
      {
        strategy: { matrix: { os: string[] } };
        steps: { run?: string; with?: Record<string, unknown>; uses?: string }[];
      }
    >;
  };

  it("runs on a push to every branch, on a pull request and when the release calls it", () => {
    // It ran only on main and on branches named like a spec (`0*-*`): a branch of another name landed with no run on
    // Windows and no extension build. Every branch runs it now, so a branch can be read green before it lands.
    expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "push", "workflow_call"]);
    expect(workflow.on.push).toEqual({ branches: ["**"] });
  });

  it("runs the gate on Ubuntu and on Windows, and the extension on both", () => {
    for (const job of ["check", "extension"]) {
      expect(workflow.jobs[job]?.strategy.matrix.os).toEqual(["ubuntu-latest", "windows-latest"]);
    }
    const commands = (job: string): string[] =>
      (workflow.jobs[job]?.steps ?? []).flatMap((step) =>
        step.run === undefined ? [] : [step.run],
      );
    expect(commands("check")).toEqual(
      expect.arrayContaining(["npm ci", "npm run typecheck", "npm run lint", "npm test"]),
    );
    expect(commands("check").some((run) => run.includes("playwright install"))).toBe(true);
    expect(commands("extension")).toEqual(expect.arrayContaining(["npm ci", "npm run mcpb"]));
    expect(workflow.on).toHaveProperty("pull_request");
  });

  it("uses the Node major the package needs, and scripts that exist", () => {
    const engines = JSON.parse(read("package.json")) as {
      engines: { node: string };
      scripts: Record<string, string>;
    };
    const major = engines.engines.node.match(/(\d+)/u)?.[1];
    for (const job of Object.values(workflow.jobs)) {
      const setup = job.steps.find((step) => step.uses?.startsWith("actions/setup-node"));
      expect(String(setup?.with?.["node-version"])).toBe(major);
    }
    for (const script of ["typecheck", "lint", "test", "mcpb"])
      expect(engines.scripts).toHaveProperty(script);
  });

  it("keeps Unix line endings on every platform", () => {
    expect(read(".gitattributes")).toMatch(/^\* text=auto eol=lf$/mu);
  });
});

/** A heading's section: from its line to the next heading of the same or a higher level (`##` or `###`). */
function sectionOf(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  expect(start, `the heading ${heading}`).toBeGreaterThanOrEqual(0);
  const level = heading.match(/^#+/u)?.[0].length ?? 2;
  const rest = text.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `, "u"));
  return next === -1 ? rest : rest.slice(0, next);
}

/** The text with every run of white space as one space, so a phrase cut by a line break is still found. */
const flat = (text: string): string => text.replace(/\s+/gu, " ");

const NUMBER_WORDS: Readonly<Record<number, string>> = {
  3: "three",
  4: "four",
  5: "five",
  6: "six",
  7: "seven",
  8: "eight",
  9: "nine",
  10: "ten",
  11: "eleven",
  12: "twelve",
  13: "thirteen",
  14: "fourteen",
  16: "sixteen",
  17: "seventeen",
  21: "twenty-one",
  23: "twenty-three",
};

describe("docs/ai.md says what the code does", () => {
  const ai = read("docs", "ai.md");

  it("lists the keys of the ai block, and no other", () => {
    const block = sectionOf(ai, "## The `ai` block");
    const keys = [...block.matchAll(/^\|\s*`([a-z_]+)`\s*\|/gmu)].map((m) => m[1] as string);
    expect(keys.sort()).toEqual([...AI_KEYS].sort());
  });

  it("gives the default and the range of each cap as the loader has them", () => {
    const block = sectionOf(ai, "## The `ai` block");
    const base = {
      enabled: true,
      interface: "chat",
      model: "m",
      where: "local",
      base_url: "http://127.0.0.1:11434/v1",
    };
    expect(parseAiBlock(base, "en").ok).toBe(true);
    const accepted = (key: string, value: number): boolean =>
      parseAiBlock({ ...base, [key]: value }, "en").ok;
    const caps = [
      ["max_images", AI_DEFAULTS.maxImages],
      ["max_minutes", AI_DEFAULTS.maxMinutes],
      ["max_image_kb", AI_DEFAULTS.maxImageKb],
    ] as const;
    for (const [key, fallback] of caps) {
      let low = Number.NaN;
      let high = Number.NaN;
      for (let value = 0; value <= 6000; value += 1) {
        if (!accepted(key, value)) continue;
        if (Number.isNaN(low)) low = value;
        high = value;
      }
      const row = block.split("\n").find((line) => line.startsWith(`| \`${key}\``)) ?? "";
      expect(row, key).toMatch(new RegExp(`\\|\\s*${fallback}\\s*\\|`, "u"));
      expect(flat(row), key).toContain(`${low} to ${high}`);
    }
  });

  it("names the categories as the findings file has them, with the words the report shows", () => {
    const review = sectionOf(ai, "### `meyar ai review`");
    const rows = [...review.matchAll(/^\|\s*`([a-z_]+)`\s*\|\s*([^|]+?)\s*\|/gmu)].map(
      (m) => [m[1] as string, m[2] as string] as const,
    );
    expect(rows.map(([id]) => id).sort()).toEqual(Object.keys(CATEGORY_NAMES).sort());
    for (const [id, shown] of rows) {
      expect(shown, id).toBe(CATEGORY_NAMES[id as keyof typeof CATEGORY_NAMES].en);
    }
  });

  it("gives the limits on what a model's answer may hold", () => {
    const hostile = flat(sectionOf(ai, "## What stops a hostile model"));
    expect(hostile).toContain(`it is cut at ${MAX_NOTE_CHARS} characters`);
    expect(hostile).toContain(`(${MAX_NOTE_CHARS_NON_OTHER} for every category but "other")`);
    expect(hostile).toContain(
      `No more than ${NUMBER_WORDS[MAX_FINDINGS_PER_PICTURE] ?? "NUMBER"} findings are kept for one picture`,
    );
  });

  for (const action of Object.keys(AI_OPTIONS) as (keyof typeof AI_OPTIONS)[]) {
    it(`names the options of meyar ai ${action}, and no other`, () => {
      const section = sectionOf(ai, `### \`meyar ai ${action}\``);
      const named = new Set(section.match(/(?<![\w-])--[a-z][a-z-]*/gu));
      expect([...named].sort()).toEqual(AI_OPTIONS[action].map((name) => `--${name}`).sort());
    });
  }

  it("has an exit-code row for every ai command, with the columns 0, 2 and 3", () => {
    const table = sectionOf(ai, "## Exit codes");
    expect(table).toMatch(/^\|\s*Command\s*\|\s*0\s*\|\s*2\s*\|\s*3\s*\|$/mu);
    for (const action of Object.keys(AI_OPTIONS)) {
      expect(table, action).toMatch(new RegExp(`^\\|\\s*\`ai ${action}\`\\s*\\|`, "mu"));
    }
  });

  it("gives the screens and the text sizes of a persona as the code has them", () => {
    const text = flat(ai);
    for (const [name, screen] of Object.entries(SCREEN_PRESETS)) {
      expect(text, name).toContain(
        `\`${name}\` (${screen.width} by ${screen.height} at ${screen.scale}x)`,
      );
    }
    const sizes = TEXT_SIZE_PIXELS;
    expect(text).toContain(
      `${sizes.small}, ${sizes.normal}, ${sizes.large} or ${sizes.largest} pixels`,
    );
  });

  it("states that naming a hosted model is the consent, here and in the README", () => {
    expect(flat(ai)).toContain("Naming a hosted model in the block is your confirmation");
    expect(flat(read("README.md"))).toContain("naming it is your confirmation");
  });

  it("names the two tools of the MCP server that touch the layer, and agents/README.md all of its tools", () => {
    const handlers = createMcpHandlers({
      projectDir: path.join(ROOT, "fixtures", "demo-store"),
      version: "0.0.0",
      run: async () => ({ code: 0, out: "", err: "" }),
    });
    const names = handlers.tools.map((tool) => tool.name);
    const touching = names.filter((name) => /_ai_|proposals/u.test(name));
    expect(touching.sort()).toEqual(["meyar_ai_status", "meyar_proposals_list"]);
    for (const name of touching) expect(ai, name).toContain(`\`${name}\``);
    const agents = read("agents", "README.md");
    for (const name of names) expect(agents, name).toContain(`\`${name}\``);
    expect(flat(agents)).toContain(`It has ${NUMBER_WORDS[names.length] ?? names.length} tools`);
  });

  it("includes research visits in the constitution's words and documents --stories", () => {
    const text = flat(ai);
    const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
    expect(options.has("--stories")).toBe(true);
    expect(text).toContain("only the pictures a run, an exploration or a research visit saved");
    expect(text).toContain("--stories");
    expect(text).toContain("--keep-pictures");
    expect(text).toContain("research-stories.json");
    expect(text).toContain("research-worklist.json");
    expect(text).toContain("A model's opinion, not a result");
    expect(text).toMatch(/importing an agent's answers back is not built in this release/iu);
  });
});

describe("docs/dashboard.md and the README say what the dashboard does", () => {
  const dashboard = read("docs", "dashboard.md");

  function dashboardArgs(...extra: string[]): { port: number; forMinutes: number | null } | null {
    const parsed = parseCommand(["dashboard", "reports", ...extra]);
    return parsed.command === "dashboard" ? parsed.args : null;
  }

  it("gives the default port, the ranges of its two options and the address it prints", () => {
    const fallback = dashboardArgs()?.port ?? 0;
    expect(fallback).toBeGreaterThan(0);
    const text = flat(dashboard);
    expect(text).toContain(`The default is ${fallback}.`);
    expect(text).toContain(`http://127.0.0.1:${fallback}/`);
    expect(dashboardArgs("--port", "65535")?.port).toBe(65535);
    expect(dashboardArgs("--port", "65536")).toBeNull();
    expect(dashboardArgs("--port", "0")).toBeNull();
    expect(text).toContain("from 1 to 65535");
    expect(dashboardArgs("--for", "1440")?.forMinutes).toBe(1440);
    expect(dashboardArgs("--for", "1441")).toBeNull();
    expect(dashboardArgs("--for", "0")).toBeNull();
    expect(text).toContain("above 0, at most 1440");
  });

  it("says the same in the README, and links both pages", () => {
    const raw = read("README.md");
    const readme = flat(raw);
    expect(readme).toContain(`port ${dashboardArgs()?.port} by default`);
    expect(readme).toContain("](docs/dashboard.md)");
    expect(readme).toContain("](docs/ai.md)");
    expect(raw).toMatch(/\n## The optional AI layer\n/u);
    expect(raw).toMatch(/\n## The dashboard\n/u);
  });

  it("says it listens on this machine only and answers only GET and HEAD", () => {
    const text = flat(dashboard);
    expect(text).toContain("`127.0.0.1`");
    expect(text).toContain("It accepts only `GET` and `HEAD`");
  });
});

describe("docs/research.md says what research mode does", () => {
  const research = read("docs", "research.md");

  it("names only options the command has", () => {
    // The command reader does not match the research verb, so its flags are checked directly,
    // the way the ai page's flags are.
    const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
    const named = [...research.matchAll(/(?<![\w-])--[a-z][a-z-]*/gu)].map((m) => m[0]);
    expect(named.length).toBeGreaterThan(3);
    for (const flag of new Set(named)) expect(options.has(flag), flag).toBe(true);
  });

  it("is linked from the README", () => {
    expect(read("README.md")).toContain("](docs/research.md)");
  });

  it("documents --stories as an advisory opinion and pins the flag in HELP_TEXT", () => {
    const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
    expect(options.has("--stories")).toBe(true);
    const stories = flat(sectionOf(research, "## Stories"));
    expect(stories).toContain("--stories");
    expect(stories).toContain("--keep-pictures");
    expect(stories).toContain("research-stories.json");
    expect(stories).toContain("research-worklist.json");
    expect(stories).toContain("A model's opinion, not a result");
    expect(stories).toMatch(/never page text, source, cookies, keys, a title or an address/iu);
    expect(stories).toMatch(/importing an agent's answers back is not built in this release/iu);
  });
});
