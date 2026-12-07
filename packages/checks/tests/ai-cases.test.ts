import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../src/cli/main.js";
import { ADVISORY_END, ADVISORY_START } from "../src/report/advisory.js";
import {
  FINDING_CATEGORIES,
  parseDisclosureFile,
  parseFindingsFile,
} from "../src/report/ai-files.js";
import {
  authoredModel,
  CASES_DIR,
  type CaseFolder,
  pictureOrder,
  readCases,
  sha256,
} from "./support/ai-cases.js";

/*
 * The recorded cases of the AI layer (fixtures/ai/cases): real pictures of the demo store (`web-*`, made by
 * `tests/e2e/ai-record-cases.test.ts`) and of the demo app on the emulator (`android-*`, made by
 * `tests/e2e/android/ai-record-cases.test.ts`), with one planted visual problem each (or none). The answers are AUTHORED: a person looked at each planted
 * picture and wrote what a model that saw the problem would say. So these tests prove the layer (from a real run's own
 * pictures to the report) and that the labels are consistent with the pictures; they do not say that any model finds a
 * problem. That is measured with a real model by `meyar ai measure`, by hand, and never in a gate.
 */

const WEB_CASES = [
  "web-clean",
  "web-clipped-text",
  "web-dead-end",
  "web-narrow-break",
  "web-overlap",
  "web-untranslated-label",
  "web-vague-error",
];

const ANDROID_CASES = [
  "android-clean",
  "android-clipped-label",
  "android-dead-end",
  "android-narrow-break",
  "android-overlap",
  "android-untranslated-label",
  "android-vague-error",
];

const LOCAL = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: stand-in",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function copy(from: string, to: string): void {
  fs.cpSync(from, to, { recursive: true });
}

function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.set(path.relative(dir, full), sha256(fs.readFileSync(full)));
    }
  };
  walk(dir);
  return files;
}

function configFile(): string {
  const file = path.join(temp("meyar-ai-cases-config-"), "meyar.config.yaml");
  fs.writeFileSync(file, `languages: [ar]\n${LOCAL}`);
  return file;
}

const cases = readCases();

describe("the recorded cases", () => {
  it("are the seven web cases of the contract: one for each planted problem and a clean one", () => {
    expect(cases.map((item) => item.id).filter((id) => id.startsWith("web-"))).toEqual(WEB_CASES);
  });

  it("are the seven Android cases of the contract, recorded on the emulator", () => {
    expect(cases.map((item) => item.id).filter((id) => id.startsWith("android-"))).toEqual(
      ANDROID_CASES,
    );
  });

  it.each(cases.map((item) => [item.id, item] as const))(
    "%s: its labels agree with its pictures",
    (_id, item) => {
      const order = pictureOrder(item.dir);
      expect(order.length).toBeGreaterThan(0);
      for (const picture of order) {
        expect(fs.existsSync(path.join(item.dir, picture)), picture).toBe(true);
      }
      if (item.planted === null) {
        expect(item.authored).toBeNull();
        return;
      }
      expect(FINDING_CATEGORIES).toContain(item.planted.category);
      expect(order).toContain(item.planted.picture);
      // The answer was written for the picture that carries the problem, and for those bytes: a re-recording that
      // changes the picture fails here until a person looks again.
      expect(item.authored?.authored).toBe(true);
      expect(item.authored?.looked_at).toBe(item.planted.picture);
      expect(item.authored?.sha256).toBe(
        sha256(fs.readFileSync(path.join(item.dir, item.planted.picture))),
      );
      const answer = item.authored?.answer as {
        nothing_wrong: boolean;
        findings: Array<{ category: string; x: number; y: number; w: number; h: number }>;
      };
      expect(answer.nothing_wrong).toBe(false);
      expect(answer.findings).toHaveLength(1);
      const [found] = answer.findings;
      expect(found?.category).toBe(item.planted.category);
      for (const value of [found?.x, found?.y, found?.w, found?.h]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
      expect((found?.x ?? 0) + (found?.w ?? 0)).toBeLessThanOrEqual(1);
      expect((found?.y ?? 0) + (found?.h ?? 0)).toBeLessThanOrEqual(1);
    },
  );
});

async function review(item: CaseFolder, work: string): Promise<{ code: number; out: string }> {
  let out = "";
  const code = await main(
    [
      "ai",
      "review",
      work,
      "--config",
      configFile(),
      "--dismissed",
      path.join(temp("meyar-ai-cases-dismissed-"), "meyar.dismissed.yaml"),
    ],
    {
      out: (text) => {
        out += text;
      },
      err: () => {},
    },
    { makeAiClient: () => authoredModel(cases) },
  );
  expect(item.id).toBeTruthy();
  return { code, out };
}

describe("ai review over a recorded case, with the authored answers", () => {
  it.each(cases.map((item) => [item.id, item] as const))(
    "%s: finds the planted problem on its picture (or nothing), and changes no result",
    async (_id, item) => {
      const work = path.join(temp("meyar-ai-cases-work-"), "case");
      copy(item.dir, work);
      const before = snapshot(work);
      const outcome = await review(item, work);
      expect(outcome.code).toBe(0);

      const findings = parseFindingsFile(
        fs.readFileSync(path.join(work, "ai", "findings.json"), "utf8"),
      );
      if (item.planted === null) {
        expect(findings?.findings).toEqual([]);
      } else {
        expect(findings?.findings).toHaveLength(1);
        expect(findings?.findings[0]?.category).toBe(item.planted.category);
        expect(findings?.findings[0]?.picture).toBe(item.planted.picture);
      }

      // The disclosure lists every picture sent, by name and hash, and the review read them in path order.
      const disclosure = parseDisclosureFile(
        fs.readFileSync(path.join(work, "ai", "disclosure.json"), "utf8"),
      );
      expect(disclosure?.sent.files.map((picture) => picture.file)).toEqual(pictureOrder(item.dir));

      // Nothing outside ai/ and the advisory block of report.html changed.
      const after = snapshot(work);
      for (const [file, hash] of before) {
        if (file === "report.html") continue;
        expect(after.get(file), file).toBe(hash);
      }
      const html = (name: string): string => {
        const text = fs.readFileSync(path.join(name, "report.html"), "utf8");
        const start = text.indexOf(ADVISORY_START);
        const end = text.indexOf(ADVISORY_END);
        expect(start).toBeGreaterThan(-1);
        return text.slice(0, start) + text.slice(end + ADVISORY_END.length);
      };
      expect(html(work)).toBe(html(item.dir));
    },
  );
});

describe("ai measure over the recorded cases, with the authored answers", () => {
  it("counts every planted problem as caught and flags nothing on the clean case", async () => {
    // `measure` works in folders of the temporary directory. Another test file checks that none is left behind by its own
    // run, and runs at the same time: this one works in a temporary directory of its own so that the two cannot meet.
    const own = temp("meyar-ai-cases-tmp-");
    const names = ["TMPDIR", "TEMP", "TMP"] as const;
    const saved = names.map((name) => process.env[name]);
    for (const name of names) process.env[name] = own;
    let out = "";
    let code: number;
    try {
      code = await main(
        ["ai", "measure", "--config", configFile(), "--cases", CASES_DIR],
        {
          out: (text) => {
            out += text;
          },
          err: () => {},
        },
        { makeAiClient: () => authoredModel(cases), today: "2026-12-07" },
      );
    } finally {
      names.forEach((name, index) => {
        const value = saved[index];
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      });
    }
    expect(code).toBe(0);
    const planted = cases.filter((item) => item.planted !== null).length;
    expect(planted).toBeGreaterThanOrEqual(6);
    expect(out).toContain(`Cases: ${cases.length} (${planted} with a planted problem,`);
    expect(out).toContain(
      `  all  planted ${planted}  caught ${planted}  missed 0  falsely flagged 0`,
    );
  });
});
