import fs from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";

// Spec 010 (US8, W-S2, W-S3, FR-059): every refusal of `meyar watch` comes before a page is opened and before the question,
// exits 2 with one message that says what to do, and reaches no store. A local server counts the requests the store saw.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const DEMO_MAP = path.join(DEMO, "meyar.map.json");
const DEMO_SCENARIOS = path.join(DEMO, "meyar.scenarios.yaml");
/** A plan the pack's own GA4 endpoint can judge on the demo store: the product page and the add to cart. */
const TRACKING = [
  "version: 1",
  "events:",
  "  - id: ga4-page-view",
  "    platform: ga4",
  "    name: page_view",
  "    on: { page: product }",
  "  - id: ga4-add-to-cart",
  "    platform: ga4",
  "    name: add_to_cart",
  "    on: { step: add_to_cart }",
  "    times: once",
  "    severity: blocker",
  "    params:",
  "      currency: SAR",
  "      value: { type: number }",
  "",
].join("\n");

const created: string[] = [];
let server: Server;
let requests = 0;
let origin = "";

beforeEach(async () => {
  requests = 0;
  server = createServer((_request, response) => {
    requests += 1;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end("<!doctype html><title>store</title>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A folder with a profile, the demo map and the demo journeys; the profile's extra lines are appended. */
function project(profileExtra: string, options: { tracking?: boolean } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-watch-"));
  created.push(dir);
  const profile = fs.readFileSync(path.join(DEMO, "meyar.config.yaml"), "utf8");
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), `${profile}${profileExtra}`);
  fs.copyFileSync(DEMO_MAP, path.join(dir, "meyar.map.json"));
  fs.copyFileSync(DEMO_SCENARIOS, path.join(dir, "meyar.scenarios.yaml"));
  if (options.tracking !== false) {
    fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), TRACKING);
  }
  return dir;
}

/** A profile that names the local store and confirms test orders on the given date. */
function confirmed(date: string): string {
  return `target:\n  url: ${origin}/\nwatch:\n  confirmed_test_orders: ${date}\n`;
}

function capture(): Io & { stdout: () => string; stderr: () => string } {
  let out = "";
  let err = "";
  return {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    stdout: () => out,
    stderr: () => err,
  };
}

/** Runs `meyar watch` in a folder, answering the question with the given line (null for a closed input). */
async function watch(
  dir: string,
  extra: readonly string[],
  options: { answer?: string | null; deps?: Partial<MainDeps>; today?: string } = {},
): Promise<{ code: number; io: ReturnType<typeof capture>; asked: string[] }> {
  const io = capture();
  const asked: string[] = [];
  const answer = options.answer === undefined ? "yes" : options.answer;
  const withAsk: Io & { stdout: () => string; stderr: () => string } = {
    ...io,
    ask: async (prompt) => {
      asked.push(prompt);
      return answer;
    },
  };
  const code = await main(
    [
      "watch",
      "--config",
      path.join(dir, "meyar.config.yaml"),
      "--map",
      path.join(dir, "meyar.map.json"),
      "--scenarios",
      path.join(dir, "meyar.scenarios.yaml"),
      "--report-dir",
      path.join(dir, "watched"),
      ...extra,
    ],
    withAsk,
    {
      interactive: true,
      hasScreen: true,
      watchHeaded: false,
      today: options.today ?? "2026-12-13",
      ...options.deps,
    },
  );
  return { code, io: withAsk, asked };
}

describe("meyar watch refusals", () => {
  it("refuses a folder with no profile, before anything else", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-watch-none-"));
    created.push(dir);
    const { code, io, asked } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("no meyar.config.yaml");
    expect(asked).toEqual([]);
    expect(requests).toBe(0);
  });

  it("refuses a profile with no dated confirmation, and says the line to write", async () => {
    const dir = project(`target:\n  url: ${origin}/\n`);
    const { code, io, asked } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("watch: { confirmed_test_orders: 2026-12-13 }");
    expect(asked).toEqual([]);
    expect(requests).toBe(0);
  });

  it("refuses a confirmation dated in the future", async () => {
    const dir = project(confirmed("2026-12-20"));
    const { code, io } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("in the future");
    expect(requests).toBe(0);
  });

  it("refuses a confirmation older than 90 days, and names the line to renew", async () => {
    const dir = project(confirmed("2026-08-01"));
    const { code, io } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("older than 90 days");
    expect(io.stderr()).toContain("watch: { confirmed_test_orders: 2026-12-13 }");
    expect(requests).toBe(0);
  });

  it("refuses an address on the command line with another host than target.url", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { code, io } = await watch(dir, ["http://other.example/"]);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("not the store in target.url");
    expect(requests).toBe(0);
  });

  it("refuses a profile with no web address", async () => {
    const dir = project("watch:\n  confirmed_test_orders: 2026-12-10\n");
    const { code, io } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("target.url");
    expect(requests).toBe(0);
  });

  it("refuses a live store named by the orders block", async () => {
    const dir = project(
      `${confirmed("2026-12-10")}orders:\n  live:\n    address: ${origin}/\n    handover: [mada]\n    automatic: []\n`,
    );
    const { code, io } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toMatch(/live store|orders|watch/u);
    expect(requests).toBe(0);
  });

  it("refuses a folder with no tracking plan", async () => {
    const dir = project(confirmed("2026-12-10"), { tracking: false });
    const { code, io } = await watch(dir, []);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("needs a tracking plan");
    expect(requests).toBe(0);
  });

  it("refuses a journey that is not in the file, with the closest id", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { code, io } = await watch(dir, ["--scenario", "product-to-chekout"]);
    expect(code).toBe(2);
    expect(io.stderr()).toContain("Did you mean: product-to-checkout");
    expect(requests).toBe(0);
  });

  it("refuses without a terminal, and asks nothing", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { code, io, asked } = await watch(dir, [], { deps: { interactive: false } });
    expect(code).toBe(2);
    expect(io.stderr()).toContain("needs a terminal");
    expect(asked).toEqual([]);
    expect(requests).toBe(0);
  });

  it("refuses without a screen on Linux, when neither display variable is set", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { code, io, asked } = await watch(dir, [], { deps: { hasScreen: false } });
    expect(code).toBe(2);
    expect(io.stderr()).toContain("DISPLAY");
    expect(asked).toEqual([]);
    expect(requests).toBe(0);
  });

  it("opens nothing when the answer is not yes", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { code, io, asked } = await watch(dir, [], { answer: "" });
    expect(code).toBe(2);
    expect(io.stderr()).toContain("Nothing was opened");
    expect(asked).toHaveLength(1);
    expect(requests).toBe(0);
  });

  it("opens nothing when the input is closed at the question", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { code } = await watch(dir, [], { answer: null });
    expect(code).toBe(2);
    expect(requests).toBe(0);
  });

  it("asks the question in English with the Arabic line under it", async () => {
    const dir = project(confirmed("2026-12-10"));
    const { asked } = await watch(dir, [], { answer: "no" });
    expect(asked[0]).toContain("Does this store take test orders only? (yes/no)");
    expect(asked[0]).toContain("هل يقبل هذا المتجر طلبات الاختبار فقط؟");
  });
});

describe("meyar watch options", () => {
  it("refuses the options it does not take, by name", () => {
    for (const option of ["--yes", "--platform", "--persona", "--no-tracking", "--headed"]) {
      const value = option === "--platform" || option === "--persona" ? ["android"] : [];
      expect(parseCommand(["watch", origin, option, ...value]).command, option).toBe("error");
    }
  });

  it("takes at most one address", () => {
    expect(parseCommand(["watch", origin, "http://b.example/"]).command).toBe("error");
    expect(parseCommand(["watch"]).command).toBe("watch");
  });

  it("keeps the time limit between more than 0 and 30 minutes", () => {
    expect(parseCommand(["watch", origin, "--max-minutes", "0"]).command).toBe("error");
    expect(parseCommand(["watch", origin, "--max-minutes", "31"]).command).toBe("error");
    expect(parseCommand(["watch", origin, "--max-minutes", "30"]).command).toBe("watch");
  });

  it("takes one --scenario and the sandbox option", () => {
    expect(parseCommand(["watch", "--scenario", "a", "--scenario", "b"]).command).toBe("error");
    const parsed = parseCommand(["watch", "--scenario", "a", "--no-sandbox"]);
    expect(parsed).toMatchObject({ command: "watch", args: { scenario: "a", sandbox: false } });
  });

  it("is in the help text", async () => {
    const io = capture();
    expect(await main(["--help"], io)).toBe(0);
    expect(io.stdout()).toContain("meyar watch");
    expect(io.stdout()).toContain("--max-minutes");
  });
});
