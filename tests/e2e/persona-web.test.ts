import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import {
  personaContextOptions,
  personaLaunchArgs,
  type ReadBack,
  readBack,
  type WebPersona,
} from "../../packages/checks/src/browser/persona.js";
import { type Io, main } from "../../packages/checks/src/cli/main.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { esc } from "../../packages/checks/src/report/html.js";
import { personaText } from "../../packages/checks/src/report/text.js";
import { REPORT_HTML_FILE, REPORT_JSON_FILE } from "../../packages/checks/src/report/write.js";
import { parsePathRecord, pictureSize } from "../../packages/checks/src/run/path.js";
import { runChecks } from "../../packages/checks/src/run/run.js";
import { loadApprovedScenarios } from "../../packages/checks/src/run/scenario.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { RunError } from "../../packages/checks/src/scan/errors.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, demoScenarios, PACK_DIR } from "./helpers.js";

/*
 * T093: personas on the real demo store, in a real browser. A persona sets the screen, the language, the text size and
 * the dark mode of the browser before any page is visited; the report states what was asked and what was read back; a
 * persona that cannot be set is refused before any page; an unapproved or changed persona stops the run before the store.
 * The steps share one project folder and one store, so they run in order: each one reads what the one before left.
 */

const TIMEOUT = 600_000;
const PROJECT_PERSONAS = "meyar.personas.yaml";

const PERSONAS_TEXT = [
  "version: 1",
  "personas:",
  "  - id: small-phone-ar-largest",
  "    title: Small phone, Arabic, largest text, dark",
  "    screen: phone-small",
  "    language: ar",
  "    text_size: largest",
  "    dark_mode: true",
  "  - id: tablet-en-small",
  "    title: Tablet, English, small text",
  "    screen: tablet",
  "    language: en",
  "    text_size: small",
  "    dark_mode: false",
  "  - id: phone-en-normal",
  "    title: Phone, English, normal text",
  "    screen: phone",
  "    language: en",
  "    text_size: normal",
  "    dark_mode: false",
  "  - id: unapproved-phone",
  "    title: Phone never approved",
  "    screen: phone",
  "    language: en",
  "    text_size: normal",
  "    dark_mode: false",
  "",
].join("\n");

const APPROVED = ["small-phone-ar-largest", "tablet-en-small", "phone-en-normal"];

const PHONE_SMALL: WebPersona["screen"] = { width: 360, height: 640, scale: 2 };

const scratch: string[] = [];
function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function cli(argv: readonly string[]): Promise<{ code: number; out: string; err: string }> {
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
  return main(argv, io).then((code) => ({ code, out, err }));
}

/** A counting front for the demo store: every request that reaches the store passes through it and is counted. */
interface CountingFront {
  readonly address: string;
  count(): number;
  /** The user agent of each request received, in order. */
  agents(): readonly string[];
  close(): Promise<void>;
}

function countingFront(target: string): Promise<CountingFront> {
  const upstream = new URL(target);
  let requests = 0;
  const agentsSeen: string[] = [];
  const server = http.createServer((req, res) => {
    requests += 1;
    agentsSeen.push(String(req.headers["user-agent"] ?? ""));
    const forward = http.request(
      {
        host: upstream.hostname,
        port: upstream.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: upstream.host },
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );
    forward.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(forward);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("the counting front has no port"));
        return;
      }
      resolve({
        address: `http://127.0.0.1:${address.port}`,
        count: () => requests,
        agents: () => agentsSeen,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function folderIsEmpty(dir: string): boolean {
  return !fs.existsSync(dir) || fs.readdirSync(dir).length === 0;
}

/** Standard error holds one line, which says what the run checks (spec 010, FR-013). */
const ONLY_THE_CHOICE = /^Checking everything, chosen by "scope: all" in .*\n$/u;

describe("personas on the demo store, in a real browser", () => {
  let before = "";
  let project = "";
  let scenarios = "";
  let clean: Awaited<ReturnType<typeof startDemoStore>>;
  let front: CountingFront;

  let dirSmall = "";
  let dirTablet = "";
  let dirNone = "";
  let runOutSmall = "";
  let runOutTablet = "";

  beforeAll(async () => {
    before = process.cwd();
    project = temp("meyar-persona-web-project-");
    process.chdir(project);
    fs.writeFileSync(PROJECT_PERSONAS, PERSONAS_TEXT);
    scenarios = await demoScenarios(["arabic-pages"]);
    clean = await startDemoStore();
    front = await countingFront(clean.address);
  }, TIMEOUT);

  afterAll(async () => {
    try {
      await front?.close();
      await clean?.close();
    } finally {
      process.chdir(before);
      for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
    }
  }, TIMEOUT);

  function runArgs(address: string, dir: string, persona: string | null): string[] {
    return [
      "run",
      address,
      "--pack",
      PACK_DIR,
      "--map",
      DEMO_MAP_FILE,
      "--scenarios",
      scenarios,
      "--config",
      DEMO_CONFIG_FILE,
      "--report-dir",
      dir,
      "--no-sandbox",
      ...(persona === null ? [] : ["--persona", persona]),
    ];
  }

  it("step 1: two personas make two reports, and a run with no persona has none; the reports are not merged", {
    timeout: TIMEOUT,
  }, async () => {
    const approve = await cli(["personas", "approve", ...APPROVED, "--dir", project, "--yes"]);
    expect(approve.err).toBe("");
    expect(approve.code).toBe(0);

    dirSmall = temp("meyar-persona-web-small-");
    dirTablet = temp("meyar-persona-web-tablet-");
    dirNone = temp("meyar-persona-web-none-");

    const small = await cli(runArgs(clean.address, dirSmall, "small-phone-ar-largest"));
    expect([0, 1]).toContain(small.code);
    expect(small.err).toMatch(ONLY_THE_CHOICE);
    runOutSmall = small.out;

    const tablet = await cli(runArgs(clean.address, dirTablet, "tablet-en-small"));
    expect([0, 1]).toContain(tablet.code);
    expect(tablet.err).toMatch(ONLY_THE_CHOICE);
    runOutTablet = tablet.out;

    const none = await cli(runArgs(clean.address, dirNone, null));
    expect([0, 1]).toContain(none.code);
    expect(none.err).toMatch(ONLY_THE_CHOICE);

    const reportNone = readJson<RunReport>(path.join(dirNone, REPORT_JSON_FILE));
    expect("persona" in reportNone).toBe(false);

    const reportSmall = readJson<RunReport>(path.join(dirSmall, REPORT_JSON_FILE));
    expect(reportSmall.persona).toEqual({
      id: "small-phone-ar-largest",
      screen: { width: 360, height: 640, scale: 2 },
      language: "ar",
      textSize: "largest",
      textSizePixels: 21,
      darkMode: true,
      applied: expect.arrayContaining(["text_size", "viewport"]),
      verified: ["viewport", "language", "dark_mode", "text_size"],
    });
    expect(reportSmall.persona?.applied).toEqual(
      expect.arrayContaining(["viewport", "language", "dark_mode", "text_size"]),
    );

    const reportTablet = readJson<RunReport>(path.join(dirTablet, REPORT_JSON_FILE));
    expect(reportTablet.persona).toMatchObject({
      id: "tablet-en-small",
      screen: { width: 800, height: 1280, scale: 2 },
      language: "en",
      textSize: "small",
      textSizePixels: 14,
      darkMode: false,
    });
    expect(reportTablet.persona?.verified).toEqual([
      "viewport",
      "language",
      "dark_mode",
      "text_size",
    ]);

    // The two reports state different personas and neither mentions the other.
    const jsonSmall = fs.readFileSync(path.join(dirSmall, REPORT_JSON_FILE), "utf8");
    const jsonTablet = fs.readFileSync(path.join(dirTablet, REPORT_JSON_FILE), "utf8");
    const htmlSmall = fs.readFileSync(path.join(dirSmall, REPORT_HTML_FILE), "utf8");
    const htmlTablet = fs.readFileSync(path.join(dirTablet, REPORT_HTML_FILE), "utf8");
    expect(jsonSmall).not.toContain("tablet-en-small");
    expect(htmlSmall).not.toContain("tablet-en-small");
    expect(jsonTablet).not.toContain("small-phone-ar-largest");
    expect(htmlTablet).not.toContain("small-phone-ar-largest");

    // Each run holds the results of its own run: the same rule ids as the run with no persona, once each.
    const idsNone = reportNone.results.map((result) => result.ruleId).sort();
    for (const report of [reportSmall, reportTablet]) {
      const ids = report.results.map((result) => result.ruleId).sort();
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(idsNone);
      const total = Object.values(report.counts).reduce((sum, count) => sum + count, 0);
      expect(total).toBe(report.results.length);
    }

    // The sentence is in the HTML report and on the terminal, for the two personas that have one.
    const sentenceSmall = personaText(reportSmall.persona ?? missing()).en;
    const sentenceTablet = personaText(reportTablet.persona ?? missing()).en;
    expect(sentenceSmall).toContain("text with a fixed pixel size does not follow it");
    expect(sentenceSmall).toContain("21 px");
    expect(htmlSmall).toContain(esc(sentenceSmall));
    expect(htmlTablet).toContain(esc(sentenceTablet));
    expect(runOutSmall.split("\n").some((line) => line === `Persona ${sentenceSmall}`)).toBe(true);
    expect(runOutTablet.split("\n").some((line) => line === `Persona ${sentenceTablet}`)).toBe(
      true,
    );
    expect(runOutSmall).toContain(`Persona ${sentenceSmall}`);
  });

  it("step 2: the pictures have the persona's pixel size, and a page under the launch argument reads the text size asked", {
    timeout: TIMEOUT,
  }, async () => {
    const reportPersona = readJson<RunReport>(path.join(dirSmall, REPORT_JSON_FILE));
    const record = parsePathRecord(fs.readFileSync(path.join(dirSmall, "path.json"), "utf8"));
    const pictures = (record?.screens ?? []).flatMap((screen) =>
      screen.picture === null ? [] : [screen.picture],
    );
    expect(pictures.length).toBeGreaterThan(0);
    for (const picture of pictures) {
      const size = pictureSize(fs.readFileSync(path.join(dirSmall, picture)));
      expect(size?.width, picture).toBe(720);
    }
    expect(reportPersona.persona?.screen.width).toBe(360);

    const tabletRecord = parsePathRecord(
      fs.readFileSync(path.join(dirTablet, "path.json"), "utf8"),
    );
    const tabletPictures = (tabletRecord?.screens ?? []).flatMap((screen) =>
      screen.picture === null ? [] : [screen.picture],
    );
    expect(tabletPictures.length).toBeGreaterThan(0);
    for (const picture of tabletPictures) {
      const size = pictureSize(fs.readFileSync(path.join(dirTablet, picture)));
      expect(size?.width, picture).toBe(1600);
    }

    const cases: [WebPersona["textSize"], number][] = [
      ["small", 14],
      ["normal", 16],
      ["large", 18],
      ["largest", 21],
    ];
    for (const [textSize, px] of cases) {
      const persona: WebPersona = {
        id: `probe-${textSize}`,
        screen: PHONE_SMALL,
        language: "ar",
        textSize,
        defaultFontPx: px,
        darkMode: false,
      };
      const browser = await chromium.launch({
        chromiumSandbox: false,
        ...(personaLaunchArgs(persona) === undefined ? {} : { args: personaLaunchArgs(persona) }),
      });
      try {
        const context = await browser.newContext(personaContextOptions(persona));
        const page = await context.newPage();
        await page.goto("about:blank");
        const read: ReadBack = await readBack(page);
        expect(read.mediumPx, textSize).toBe(px);
        if (textSize === "largest") {
          await page.setContent('<p id="fixed" style="font-size: 20px">x</p>');
          const fixed = await page.evaluate(() =>
            parseFloat(
              getComputedStyle(document.getElementById("fixed") ?? document.body).fontSize,
            ),
          );
          expect(fixed).toBe(20);
        }
        await context.close();
      } finally {
        await browser.close();
      }
    }
  });

  it("step 3: a condition the browser cannot show is refused before any journey starts", {
    timeout: TIMEOUT,
  }, async () => {
    const before = front.count();
    const config = loadConfig(DEMO_CONFIG_FILE);
    const persona: WebPersona = {
      id: "cannot-show-21",
      screen: PHONE_SMALL,
      language: "ar",
      textSize: "normal",
      defaultFontPx: 21,
      darkMode: false,
    };
    let caught: unknown = null;
    try {
      await runChecks({
        storeUrl: front.address,
        pack: loadPack(PACK_DIR),
        map: loadMap(DEMO_MAP_FILE),
        scenarios: loadApprovedScenarios(scenarios),
        profile: profileOf(config),
        contact: config.contact ?? null,
        version: "persona-web-test",
        sandbox: false,
        persona,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RunError);
    const error = caught as RunError;
    expect(error.code).toBe("prerequisite_missing");
    expect(error.message).toContain("text_size");
    expect(error.message).toContain("asked 21px, read 16px");
    expect(error.message.endsWith("No journey was started.")).toBe(true);
    // The static layer reads the store's pages with its own plain request before any browser opens; the browser itself sent nothing.
    const agents = front.agents().slice(before);
    expect(agents.every((agent) => agent.startsWith("meyar/persona-web-test"))).toBe(true);
    expect(agents.some((agent) => agent.includes("Chrome"))).toBe(false);
  });

  it("step 4: an unapproved persona and a changed persona stop the run before the store", {
    timeout: TIMEOUT,
  }, async () => {
    const unapprovedDir = path.join(temp("meyar-persona-web-unapproved-"), "report");
    const beforeUnapproved = front.count();
    const unapproved = await cli(runArgs(front.address, unapprovedDir, "unapproved-phone"));
    expect(unapproved.code).toBe(2);
    expect(unapproved.err).toContain("meyar personas approve unapproved-phone");
    expect(folderIsEmpty(unapprovedDir)).toBe(true);
    expect(front.count() - beforeUnapproved, "requests for the unapproved persona").toBe(0);

    // The approved tablet persona is edited by hand: its text size no longer matches its approval.
    const text = fs.readFileSync(PROJECT_PERSONAS, "utf8");
    expect(text.split("text_size: small").length - 1).toBe(1);
    fs.writeFileSync(PROJECT_PERSONAS, text.replace("text_size: small", "text_size: largest"));

    const changedDir = path.join(temp("meyar-persona-web-changed-"), "report");
    const beforeChanged = front.count();
    const changed = await cli(runArgs(front.address, changedDir, "tablet-en-small"));
    expect(changed.code).toBe(2);
    expect(changed.err).toContain("meyar personas approve tablet-en-small");
    expect(changed.err).toContain("was changed after it was approved");
    expect(folderIsEmpty(changedDir)).toBe(true);
    expect(front.count() - beforeChanged, "requests for the changed persona").toBe(0);
  });
});

function missing(): never {
  throw new Error("the report has no persona");
}
