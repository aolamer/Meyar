import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { createServer } from "../../packages/checks/src/mcp/protocol.js";
import { createMcpHandlers } from "../../packages/checks/src/mcp/tools.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, demoScenarios, resultOf } from "./helpers.js";

const TIMEOUT = 240_000;

/** `meyar mcp` for a project folder, driven by the official client, with the real commands behind it. */
async function connect(dir: string): Promise<Client> {
  const handlers = createMcpHandlers({
    projectDir: dir,
    version: "test",
    run: async (argv) => {
      let out = "";
      let err = "";
      const code = await main(
        [
          ...argv,
          ...(argv[0] === "run" || argv[0] === "map" || argv[0] === "inspect"
            ? ["--no-sandbox"]
            : []),
        ],
        {
          out: (text) => {
            out += text;
          },
          err: (text) => {
            err += text;
          },
        },
      );
      return { code, out, err };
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
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(transport);
  return client;
}

function listing(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(dir, full).split(path.sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

interface Part {
  readonly type: string;
  readonly text?: string;
  readonly data?: string;
  readonly mimeType?: string;
}
interface Outcome {
  readonly content: readonly Part[];
  readonly isError?: boolean;
}
const textOf = (result: Outcome): string =>
  result.content.map((part) => part.text ?? "").join("\n");
const call = async (
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<Outcome> => (await client.callTool({ name, arguments: args })) as unknown as Outcome;

describe("meyar mcp against the demo store", () => {
  let dir = "";
  let store: Awaited<ReturnType<typeof startDemoStore>>;
  let client: Client;

  beforeAll(async () => {
    store = await startDemoStore();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-mcp-e2e-"));
    fs.copyFileSync(DEMO_CONFIG_FILE, path.join(dir, "meyar.config.yaml"));
    fs.copyFileSync(DEMO_MAP_FILE, path.join(dir, "meyar.map.json"));
    fs.cpSync(path.join(path.dirname(DEMO_MAP_FILE), "shapes"), path.join(dir, "shapes"), {
      recursive: true,
    });
    fs.copyFileSync(
      await demoScenarios(["product-to-checkout", "checkout-contact-forms"]),
      path.join(dir, "meyar.scenarios.yaml"),
    );
    client = await connect(dir);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("outlines a page as untrusted data", { timeout: TIMEOUT }, async () => {
    const result = await call(client, "meyar_inspect", { url: `${store.address}/` });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toMatch(/UNTRUSTED PAGE CONTENT/u);
  });

  it("checks the map and returns the photos, so a chat that cannot read files can see them", {
    timeout: TIMEOUT,
  }, async () => {
    const result = await call(client, "meyar_map_check", { url: store.address });
    expect(result.isError).toBeFalsy();
    const parts = result.content;
    const checks = JSON.parse(parts[0]?.text ?? "[]") as { element: string; status: string }[];
    expect(checks.find((check) => check.element === "checkout.vat")?.status).toBe("ok");
    const images = parts.filter((part) => part.type === "image");
    expect(images.length).toBeGreaterThan(0);
    expect(images.length).toBeLessThanOrEqual(10);
    for (const image of images) {
      const bytes = Buffer.from(image.data ?? "", "base64");
      // The type the client is told is the type of the bytes.
      expect(image.mimeType).toBe(bytes[0] === 0xff ? "image/jpeg" : "image/png");
      expect(bytes.length).toBeGreaterThan(1000);
    }
    // Each photo is named before it, so the chat knows which element it shows.
    expect(parts.some((part) => part.text?.startsWith("Photo: checkout.vat"))).toBe(true);
  });

  it("runs the approved journeys, passes the clean store and fails the planted bug", {
    timeout: TIMEOUT,
  }, async () => {
    const clean = await call(client, "meyar_run", { url: store.address, format: "json" });
    expect(clean.isError).toBeFalsy();
    const report = JSON.parse(textOf(clean)) as RunReport;
    expect(resultOf(report, "checkout.vat")?.status).toBe("pass");
    expect(resultOf(report, "checkout.phone")?.status).toBe("pass");
    // The contact details the developer keeps in the config never reach the agent.
    for (const secret of ["0512345678", "966512345678", "شارع الملك فهد"])
      expect(textOf(clean)).not.toContain(secret);

    const planted = await startDemoStore({ bugs: ["wrong-vat"] });
    try {
      const summary = await call(client, "meyar_run", { url: planted.address });
      expect(summary.isError).toBeFalsy();
      expect(textOf(summary)).toMatch(/checkout\.vat/u);
      expect(planted.state.orders).toEqual([]);
      expect(planted.otherSite.requests).toEqual([]);
    } finally {
      await planted.close();
    }
    expect(store.state.orders).toEqual([]);
  });

  it("writes only the report and photo folders, and refuses a store that is not the developer's", {
    timeout: TIMEOUT,
  }, async () => {
    const files = listing(dir);
    const allowed =
      /^(meyar\.config\.yaml|meyar\.map\.json|shapes\/.+|meyar\.scenarios\.yaml|meyar-report\/.+|meyar-map-check\/.+)$/u;
    expect(files.filter((file) => !allowed.test(file))).toEqual([]);
    expect(files).toContain("meyar-report/report.html");
    const other = await call(client, "meyar_run", { url: "https://example.com/" });
    expect(other.isError).toBe(true);
    expect(textOf(other)).toMatch(/meyar init/u);
    expect(listing(dir)).toEqual(files);
  });

  it("refuses an address with platform ios before it runs anything, and offers no tool that builds the helper", {
    timeout: TIMEOUT,
  }, async () => {
    const before = listing(dir);
    for (const name of ["meyar_inspect", "meyar_map_check", "meyar_run"]) {
      const refused = await call(client, name, { platform: "ios", url: store.address });
      expect(refused.isError, name).toBe(true);
      expect(textOf(refused), name).toMatch(
        /An iOS run takes no address\. The app is named by ios\.app/u,
      );
    }
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).filter((name) => /helper/u.test(name))).toEqual([]);
    expect(listing(dir)).toEqual(before);
    expect(store.state.orders).toEqual([]);
  });
});
