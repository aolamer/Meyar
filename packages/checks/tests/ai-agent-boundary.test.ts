import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { demoScenarios } from "../../../tests/e2e/helpers.js";
import type { ModelClient } from "../src/ai/client/client.js";
import { importAnswers } from "../src/ai/import.js";
import type { AiSettings } from "../src/ai/types.js";
import { planWorklist, writeWorklist } from "../src/ai/worklist.js";
import { HELP_TEXT, parseCommand } from "../src/cli/args.js";
import { main } from "../src/cli/main.js";
import { createMcpHandlers } from "../src/mcp/tools.js";
import { ADVISORY_END, ADVISORY_START } from "../src/report/advisory.js";
import { CASES_DIR, pictureOrder, readCases } from "./support/ai-cases.js";

/*
 * SC-013 (the boundary part) and the rules of the agent route that are not in ai-boundary.test.ts: the worklist writer and
 * the importer reach no network and no engine folder, `meyar run` has no agent path, the writers change nothing outside
 * ai/ and the advisory block, and the MCP tools say nothing about the route beyond counts.
 */

const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));
const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_CONFIG = path.join(ROOT, "fixtures", "demo-store", "meyar.config.yaml");
const JOURNEYS = ["product-to-checkout", "two-products-to-checkout"];
const MODEL_HOST = "api.anthropic.com";
const TIMEOUT = 300_000;

/** The files of the agent route that a run must never create. */
const AGENT_FILES = ["worklist.json", "answers.json", "findings.json", "disclosure.json"];

/** The agent route's settings: no address and no key, so nothing in this file can reach the network. */
const AGENT_SETTINGS: AiSettings = {
  enabled: true,
  interface: "agent",
  model: "claude-code",
  where: "hosted",
  baseUrl: null,
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

const ENGINE_LAYERS = ["browser", "android", "surface", "safety", "run", "scan", "static", "mcp"];
const FORBIDDEN_MODULES = ["http", "https", "net", "child_process", "worker_threads"];
const FETCH_CALL = /(?<![.\w$])fetch\s*\(/u;
// Matches `import … from "x"`, `export … from "x"`, `import "x"` and `import("x")`.
const IMPORT_RE =
  /\b(import|export)\s+(type\s+)?(?:[^;'"`]*?\bfrom\s*)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/gu;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** Every file under a folder with its bytes, keyed by the path relative to it. */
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

/** The names of the snapshot's keys that are not under ai/ and are not report.html: they must be the same before and after. */
function outsideAi(files: Map<string, string>): string[] {
  return [...files.keys()]
    .filter((key) => key !== "report.html" && !key.startsWith(`ai${path.sep}`) && key !== "ai")
    .sort();
}

/** The advisory block with its markers, and the report outside the markers. */
function splitReport(html: string): { block: string; outside: string } {
  const start = html.indexOf(ADVISORY_START);
  const end = html.indexOf(ADVISORY_END);
  expect(start, "the advisory start marker").not.toBe(-1);
  expect(end, "the advisory end marker").not.toBe(-1);
  return {
    block: html.slice(start, end + ADVISORY_END.length),
    outside: `${html.slice(0, start + ADVISORY_START.length)}${html.slice(end)}`,
  };
}

/** The bytes of a snapshot entry as text. */
function textOf(files: Map<string, string>, name: string): string {
  return Buffer.from(files.get(name) ?? "", "base64").toString("utf8");
}

/** A copy of a recorded case as a report folder, so the writers can write into it. */
function copyCase(id: string): string {
  const dir = path.join(temp("meyar-agent-boundary-"), "run");
  fs.cpSync(path.join(CASES_DIR, id), dir, { recursive: true });
  return dir;
}

/** The answers an agent would write: the case's authored answer for its picture, "nothing wrong" for every other. */
function agentAnswers(id: string, pictures: readonly string[]) {
  const item = readCases().find((caseFolder) => caseFolder.id === id);
  if (item === undefined) throw new Error(`no case ${id}`);
  return pictures.map((file) => ({
    file,
    answer:
      item.authored !== null && file === item.authored.looked_at
        ? item.authored.answer
        : { nothing_wrong: true, findings: [] },
  }));
}

function writeAnswers(dir: string, answers: readonly { file: string; answer: unknown }[]): void {
  fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "ai", "answers.json"),
    `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
  );
}

/** The imports a source file makes, with the specifier. */
function importsOf(source: string): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[3] ?? match[4];
    if (specifier !== undefined) out.push(specifier);
  }
  return out;
}

/** The first folder of a path relative to src, and the rules a source file breaks, as text. */
function violations(file: string, source: string): string[] {
  const out: string[] = [];
  for (const specifier of importsOf(source)) {
    const bare = specifier.startsWith("node:") ? specifier.slice(5) : specifier;
    if (FORBIDDEN_MODULES.includes(bare)) out.push(`${file} imports ${specifier}`);
    if (specifier.startsWith(".")) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      const top = resolved.split("/")[0] ?? resolved;
      if (!resolved.startsWith("..") && ENGINE_LAYERS.includes(top)) {
        out.push(`${file} imports ${specifier}: src/ai must not import ${top}/`);
      }
    }
  }
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.trimStart();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
    if (FETCH_CALL.test(line)) out.push(`${file}:${i + 1} calls fetch()`);
  }
  return out;
}

describe("the agent route's writers reach no network and no engine folder", () => {
  for (const file of ["ai/worklist.ts", "ai/import.ts"]) {
    it(`${file} imports no http, https, net, child_process, worker_threads or engine folder, and never calls fetch`, () => {
      const source = fs.readFileSync(path.join(SRC_DIR, file), "utf8");
      expect(violations(file, source)).toEqual([]);
    });
  }

  it("the scan reports a forbidden import and a fetch call in either file", () => {
    expect(violations("ai/x.ts", `import http from "node:http";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `import { connect } from "node:net";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `import { spawn } from "child_process";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `import { Worker } from "node:worker_threads";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `import { run } from "../run/runner.js";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `const r = await fetch(url);`)).toHaveLength(1);
    expect(violations("ai/x.ts", `// call fetch(url) later`)).toEqual([]);
  });
});

describe("meyar run has no agent path", () => {
  it("names no option with agent or ai in its usage line or its options section", () => {
    const usage = HELP_TEXT.split("\n").filter((line) => line.includes("meyar run"));
    // The web line and the iOS line (`meyar run --platform ios`): every usage line of the run command, none names an agent path.
    expect(usage.length).toBeGreaterThan(0);
    for (const line of usage) {
      expect(line).not.toMatch(/agent|--ai|\bai\b/u);
    }
    const start = HELP_TEXT.indexOf("Run options:");
    const end = HELP_TEXT.indexOf("Scenario options:");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const section = HELP_TEXT.slice(start, end);
    const flags = section.match(/--[a-z][a-z-]*/gu) ?? [];
    expect(flags.length).toBeGreaterThan(0);
    for (const flag of flags) {
      expect(flag, flag).not.toMatch(/agent|ai/u);
    }
  });

  it("refuses every option of the AI layer or the agent route on the run command", () => {
    for (const flag of [
      "--ai",
      "--agent",
      "--interface",
      "--ai-review",
      "--ai-import",
      "--agent-route",
      "--worklist",
      "--answers",
      "--enable-ai",
    ]) {
      const parsed = parseCommand(["run", "http://127.0.0.1:9", flag, "agent"]);
      expect(parsed.command, flag).toBe("error");
    }
  });

  it("runs with an agent block and sends nothing: no agent file, no request to a model", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ bugs: [] });
    try {
      const dir = temp("meyar-agent-run-");
      const config = path.join(dir, "meyar.config.yaml");
      fs.writeFileSync(
        config,
        `${fs.readFileSync(DEMO_CONFIG, "utf8")}\nai:\n  enabled: true\n  interface: agent\n  model: claude-code\n  where: hosted\n`,
      );
      const scenarios = await demoScenarios(JOURNEYS);
      const fetches: string[] = [];
      const connects: string[] = [];
      const realFetch = globalThis.fetch;
      const realConnect = net.Socket.prototype.connect;
      globalThis.fetch = ((input: RequestInfo | URL) => {
        fetches.push(input instanceof Request ? input.url : String(input));
        return realFetch(input);
      }) as typeof globalThis.fetch;
      net.Socket.prototype.connect = function recording(this: net.Socket, ...args: unknown[]) {
        connects.push(
          String(
            args[0] !== null && typeof args[0] === "object"
              ? (args[0] as { host?: unknown }).host
              : args[1],
          ),
        );
        return (realConnect as (...rest: unknown[]) => net.Socket).apply(this, args);
      } as typeof realConnect;
      const reportDir = path.join(dir, "meyar-report");
      let code: number;
      try {
        const deps = {
          makeAiClient: (): ModelClient => {
            throw new Error("the run must not reach a model client");
          },
        };
        code = await main(
          [
            "run",
            store.address,
            "--config",
            config,
            "--pack",
            PACK,
            "--map",
            DEMO_MAP,
            "--scenarios",
            scenarios,
            "--report-dir",
            reportDir,
            "--no-sandbox",
          ],
          { out: () => {}, err: () => {} },
          deps,
        );
      } finally {
        globalThis.fetch = realFetch;
        net.Socket.prototype.connect = realConnect;
      }
      expect([0, 1]).toContain(code);
      const origin = new URL(store.address).origin;
      expect(fetches.length).toBeGreaterThan(0);
      for (const url of fetches) expect(new URL(url).origin, url).toBe(origin);
      for (const host of connects) expect(String(host).startsWith(MODEL_HOST), host).toBe(false);
      const written = [...snapshot(reportDir).keys()];
      for (const name of written) {
        expect(AGENT_FILES.includes(path.basename(name)), name).toBe(false);
      }
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("the writers change nothing outside ai/ and the advisory block", () => {
  it("the worklist writer adds ai/worklist.json and nothing else", async () => {
    const dir = copyCase("web-overlap");
    const before = snapshot(dir);
    const plan = await planWorklist({
      reportDir: dir,
      settings: AGENT_SETTINGS,
      layerVersion: "0.1.0",
    });
    expect(plan.kind).toBe("planned");
    if (plan.kind !== "planned") return;
    await writeWorklist(dir, plan.worklist);
    const after = snapshot(dir);
    const added = [...after.keys()].filter((key) => !before.has(key));
    expect(added).toEqual([path.join("ai", "worklist.json")]);
    for (const [key, bytes] of before) expect(after.get(key), key).toBe(bytes);
  });

  it("the importer writes only under ai/ and the advisory block of report.html", async () => {
    const dir = copyCase("web-overlap");
    const plan = await planWorklist({
      reportDir: dir,
      settings: AGENT_SETTINGS,
      layerVersion: "0.1.0",
    });
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
    await writeWorklist(dir, plan.worklist);
    const pictures = pictureOrder(dir);
    writeAnswers(dir, agentAnswers("web-overlap", pictures));
    const before = snapshot(dir);

    const outcome = await importAnswers({
      reportDir: dir,
      settings: AGENT_SETTINGS,
      layerVersion: "0.1.0",
      dismissed: [],
    });

    expect(outcome.kind).toBe("done");
    const after = snapshot(dir);
    expect(outsideAi(after)).toEqual(outsideAi(before));
    for (const key of outsideAi(before)) expect(after.get(key), key).toBe(before.get(key));
    expect(after.get("report.json")).toBe(before.get("report.json"));
    expect(splitReport(textOf(after, "report.html")).outside).toBe(
      splitReport(textOf(before, "report.html")).outside,
    );
    for (const key of after.keys()) {
      if (!before.has(key)) expect(key.startsWith(`ai${path.sep}`), key).toBe(true);
    }
  });
});

describe("the MCP tools say nothing about the agent route beyond counts", () => {
  const CONFIG_HEAD = "version: 1\nmode: builder\ncountries:\n  - SA\n";
  const AGENT_ON = [
    "ai:",
    "  enabled: true",
    "  interface: agent",
    "  model: claude-code",
    "  where: hosted",
    "",
  ].join("\n");
  const context = { progress: () => {} };

  function handlersFor(dir: string) {
    return createMcpHandlers({
      projectDir: dir,
      version: "9.9.9",
      run: async () => ({ code: 0, out: "{}\n", err: "" }),
    });
  }

  it("names and describes no tool with worklist, answers, import or agent route", () => {
    for (const tool of handlersFor(temp("meyar-agent-mcp-")).tools) {
      expect(tool.name).not.toMatch(/worklist|answers|import|agent route/iu);
      expect(tool.description).not.toMatch(/worklist|answers|import|agent route/iu);
    }
  });

  it("meyar_ai_status on an agent-route folder returns only categories and counts", async () => {
    const project = temp("meyar-agent-status-");
    fs.writeFileSync(path.join(project, "meyar.config.yaml"), `${CONFIG_HEAD}${AGENT_ON}`);
    const dir = path.join(project, "meyar-report");
    fs.cpSync(path.join(CASES_DIR, "web-overlap"), dir, { recursive: true });
    const plan = await planWorklist({
      reportDir: dir,
      settings: AGENT_SETTINGS,
      layerVersion: "0.1.0",
    });
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
    await writeWorklist(dir, plan.worklist);
    const note = "HOSTILE-NOTE: the price is drawn over the product name";
    const pictures = pictureOrder(dir);
    writeAnswers(
      dir,
      pictures.map((file, index) => ({
        file,
        answer:
          index === 0
            ? {
                nothing_wrong: false,
                findings: [
                  {
                    category: "cut_off_or_overlap",
                    has_region: false,
                    x: 0,
                    y: 0,
                    w: 0,
                    h: 0,
                    note,
                  },
                ],
              }
            : { nothing_wrong: true, findings: [] },
      })),
    );
    const outcome = await importAnswers({
      reportDir: dir,
      settings: AGENT_SETTINGS,
      layerVersion: "0.1.0",
      dismissed: [],
    });
    expect(outcome.kind).toBe("done");

    const result = await handlersFor(project).call("meyar_ai_status", {}, context);
    const text = (result.content as { type: string; text?: string }[])
      .map((part) => part.text ?? "")
      .join("\n");
    expect(result.isError === true).toBe(false);
    expect(text).toBe(
      `layer: on\nfindings: cut_off_or_overlap=1\ndismissed: 0\nmodel: claude-code\nimages: ${pictures.length}\n`,
    );
    expect(text).not.toContain("HOSTILE-NOTE");
    expect(text).not.toContain("evidence");
    expect(text).not.toContain(".jpg");
    expect(text).not.toContain(".png");
  });
});
