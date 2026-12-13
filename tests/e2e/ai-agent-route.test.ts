import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { loadRuns, runDetail } from "../../packages/checks/src/dashboard/runs.js";
import { ADVISORY_END, ADVISORY_START } from "../../packages/checks/src/report/advisory.js";
import {
  parseDisclosureFile,
  parseFindingsFile,
  parseWorklistFile,
} from "../../packages/checks/src/report/ai-files.js";
import { parsePathRecord } from "../../packages/checks/src/run/path.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";

/*
 * SC-013 (the e2e part): a real run of the demo store with one planted visual problem, then the agent route's loop:
 * `meyar ai review` writes the worklist, a hand-written ai/answers.json stands in for the agent, `meyar ai import`
 * writes the findings. Nothing here starts a model: the review and the import are given a client that throws.
 *
 * The answers are the same kind of stand-in as the recorded cases: they say what an agent that saw the planted problem
 * would say. They do not show that an agent sees it.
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

const PLANTED = {
  bug: "overlap" as BugId,
  category: "cut_off_or_overlap",
  note: "The price is drawn over the product name.",
  region: { x: 0.35, y: 0.1, w: 0.6, h: 0.1 },
};

/** The agent route's block: no address and no key, which the config refuses with this interface. */
function agentConfig(): string {
  const file = path.join(temp("meyar-agent-config-"), "meyar.config.yaml");
  fs.writeFileSync(
    file,
    [
      "ai:",
      "  enabled: true",
      "  interface: agent",
      "  model: claude-code",
      "  where: hosted",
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

/** The pictures the run took, in the order `ai review` lists them: the screens of path.json, then the evidence photos. */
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

/** Runs one `meyar ai` command with a client that throws if anything asks for a model. */
async function aiCommand(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await main(
    ["ai", ...argv],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    {
      makeAiClient: () => {
        throw new Error("the agent route makes no request");
      },
    },
  );
  return { code, out, err };
}

describe("the agent route over a real run of the demo store with a planted visual problem", () => {
  it("review writes the worklist, import writes the findings, and only ai/ and the advisory block change", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ bugs: [PLANTED.bug] });
    try {
      const dir = temp("meyar-ai-agent-route-");
      const runCode = await runDemo(store.address, dir);
      expect([0, 1]).toContain(runCode);
      const runReport = JSON.parse(
        fs.readFileSync(path.join(dir, "report.json"), "utf8"),
      ) as RunReport;
      expect(runCode).toBe(runReport.counts.fail > 0 ? 1 : 0);
      const { files, screens } = pictureOrder(dir);
      const cartPicture = files.find((file) => screens.get(file) === "cart");
      expect(cartPicture, "the run reached the cart and saved its picture").toBeDefined();

      // The results before the review, to compare with after it.
      const resultsBefore = JSON.stringify(runReport.results);
      const before = snapshot(dir);

      // `meyar ai review`: the worklist lists the run's pictures, and no picture taken after a contact detail.
      const review = await aiCommand(["review", dir, "--config", agentConfig()]);
      expect(review.err).toBe("");
      expect(review.code).toBe(0);
      const worklist = parseWorklistFile(
        fs.readFileSync(path.join(dir, "ai", "worklist.json"), "utf8"),
      );
      expect(worklist).not.toBeNull();
      expect(worklist?.model).toEqual({ interface: "agent", name: "claude-code", where: "hosted" });
      expect(worklist?.pictures.map((picture) => picture.file)).toEqual(files);
      expect(worklist?.notListed.filter((item) => item.why === "contact_typed")).toEqual([]);

      // The agent's answers, written by hand: the planted picture as an agent would report it, "nothing wrong"
      // for the rest, and one answer for a picture that is not on the list.
      const answers = [
        ...files.map((file) => ({
          file,
          answer:
            file === cartPicture
              ? {
                  nothing_wrong: false,
                  findings: [
                    {
                      category: PLANTED.category,
                      has_region: true,
                      ...PLANTED.region,
                      note: PLANTED.note,
                    },
                  ],
                }
              : { nothing_wrong: true, findings: [] },
        })),
        { file: "evidence/not-listed.png", answer: { nothing_wrong: true, findings: [] } },
      ];
      fs.writeFileSync(
        path.join(dir, "ai", "answers.json"),
        `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
      );

      // `meyar ai import`: the findings, the disclosure and the advisory block.
      const dismissed = path.join(temp("meyar-dismissed-"), "meyar.dismissed.yaml");
      const imported = await aiCommand([
        "import",
        dir,
        "--config",
        agentConfig(),
        "--dismissed",
        dismissed,
      ]);
      expect(imported.err).toBe("");
      expect(imported.code).toBe(0);
      expect(imported.out).not.toContain(PLANTED.note);

      // The advisory block says the words of the agent route.
      const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
      const block = html.slice(
        html.indexOf(ADVISORY_START),
        html.indexOf(ADVISORY_END) + ADVISORY_END.length,
      );
      expect(block).toContain("Read by an agent");
      expect(block).toContain("Meyar sent nothing");
      expect(block).toContain(PLANTED.note);

      // The findings: the planted one, from the agent route.
      const rawFindings = JSON.parse(
        fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
      ) as { version: string; model: { interface: string } };
      expect(rawFindings.version).toBe("1.1");
      expect(rawFindings.model.interface).toBe("agent");
      const findings = parseFindingsFile(
        fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
      );
      expect(findings?.findings).toHaveLength(1);
      const found = findings?.findings[0];
      expect(found?.picture).toBe(cartPicture);
      expect(found?.category).toBe(PLANTED.category);
      expect(found?.region).toEqual(PLANTED.region);
      expect(found?.note).toBe(PLANTED.note);

      // The disclosure: the agent block counts the answer that was not on the list, and nothing was sent.
      const disclosure = parseDisclosureFile(
        fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8"),
      );
      expect(disclosure?.model.interface).toBe("agent");
      expect(disclosure?.agent?.answersNotOnList).toBe(1);
      expect(disclosure?.agent?.meyarSentNothing).toBe(true);
      expect(disclosure?.agent?.readCheckedByMeyar).toBe(false);
      expect(disclosure?.sent.count).toBe(files.length);
      expect(disclosure?.notSent).toEqual([]);

      // The results, the report and the exit status of the run are the same as before the review.
      const after = snapshot(dir);
      const reportAfter = JSON.parse(
        fs.readFileSync(path.join(dir, "report.json"), "utf8"),
      ) as RunReport;
      expect(JSON.stringify(reportAfter.results)).toBe(resultsBefore);
      expect(after.get("report.json")).toBe(before.get("report.json"));
      expect(runCode).toBe(reportAfter.counts.fail > 0 ? 1 : 0);

      // Nothing outside ai/ and the advisory block changed.
      for (const [name, bytes] of before) {
        if (name === "report.html") continue;
        expect(after.get(name), name).toBe(bytes);
      }
      expect(outsideAdvisory(html)).toBe(
        outsideAdvisory(Buffer.from(before.get("report.html") ?? "", "base64").toString("utf8")),
      );
      for (const name of after.keys()) {
        if (!before.has(name)) expect(name.startsWith(`ai${path.sep}`) || name === "ai").toBe(true);
      }

      // The dashboard's data layer reads the folder, and its disclosure says agent.
      const runs = await loadRuns([dir]);
      expect(runs).toHaveLength(1);
      const detail = runs[0] ? runDetail(runs[0]) : null;
      expect(detail?.disclosure?.model.interface).toBe("agent");
      expect(detail?.findings?.findings).toHaveLength(1);

      // The demo store was only read: no order, no request to the other site.
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    } finally {
      await store.close();
    }
  });
});
