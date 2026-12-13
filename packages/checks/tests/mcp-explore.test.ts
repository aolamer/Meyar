import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { ANDROID_UNTRUSTED_NOTICE, UNTRUSTED_NOTICE } from "../src/map/inspect.js";
import { PROJECT_FILES } from "../src/mcp/policy.js";
import { createServer } from "../src/mcp/protocol.js";
import { createMcpHandlers, INSTRUCTIONS, type RunCli } from "../src/mcp/tools.js";
import { type Exploration, parseExplorationFile } from "../src/report/explore-file.js";
import { send, startSite } from "./test-servers.js";

const BROWSER_TIMEOUT = 60_000;

const BASE_CONFIG = `version: 1
mode: builder
countries: [SA]
languages: [ar]
stage: pre_launch
scope: all
`;

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-mcp-explore-"));
  created.push(dir);
  return dir;
}

/** Records each CLI invocation a tool builds, returning a fixed reply. */
function recorder(reply: { code?: number; out?: string; err?: string } = {}) {
  const calls: string[][] = [];
  const run: RunCli = async (argv) => {
    calls.push([...argv]);
    return { code: reply.code ?? 0, out: reply.out ?? "Explored store.\n", err: reply.err ?? "" };
  };
  return { calls, run };
}

/** Connects the official MCP SDK client directly to the in-process server. */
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

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((part) => part.text ?? "").join("\n");
}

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
      path.join(dir, PROJECT_FILES.config),
      ...extra,
    ],
    quiet,
  );
  expect(code).toBe(0);
}

function sampleExploration(): Exploration {
  return parseExplorationFile(
    JSON.stringify({
      version: 1,
      notice: UNTRUSTED_NOTICE,
      meyar: { version: "0.2.0" },
      started: "2026-12-10T09:00:00.000Z",
      finished: "2026-12-10T09:00:05.000Z",
      store: "http://127.0.0.1:4100/",
      platform: "web",
      mode: "builder",
      stage: "pre_launch",
      pack: { id: "sa-commerce", version: "0.2.0" },
      preferences: {
        interests: { value: ["arabic", "checkout"], source: "default" },
        languages: { value: ["ar"], source: "default" },
        cart: { value: "no", source: "default" },
        pages: { value: 30, source: "default" },
        per_kind: { value: 3, source: "default" },
        max_minutes: { value: 10, source: "default" },
        first: { value: [], source: "default" },
        never: { value: [], source: "default" },
      },
      pages: [
        {
          n: 1,
          address: "http://127.0.0.1:4100/",
          kind: "home",
          language: "ar",
          hints: ["home.start"],
          title: "SHOULD_NOT_APPEAR page title",
          screen: "evidence/screen-1.jpg",
          wall: null,
        },
      ],
      skipped: { counts: {}, first: [] },
      walks: [],
      presses: { open: 0, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
      elements: [
        {
          element: "product.add_to_cart",
          status: "proposed",
          chosen: {
            id: "c1",
            page: 1,
            page_name: "product",
            find: {
              role: "button",
              name: `  أضف\u202e\nللسلة ${"x".repeat(100)}  `,
            },
            order: "role",
            text: "SHOULD_NOT_APPEAR chosen text",
            photo: "evidence/screenshot-1.jpg",
            hints: ["product.add_to_cart"],
            verdict: "chosen",
            why: null,
          },
          others: [
            {
              id: "c2",
              page: 1,
              page_name: "product",
              find: { role: "button", name: "SHOULD_NOT_APPEAR other candidate" },
              order: "role",
              text: "SHOULD_NOT_APPEAR other text",
              photo: "evidence/screenshot-2.jpg",
              hints: ["product.add_to_cart"],
              verdict: "rejected",
              why: "look_alike",
            },
          ],
        },
        {
          element: "search.input",
          status: "not_found",
          looked_on: [1],
          looked_for: ["search"],
          chosen: null,
          others: [],
        },
      ],
      slots: { arabic_home: "/" },
      journeys: { proposed: ["arabic-pages"], not_proposed: [] },
      findings: [{ kind: "unnamed_control", page: 1, text: "SHOULD_NOT_APPEAR finding" }],
      stopped_by: "done",
    }),
  );
}

describe("meyar_explore and meyar_map_accept registration", () => {
  it("lists twenty-three tools including both new tools, neither read-only", async () => {
    const client = await connect(project(), recorder().run);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(23);
    for (const name of ["meyar_explore", "meyar_map_accept"]) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect(tool, name).toBeDefined();
      expect(tool?.annotations?.readOnlyHint).toBe(false);
      expect(tool?.annotations?.destructiveHint).toBe(false);
      expect(tool?.description?.length ?? 0).toBeGreaterThan(40);
    }
    expect(PROJECT_FILES.proposedMap).toBe("meyar.map.proposed.json");
    expect(PROJECT_FILES.exploreDir).toBe("meyar-explore");
  });

  it("puts exploring first in INSTRUCTIONS run order", () => {
    const line = INSTRUCTIONS.split("\n").find((entry) => entry.startsWith("Run order:")) ?? "";
    const firstExplore = line.indexOf("meyar_explore");
    const firstAccept = line.indexOf("meyar_map_accept", firstExplore + 1);
    const approve = line.indexOf("approve", firstAccept + 1);
    const secondExplore = line.indexOf("meyar_explore", approve + 1);
    const secondAccept = line.indexOf("meyar_map_accept", secondExplore + 1);
    const run = line.indexOf("meyar_run", secondAccept + 1);
    expect(firstExplore).toBeGreaterThan(0);
    expect(firstAccept).toBeGreaterThan(firstExplore);
    expect(approve).toBeGreaterThan(firstAccept);
    expect(secondExplore).toBeGreaterThan(approve);
    expect(secondAccept).toBeGreaterThan(secondExplore);
    expect(run).toBeGreaterThan(secondAccept);
  });
});

describe("meyar_explore policy and command line", () => {
  it("refuses an address that is not loopback or target.url before running", async () => {
    const dir = project();
    const { calls, run } = recorder();
    const client = await connect(dir, run);

    const noConfig = await client.callTool({
      name: "meyar_explore",
      arguments: { address: "https://somebody-elses-store.example/" },
    });
    expect(noConfig.isError).toBe(true);
    expect(textOf(noConfig)).toMatch(/target\.url/u);
    expect(calls).toEqual([]);

    await writeConfig(dir, ["--url", "https://staging.myshop.example/"]);
    const wrongHost = await client.callTool({
      name: "meyar_explore",
      arguments: { address: "https://other.example/" },
    });
    expect(wrongHost.isError).toBe(true);
    expect(calls).toEqual([]);

    const allowed = await client.callTool({
      name: "meyar_explore",
      arguments: { address: "https://staging.myshop.example/" },
    });
    expect(allowed.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.slice(0, 2)).toEqual(["explore", "https://staging.myshop.example/"]);
  });

  it("uses target.url when address is omitted, and refuses without either", async () => {
    const empty = project();
    const { calls: emptyCalls, run: emptyRun } = recorder();
    const emptyClient = await connect(empty, emptyRun);
    const missing = await emptyClient.callTool({ name: "meyar_explore", arguments: {} });
    expect(missing.isError).toBe(true);
    expect(emptyCalls).toEqual([]);

    const configured = project();
    await writeConfig(configured, ["--url", "https://staging.myshop.example/"]);
    const { calls, run } = recorder();
    const client = await connect(configured, run);
    const ok = await client.callTool({ name: "meyar_explore", arguments: {} });
    expect(ok.isError).toBeFalsy();
    expect(calls[0]?.slice(0, 2)).toEqual(["explore", "https://staging.myshop.example/"]);
  });

  it("passes --defaults and refuses --confirm-production", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, PROJECT_FILES.config), BASE_CONFIG);
    const { calls, run } = recorder();
    const client = await connect(dir, run);

    for (const extra of [
      { confirmProduction: true },
      { confirm_production: true },
      { "--confirm-production": true },
    ]) {
      const refused = await client.callTool({
        name: "meyar_explore",
        arguments: { address: "http://127.0.0.1:4100/", ...extra },
      });
      expect(refused.isError).toBe(true);
    }
    expect(calls).toEqual([]);

    const ok = await client.callTool({
      name: "meyar_explore",
      arguments: {
        address: "http://127.0.0.1:4100/",
        interests: ["arabic", "checkout"],
        cart: "no",
        pages: 12,
      },
    });
    expect(ok.isError).toBeFalsy();
    const argv = calls[0] ?? [];
    expect(argv).toContain("--defaults");
    expect(argv).not.toContain("--confirm-production");
    expect(argv).not.toContain("--no-sandbox");
    expect(argv[argv.indexOf("--out") + 1]).toBe(path.join(dir, PROJECT_FILES.exploreDir));
    expect(argv[argv.indexOf("--proposal-out") + 1]).toBe(path.join(dir, PROJECT_FILES.proposed));
    expect(argv[argv.indexOf("--map") + 1]).toBe(path.join(dir, PROJECT_FILES.map));
    expect(argv[argv.indexOf("--scenarios") + 1]).toBe(path.join(dir, PROJECT_FILES.scenarios));
    expect(argv[argv.indexOf("--cart") + 1]).toBe("no");
    expect(argv[argv.indexOf("--pages") + 1]).toBe("12");
    const interests = argv.flatMap((value, index) =>
      value === "--interest" ? [argv[index + 1]] : [],
    );
    expect(interests).toEqual(["arabic", "checkout"]);
  });

  it("refuses an address on app platforms and builds an app explore with --defaults", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, PROJECT_FILES.config), BASE_CONFIG);
    const { calls, run } = recorder();
    const client = await connect(dir, run);

    const refused = await client.callTool({
      name: "meyar_explore",
      arguments: { platform: "android", address: "http://127.0.0.1:4100/" },
    });
    expect(refused.isError).toBe(true);
    expect(calls).toEqual([]);

    const ok = await client.callTool({
      name: "meyar_explore",
      arguments: { platform: "android" },
    });
    expect(ok.isError).toBeFalsy();
    expect(textOf(ok).startsWith(ANDROID_UNTRUSTED_NOTICE)).toBe(true);
    const argv = calls[0] ?? [];
    expect(argv.slice(0, 3)).toEqual(["explore", "--platform", "android"]);
    expect(argv).toContain("--defaults");
    expect(argv).not.toContain("--confirm-production");
  });

  it("prepends UNTRUSTED_NOTICE and trims candidate finds", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, PROJECT_FILES.config), BASE_CONFIG);
    const exploreDir = path.join(dir, PROJECT_FILES.exploreDir);
    fs.mkdirSync(exploreDir, { recursive: true });
    fs.writeFileSync(
      path.join(exploreDir, "explore.json"),
      JSON.stringify(sampleExploration(), null, 2),
    );
    const summary = "Explored http://127.0.0.1:4100/ in 5s: 1 page opened (budget 30).\n";
    const client = await connect(dir, recorder({ out: summary }).run);

    const result = await client.callTool({
      name: "meyar_explore",
      arguments: { address: "http://127.0.0.1:4100/" },
    });
    expect(result.isError).toBeFalsy();
    const out = textOf(result);
    expect(out.startsWith(UNTRUSTED_NOTICE)).toBe(true);
    expect(out.indexOf("Explored http://127.0.0.1:4100/")).toBeGreaterThan(UNTRUSTED_NOTICE.length);
    expect(out).not.toContain("SHOULD_NOT_APPEAR");
    expect(out).not.toContain("\u202e");

    const jsonStart = out.indexOf("\n[\n");
    expect(jsonStart).toBeGreaterThan(UNTRUSTED_NOTICE.length);
    const elements = JSON.parse(out.slice(jsonStart + 1)) as {
      element: string;
      status: string;
      find: Record<string, string> | null;
    }[];
    expect(elements).toHaveLength(2);
    for (const item of elements) {
      expect(Object.keys(item).sort()).toEqual(["element", "find", "status"]);
    }
    expect(elements[0]?.element).toBe("product.add_to_cart");
    expect(elements[0]?.status).toBe("proposed");
    expect(elements[0]?.find?.role).toBe("button");
    const name = elements[0]?.find?.name ?? "";
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name).not.toContain("\n");
    expect(name).not.toContain("\r");
    expect(name).not.toContain("\u202e");
    expect(name).toBe(name.trim());
    expect(elements[1]).toEqual({ element: "search.input", status: "not_found", find: null });
  });
});

describe("meyar_explore against a local site", () => {
  it(
    "explores with no questions asked (even with interactive: true) and returns notice, summary and elements",
    async () => {
      const site = await startSite((req, res) => {
        const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (pathname === "/robots.txt") {
          send(res, 404, { "content-type": "text/plain" }, "not found");
          return;
        }
        if (pathname === "/product/coffee") {
          send(
            res,
            200,
            { "content-type": "text/html; charset=utf-8" },
            '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>قهوة عربية</title></head><body><main><h1>قهوة عربية</h1><p>45 ر.س</p><button type="button">أضف إلى السلة</button></main></body></html>',
          );
          return;
        }
        send(
          res,
          200,
          { "content-type": "text/html; charset=utf-8" },
          '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>متجر اختبار</title></head><body><main><h1>متجر اختبار</h1><a href="/product/coffee">قهوة عربية</a></main></body></html>',
        );
      });
      try {
        const dir = project();
        fs.writeFileSync(path.join(dir, PROJECT_FILES.config), BASE_CONFIG);
        const asked: string[] = [];
        const calls: string[][] = [];
        const run: RunCli = async (argv) => {
          calls.push([...argv]);
          let out = "";
          let err = "";
          // The tool itself never passes --no-sandbox; the test runner adds it for containerized browsers.
          const forward = argv[0] === "explore" ? [...argv, "--no-sandbox"] : [...argv];
          const code = await main(
            forward,
            {
              out: (chunk) => {
                out += chunk;
              },
              err: (chunk) => {
                err += chunk;
              },
              ask: async (prompt) => {
                asked.push(prompt);
                throw new Error(`meyar_explore must never ask a question: ${prompt}`);
              },
            },
            { explorePauseMs: 0, interactive: true },
          );
          return { code, out, err };
        };
        const client = await connect(dir, run);

        const explored = await client.callTool({
          name: "meyar_explore",
          arguments: { address: site.origin, pages: 5 },
        });
        expect(explored.isError, textOf(explored)).toBeFalsy();
        expect(asked).toEqual([]);
        expect(calls[0]).toContain("--defaults");
        expect(calls[0]).not.toContain("--no-sandbox");
        expect(calls[0]).not.toContain("--confirm-production");

        const out = textOf(explored);
        expect(out.startsWith(UNTRUSTED_NOTICE)).toBe(true);
        expect(out).toContain("Explored ");
        expect(out).toContain("product.add_to_cart");
        expect(fs.existsSync(path.join(dir, PROJECT_FILES.proposedMap))).toBe(true);
        expect(fs.existsSync(path.join(dir, PROJECT_FILES.proposed))).toBe(true);
        expect(fs.existsSync(path.join(dir, PROJECT_FILES.exploreDir, "explore.json"))).toBe(true);
        expect(fs.existsSync(path.join(dir, PROJECT_FILES.map))).toBe(false);

        const accepted = await client.callTool({
          name: "meyar_map_accept",
          arguments: { all: true },
        });
        expect(accepted.isError, textOf(accepted)).toBeFalsy();
        expect(fs.existsSync(path.join(dir, PROJECT_FILES.map))).toBe(true);
        const map = JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILES.map), "utf8")) as {
          elements: Record<string, unknown>;
        };
        expect(map.elements).toHaveProperty("product.add_to_cart");
      } finally {
        await site.close();
      }
    },
    BROWSER_TIMEOUT,
  );
});

describe("meyar_map_accept", () => {
  const ADD = { page: "product", find: { role: "button", name: "أضف إلى السلة" } };
  const CHANGED_ADD = { page: "product", find: { css: "button.old-add" } };
  const CHECKOUT = { page: "cart", find: { css: "main a" } };
  const ABSENT = { page: "checkout", state: "absent", confirmed: "2026-12-06" };

  const realRun: RunCli = async (argv) => {
    let out = "";
    let err = "";
    const code = await main(argv, {
      out: (chunk) => {
        out += chunk;
      },
      err: (chunk) => {
        err += chunk;
      },
    });
    return { code, out, err };
  };

  it("refuses naming an absent entry in meyar.map.json and writes nothing", async () => {
    const dir = project();
    const initial = { version: 1, elements: { "checkout.fees": ABSENT } };
    const proposal = {
      version: 1,
      elements: {
        "checkout.fees": { page: "checkout", find: { css: ".fees" } },
        "product.add_to_cart": ADD,
      },
    };
    fs.writeFileSync(path.join(dir, PROJECT_FILES.map), JSON.stringify(initial, null, 2));
    fs.writeFileSync(path.join(dir, PROJECT_FILES.proposedMap), JSON.stringify(proposal, null, 2));
    const before = fs.readFileSync(path.join(dir, PROJECT_FILES.map), "utf8");
    const { calls, run } = recorder();
    const client = await connect(dir, run);

    const refused = await client.callTool({
      name: "meyar_map_accept",
      arguments: { elements: ["checkout.fees"] },
    });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/absent/u);
    expect(calls).toEqual([]);
    expect(fs.readFileSync(path.join(dir, PROJECT_FILES.map), "utf8")).toBe(before);
    expect(fs.existsSync(path.join(dir, PROJECT_FILES.mapBackup))).toBe(false);
  });

  it("refuses a proposed map that contains an absent entry, even with all: true", async () => {
    const dir = project();
    const proposalWithAbsent = {
      version: 1,
      elements: { "checkout.fees": ABSENT, "product.add_to_cart": ADD },
    };
    fs.writeFileSync(
      path.join(dir, PROJECT_FILES.proposedMap),
      JSON.stringify(proposalWithAbsent, null, 2),
    );
    const { calls, run } = recorder();
    const client = await connect(dir, run);

    const refusedAll = await client.callTool({
      name: "meyar_map_accept",
      arguments: { all: true },
    });
    expect(refusedAll.isError).toBe(true);
    expect(textOf(refusedAll)).toMatch(/absent/u);
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(dir, PROJECT_FILES.map))).toBe(false);
  });

  it("refuses a map-element proposal id or any file in meyar-proposals/", async () => {
    const dir = project();
    const proposalsDir = path.join(dir, "meyar-proposals");
    fs.mkdirSync(proposalsDir, { recursive: true });
    fs.writeFileSync(
      path.join(proposalsDir, "map-element-checkout-total-1.yaml"),
      "kind: map-element\nid: map-element-checkout-total-1\n",
    );
    fs.writeFileSync(
      path.join(proposalsDir, "guest-checkout-1.yaml"),
      "kind: journey\nid: guest-checkout-1\n",
    );
    const { calls, run } = recorder();
    const client = await connect(dir, run);

    const mapElement = await client.callTool({
      name: "meyar_map_accept",
      arguments: { elements: ["map-element-checkout-total-1"] },
    });
    expect(mapElement.isError).toBe(true);
    expect(textOf(mapElement)).toMatch(/meyar proposals accept/u);

    const otherProposal = await client.callTool({
      name: "meyar_map_accept",
      arguments: { elements: ["guest-checkout-1"] },
    });
    expect(otherProposal.isError).toBe(true);
    expect(textOf(otherProposal)).toMatch(/meyar proposals accept/u);

    const extraArg = await client.callTool({
      name: "meyar_map_accept",
      arguments: { from: "meyar-proposals/map-element-checkout-total-1.yaml" },
    });
    expect(extraArg.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it("accepts new elements, replaces only named ones, and keeps backup", async () => {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, PROJECT_FILES.map),
      JSON.stringify(
        {
          version: 1,
          slots: { product: "/old" },
          elements: { "product.add_to_cart": CHANGED_ADD },
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(dir, PROJECT_FILES.proposedMap),
      JSON.stringify(
        {
          version: 1,
          slots: { product: "/product/coffee" },
          elements: { "product.add_to_cart": ADD, "cart.checkout": CHECKOUT },
        },
        null,
        2,
      ),
    );
    const client = await connect(dir, realRun);

    const added = await client.callTool({
      name: "meyar_map_accept",
      arguments: { all: true },
    });
    expect(added.isError, textOf(added)).toBeFalsy();
    const afterAll = JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILES.map), "utf8")) as {
      slots: Record<string, string>;
      elements: Record<string, unknown>;
    };
    expect(afterAll.elements["cart.checkout"]).toEqual(CHECKOUT);
    expect(afterAll.elements["product.add_to_cart"]).toEqual(CHANGED_ADD);
    expect(afterAll.slots).toEqual({ product: "/old" });
    expect(fs.existsSync(path.join(dir, PROJECT_FILES.mapBackup))).toBe(true);

    const replaced = await client.callTool({
      name: "meyar_map_accept",
      arguments: { elements: ["product.add_to_cart"], slots: true },
    });
    expect(replaced.isError, textOf(replaced)).toBeFalsy();
    const afterNamed = JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILES.map), "utf8")) as {
      slots: Record<string, string>;
      elements: Record<string, unknown>;
    };
    expect(afterNamed.elements["product.add_to_cart"]).toEqual(ADD);
    expect(afterNamed.slots).toEqual({ product: "/product/coffee" });
  });
});
