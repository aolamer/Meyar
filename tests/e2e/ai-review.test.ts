import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { ADVISORY_END, ADVISORY_START } from "../../packages/checks/src/report/advisory.js";
import {
  parseDisclosureFile,
  parseFindingsFile,
} from "../../packages/checks/src/report/ai-files.js";
import { parsePathRecord } from "../../packages/checks/src/run/path.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { type FakeModel, recorded } from "../../packages/checks/tests/support/fake-model.js";

/*
 * T036: a real run of the demo store with one planted visual problem, then `meyar ai review` over the folder it wrote.
 *
 * The model is a stand-in with scripted answers: it says what a model that saw the planted problem would say, so this proves
 * the layer from a real run's own pictures to the report (which picture, which category, which region, what the page shows,
 * what is left untouched). It does not prove that a real model sees the problem: that is measured with a real model
 * (T039, T040), and written down as such.
 *
 * Two of the five planted problems are not reached by any journey a run can take: `dead-end` is the help page, which no
 * approved journey opens, and `vague-error` shows only after a payment form is submitted, which Meyar never does. Those two
 * are covered by the recorded cases, where the picture is taken directly.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 180_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

interface Case {
  readonly bug: BugId;
  readonly category: "cut_off_or_overlap" | "layout_breaks" | "not_translated";
  readonly note: string;
  readonly region: { x: number; y: number; w: number; h: number };
}

const CASES: readonly Case[] = [
  {
    bug: "overlap",
    category: "cut_off_or_overlap",
    note: "The price is drawn over the product name.",
    region: { x: 0.35, y: 0.1, w: 0.6, h: 0.1 },
  },
  {
    bug: "narrow-break",
    category: "layout_breaks",
    note: "The columns of the cart line sit on top of each other.",
    region: { x: 0.05, y: 0.15, w: 0.9, h: 0.2 },
  },
  {
    bug: "untranslated-label",
    category: "not_translated",
    note: "The shipping label is in English on an Arabic page.",
    region: { x: 0.05, y: 0.6, w: 0.9, h: 0.06 },
  },
];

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

async function runDemo(address: string, dir: string): Promise<number> {
  return main(
    [
      "run",
      address,
      "--all",
      "--pack",
      PACK,
      "--map",
      DEMO_MAP,
      "--scenarios",
      DEMO_SCENARIOS,
      "--report-dir",
      dir,
      "--no-sandbox",
    ],
    { out: () => {}, err: () => {} },
  );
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

/** The pictures `ai review` reads, in order: the screens of path.json, then the evidence photos not already listed. */
function pictureOrder(dir: string): { files: string[]; screens: Map<string, string> } {
  const record = parsePathRecord(fs.readFileSync(path.join(dir, "path.json"), "utf8"));
  expect(record).not.toBeNull();
  const files: string[] = [];
  const screens = new Map<string, string>();
  for (const screen of record?.screens ?? []) {
    if (screen.picture === null || files.includes(screen.picture)) continue;
    files.push(screen.picture);
    screens.set(screen.picture, screen.page);
  }
  const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
  for (const item of report.evidence) if (!files.includes(item.file)) files.push(item.file);
  return { files, screens };
}

async function review(
  dir: string,
  config: string,
  dismissed: string,
  model: FakeModel,
  extra: string[] = [],
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await main(
    ["ai", "review", dir, "--config", config, "--dismissed", dismissed, ...extra],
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

describe("ai review over a real run of the demo store with a planted visual problem", () => {
  for (const planted of CASES) {
    it(`${planted.bug}: finds it on the cart picture, shows it in the report, changes no result`, {
      timeout: TIMEOUT,
    }, async () => {
      const store = await startDemoStore({ bugs: [planted.bug] });
      try {
        const dir = temp("meyar-ai-review-");
        const runCode = await runDemo(store.address, dir);
        expect([0, 1]).toContain(runCode);
        const { files, screens } = pictureOrder(dir);
        const cartPicture = files.find((file) => screens.get(file) === "cart");
        expect(cartPicture, "the run reached the cart and saved its picture").toBeDefined();

        const before = snapshot(dir);
        const answers = files.map((file) =>
          file === cartPicture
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
        const dismissed = path.join(temp("meyar-dismissed-"), "meyar.dismissed.yaml");
        const result = await review(dir, aiConfig(), dismissed, model);

        expect(result.err).toBe("");
        expect(result.code).toBe(0);
        expect(model.calls).toHaveLength(files.length);
        expect(result.out).toContain("Model: stand-in (chat, local machine)");
        expect(result.out).toContain(`Findings: ${planted.category}=1`);
        // Nothing the model said reaches the terminal.
        expect(result.out).not.toContain(planted.note);

        const findings = parseFindingsFile(
          fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
        );
        expect(findings?.findings).toHaveLength(1);
        const found = findings?.findings[0];
        expect(found?.picture).toBe(cartPicture);
        expect(found?.category).toBe(planted.category);
        expect(found?.region).toEqual(planted.region);
        expect(found?.note).toBe(planted.note);
        expect(findings?.reportedNothing).toHaveLength(files.length - 1);

        const disclosure = parseDisclosureFile(
          fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8"),
        );
        expect(disclosure?.sent.count).toBe(files.length);
        expect(disclosure?.notSent).toEqual([]);

        // The report page shows the picture once, as an embedded image, with the region marked and the note as text.
        const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
        const block = html.slice(
          html.indexOf(ADVISORY_START),
          html.indexOf(ADVISORY_END) + ADVISORY_END.length,
        );
        expect(block).toContain(planted.note);
        expect(block).toContain('<img src="data:image/');
        expect(block.match(/<img /gu)).toHaveLength(1);
        expect(block).toContain('class="ai-region"');
        expect(block).not.toContain('src="evidence/');

        // The results are untouched: every file other than ai/ and the advisory block is the same, byte for byte.
        const after = snapshot(dir);
        for (const [name, bytes] of before) {
          if (name === "report.html") continue;
          expect(after.get(name), name).toBe(bytes);
        }
        expect(outsideAdvisory(fs.readFileSync(path.join(dir, "report.html"), "utf8"))).toBe(
          outsideAdvisory(Buffer.from(before.get("report.html") ?? "", "base64").toString("utf8")),
        );
        for (const name of after.keys()) {
          if (!before.has(name))
            expect(name.startsWith(`ai${path.sep}`) || name === "ai").toBe(true);
        }

        // A dismissal leaves the finding out of the next review; its picture is still read.
        expect(
          await main(["ai", "dismiss", dir, found?.id ?? "f1", "--dismissed", dismissed], {
            out: () => {},
            err: () => {},
          }),
        ).toBe(0);
        const again = recorded(answers);
        const second = await review(dir, aiConfig(), dismissed, again);
        expect(second.code).toBe(0);
        expect(again.calls).toHaveLength(files.length);
        expect(second.out).toContain("Findings: none");
        expect(second.out).toContain("Findings dismissed by the team: 1");

        // The demo store was only read: no order, no request to the other site.
        expect(store.state.orders).toEqual([]);
        expect(store.otherSite.requests).toEqual([]);
      } finally {
        await store.close();
      }
    });
  }

  it("a clean demo store: a model that reports nothing leaves no finding and no claim of a pass", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore();
    try {
      const dir = temp("meyar-ai-review-clean-");
      await runDemo(store.address, dir);
      const { files } = pictureOrder(dir);
      const model = recorded(files.map(() => ({ nothing_wrong: true, findings: [] })));
      const result = await review(
        dir,
        aiConfig(),
        path.join(temp("meyar-dismissed-"), "meyar.dismissed.yaml"),
        model,
      );
      expect(result.code).toBe(0);
      expect(result.out).toContain("Findings: none");
      const findings = parseFindingsFile(
        fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
      );
      expect(findings?.findings).toEqual([]);
      expect(findings?.reportedNothing).toHaveLength(files.length);
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("a dry run lists the pictures and the model, sends nothing and writes nothing", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore();
    try {
      const dir = temp("meyar-ai-review-dry-");
      await runDemo(store.address, dir);
      const before = snapshot(dir);
      const model = recorded([]);
      const result = await review(
        dir,
        aiConfig(),
        path.join(temp("meyar-dismissed-"), "meyar.dismissed.yaml"),
        model,
        ["--dry-run"],
      );
      expect(result.code).toBe(0);
      expect(model.calls).toHaveLength(0);
      expect(result.out.trimEnd().split("\n").at(-1)).toBe("Nothing was sent.");
      expect(snapshot(dir)).toEqual(before);
    } finally {
      await store.close();
    }
  });
});
