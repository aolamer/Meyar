import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { loadPersonas, requireApprovedPersona } from "../src/personas/load.js";
import { PERSONAS_FILE } from "../src/personas/schema.js";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-personas-"));
  created.push(dir);
  return dir;
}

// Two personas with comments around them, so a test can see that nothing else changes.
const TWO = `# Personas for this project. Comments stay.
version: 1
personas:
  # The first one.
  - id: a-persona
    title: First
    screen: phone
    language: en
    text_size: normal
    dark_mode: false

  # The second one.
  - id: b-persona
    title: Second
    screen: tablet
    language: ar
    text_size: largest
    dark_mode: true
`;

/** A project folder whose meyar.personas.yaml is the given text. */
function project(text: string = TWO): string {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, PERSONAS_FILE), text);
  return dir;
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly asked: string[];
}

/** Runs `meyar personas approve` through main(). `answers` gives the replies; omit it for no question reader. */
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
  const code = await main(["personas", "approve", ...argv], io);
  return { code, out, err, asked };
}

function filePath(dir: string): string {
  return path.join(dir, PERSONAS_FILE);
}

function read(dir: string): string {
  return fs.readFileSync(filePath(dir), "utf8");
}

/** The personas as the run would load them: a refusal here is a refusal of the run. */
function approvedOrThrow(dir: string, id: string): string {
  const file = filePath(dir);
  return requireApprovedPersona(loadPersonas(file), id, file).id;
}

describe("the summary and the question", () => {
  it("prints what is about to be approved, in English, and asks before writing", async () => {
    const dir = project();
    const before = read(dir);
    const run = await approve(["a-persona", "--dir", dir], ["no"]);
    expect(run.code).toBe(0);
    expect(run.out).toContain("a-persona  First\n");
    expect(run.out).toContain("  Screen: phone (360x800 at 3x)\n");
    expect(run.out).toContain("  Language: English\n");
    expect(run.out).toContain("  Text size: normal (16 px on the web, font scale 1 on Android)\n");
    expect(run.out).toContain("  Dark mode: no\n");
    expect(run.out).toContain("  Status: not approved\n");
    expect(run.asked).toEqual(["Approve a-persona? (yes/no) [no]: "]);
    expect(read(dir)).toBe(before);
  });

  it("names a screen that is not a preset by its size, and says Arabic and the largest text", async () => {
    const explicit = TWO.replace(
      "screen: tablet",
      "screen:\n      width: 390\n      height: 844\n      scale: 2.5",
    );
    const dir = project(explicit);
    const run = await approve(["b-persona", "--dir", dir], ["no"]);
    expect(run.out).toContain("  Screen: 390x844 (390x844 at 2.5x)\n");
    expect(run.out).toContain("  Language: Arabic\n");
    expect(run.out).toContain(
      "  Text size: largest (21 px on the web, font scale 1.3 on Android)\n",
    );
    expect(run.out).toContain("  Dark mode: yes\n");
  });

  it("says a persona that was approved is approved, and asks again", async () => {
    const dir = project();
    await approve(["a-persona", "--dir", dir], ["yes"]);
    const again = await approve(["a-persona", "--dir", dir], ["no"]);
    expect(again.out).toContain("  Status: approved\n");
  });

  it("leaves the file byte-identical on no, and says nothing was approved", async () => {
    const dir = project();
    const before = read(dir);
    const run = await approve(["a-persona", "--dir", dir], ["no"]);
    expect(run.code).toBe(0);
    expect(run.out).toContain("Nothing approved.");
    expect(read(dir)).toBe(before);
  });

  it.each(["yes", "y", "نعم", " Yes "])("approves on the answer %j", async (answer) => {
    const dir = project();
    const run = await approve(["a-persona", "--dir", dir], [answer]);
    expect(run.out).toContain("Approved: a-persona");
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
  });

  it.each(["", "   ", "no", "n", "maybe", "yes please"])(
    "an answer of %j does not approve, and the file stays as it is",
    async (answer) => {
      const dir = project();
      const before = read(dir);
      const run = await approve(["a-persona", "--dir", dir], [answer]);
      expect(run.out).toContain("Nothing approved.");
      expect(read(dir)).toBe(before);
    },
  );
});

describe("approving", () => {
  it("writes a stamp that the run accepts after and refuses before", async () => {
    const dir = project();
    const file = filePath(dir);
    expect(() => requireApprovedPersona(loadPersonas(file), "a-persona", file)).toThrow(
      /meyar personas approve a-persona/u,
    );
    const run = await approve(["a-persona", "--dir", dir], ["yes"]);
    expect(run.code).toBe(0);
    expect(run.out).toContain("Approved: a-persona");
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
  });

  it("keeps the comments and the other personas byte for byte, adding one stamp line", async () => {
    const dir = project();
    await approve(["a-persona", "--dir", dir], ["yes"]);
    const result = read(dir);
    expect(
      result
        .split("\n")
        .filter((line) => !line.includes("approved"))
        .join("\n"),
    ).toBe(TWO);
    expect(result).toContain("# Personas for this project. Comments stay.");
    expect(result).toContain(
      "  # The second one.\n  - id: b-persona\n    title: Second\n    screen: tablet\n    language: ar\n    text_size: largest\n    dark_mode: true\n",
    );
    expect(loadPersonas(filePath(dir)).find((p) => p.id === "b-persona")?.approval).toBeNull();
  });

  it("refuses an edited persona again when its text size changes, and approves it once more", async () => {
    const dir = project();
    await approve(["a-persona", "--dir", dir], ["yes"]);
    const file = filePath(dir);
    fs.writeFileSync(file, read(dir).replace("    text_size: normal\n", "    text_size: large\n"));

    expect(() => requireApprovedPersona(loadPersonas(file), "a-persona", file)).toThrow(
      /was changed after it was approved/u,
    );
    const run = await approve(["a-persona", "--dir", dir], ["yes"]);
    expect(run.out).toContain("  Status: changed after it was approved");
    expect(run.out).toContain("Approved: a-persona");
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
  });

  it("keeps the approval when only the title changes", async () => {
    const dir = project();
    await approve(["a-persona", "--dir", dir], ["yes"]);
    fs.writeFileSync(filePath(dir), read(dir).replace("title: First", "title: First persona"));
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
  });

  it("approves without asking when given --yes", async () => {
    const dir = project();
    const run = await approve(["a-persona", "--dir", dir, "--yes"]);
    expect(run.code).toBe(0);
    expect(run.out).toContain("Approved: a-persona");
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
  });

  it("approves each named persona, in one line of the result", async () => {
    const dir = project();
    const run = await approve(["a-persona", "b-persona", "--dir", dir], ["yes", "y"]);
    expect(run.out).toContain("Approved: a-persona, b-persona");
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
    expect(approvedOrThrow(dir, "b-persona")).toBe("b-persona");
  });
});

describe("approving only the ones that were said yes to", () => {
  it("stamps the first and leaves the second as it was when the answers are yes then no", async () => {
    const dir = project();
    const run = await approve(["a-persona", "b-persona", "--dir", dir], ["yes", "no"]);
    expect(run.out).toContain("Approved: a-persona");
    expect(run.out).not.toContain("Approved: a-persona, b-persona");
    expect(approvedOrThrow(dir, "a-persona")).toBe("a-persona");
    expect(() => approvedOrThrow(dir, "b-persona")).toThrow(/not approved/u);
  });

  it("stamps the second and leaves the first as it was when the answers are no then yes", async () => {
    const dir = project();
    await approve(["a-persona", "b-persona", "--dir", dir], ["no", "yes"]);
    expect(() => approvedOrThrow(dir, "a-persona")).toThrow(/not approved/u);
    expect(approvedOrThrow(dir, "b-persona")).toBe("b-persona");
  });
});

describe("refusals", () => {
  it("refuses an unknown id before asking anything, and writes nothing", async () => {
    const dir = project();
    const before = read(dir);
    const run = await approve(["ghost", "--dir", dir], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("no persona ghost. Known: a-persona, b-persona.");
    expect(run.asked).toEqual([]);
    expect(read(dir)).toBe(before);
  });

  it("writes nothing when one of two ids is unknown, and asks nothing", async () => {
    const dir = project();
    const before = read(dir);
    const run = await approve(["a-persona", "ghost", "--dir", dir], ["yes", "yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("no persona ghost");
    expect(run.asked).toEqual([]);
    expect(read(dir)).toBe(before);
  });

  it("refuses to ask when nobody can be asked and no --yes is given", async () => {
    const dir = project();
    const before = read(dir);
    const run = await approve(["a-persona", "--dir", dir]);
    expect(run.code).toBe(2);
    expect(run.err).toBe("Nobody can be asked: give --yes to approve the named personas.\n");
    expect(read(dir)).toBe(before);
  });

  it("refuses an option it does not take", async () => {
    const dir = project();
    const run = await approve(["a-persona", "--dir", dir, "--json"], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toBe("meyar personas does not take --json. See meyar --help.\n");
  });

  it("refuses the command without an id", async () => {
    const run = await approve([], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(/one or more persona ids/u);
  });

  it("refuses a bad id at the argument stage, asking nothing", async () => {
    const dir = project();
    const run = await approve(["Bad_Id", "--dir", dir], ["yes"]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(/lower-case words joined by hyphens/u);
    expect(run.asked).toEqual([]);
  });
});
