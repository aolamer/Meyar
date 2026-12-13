import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { esc } from "../src/report/html.js";
import { ANDROID_TEXT } from "../src/report/text.js";
import type { AdbFactory } from "../src/run/android.js";
import { type RawStep, scenarioHash, stepToFile } from "../src/run/scenario.js";
import { createFakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/**
 * What a confirmed production run of `meyar run` leaves behind, over a fake adb and a temp project:
 * the terminal opens with `Backend: PRODUCTION (read-only), confirmed <date>`, the written
 * report.json carries `kind`, `scope` and `confirmedProduction` with the production statement in the
 * HTML, and the same project on a test backend writes a report.json whose backend has none of the
 * three (production-runs.md sections 4 and 6; the byte-identity of a test run is section 8).
 * The refusal texts, the report words and the read-back are the other files' proofs.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-app", "meyar.map.json");
const APP = "dev.meyar.demo.store";
const URL_TEXT = "http://10.0.2.2:4100";
const CONFIRMED = "2026-12-08";
const GRAPH: Graph = loadGraph(path.join(import.meta.dirname, "fixtures", "android", "journey"));

const OPEN_STEPS: readonly RawStep[] = [
  { verb: "open", target: "meyardemo://product/dates-sukkari", page: "product", variant: null },
];
const JOURNEY_ID = "product-page";

/** One approved open-only journey, written as `meyar scenarios approve` leaves the file. */
function journeyFile(): string {
  const lines = [
    "version: 1",
    "scenarios:",
    `  - id: ${JOURNEY_ID}`,
    `    title: ${JOURNEY_ID}`,
    "    platform: android",
    "    steps:",
  ];
  for (const step of OPEN_STEPS) {
    const written = stepToFile(step);
    if (typeof written === "string") {
      lines.push(`      - ${written}`);
      continue;
    }
    const [first, ...rest] = Object.entries(written);
    if (first === undefined) continue;
    lines.push(`      - ${first[0]}: ${String(first[1])}`);
    for (const [key, value] of rest) lines.push(`        ${key}: ${String(value)}`);
  }
  lines.push(
    "    approved:",
    "      on: 2026-12-08",
    `      hash: ${scenarioHash(JOURNEY_ID, OPEN_STEPS, "android")}`,
    "",
  );
  return lines.join("\n");
}

function configWith(backend: "test" | "production"): string {
  const apps = backend === "production" ? "apps:\n  production: read_only\n" : "";
  const date =
    backend === "production"
      ? "    confirmed_production: 2026-12-08\n"
      : "    confirmed_not_production: 2026-12-06\n";
  return `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\nflags: [vat_registered]\n${apps}android:\n  app: ${APP}\n  backend:\n    url: ${URL_TEXT}\n${date}  signed_in: false\n`;
}

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-prod-report-"));
  fs.copyFileSync(DEMO_MAP, path.join(dir, "android.map.json"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(name: string, text: string): void {
  fs.writeFileSync(path.join(dir, name), text);
}

interface Outcome {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function runCli(reportDir: string, extra: readonly string[] = []): Promise<Outcome> {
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
  const device = createFakeDevice(GRAPH);
  const connect: AdbFactory = () => device.adb;
  const code = await main(
    [
      "run",
      "--platform",
      "android",
      "--config",
      path.join(dir, "meyar.config.yaml"),
      "--map",
      path.join(dir, "android.map.json"),
      "--scenarios",
      path.join(dir, "meyar.scenarios.yaml"),
      "--report-dir",
      reportDir,
      "--all",
      ...extra,
    ],
    io,
    { connect },
  );
  return { code, out, err };
}

describe("a confirmed read-only production run of an open-only journey", () => {
  it("opens the terminal with the production line, and the report says production", async () => {
    write("meyar.config.yaml", configWith("production"));
    write("meyar.scenarios.yaml", journeyFile());
    const reportDir = path.join(dir, "report");
    const result = await runCli(reportDir, ["--confirm-production"]);
    // The one line that says what is checked, and nothing else.
    expect(result.err).toMatch(/^Checking everything, chosen by [^\n]*\n$/u);
    expect(result.code).not.toBe(2);
    expect(result.out.split("\n")[0]).toBe(
      `Backend: PRODUCTION (read-only), confirmed ${CONFIRMED}`,
    );

    const report = JSON.parse(fs.readFileSync(path.join(reportDir, "report.json"), "utf8")) as {
      backend: Record<string, unknown>;
    };
    expect(Object.keys(report.backend)).toEqual([
      "url",
      "confirmedNotProduction",
      "signedIn",
      "kind",
      "scope",
      "confirmedProduction",
    ]);
    expect(report.backend).toEqual({
      url: URL_TEXT,
      confirmedNotProduction: "",
      signedIn: false,
      kind: "production",
      scope: "read_only",
      confirmedProduction: CONFIRMED,
    });

    const html = fs.readFileSync(path.join(reportDir, "report.html"), "utf8");
    const statement = ANDROID_TEXT.backendStatementProduction(URL_TEXT, CONFIRMED, "read_only");
    expect(html).toContain(esc(statement.en));
    expect(html).toContain(esc(statement.ar));
    expect(html).not.toContain(esc(ANDROID_TEXT.backendStatement(URL_TEXT).en));
  });
});

describe("the same project on a test backend", () => {
  it("writes a report.json whose backend has none of the three production keys", async () => {
    write("meyar.config.yaml", configWith("test"));
    write("meyar.scenarios.yaml", journeyFile());
    const reportDir = path.join(dir, "report");
    const result = await runCli(reportDir);
    // The one line that says what is checked, and nothing else.
    expect(result.err).toMatch(/^Checking everything, chosen by [^\n]*\n$/u);
    expect(result.code).not.toBe(2);
    expect(result.out.split("\n")[0]).not.toContain("PRODUCTION");

    const report = JSON.parse(fs.readFileSync(path.join(reportDir, "report.json"), "utf8")) as {
      backend: Record<string, unknown>;
    };
    expect(Object.keys(report.backend)).toEqual(["url", "confirmedNotProduction", "signedIn"]);
    expect(report.backend).toEqual({
      url: URL_TEXT,
      confirmedNotProduction: "2026-12-06",
      signedIn: false,
    });
  });
});
