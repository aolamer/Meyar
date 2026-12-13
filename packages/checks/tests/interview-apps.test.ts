import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectProject } from "../src/config/detect.js";
import { buildConfig, interview, renderConfig } from "../src/config/init.js";
import { loadConfig } from "../src/config/load.js";
import { RunError } from "../src/scan/errors.js";

/**
 * The app question of contract production-runs.md section 7: asked last, only when the project
 * holds an app and there is somebody to ask, with no default, and written as apps.production
 * (test as none).
 */

const PROMPT =
  "When Meyar tests your mobile app, which backend may it use? test (a test backend only), read_only (also production, looking only) or full (also production, with the journeys you approve)";
const STOP = "apps: choose test, read_only or full.";
const isAppsPrompt = (prompt: string): boolean => prompt.startsWith(PROMPT);
/** The scope question, asked before the app question; these tests answer it with all. */
const isScopePrompt = (prompt: string): boolean =>
  prompt.startsWith("What should a plain meyar run check?");

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(appDir?: "android" | "ios"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-interview-apps-"));
  created.push(dir);
  if (appDir !== undefined) fs.mkdirSync(path.join(dir, appDir));
  return dir;
}

/** Answers the other questions with their defaults (an empty answer takes the default). */
function answering(word: string) {
  return async (prompt: string): Promise<string> =>
    isAppsPrompt(prompt) ? word : isScopePrompt(prompt) ? "all" : "";
}

describe("the interview's app question", () => {
  it("is asked when the project holds an android or ios folder", async () => {
    for (const appDir of ["android", "ios"] as const) {
      const asked: string[] = [];
      await interview(detectProject(scratch(appDir)), {}, async (prompt) => {
        asked.push(prompt);
        return isAppsPrompt(prompt) ? "test" : isScopePrompt(prompt) ? "all" : "";
      });
      expect(asked.some(isAppsPrompt), appDir).toBe(true);
    }
  });

  it("is not asked without an app folder", async () => {
    const asked: string[] = [];
    const answers = await interview(detectProject(scratch()), {}, async (prompt) => {
      asked.push(prompt);
      return isScopePrompt(prompt) ? "all" : "";
    });
    expect(asked.some(isAppsPrompt)).toBe(false);
    expect(answers.apps).toBeUndefined();
  });

  it("is not asked with nobody to ask, and nothing about apps is written", async () => {
    const answers = await interview(detectProject(scratch("android")), {}, null);
    expect(answers.apps).toBeUndefined();
    const config = buildConfig(answers, "2026-12-08");
    expect("apps" in config).toBe(false);
    expect(renderConfig(config, null)).not.toMatch(/^apps:/mu);
  });

  it("asks the exact prompt, last, with no default shown", async () => {
    const asked: string[] = [];
    await interview(detectProject(scratch("android")), {}, async (prompt) => {
      asked.push(prompt);
      return isAppsPrompt(prompt) ? "read_only" : isScopePrompt(prompt) ? "all" : "";
    });
    expect(asked.at(-1)).toBe(`${PROMPT}: `);
    const appsLine = asked.find(isAppsPrompt) ?? "";
    expect(appsLine).not.toContain("[");
    expect(appsLine).toBe(`${PROMPT}: `);
  });

  it("asks again on an empty answer and stops after three", async () => {
    let asks = 0;
    const error = await interview(detectProject(scratch("android")), {}, async (prompt) => {
      if (isAppsPrompt(prompt)) asks += 1;
      return isScopePrompt(prompt) ? "all" : "";
    }).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(RunError);
    expect((error as RunError).message).toBe(STOP);
    expect((error as RunError).code).toBe("invalid_options");
    expect(asks).toBe(3);
  });

  it("stops on an unknown word with the exact text", async () => {
    const unknown = await interview(
      detectProject(scratch("android")),
      {},
      answering("everything"),
    ).catch((thrown: unknown) => thrown);
    expect(unknown).toBeInstanceOf(RunError);
    expect((unknown as RunError).message).toBe(STOP);
  });

  it("asks again on empty answers and stops at three asks in all", async () => {
    let asks = 0;
    const error = await interview(detectProject(scratch("android")), {}, async (prompt) => {
      if (isScopePrompt(prompt)) return "all";
      if (isAppsPrompt(prompt)) asks += 1;
      return asks < 3 ? "" : "banana";
    }).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(RunError);
    expect((error as RunError).message).toBe(STOP);
    expect(asks).toBe(3);
  });

  it("writes test as none, and read_only and full as themselves", async () => {
    const dir = detectProject(scratch("android"));
    for (const [word, production] of [
      ["test", "none"],
      ["read_only", "read_only"],
      ["full", "full"],
    ] as const) {
      const answers = await interview(dir, {}, answering(word));
      expect(answers.apps, word).toBe(word);
      expect(buildConfig(answers, "2026-12-08").apps).toEqual({ production });
    }
  });

  it("a preset answer is never asked, with or without somebody to ask", async () => {
    const dir = detectProject(scratch("android"));
    const asked = await interview(dir, { apps: "test" }, async (prompt) => {
      if (isAppsPrompt(prompt)) throw new Error("the preset must leave the app question unasked");
      return isScopePrompt(prompt) ? "all" : "";
    });
    expect(asked.apps).toBe("test");
    const silent = await interview(dir, { apps: "full" }, null);
    expect(silent.apps).toBe("full");
  });

  it("the file the answer writes parses with the config schema", async () => {
    const dir = scratch("android");
    const detected = detectProject(dir);
    const answers = await interview(detected, {}, answering("read_only"));
    const text = renderConfig(buildConfig(answers, "2026-12-08"), detected);
    const file = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(file, text);
    expect(loadConfig(file).apps).toEqual({ production: "read_only" });
  });
});
