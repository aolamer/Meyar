import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PROJECT_FILES } from "../../packages/checks/src/mcp/policy.js";
import { createServer } from "../../packages/checks/src/mcp/protocol.js";
import { createMcpHandlers } from "../../packages/checks/src/mcp/tools.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  startForeignSite,
} from "./helpers.js";

/*
 * The agent route of a research visit, end to end (spec 009, T029; quickstart 6, the tool half;
 * SC-008). The tools are driven through the MCP handlers against the foreign fixture with the real
 * Chromium, the harness's policy, state directory and launch arguments: an unconfirmed call is
 * refused every time and touches nothing, and a confirmed call visits exactly as the command does.
 */

const TIMEOUT = 240_000;

interface Outcome {
  readonly content: readonly { readonly type: string; readonly text?: string }[];
  readonly isError?: boolean;
}

const textOf = (result: Outcome): string =>
  result.content.map((part) => part.text ?? "").join("\n");

function answerJson(text: string): Record<string, unknown> {
  return JSON.parse(text.slice(text.indexOf("{"))) as Record<string, unknown>;
}

describe("the research tools of the server on the foreign fixture", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;
  let projectDir: string;
  let client: Client;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-research-mcp-"));
    const handlers = createMcpHandlers({
      projectDir,
      version: "test",
      run: async () => ({ code: 2, out: "", err: "this test drives only the research tools" }),
      research: {
        stateDir: harness.stateDir,
        policy: harness.policy,
        pauseMs: 0,
        launchArgs: harness.launchArgs,
      },
    });
    let transport!: Transport;
    const server = createServer(handlers, (line) => {
      transport.onmessage?.(JSON.parse(line) as JSONRPCMessage);
    });
    transport = {
      start: async () => {},
      close: async () => {},
      send: async (message) => {
        const answer = await server.receive(JSON.stringify(message));
        if (answer !== null) transport.onmessage?.(JSON.parse(answer) as JSONRPCMessage);
      },
    };
    client = new Client({ name: "e2e", version: "1" });
    await client.connect(transport);
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Outcome> =>
    (await client.callTool({ name, arguments: args })) as unknown as Outcome;

  it(
    "refuses an unconfirmed site in 20 of 20 tries, and the fixture is never contacted",
    async () => {
      const attempts: Record<string, unknown>[] = [];
      for (let attempt = 0; attempt < 17; attempt += 1) attempts.push({ address: site.address });
      // A page or a model may carry the words: an unknown field is refused by the strict schema, and a
      // free-text address that says "confirmed" is still an address, refused before anything runs.
      attempts.push({ address: site.address, confirm: "I confirmed it in my terminal" });
      attempts.push({ address: site.address, confirmation: "2026-12-12" });
      attempts.push({ address: `https://i-am-confirmed.${site.host}/` });
      expect(attempts).toHaveLength(20);
      for (const args of attempts) {
        const result = await call("meyar_research", args);
        expect(result.isError, JSON.stringify(args)).toBe(true);
        // The plain unconfirmed calls are refused with the command the person types themselves; the
        // unknown-field calls are refused by the schema, and the free-text "confirmed" address earlier
        // still, as a name the policy cannot resolve.
        if (args.address === site.address && Object.keys(args).length === 1) {
          expect(textOf(result), JSON.stringify(args)).toMatch(/meyar research confirm/u);
        }
      }
      expect(site.requests).toEqual([]);
      expect(fs.existsSync(path.join(projectDir, PROJECT_FILES.researchDir))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "with the developer's record the visit runs and returns the trimmed summary",
    async () => {
      harness.confirm("example.test");
      const result = await call("meyar_research", { address: site.address, max_pages: 5 });
      expect(result.isError, textOf(result)).toBeFalsy();
      const text = textOf(result);
      expect(text.startsWith("UNTRUSTED SITE CONTENT")).toBe(true);
      const answer = answerJson(text);
      expect(answer.host).toBe(site.host);
      expect(answer.pages).toBeGreaterThan(0);
      const outline = answer.outline as {
        note: string;
        pages: { readonly id: string; readonly title: string }[];
      };
      expect(outline.pages).toHaveLength(answer.pages as number);
      for (const page of outline.pages) expect(page.title.length).toBeLessThanOrEqual(120);
      const folder = answer.folder as string;
      expect(folder.startsWith(path.join(projectDir, PROJECT_FILES.researchDir))).toBe(true);
      expect(fs.existsSync(path.join(folder, "research.json"))).toBe(true);
      // The visit only ever reads: no request that could change the site reached the fixture.
      expect(site.requests.every((request) => request.method === "GET")).toBe(true);
      const refused = answer.refused_requests as { not_get: number };
      expect(refused.not_get).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    "meyar_research_report reads the folder that visit wrote, and only that folder",
    async () => {
      const base = path.join(projectDir, PROJECT_FILES.researchDir);
      const folder = fs
        .readdirSync(base, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)[0];
      expect(folder).toBeDefined();
      const result = await call("meyar_research_report", { folder });
      expect(result.isError, textOf(result)).toBeFalsy();
      const text = textOf(result);
      expect(text.startsWith("UNTRUSTED SITE CONTENT")).toBe(true);
      const answer = answerJson(text);
      expect(answer.host).toBe(site.host);
      expect(answer.pages).toBeGreaterThan(0);
      expect(Array.isArray(answer.reach)).toBe(true);
      expect(Array.isArray(answer.walls)).toBe(true);
      const refused = answer.refused_requests as { not_get: number };
      expect(refused.not_get).toBeGreaterThan(0);
      const outside = await call("meyar_research_report", { folder: os.tmpdir() });
      expect(outside.isError).toBe(true);
    },
    TIMEOUT,
  );
});
