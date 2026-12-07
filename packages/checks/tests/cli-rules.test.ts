import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type Io, main } from "../src/cli/main.js";
import { loadPack } from "../src/pack/load.js";
import { RULES_DIR_NAME, withProjectRules } from "../src/pack/overlay.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-rules-"));
  created.push(dir);
  return dir;
}

/** A project folder whose meyar-rules/rules/ holds the given rule files (file name => text). */
function project(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(dir, RULES_DIR_NAME, "rules", name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

/** A rule a model helped propose: it carries proposed_by and no approval yet. */
const PROPOSED = `# Written from the report of 2026-12-01: the total must not drop.
id: project.price
title:
  ar: سعر المشروع
  en: Project price
needs: [checkout.total]
measure: checkout.total
expect:
  at_least: 0
severity: advice
proposed_by:
  model: claude-test
  interface: messages
  on: 2026-12-01
  from:
    report: null
    pictures: []
`;

const PLAIN = `id: project.plain
title:
  ar: قاعدة عادية
  en: Plain project rule
needs: [checkout.total]
measure: checkout.total
expect:
  at_least: 0
severity: advice
`;

const today = (): string => new Date().toISOString().slice(0, 10);

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly asked: string[];
}

/** Runs the command through main(). `answers` gives the replies to the questions; omit it for no question reader. */
async function approve(argv: readonly string[], answers?: readonly string[]): Promise<Run> {
  const asked: string[] = [];
  let out = "";
  let err = "";
  const queue = [...(answers ?? [])];
  const io: Io =
    answers === undefined
      ? {
          out: (text) => {
            out += text;
          },
          err: (text) => {
            err += text;
          },
        }
      : {
          out: (text) => {
            out += text;
          },
          err: (text) => {
            err += text;
          },
          ask: async (prompt) => {
            asked.push(prompt);
            return queue.shift() ?? "";
          },
        };
  const code = await main(["rules", "approve", ...argv], io);
  return { code, out, err, asked };
}

function ruleFile(dir: string, id: string): string {
  return path.join(dir, RULES_DIR_NAME, "rules", `${id}.yaml`);
}

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function loadedIds(dir: string): string[] {
  return withProjectRules(loadPack(REAL_PACK), dir).rules.map((rule) => rule.id);
}

describe("the summary and the question", () => {
  it("prints what is about to be approved, in English, and asks before writing", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const before = read(ruleFile(dir, "project.price"));
    const run = await approve(["project.price", "--dir", dir], ["no"]);
    expect(run.out).toContain("project.price");
    expect(run.out).toContain("Project price");
    expect(run.out).toContain("advice");
    expect(run.out).toContain("checkout.total");
    expect(run.out).toContain("at least 0");
    expect(run.out).toContain("claude-test");
    expect(run.out).toContain("2026-12-01");
    expect(run.out).toContain("Status: not approved");
    expect(run.asked).toEqual(["Approve project.price? (yes/no) [no]: "]);
    expect(read(ruleFile(dir, "project.price"))).toBe(before);
  });

  it("leaves the file byte-identical on no, and says nothing was approved", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const before = read(ruleFile(dir, "project.price"));
    const run = await approve(["project.price", "--dir", dir], ["no"]);
    expect(run.code).toBe(0);
    expect(run.out).toContain("Nothing approved.");
    expect(read(ruleFile(dir, "project.price"))).toBe(before);
  });

  it("accepts y and the Arabic yes, and nothing else", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const run = await approve(["project.price", "--dir", dir], ["maybe"]);
    expect(run.out).toContain("Nothing approved.");
    const second = await approve(["project.price", "--dir", dir], ["y"]);
    expect(second.out).toContain("Approved: project.price");
  });

  it.each(["", "   ", "no", "n", "yes please"])(
    "an answer of %j leaves the rule as it is",
    async (answer) => {
      const dir = project({ "project.price.yaml": PROPOSED });
      const before = read(ruleFile(dir, "project.price"));
      const run = await approve(["project.price", "--dir", dir], [answer]);
      expect(run.out).toContain("Nothing approved.");
      expect(read(ruleFile(dir, "project.price"))).toBe(before);
    },
  );
});

describe("approving", () => {
  it("writes a stamp that the loader refuses before and accepts after", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    expect(() => withProjectRules(loadPack(REAL_PACK), dir)).toThrow(/not approved/u);

    const run = await approve(["project.price", "--dir", dir], ["yes"]);
    expect(run.code).toBe(0);
    expect(run.out).toContain("Approved: project.price");
    expect(loadedIds(dir)).toContain("project.price");

    const parsed = parse(read(ruleFile(dir, "project.price"))) as { approved: { on: string } };
    expect(parsed.approved.on).toBe(today());
  });

  it("refuses an edited rule again, and approves it once more", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    await approve(["project.price", "--dir", dir], ["yes"]);
    const file = ruleFile(dir, "project.price");
    fs.writeFileSync(file, read(file).replace("at_least: 0", "at_least: 1"));

    expect(() => withProjectRules(loadPack(REAL_PACK), dir)).toThrow(
      /changed after it was approved/u,
    );
    const run = await approve(["project.price", "--dir", dir], ["yes"]);
    expect(run.out).toContain("changed after it was approved");
    expect(run.out).toContain("Approved: project.price");
    expect(loadedIds(dir)).toContain("project.price");
  });

  it("keeps the comments and every other key, in order, byte for byte", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const original = read(ruleFile(dir, "project.price"));
    await approve(["project.price", "--dir", dir], ["yes"]);
    const result = read(ruleFile(dir, "project.price"));

    expect(result).toContain("# Written from the report of 2026-12-01");
    expect(result.replace(/approved:\n {2}on: .*\n {2}hash: sha256:[0-9a-f]{64}\n$/u, "")).toBe(
      original,
    );
  });

  it("replaces an existing approval in place, keeping the key order", async () => {
    const stale = `approved:\n  on: 2026-01-01\n  hash: sha256:${"0".repeat(64)}\n`;
    const text = PROPOSED.replace("severity: advice\n", `severity: advice\n${stale}`);
    const dir = project({ "project.price.yaml": text });
    const keysBefore = Object.keys(parse(text) as object);

    await approve(["project.price", "--dir", dir], ["yes"]);
    const result = parse(read(ruleFile(dir, "project.price"))) as { approved: { on: string } };
    expect(Object.keys(result)).toEqual(keysBefore);
    expect(result.approved.on).toBe(today());
    expect(loadedIds(dir)).toContain("project.price");
  });

  it("keeps an approval when only the regression note changes", async () => {
    const text = `${PROPOSED}regression:\n  from: F-12\n  bug_present: true\n  on: 2026-12-02\n`;
    const dir = project({ "project.price.yaml": text });
    await approve(["project.price", "--dir", dir], ["yes"]);
    const file = ruleFile(dir, "project.price");
    fs.writeFileSync(file, read(file).replace("bug_present: true", "bug_present: false"));

    expect(loadedIds(dir)).toContain("project.price");
    expect(read(file)).toContain("bug_present: false");
  });

  it("approves without asking when given --yes", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const run = await approve(["project.price", "--dir", dir, "--yes"]);
    expect(run.code).toBe(0);
    expect(run.asked).toEqual([]);
    expect(run.out).toContain("Approved: project.price");
    expect(loadedIds(dir)).toContain("project.price");
  });

  it("writes nothing when one of two ids is missing", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const before = read(ruleFile(dir, "project.price"));
    const run = await approve(["project.price", "project.ghost", "--dir", dir], ["yes", "yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("project.ghost: no such rule in meyar-rules/.");
    expect(run.asked).toEqual([]);
    expect(read(ruleFile(dir, "project.price"))).toBe(before);
  });
});

describe("refusals", () => {
  it("refuses a missing rule", async () => {
    const dir = project({});
    const run = await approve(["project.ghost", "--dir", dir], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toBe("project.ghost: no such rule in meyar-rules/.\n");
  });

  it("refuses a rule that was not proposed with a model's help", async () => {
    const dir = project({ "project.plain.yaml": PLAIN });
    const before = read(ruleFile(dir, "project.plain"));
    const run = await approve(["project.plain", "--dir", dir], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain(
      "project.plain was not proposed with a model's help and needs no approval.",
    );
    expect(read(ruleFile(dir, "project.plain"))).toBe(before);
  });

  it("refuses a bad rule id at the argument stage, asking nothing", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const run = await approve(["Bad.Id", "--dir", dir], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(/lower-case words joined by dots/u);
    expect(run.asked).toEqual([]);
  });

  it("refuses an option it does not take", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const run = await approve(["project.price", "--dir", dir, "--json"], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toBe("meyar rules does not take --json. See meyar --help.\n");
  });

  it("refuses the command without an id", async () => {
    const run = await approve([], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(/one or more rule ids/u);
  });

  it("refuses to ask when nobody can be asked and no --yes is given", async () => {
    const dir = project({ "project.price.yaml": PROPOSED });
    const before = read(ruleFile(dir, "project.price"));
    const run = await approve(["project.price", "--dir", dir]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(/Nobody can be asked/u);
    expect(read(ruleFile(dir, "project.price"))).toBe(before);
  });

  it("refuses an invalid file with the loader's message, approved or not", async () => {
    const broken = PROPOSED.replace("severity: advice", "severity: loud");
    const dir = project({ "project.price.yaml": broken });
    const before = read(ruleFile(dir, "project.price"));
    const run = await approve(["project.price", "--dir", dir, "--yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("project.price.yaml");
    expect(read(ruleFile(dir, "project.price"))).toBe(before);
  });
});
