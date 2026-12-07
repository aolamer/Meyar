import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../../../packages/checks/src/cli/main.js";
import { ADVISORY_END, ADVISORY_START } from "../../../packages/checks/src/report/advisory.js";
import {
  parseDisclosureFile,
  parseFindingsFile,
} from "../../../packages/checks/src/report/ai-files.js";
import { type FakeModel, recorded } from "../../../packages/checks/tests/support/fake-model.js";
import { addDirectPicture, pictureOf, pictureOrder, runWith } from "./ai-folder.js";
import { JOURNEY_TIMEOUT_MS } from "./helpers.js";

/*
 * T049 (the twin of tests/e2e/ai-review.test.ts): a real run of the demo app on the emulator with one planted visual
 * problem, then `meyar ai review` over the folder it wrote. The model is a stand-in with scripted answers: it says what a
 * model that saw the problem would say, so this proves the layer from a real run's own pictures to the report (which
 * picture, which category, which region, what is left untouched). It does not prove that a real model sees the problem.
 *
 * `dead-end` (the order-help screen) and `vague-error` (the phone field's error) are not reached by any approved
 * journey: for those two the folder is a run of the clean app plus one picture taken directly with the problem on.
 * Needs `MEYAR_ANDROID=1`, an emulator with the demo app, and nothing on the demo's port.
 */

interface Case {
  readonly bug: string;
  readonly category: string;
  readonly note: string;
  readonly region: { x: number; y: number; w: number; h: number };
  readonly page?: string;
  readonly direct?: "help" | "phone-error";
}

const CASES: readonly Case[] = [
  {
    bug: "overlap",
    category: "cut_off_or_overlap",
    note: "The price is drawn over the product name.",
    region: { x: 0.05, y: 0.1, w: 0.9, h: 0.08 },
    page: "cart",
  },
  {
    bug: "narrow-break",
    category: "layout_breaks",
    note: "The two columns of the cart line sit on top of each other.",
    region: { x: 0.05, y: 0.1, w: 0.9, h: 0.12 },
    page: "cart",
  },
  {
    bug: "clipped-label",
    category: "cut_off_or_overlap",
    note: "The delivery fee label is cut at the edge of its box.",
    region: { x: 0.05, y: 0.3, w: 0.3, h: 0.05 },
    page: "last",
  },
  {
    bug: "untranslated-label",
    category: "not_translated",
    note: "The delivery fee label is in English on an Arabic screen.",
    region: { x: 0.05, y: 0.3, w: 0.3, h: 0.05 },
    page: "last",
  },
  {
    bug: "vague-error",
    category: "confusing_wording",
    note: "The phone error says only Error 17.",
    region: { x: 0.05, y: 0.2, w: 0.9, h: 0.05 },
    direct: "phone-error",
  },
  {
    bug: "dead-end",
    category: "dead_end",
    note: "The help screen has no button to go forward or back.",
    region: { x: 0.05, y: 0.1, w: 0.9, h: 0.5 },
    direct: "help",
  },
];

const scratch: string[] = [];
function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function aiConfig(): string {
  const file = path.join(temp("meyar-ai-config-"), "meyar.config.yaml");
  fs.writeFileSync(
    file,
    [
      "ai:",
      "  enabled: true",
      "  interface: chat",
      "  model: stand-in",
      "  where: local",
      "  base_url: http://127.0.0.1:11434/v1",
      "",
    ].join("\n"),
  );
  return file;
}

/** Every file of the folder with its bytes, by relative name. */
function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.set(path.relative(dir, full), fs.readFileSync(full).toString("base64"));
    }
  };
  walk(dir);
  return files;
}

function outsideAdvisory(html: string): string {
  const start = html.indexOf(ADVISORY_START);
  const end = html.indexOf(ADVISORY_END);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return html.slice(0, start) + html.slice(end + ADVISORY_END.length);
}

async function review(
  dir: string,
  model: FakeModel,
  extra: string[] = [],
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const dismissed = path.join(temp("meyar-dismissed-"), "meyar.dismissed.yaml");
  const code = await main(
    ["ai", "review", dir, "--config", aiConfig(), "--dismissed", dismissed, ...extra],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    { makeAiClient: () => model },
  );
  return { code, out, err };
}

describe("ai review over a real run of the demo app on the emulator with a planted visual problem", () => {
  for (const planted of CASES) {
    it(`${planted.bug}: finds it on its picture, shows it in the report, changes no result`, {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const folder = await runWith(planted.direct === undefined ? { bugs: [planted.bug] } : {});
      let picture: string;
      if (planted.direct !== undefined) {
        picture = await addDirectPicture(folder.dir, planted.direct, planted.bug);
      } else {
        picture = pictureOf(folder.dir, planted.page ?? "last");
      }
      const dir = folder.dir;
      const files = pictureOrder(dir);
      expect(files).toContain(picture);

      const before = snapshot(dir);
      const answers = files.map((file) =>
        file === picture
          ? {
              nothing_wrong: false,
              findings: [
                {
                  category: planted.category,
                  has_region: true,
                  ...planted.region,
                  note: planted.note,
                },
              ],
            }
          : { nothing_wrong: true, findings: [] },
      );
      const model = recorded(answers);
      const result = await review(dir, model);

      expect(result.err).toBe("");
      expect(result.code).toBe(0);
      expect(model.calls).toHaveLength(files.length);
      expect(result.out).toContain(`Findings: ${planted.category}=1`);
      // Nothing the model said reaches the terminal.
      expect(result.out).not.toContain(planted.note);

      const findings = parseFindingsFile(
        fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
      );
      expect(findings?.findings).toHaveLength(1);
      const found = findings?.findings[0];
      expect(found?.picture).toBe(picture);
      expect(found?.category).toBe(planted.category);
      expect(found?.region).toEqual(planted.region);
      expect(found?.note).toBe(planted.note);

      const disclosure = parseDisclosureFile(
        fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8"),
      );
      expect(disclosure?.sent.count).toBe(files.length);
      expect(disclosure?.notSent).toEqual([]);

      const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
      const block = html.slice(
        html.indexOf(ADVISORY_START),
        html.indexOf(ADVISORY_END) + ADVISORY_END.length,
      );
      expect(block).toContain(planted.note);
      expect(block).toContain('class="ai-region"');

      // The results are untouched: every file other than ai/ and the advisory block is the same, byte for byte.
      const after = snapshot(dir);
      for (const [name, bytes] of before) {
        if (name === "report.html") continue;
        expect(after.get(name), name).toBe(bytes);
      }
      expect(outsideAdvisory(html)).toBe(
        outsideAdvisory(Buffer.from(before.get("report.html") ?? "", "base64").toString("utf8")),
      );
      for (const name of after.keys()) {
        if (!before.has(name)) expect(name === "ai" || name.startsWith(`ai${path.sep}`)).toBe(true);
      }

      // The demo backend was only read: no order, no payment attempt.
      expect(folder.orders).toBe(0);
      expect(folder.paymentAttempts).toBe(0);
    });
  }

  it("the clean app: a model that reports nothing leaves no finding and no claim of a pass", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const folder = await runWith({});
    const files = pictureOrder(folder.dir);
    const model = recorded(files.map(() => ({ nothing_wrong: true, findings: [] })));
    const result = await review(folder.dir, model);
    expect(result.code).toBe(0);
    expect(result.out).toContain("Findings: none");
    const findings = parseFindingsFile(
      fs.readFileSync(path.join(folder.dir, "ai", "findings.json"), "utf8"),
    );
    expect(findings?.findings).toEqual([]);
    expect(findings?.reportedNothing).toHaveLength(files.length);
    expect(folder.orders).toBe(0);
    expect(folder.paymentAttempts).toBe(0);
  });

  it("a dry run lists the pictures and the model, sends nothing and writes nothing", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const folder = await runWith({});
    const before = snapshot(folder.dir);
    const model = recorded([]);
    const result = await review(folder.dir, model, ["--dry-run"]);
    expect(result.code).toBe(0);
    expect(model.calls).toHaveLength(0);
    expect(result.out.trimEnd().split("\n").at(-1)).toBe("Nothing was sent.");
    expect(snapshot(folder.dir)).toEqual(before);
  });
});
