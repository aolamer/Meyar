import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { serveMcp } from "../src/cli/mcp.js";
import { absenceChanges, checkAddress, checkNoAddress, PolicyError } from "../src/mcp/policy.js";
import { createServer } from "../src/mcp/protocol.js";
import { createMcpHandlers, type RunCli } from "../src/mcp/tools.js";
import { parseScenarios, type RawStep, scenarioHash } from "../src/run/scenario.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-mcp-"));
  created.push(dir);
  return dir;
}

/** What a fake runner was asked, so a test can see the exact command a tool built. */
function recorder(reply: { code?: number; out?: string; err?: string } = {}) {
  const calls: string[][] = [];
  const run: RunCli = async (argv) => {
    calls.push([...argv]);
    return { code: reply.code ?? 0, out: reply.out ?? "{}\n", err: reply.err ?? "" };
  };
  return { calls, run };
}

/** The official SDK client, connected to the server with no process in between. */
async function connect(dir: string, run: RunCli) {
  const handlers = createMcpHandlers({ projectDir: dir, version: "9.9.9", run });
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
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

const MAP = {
  version: 1,
  slots: { product: "/product/dates" },
  elements: {
    "checkout.vat": {
      page: "checkout",
      find: { role: "definition", after: "ضريبة القيمة المضافة" },
    },
  },
};

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((part) => part.text ?? "").join("\n");
}

describe("the server as the official client sees it", () => {
  it("initializes, lists its tools and answers a call", async () => {
    const { run, calls } = recorder({ out: '{"elements":{"list":[]}}\n' });
    const client = await connect(project(), run);
    expect(client.getServerVersion()).toMatchObject({ name: "meyar", version: "9.9.9" });
    expect(client.getInstructions()).toMatch(/untrusted data/u);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "meyar_ai_status",
      "meyar_draft_journey",
      "meyar_explore",
      "meyar_inspect",
      "meyar_map_accept",
      "meyar_map_check",
      "meyar_map_get",
      "meyar_map_save",
      "meyar_orders_check",
      "meyar_orders_run",
      "meyar_pack_info",
      "meyar_project_status",
      "meyar_proposals_list",
      "meyar_research",
      "meyar_research_report",
      "meyar_run",
      "meyar_scenarios_propose",
      "meyar_scenarios_status",
      "meyar_setup_accept",
      "meyar_setup_propose",
      "meyar_setup_questions",
      "meyar_setup_save_profile",
      "meyar_tracking_check",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.description?.length ?? 0).toBeGreaterThan(40);
    }
    const result = await client.callTool({ name: "meyar_pack_info", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(calls[0]?.slice(0, 2)).toEqual(["pack", "check"]);
  });

  it("has no tool that approves a journey, initialises a project or says an element is absent", async () => {
    const client = await connect(project(), recorder().run);
    const { tools } = await client.listTools();
    for (const tool of tools) expect(tool.name).not.toMatch(/approve|init|absent|confirm/u);
    // No input of any tool can approve a journey either: the draft tool checks and never takes an approval.
    for (const tool of tools) {
      const inputs = Object.keys((tool.inputSchema.properties ?? {}) as Record<string, unknown>);
      for (const input of inputs) expect(input, tool.name).not.toMatch(/approv|confirm/iu);
    }
    const mapSave = tools.find((tool) => tool.name === "meyar_map_save");
    expect(mapSave?.description).toMatch(/cannot add, change or drop an absent entry/u);
  });

  it("refuses a tool that does not exist and arguments that are not right", async () => {
    const { run, calls } = recorder();
    const client = await connect(project(), run);
    await expect(client.callTool({ name: "meyar_approve", arguments: {} })).rejects.toThrow();
    const extra = await client.callTool({
      name: "meyar_pack_info",
      arguments: { pack: "sa-commerce", path: "/etc" },
    });
    expect(extra.isError).toBe(true);
    const wrong = await client.callTool({ name: "meyar_inspect", arguments: { url: 3 } });
    expect(wrong.isError).toBe(true);
    const flag = await client.callTool({ name: "meyar_pack_info", arguments: { pack: "--help" } });
    expect(flag.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe("the protocol on its own", () => {
  const handlers = createMcpHandlers({ projectDir: ".", version: "1.0.0", run: recorder().run });
  const server = () => createServer(handlers, () => {});

  it("answers ping, rejects what it does not know and stays quiet on notifications", async () => {
    const s = server();
    expect(
      JSON.parse((await s.receive('{"jsonrpc":"2.0","id":1,"method":"ping"}')) as string),
    ).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {},
    });
    expect(
      JSON.parse((await s.receive('{"jsonrpc":"2.0","id":2,"method":"resources/list"}')) as string)
        .error.code,
    ).toBe(-32601);
    expect(await s.receive('{"jsonrpc":"2.0","method":"notifications/initialized"}')).toBeNull();
    expect(await s.receive("")).toBeNull();
    expect(JSON.parse((await s.receive("not json")) as string).error.code).toBe(-32700);
    expect(JSON.parse((await s.receive("[1,2]")) as string).error.code).toBe(-32600);
    expect(
      JSON.parse(
        (await s.receive(
          '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"x"}}',
        )) as string,
      ).error.code,
    ).toBe(-32602);
  });

  it("agrees on a protocol version it knows, or offers its newest", async () => {
    const s = server();
    const ask = async (version: string) =>
      JSON.parse(
        (await s.receive(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: { protocolVersion: version },
          }),
        )) as string,
      ).result.protocolVersion;
    expect(await ask("2025-03-26")).toBe("2025-03-26");
    expect(await ask("2099-01-01")).toBe("2025-11-25");
  });

  it("answers a ping while a tool call is still running, and never runs a call that has no id", async () => {
    let release: () => void = () => {};
    const ran: string[] = [];
    const server = createServer(
      {
        serverName: "t",
        serverVersion: "1",
        instructions: "",
        tools: [{ name: "wait", description: "x", inputSchema: { type: "object" } }],
        call: async (name) => {
          ran.push(name);
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return { content: [{ type: "text", text: "done" }] };
        },
      },
      () => {},
    );
    const call = server.receive(
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"wait"}}',
    );
    expect(
      JSON.parse((await server.receive('{"jsonrpc":"2.0","id":2,"method":"ping"}')) as string).id,
    ).toBe(2);
    expect(
      JSON.parse((await server.receive('{"jsonrpc":"2.0","id":3,"method":"tools/list"}')) as string)
        .result.tools,
    ).toHaveLength(1);
    // A call with no id can never be answered, so it is not run (and is not queued behind the first).
    expect(
      await server.receive('{"jsonrpc":"2.0","method":"tools/call","params":{"name":"wait"}}'),
    ).toBeNull();
    release();
    expect(JSON.parse((await call) as string).result.content[0].text).toBe("done");
    expect(ran).toEqual(["wait"]);
  });

  it("answers one request at a time, in order, and reports progress while a tool works", async () => {
    const order: string[] = [];
    const slow = createServer(
      {
        serverName: "t",
        serverVersion: "1",
        instructions: "",
        tools: [{ name: "wait", description: "x", inputSchema: { type: "object" } }],
        call: async (_name, args) => {
          const label = (args as { label: string }).label;
          order.push(`start ${label}`);
          await new Promise((resolve) => setTimeout(resolve, label === "a" ? 30 : 1));
          order.push(`end ${label}`);
          return { content: [{ type: "text", text: label }] };
        },
      },
      () => {},
    );
    const call = (id: number, label: string) =>
      slow.receive(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "wait", arguments: { label } },
        }),
      );
    await Promise.all([call(1, "a"), call(2, "b")]);
    expect(order).toEqual(["start a", "end a", "start b", "end b"]);
  });
});

describe("meyar mcp over streams", () => {
  it("reads one message per line, writes only protocol messages and finishes when input ends", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let written = "";
    output.on("data", (chunk: Buffer) => {
      written += chunk.toString();
    });
    const done = serveMcp(
      { dir: project() },
      { input, output, run: recorder().run, version: "1.0.0" },
    );
    for (const message of [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "1" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]) {
      input.write(`${JSON.stringify(message)}\n`);
    }
    input.end();
    expect(await done).toBe(0);
    const lines = written.trim().split("\n");
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(JSON.parse(line).jsonrpc).toBe("2.0");
    expect(JSON.parse(lines[1] as string).result.tools.length).toBe(23);
  });

  it("works in the project folder, so a config is found by its usual name there", async () => {
    const before = process.cwd();
    const dir = project();
    const input = new PassThrough();
    const done = serveMcp(
      { dir },
      { input, output: new PassThrough(), run: recorder().run, version: "1" },
    );
    try {
      expect(fs.realpathSync(process.cwd())).toBe(fs.realpathSync(dir));
    } finally {
      input.end();
      await done;
      process.chdir(before);
    }
  });

  it("does not fall over when the client has gone away", async () => {
    // Read before serveMcp starts: it moves into the project folder at once, and a test that saved that
    // folder as the one to go back to would end inside it. Windows cannot delete the folder a process is in.
    const before = process.cwd();
    const input = new PassThrough();
    const output = new PassThrough();
    const done = serveMcp({ dir: project() }, { input, output, run: recorder().run, version: "1" });
    try {
      output.destroy();
      input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
      input.end();
      expect(await done).toBe(0);
      expect(fs.realpathSync(process.cwd())).toBe(fs.realpathSync(before));
    } finally {
      process.chdir(before);
    }
  });

  it("will not start on a folder that does not exist", async () => {
    await expect(
      serveMcp(
        { dir: path.join(project(), "missing") },
        { input: new PassThrough(), output: new PassThrough(), run: recorder().run, version: "1" },
      ),
    ).rejects.toThrow(/project folder does not exist/u);
  });

  it("is reached through the command line", async () => {
    let err = "";
    const io: Io = { out: () => {}, err: (text) => (err += text) };
    expect(await main(["mcp", "--dir", path.join(project(), "missing")], io)).toBe(2);
    expect(err).toMatch(/does not exist/u);
    expect(await main(["mcp", "extra"], io)).toBe(2);
  });
});

async function writeConfig(dir: string, extra: string[]): Promise<void> {
  const quiet: Io = { out: () => {}, err: () => {} };
  const code = await main(
    [
      "init",
      "--defaults",
      "--country",
      "SA",
      "--language",
      "ar",
      "--payment",
      "mada",
      "--vat-registered",
      "yes",
      "--stage",
      "pre_launch",
      "--dir",
      dir,
      "--out",
      path.join(dir, "meyar.config.yaml"),
      ...extra,
    ],
    quiet,
  );
  expect(code).toBe(0);
}

describe("which store the tools will visit", () => {
  it("allows an address on this machine and nothing else without a config", () => {
    const dir = project();
    expect(checkAddress(dir, "http://localhost:3000/p/1")).toBe("http://localhost:3000/p/1");
    expect(checkAddress(dir, "http://127.0.0.1:8080/")).toBe("http://127.0.0.1:8080/");
    for (const address of [
      "https://example.com/",
      "https://shop.example.sa",
      "http://evil.test.example.com",
    ]) {
      expect(() => checkAddress(dir, address), address).toThrow(PolicyError);
    }
  });

  it("does not take a public name for this machine because it starts with 127.", () => {
    const dir = project();
    for (const address of [
      "http://127.evil.example/",
      "http://127.0.0.1.evil.example:8080/",
      "http://localhost.evil.example/",
      "http://evil-localhost/",
    ]) {
      expect(() => checkAddress(dir, address), address).toThrow(PolicyError);
    }
    for (const address of [
      "http://127.0.0.1:3000/",
      "http://127.1.2.3/",
      "http://[::1]:3000/",
      "http://app.localhost:3000/",
    ]) {
      expect(checkAddress(dir, address), address).toBe(address);
    }
  });

  it("does not take a name that may be another computer on the network for this machine", () => {
    const dir = project();
    for (const address of [
      "http://router.local/",
      "http://metadata.google.internal/",
      "http://shop.test/",
    ]) {
      expect(() => checkAddress(dir, address), address).toThrow(
        /not the one in meyar.config.yaml/u,
      );
    }
  });

  it("allows such a name when the developer wrote it as target.url", async () => {
    const dir = project();
    await writeConfig(dir, ["--url", "http://shop.test/"]);
    expect(checkAddress(dir, "http://shop.test/cart")).toBe("http://shop.test/cart");
    expect(() => checkAddress(dir, "http://other.test/")).toThrow(PolicyError);
  });

  it("refuses what is not an address a browser could open", () => {
    const dir = project();
    for (const address of [
      "--help",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "http://user:pass@localhost/",
      "not a url",
    ]) {
      expect(() => checkAddress(dir, address), address).toThrow(PolicyError);
    }
  });

  it("allows the store the developer named as target.url, and no other", async () => {
    const dir = project();
    await writeConfig(dir, ["--url", "https://staging.myshop.example/"]);
    expect(checkAddress(dir, "https://staging.myshop.example/cart")).toBe(
      "https://staging.myshop.example/cart",
    );
    expect(() => checkAddress(dir, "https://other.example/")).toThrow(
      /not the one in meyar.config.yaml/u,
    );
    expect(() => checkAddress(dir, "https://staging.myshop.example.evil.example/")).toThrow(
      PolicyError,
    );
  });

  it("allows an audited store only with the permission the developer confirmed in the terminal", async () => {
    const dir = project();
    await writeConfig(dir, [
      "--mode",
      "audit",
      "--url",
      "https://shop.example.sa/",
      "--confirm-permission",
    ]);
    expect(checkAddress(dir, "https://shop.example.sa/p/1")).toBe("https://shop.example.sa/p/1");
    const without = project();
    fs.writeFileSync(
      path.join(without, "meyar.config.yaml"),
      fs
        .readFileSync(path.join(dir, "meyar.config.yaml"), "utf8")
        .replace(/permission:[\s\S]*?(?=\n\S|$)/u, ""),
    );
    expect(() => checkAddress(without, "https://shop.example.sa/")).toThrow(/permission/u);
  });

  it("is checked before a browser is started", async () => {
    const { run, calls } = recorder();
    const client = await connect(project(), run);
    for (const name of ["meyar_inspect", "meyar_map_check", "meyar_run"]) {
      const result = await client.callTool({
        name,
        arguments: { url: "https://somebody-elses-store.example/" },
      });
      expect(result.isError, name).toBe(true);
      expect(textOf(result), name).toMatch(/meyar init/u);
    }
    expect(calls).toEqual([]);
  });
});

describe("what the tools say about themselves", () => {
  it("call only the tools that visit nothing and write nothing read-only", async () => {
    const client = await connect(project(), recorder().run);
    const { tools } = await client.listTools();
    const readOnly = tools
      .filter((tool) => tool.annotations?.readOnlyHint === true)
      .map((tool) => tool.name)
      .sort();
    // meyar_inspect and meyar_map_check can walk a journey (add to cart, checkout); map_check writes photos.
    expect(readOnly).toEqual([
      "meyar_ai_status",
      "meyar_map_get",
      "meyar_pack_info",
      "meyar_project_status",
      "meyar_proposals_list",
      "meyar_research_report",
      "meyar_scenarios_status",
      "meyar_setup_questions",
      "meyar_tracking_check",
    ]);
    for (const tool of tools) expect(tool.annotations?.destructiveHint).toBe(false);
  });
});

describe("the commands the tools build", () => {
  it("point at fixed files in the project folder and the bundled pack, never at a path the model gave", async () => {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      fs.readFileSync(path.join(DEMO, "meyar.config.yaml")),
    );
    const { run, calls } = recorder({ out: "[]\n" });
    const client = await connect(dir, run);
    await client.callTool({
      name: "meyar_run",
      arguments: { url: "http://localhost:3000/", maxMinutes: 2 },
    });
    await client.callTool({
      name: "meyar_map_check",
      arguments: { url: "http://localhost:3000/" },
    });
    await client.callTool({ name: "meyar_scenarios_propose", arguments: {} });
    await client.callTool({
      name: "meyar_inspect",
      arguments: { url: "http://localhost:3000/cart", scenario: "product-to-checkout", steps: 3 },
    });
    const [runArgs, checkArgs, proposeArgs, inspectArgs] = calls as [
      string[],
      string[],
      string[],
      string[],
    ];
    const inside = (value: string | undefined): boolean =>
      value !== undefined && path.resolve(value).startsWith(`${path.resolve(dir)}${path.sep}`);
    expect(runArgs[0]).toBe("run");
    expect(inside(runArgs[runArgs.indexOf("--report-dir") + 1])).toBe(true);
    expect(inside(runArgs[runArgs.indexOf("--map") + 1])).toBe(true);
    expect(inside(runArgs[runArgs.indexOf("--config") + 1])).toBe(true);
    expect(runArgs[runArgs.indexOf("--pack") + 1]).toBe(path.join(ROOT, "packs", "sa-commerce"));
    expect(runArgs[runArgs.indexOf("--max-minutes") + 1]).toBe("2");
    expect(runArgs).not.toContain("--json");
    expect(inside(checkArgs[checkArgs.indexOf("--out") + 1])).toBe(true);
    expect(inside(proposeArgs[proposeArgs.indexOf("--out") + 1])).toBe(true);
    expect(inspectArgs.slice(0, 2)).toEqual(["inspect", "http://localhost:3000/cart"]);
    expect(inspectArgs[inspectArgs.indexOf("--steps") + 1]).toBe("3");
    // No tool can start a run that skips the approval, the sandbox or the safety layers.
    for (const argv of calls)
      for (const flag of ["--yes", "--no-sandbox", "--headed", "--force", "--confirm-permission"])
        expect(argv).not.toContain(flag);
  });

  it("add the developer's next step to a proposal, because only they approve", async () => {
    const client = await connect(project(), recorder({ out: "Proposed 3 scenarios\n" }).run);
    const result = await client.callTool({ name: "meyar_scenarios_propose", arguments: {} });
    expect(textOf(result)).toMatch(
      /Nothing is approved yet[\s\S]*meyar scenarios approve --from meyar.scenarios.proposed.yaml\s+\(it shows each journey and asks\)/u,
    );
  });

  it("turn a command that could not start into an error, and a failed rule into a result", async () => {
    const failed = await connect(
      project(),
      recorder({ code: 2, err: "The map file cannot be read\n" }).run,
    );
    const bad = await failed.callTool({
      name: "meyar_run",
      arguments: { url: "http://localhost:3000/", all: true },
    });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toMatch(/map file cannot be read/u);
    const finding = await connect(project(), recorder({ code: 1, out: "1 rule failed\n" }).run);
    const result = await finding.callTool({
      name: "meyar_run",
      arguments: { url: "http://localhost:3000/", all: true },
    });
    expect(result.isError).toBeFalsy();
  });
});

function listing(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(dir, full));
    }
  };
  walk(dir);
  return out.sort();
}

describe("meyar_map_save", () => {
  it("saves a valid map, keeps the earlier one, and writes nothing else", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "package.json"), "{}");
    const client = await connect(dir, recorder().run);
    const first = await client.callTool({ name: "meyar_map_save", arguments: { map: MAP } });
    expect(first.isError).toBeFalsy();
    expect(listing(dir)).toEqual(["meyar.map.json", "package.json"]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8"))).toEqual(MAP);
    const next = {
      ...MAP,
      elements: {
        ...MAP.elements,
        "checkout.total": { page: "checkout", find: { css: ".total" } },
      },
    };
    const second = await client.callTool({
      name: "meyar_map_save",
      arguments: { map: JSON.stringify(next) },
    });
    expect(textOf(second)).toMatch(/1 new, 0 removed/u);
    expect(listing(dir)).toEqual(["meyar.map.json", "meyar.map.previous.json", "package.json"]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.previous.json"), "utf8"))).toEqual(
      MAP,
    );
    expect(textOf(await client.callTool({ name: "meyar_map_get", arguments: {} }))).toContain(
      "checkout.total",
    );
  });

  it("refuses a map that does not fit the format, names the problem, and leaves the file as it was", async () => {
    const dir = project();
    const client = await connect(dir, recorder().run);
    await client.callTool({ name: "meyar_map_save", arguments: { map: MAP } });
    const before = fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8");
    const bad = await client.callTool({
      name: "meyar_map_save",
      arguments: {
        map: { version: 1, elements: { Total: { page: "checkout", find: { css: ".x" } } } },
      },
    });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toMatch(/nothing was saved/u);
    expect(textOf(bad)).toContain("meyar.map.json");
    expect(textOf(bad)).not.toContain(".tmp-");
    expect(
      (await client.callTool({ name: "meyar_map_save", arguments: { map: "{not json" } })).isError,
    ).toBe(true);
    expect(fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8")).toBe(before);
    expect(listing(dir)).toEqual(["meyar.map.json"]);
  });

  it("will not say a store lacks an element, but keeps what the developer already said", async () => {
    const dir = project();
    const client = await connect(dir, recorder().run);
    const absent = { state: "absent", confirmed: "2026-12-06", page: "checkout" };
    const claim = await client.callTool({
      name: "meyar_map_save",
      arguments: { map: { ...MAP, elements: { ...MAP.elements, "checkout.fees": absent } } },
    });
    expect(claim.isError).toBe(true);
    expect(textOf(claim)).toMatch(/checkout\.fees[\s\S]*Only the developer says that/u);
    expect(fs.existsSync(path.join(dir, "meyar.map.json"))).toBe(false);
    // The developer writes the entry by hand; a later save from the agent keeps it as it is.
    const withAbsent = { ...MAP, elements: { ...MAP.elements, "checkout.fees": absent } };
    fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify(withAbsent));
    const kept = await client.callTool({ name: "meyar_map_save", arguments: { map: withAbsent } });
    expect(kept.isError).toBeFalsy();
    const changed = await client.callTool({
      name: "meyar_map_save",
      arguments: {
        map: {
          ...withAbsent,
          elements: {
            ...withAbsent.elements,
            "checkout.fees": { ...absent, confirmed: "2026-12-07" },
          },
        },
      },
    });
    expect(changed.isError).toBe(true);
  });

  it("tells a new absence, a changed one and a dropped one from a kept one", () => {
    const entry = { page: "checkout", state: "absent", confirmed: "2026-12-06" };
    const map = (elements: Record<string, unknown>) => ({ version: 1 as const, elements }) as never;
    const none = { added: [], changed: [], dropped: [] };
    expect(absenceChanges(null, map({ "a.b": entry }))).toEqual({ ...none, added: ["a.b"] });
    expect(absenceChanges(map({ "a.b": entry }), map({ "a.b": entry }))).toEqual(none);
    expect(absenceChanges(map({ "a.b": entry }), map({}))).toEqual({ ...none, dropped: ["a.b"] });
    expect(
      absenceChanges(map({ "a.b": entry }), map({ "a.b": { ...entry, confirmed: "2026-12-07" } })),
    ).toEqual({ ...none, changed: ["a.b"] });
  });

  it("will not drop or change what the developer confirmed, because that would hide a finding", async () => {
    const dir = project();
    const client = await connect(dir, recorder().run);
    const absent = { state: "absent", confirmed: "2026-12-06", page: "checkout" };
    const withAbsent = { ...MAP, elements: { ...MAP.elements, "checkout.fees": absent } };
    fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify(withAbsent));
    const dropped = await client.callTool({ name: "meyar_map_save", arguments: { map: MAP } });
    expect(dropped.isError).toBe(true);
    expect(textOf(dropped)).toMatch(/absent entries left out: checkout\.fees/u);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8"))).toEqual(
      withAbsent,
    );
    expect(fs.existsSync(path.join(dir, "meyar.map.previous.json"))).toBe(false);
  });

  it("keeps the file as it was even when it did not parse, and says the backup is replaced next time", async () => {
    const dir = project();
    const client = await connect(dir, recorder().run);
    fs.writeFileSync(path.join(dir, "meyar.map.json"), "{ my hand edit, half done");
    const saved = await client.callTool({ name: "meyar_map_save", arguments: { map: MAP } });
    expect(saved.isError).toBeFalsy();
    expect(fs.readFileSync(path.join(dir, "meyar.map.previous.json"), "utf8")).toBe(
      "{ my hand edit, half done",
    );
    expect(textOf(saved)).toMatch(/next save replaces that copy/u);
  });
});

describe("meyar_project_status", () => {
  it("shows the profile and the state of the files, and never the contact details", async () => {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      fs.readFileSync(path.join(DEMO, "meyar.config.yaml")),
    );
    fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
    const client = await connect(dir, recorder().run);
    const status = textOf(await client.callTool({ name: "meyar_project_status", arguments: {} }));
    const parsed = JSON.parse(status);
    expect(parsed.files).toMatchObject({ config: true, map: true, scenarios: false });
    expect(parsed.profile).toMatchObject({
      mode: "builder",
      countries: ["SA"],
      contactSupplied: true,
    });
    expect(parsed.map.elements).toBeGreaterThan(10);
    for (const secret of ["0512345678", "12345", "1234", "شارع الملك فهد", "العليا"])
      expect(status).not.toContain(secret);
  });

  it("says what is wrong with a file instead of failing", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "meyar.map.json"), '{"version": 2}');
    const client = await connect(dir, recorder().run);
    const parsed = JSON.parse(
      textOf(await client.callTool({ name: "meyar_project_status", arguments: {} })),
    );
    expect(parsed.problem).toMatch(/meyar\.map\.json/u);
  });
});

describe("the platform option", () => {
  const ANDROID_TOOLS = [
    "meyar_explore",
    "meyar_inspect",
    "meyar_map_check",
    "meyar_scenarios_propose",
    "meyar_draft_journey",
    "meyar_run",
  ];

  /** A project folder with the demo's config, so the config is found by its usual name. */
  function withConfig(): string {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      fs.readFileSync(path.join(DEMO, "meyar.config.yaml")),
    );
    return dir;
  }

  it("is in the schema of the six tools that take it, web by default, and in no other", async () => {
    const client = await connect(project(), recorder().run);
    const { tools } = await client.listTools();
    for (const tool of tools) {
      const properties = (tool.inputSchema.properties ?? {}) as Record<string, unknown>;
      if (ANDROID_TOOLS.includes(tool.name)) {
        expect(properties.platform, tool.name).toMatchObject({
          enum: ["web", "android", "ios"],
          default: "web",
        });
      } else {
        expect(properties, tool.name).not.toHaveProperty("platform");
      }
    }
    expect(client.getInstructions()).toMatch(/android\.app/u);
  });

  it("adds no tool that presses, types, taps or clicks", async () => {
    const client = await connect(project(), recorder().run);
    const { tools } = await client.listTools();
    for (const tool of tools) expect(tool.name).not.toMatch(/press|type|tap|click|fill|swipe/u);
  });

  it("refuses an address with platform android, and runs nothing", async () => {
    const { run, calls } = recorder();
    const client = await connect(withConfig(), run);
    for (const name of ["meyar_inspect", "meyar_map_check", "meyar_run"]) {
      const result = await client.callTool({
        name,
        arguments: { platform: "android", url: "http://localhost:3000/" },
      });
      expect(result.isError, name).toBe(true);
      expect(textOf(result), name).toMatch(
        /An Android run takes no address\. The app is named by android\.app/u,
      );
    }
    // The schema of scenarios_propose has no address at all, so a call that adds one is refused before it runs.
    const proposal = await client.callTool({
      name: "meyar_scenarios_propose",
      arguments: { platform: "android", url: "http://localhost:3000/" },
    });
    expect(proposal.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it("builds an Android inspect with no address, and opens the slot the developer named first", async () => {
    const { run, calls } = recorder({ out: "UNTRUSTED APP CONTENT\n" });
    const client = await connect(withConfig(), run);
    const result = await client.callTool({
      name: "meyar_inspect",
      arguments: { platform: "android", open: "product" },
    });
    expect(result.isError).toBeFalsy();
    const argv = calls[0] as string[];
    expect(argv.slice(0, 3)).toEqual(["inspect", "--platform", "android"]);
    expect(argv).toContain("--config");
    expect(argv[argv.indexOf("--open") + 1]).toBe("product");
    expect(argv.some((value) => /^https?:/u.test(value))).toBe(false);
    expect(argv).not.toContain("--max-minutes");
  });

  it("builds an Android map check and run with the config, the map and a report folder, and no address", async () => {
    const dir = withConfig();
    const { run, calls } = recorder({ out: "[]\n" });
    const client = await connect(dir, run);
    await client.callTool({ name: "meyar_map_check", arguments: { platform: "android" } });
    await client.callTool({ name: "meyar_run", arguments: { platform: "android" } });
    const [check, runArgs] = calls as [string[], string[]];
    const inside = (value: string | undefined): boolean =>
      value !== undefined && path.resolve(value).startsWith(`${path.resolve(dir)}${path.sep}`);
    expect(check.slice(0, 4)).toEqual(["map", "check", "--platform", "android"]);
    expect(inside(check[check.indexOf("--out") + 1])).toBe(true);
    expect(check[check.indexOf("--max-minutes") + 1]).toBe("15");
    expect(runArgs.slice(0, 3)).toEqual(["run", "--platform", "android"]);
    expect(inside(runArgs[runArgs.indexOf("--report-dir") + 1])).toBe(true);
    expect(inside(runArgs[runArgs.indexOf("--map") + 1])).toBe(true);
    expect(runArgs[runArgs.indexOf("--max-minutes") + 1]).toBe("15");
    expect(runArgs).not.toContain("--json");
    for (const argv of [check, runArgs])
      expect(argv.some((value) => /^https?:/u.test(value))).toBe(false);
  });

  it("proposes the Android journeys, and says the developer approves them with the platform flag", async () => {
    const client = await connect(withConfig(), recorder({ out: "Proposed 2 scenarios\n" }).run);
    const result = await client.callTool({
      name: "meyar_scenarios_propose",
      arguments: { platform: "android" },
    });
    expect(textOf(result)).toMatch(
      /Nothing is approved yet[\s\S]*meyar scenarios approve --from meyar\.scenarios\.proposed\.yaml --platform android\s+\(it shows each journey and asks\)/u,
    );
  });

  it("leaves the web calls building the same argv, and refuses a web call with no address", async () => {
    const dir = withConfig();
    const { run, calls } = recorder({ out: "Outline\n" });
    const client = await connect(dir, run);
    await client.callTool({
      name: "meyar_inspect",
      arguments: { url: "http://localhost:3000/cart" },
    });
    const [argv] = calls as [string[]];
    expect(argv.slice(0, 2)).toEqual(["inspect", "http://localhost:3000/cart"]);
    expect(argv).not.toContain("--platform");
    const bare = await connect(dir, recorder().run);
    const refused = await bare.callTool({ name: "meyar_run", arguments: {} });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/url: give the store address/u);
  });

  it("refuses the options that belong to the other platform, and runs nothing", async () => {
    const { run, calls } = recorder();
    const client = await connect(withConfig(), run);
    const web = await client.callTool({
      name: "meyar_inspect",
      arguments: { url: "http://localhost:3000/", open: "product" },
    });
    expect(web.isError).toBe(true);
    const android = await client.callTool({
      name: "meyar_inspect",
      arguments: { platform: "android", scenario: "product-to-checkout" },
    });
    expect(android.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it("checkNoAddress lets an Android call through only when it names no address", () => {
    expect(() => checkNoAddress(undefined)).not.toThrow();
    expect(() => checkNoAddress("http://localhost:3000/")).toThrow(PolicyError);
    expect(() => checkNoAddress("")).toThrow(/takes no address/u);
  });
});

/** The real command, in this process, as the server's runner: what a developer's terminal would print. */
async function realCli(argv: readonly string[]) {
  let out = "";
  let err = "";
  const code = await main(argv, {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  });
  return { code, out, err };
}

describe("meyar_tracking_check", () => {
  const JOURNEY_STEPS: RawStep[] = [
    { verb: "open", target: "/product/example", page: "product", variant: null },
    { verb: "add_to_cart", target: null, page: "cart", variant: null },
  ];
  // Markers planted in the plan: an endpoint path and a parameter value. Neither may come back from the tool.
  const PATH_MARKER = "/PLANTED-PATH-7731";
  const VALUE_MARKER = "PLANTED-VALUE-7731";
  const plan = (page: string) => `version: 1
endpoints:
  - id: store_log
    platform: store_api
    hosts: [api.example.test]
    paths: [${PATH_MARKER}]
    format: json
    event_field: event
    params_field: params
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on:
      step: add_to_cart
  - id: store-log-cart
    endpoint: store_log
    name: cart_changed
    on:
      page: ${page}
    params:
      currency: ${VALUE_MARKER}
`;
  const scenarios = [
    "version: 1",
    "scenarios:",
    "  - id: browse",
    "    title: Browse",
    "    steps:",
    "      - open: /product/example",
    "        page: product",
    "      - add_to_cart: true",
    "        page: cart",
    "    approved:",
    "      on: 2026-12-01",
    `      hash: ${scenarioHash("browse", JOURNEY_STEPS, "web")}`,
    "",
  ].join("\n");

  it("returns ids, states and reason codes, and never a path, a host or a parameter value", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), plan("product"));
    fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), scenarios);
    const client = await connect(dir, realCli);
    const result = await client.callTool({ name: "meyar_tracking_check", arguments: {} });
    expect(result.isError).toBeFalsy();
    const text = (result.content as { text: string }[]).map((part) => part.text).join("\n");
    expect(text).not.toContain(PATH_MARKER);
    expect(text).not.toContain("PLANTED");
    expect(text).not.toContain("api.example.test");
    expect(text).not.toContain(dir);
    expect(JSON.parse(text)).toEqual({
      valid: true,
      events: [
        { id: "tracking.ga4-add-to-cart", state: "ok", reason: null },
        { id: "tracking.store-log-cart", state: "ok", reason: null },
      ],
    });
  });

  it("reports an invalid plan as states only, with no problem text that could quote the plan", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), plan("nowhere"));
    fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), scenarios);
    const client = await connect(dir, realCli);
    const result = await client.callTool({ name: "meyar_tracking_check", arguments: {} });
    const text = (result.content as { text: string }[]).map((part) => part.text).join("\n");
    expect(JSON.parse(text)).toEqual({
      valid: false,
      events: [
        { id: "tracking.ga4-add-to-cart", state: "ok", reason: null },
        { id: "tracking.store-log-cart", state: "error", reason: null },
      ],
    });
    expect(text).not.toContain("nowhere");
    expect(text).not.toContain(PATH_MARKER);
    expect(text).not.toContain(VALUE_MARKER);
  });

  it("says in words, without a path, when there is no plan to check", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), scenarios);
    const client = await connect(dir, realCli);
    const result = await client.callTool({ name: "meyar_tracking_check", arguments: {} });
    expect(result.isError).toBe(true);
    const text = (result.content as { text: string }[]).map((part) => part.text).join("\n");
    expect(text).toContain("no tracking plan");
    expect(text).not.toContain(dir);
  });
});

describe("the choice meyar_run takes", () => {
  /** The demo's config with its saved scope taken out, so no choice is saved. */
  function unsavedProject(): string {
    const dir = project();
    const config = fs.readFileSync(path.join(DEMO, "meyar.config.yaml"), "utf8");
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), config.replace(/^scope:.*\n/mu, ""));
    return dir;
  }

  /** The demo's config as it is, with `scope: all` saved. */
  function savedProject(): string {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      fs.readFileSync(path.join(DEMO, "meyar.config.yaml")),
    );
    return dir;
  }

  /** The values an option is given, in order: `--area a --area b` gives [a, b]. */
  const valuesOf = (argv: readonly string[], flag: string): string[] =>
    argv.flatMap((value, index) => (argv[index - 1] === flag ? [value] : []));

  it("passes each chosen id to the command, one option per id", async () => {
    const { run, calls } = recorder();
    const client = await connect(savedProject(), run);
    await client.callTool({
      name: "meyar_run",
      arguments: {
        url: "http://localhost:3000/",
        areas: ["checkout", "search"],
        scenarios: ["product-to-checkout"],
        rules: ["tracking.add_to_cart"],
      },
    });
    const [argv] = calls as [string[]];
    expect(valuesOf(argv, "--area")).toEqual(["checkout", "search"]);
    expect(valuesOf(argv, "--scenario")).toEqual(["product-to-checkout"]);
    expect(valuesOf(argv, "--rule")).toEqual(["tracking.add_to_cart"]);
    expect(argv).not.toContain("--all");
  });

  it("passes all as the one option --all", async () => {
    const { run, calls } = recorder();
    const client = await connect(savedProject(), run);
    const result = await client.callTool({
      name: "meyar_run",
      arguments: { url: "http://localhost:3000/", all: true },
    });
    expect(result.isError).toBeFalsy();
    const [argv] = calls as [string[]];
    expect(argv).toContain("--all");
    expect(argv).not.toContain("--area");
  });

  it("refuses an id that reads as a flag, or holds a comma or a space, before anything runs", async () => {
    const { run, calls } = recorder();
    const client = await connect(savedProject(), run);
    const bad = [
      { areas: ["--headed"] },
      { areas: ["a,b"] },
      { areas: ["Checkout"] },
      { scenarios: ["a b"] },
      { scenarios: ["--yes"] },
      { rules: ["headed"] },
      { rules: ["--force"] },
      { areas: Array.from({ length: 51 }, (_, index) => `area${index}`) },
    ];
    for (const choice of bad) {
      const result = await client.callTool({
        name: "meyar_run",
        arguments: { url: "http://localhost:3000/", ...choice },
      });
      expect(result.isError, JSON.stringify(choice)).toBe(true);
    }
    expect(calls).toEqual([]);
  });

  it("refuses all with an area, a journey or a rule, and runs nothing", async () => {
    const { run, calls } = recorder();
    const client = await connect(savedProject(), run);
    for (const choice of [{ areas: ["checkout"] }, { scenarios: ["a"] }, { rules: ["x.y"] }]) {
      const result = await client.callTool({
        name: "meyar_run",
        arguments: { url: "http://localhost:3000/", all: true, ...choice },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/all goes alone/u);
    }
    expect(calls).toEqual([]);
  });

  it("lists the choices as a normal answer when none is chosen and none is saved, and runs nothing", async () => {
    const list =
      "Nothing was chosen, so nothing was checked. Choose one or more:\n  --area checkout\n";
    const { run, calls } = recorder({ out: list });
    const client = await connect(unsavedProject(), run);
    const result = await client.callTool({
      name: "meyar_run",
      arguments: { url: "http://localhost:3000/" },
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toBe(
      `Nothing was checked: choose first. Ask the developer which areas to check, then call meyar_run again with areas, scenarios, rules or all.\n${list}`,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("--list");
    expect(calls[0]).not.toContain("--report-dir");
  });

  it("runs with none chosen when the config saves a scope, such as all", async () => {
    const { run, calls } = recorder();
    const client = await connect(savedProject(), run);
    const result = await client.callTool({
      name: "meyar_run",
      arguments: { url: "http://localhost:3000/" },
    });
    expect(result.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain("--list");
    expect(calls[0]).toContain("--report-dir");
  });

  it("passes the areas on Android, and the all option on iOS, with no address", async () => {
    const { run, calls } = recorder();
    const client = await connect(savedProject(), run);
    const android = await client.callTool({
      name: "meyar_run",
      arguments: { platform: "android", areas: ["cart"] },
    });
    expect(android.isError).toBeFalsy();
    const [argv] = calls as [string[]];
    expect(argv.slice(0, 3)).toEqual(["run", "--platform", "android"]);
    expect(valuesOf(argv, "--area")).toEqual(["cart"]);
    expect(argv.some((value) => /^https?:/u.test(value))).toBe(false);
    const ios = await client.callTool({
      name: "meyar_run",
      arguments: { platform: "ios", all: true },
    });
    expect(ios.isError).toBeFalsy();
    expect(calls[1]).toContain("--all");
    expect(calls[1]).toContain("ios");
  });

  it("passes a journey on Android and on iOS as on the web (FR-016)", async () => {
    for (const platform of ["android", "ios"]) {
      const { run, calls } = recorder();
      const client = await connect(savedProject(), run);
      const result = await client.callTool({
        name: "meyar_run",
        arguments: { platform, scenarios: ["product-to-checkout"] },
      });
      expect(result.isError).toBeFalsy();
      const [argv] = calls as [string[]];
      expect(valuesOf(argv, "--scenario")).toEqual(["product-to-checkout"]);
      expect(parseCommand(argv)).toMatchObject({ args: { journeys: ["product-to-checkout"] } });
    }
  });
});

describe("meyar_draft_journey", () => {
  const DRAFT_MAP = {
    version: 1,
    slots: { product: "/product/a" },
    elements: {
      "product.add_to_cart": { page: "product", find: { role: "button", name: "Add to cart" } },
      "cart.checkout": { page: "cart", find: { role: "link", name: "Checkout" } },
    },
  };
  const DRAFT = `version: 1
scenarios:
  - id: product-to-checkout
    title: From the product to the checkout
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
      - checkout
cannot:
  - part: Sign in before paying
    why: sign_in
`;

  /** A project with its config and map, and no scenarios file: a draft is checked against these. */
  function draftProject(): string {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      "version: 1\nmode: builder\ncountries: [SA]\nlanguages: [en]\n",
    );
    fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify(DRAFT_MAP));
    return dir;
  }

  function answerOf(result: Awaited<ReturnType<Client["callTool"]>>): unknown {
    const body = textOf(result);
    return JSON.parse(body.slice(body.indexOf("\n{") + 1)) as unknown;
  }

  it("writes only the proposal file, and answers with the journey and the notice", async () => {
    const dir = draftProject();
    const before = listing(dir);
    const client = await connect(dir, recorder().run);
    const result = await client.callTool({
      name: "meyar_draft_journey",
      arguments: { draft: DRAFT, platform: "web" },
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toMatch(/^UNTRUSTED PAGE CONTENT/u);
    const answer = answerOf(result) as {
      journeys: { id: string; steps: unknown[] }[];
      written: string;
    };
    expect(answer.journeys.map((journey) => journey.id)).toEqual(["product-to-checkout"]);
    expect(answer.written).toBe("meyar.scenarios.proposed.yaml");
    expect(listing(dir).filter((file) => !before.includes(file))).toEqual([
      "meyar.scenarios.proposed.yaml",
    ]);
  });

  it("refuses an approval and names its line, and writes nothing", async () => {
    const dir = draftProject();
    const client = await connect(dir, recorder().run);
    const result = await client.callTool({
      name: "meyar_draft_journey",
      arguments: {
        draft: `version: 1\napproved: true\n${DRAFT.split("\n").slice(1).join("\n")}`,
        platform: "web",
      },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/draft:2: A draft cannot hold an approval \(approved\)/u);
    expect(textOf(result)).toMatch(/Nothing was written/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });

  it("names the line of a step it does not know, and writes nothing", async () => {
    const dir = draftProject();
    const client = await connect(dir, recorder().run);
    const broken = DRAFT.replace("      - checkout", "      - chekout");
    const result = await client.callTool({
      name: "meyar_draft_journey",
      arguments: { draft: broken, platform: "web" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/draft:10: unknown step "chekout"/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });

  it("shows a coupon code as (code), in its answer and nowhere else", async () => {
    const dir = draftProject();
    const client = await connect(dir, recorder().run);
    const coupon = `version: 1
scenarios:
  - id: coupon-journey
    title: A coupon
    steps:
      - open: /
        page: home
      - add_to_cart: true
        page: cart
      - apply_coupon: WELCOME-2026
        page: cart
      - checkout
`;
    const result = await client.callTool({
      name: "meyar_draft_journey",
      arguments: { draft: coupon, platform: "web" },
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).not.toContain("WELCOME-2026");
    expect(textOf(result)).toContain("apply coupon (code)");
    const proposal = fs.readFileSync(path.join(dir, "meyar.scenarios.proposed.yaml"), "utf8");
    expect(proposal).toContain("WELCOME-2026");
  });

  it("is the same check as the command: the same JSON for the same draft", async () => {
    const dir = draftProject();
    fs.writeFileSync(path.join(dir, "draft.yaml"), DRAFT);
    let out = "";
    const io: Io = {
      out: (text) => {
        out += text;
      },
      err: () => {},
    };
    // The command runs in the folder, as a developer runs it, so its paths are the tool's own names.
    const before = process.cwd();
    process.chdir(dir);
    try {
      expect(await main(["scenarios", "propose", "--from", "draft.yaml", "--json"], io)).toBe(0);
    } finally {
      process.chdir(before);
    }
    const client = await connect(dir, recorder().run);
    const result = await client.callTool({
      name: "meyar_draft_journey",
      arguments: { draft: DRAFT, platform: "web" },
    });
    expect(answerOf(result)).toEqual(JSON.parse(out));
  });

  it("hides a coupon code in the project status too", async () => {
    const dir = draftProject();
    fs.writeFileSync(
      path.join(dir, "meyar.scenarios.yaml"),
      `version: 1
scenarios:
  - id: coupon-journey
    title: A coupon
    steps:
      - open: /
        page: home
      - add_to_cart: true
        page: cart
      - apply_coupon: WELCOME-2026
        page: cart
`,
    );
    const client = await connect(dir, recorder().run);
    const status = await client.callTool({ name: "meyar_project_status", arguments: {} });
    expect(textOf(status)).not.toContain("WELCOME-2026");
    expect(textOf(status)).toContain("apply coupon (code)");
  });
});

describe("meyar_orders_run through the tool, on the demo store's sandbox", () => {
  // The demo store's sandbox: its own mark, and a test account whose values are made up for the store.
  const USER_NAME = "MEYAR_TEST_USER";
  const PASSWORD_NAME = "MEYAR_TEST_PASSWORD";
  const USER_VALUE = "tester@example.test";
  const PASSWORD_VALUE = "invented-for-this-store";
  const JOURNEY = [
    "version: 1",
    "scenarios:",
    "  - id: buy",
    "    title: Open a product, add it, and order by cash on delivery with sign-in",
    "    steps:",
    "      - open: /product/dates-sukkari",
    "        page: product",
    "      - add_to_cart: true",
    "        page: cart",
    "      - open: /sandbox/sign-in",
    "        page: sign_in",
    "      - sign_in: test_account",
    "      - open: /cart",
    "        page: cart",
    "      - checkout",
    "      - place_order: cash_on_delivery",
    "",
  ].join("\n");

  it("places one order, and no account value is in the answer", { timeout: 120_000 }, async () => {
    const store: RunningDemoStore = await startDemoStore({
      variants: ["sandbox"],
      sandbox: { mark: "own", account: { email: USER_VALUE, password: PASSWORD_VALUE } },
    });
    const savedEnv = { user: process.env[USER_NAME], password: process.env[PASSWORD_NAME] };
    process.env[USER_NAME] = USER_VALUE;
    process.env[PASSWORD_NAME] = PASSWORD_VALUE;
    try {
      const dir = project();
      const ordersDir = project();
      const profile = fs.readFileSync(path.join(DEMO, "meyar.config.yaml"), "utf8");
      fs.writeFileSync(
        path.join(dir, "meyar.config.yaml"),
        [
          profile,
          "orders:",
          "  sandbox:",
          `    address: ${store.address}/`,
          "    methods: [cash_on_delivery]",
          `    account: { user: ${USER_NAME}, password: ${PASSWORD_NAME} }`,
          "",
        ].join("\n"),
      );
      fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
      // The journey is approved as meyar scenarios approve would write it, with its hash.
      const [scenario] = parseScenarios("meyar.scenarios.yaml", JOURNEY, "web", true);
      const hash = scenarioHash(scenario?.id ?? "", scenario?.steps ?? [], "web");
      fs.writeFileSync(
        path.join(dir, "meyar.scenarios.yaml"),
        JOURNEY.replace(
          "    steps:",
          `    approved:\n      on: "2026-12-01"\n      hash: ${hash}\n    steps:`,
        ),
      );
      // A test's browser runs without its own sandbox, as the other CLI tests do; the tool's own arguments are checked elsewhere.
      const run: RunCli = async (argv) => {
        let out = "";
        let err = "";
        const io = {
          out: (text: string) => {
            out += text;
          },
          err: (text: string) => {
            err += text;
          },
        };
        const code = await main([...argv, "--no-sandbox"], io, { interactive: false, ordersDir });
        return { code, out, err };
      };
      const client = await connect(dir, run);
      const result = await client.callTool({
        name: "meyar_orders_run",
        arguments: { scenarios: ["buy"] },
      });
      const answer = textOf(result);
      expect(result.isError).toBeFalsy();
      expect(answer).toContain("cash_on_delivery");
      expect(answer).toContain("placed");
      expect(answer).not.toContain(USER_VALUE);
      expect(answer).not.toContain(PASSWORD_VALUE);
      expect(store.state.sandbox.presses).toBe(1);
    } finally {
      await store.close();
      for (const [name, value] of [
        [USER_NAME, savedEnv.user],
        [PASSWORD_NAME, savedEnv.password],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});
