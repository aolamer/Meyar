import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runExplore } from "../src/explore/explore.js";
import { loadPack } from "../src/pack/load.js";
import type { Profile } from "../src/profile.js";
import type { ExplorePreferences } from "../src/report/explore-file.js";
import { openSurface } from "../src/run/run.js";
import { createSiteScope } from "../src/safety/scope.js";

/*
 * The egress point and the reading of request bodies belong to a research visit alone (spec 011, T025; FR-022): the
 * sessions of a run and of an exploration are opened with no proxy and with no guard, which is what a body is read for.
 */

const opened: Record<string, unknown>[] = [];
vi.mock("../src/browser/session.js", async (original) => ({
  ...(await original<typeof import("../src/browser/session.js")>()),
  createBrowserSession: async (options: Record<string, unknown>) => {
    opened.push(options);
    throw new Error("enough seen");
  },
}));

const PROFILE: Profile = {
  countries: ["SA"],
  stage: null,
  flags: [],
  mode: null,
  businessType: null,
  customerType: null,
  languages: ["en"],
  paymentMethods: [],
  environment: null,
  scope: null,
};
const PREFERENCES: ExplorePreferences = {
  interests: { value: ["catalogue"], source: "default" },
  languages: { value: ["en"], source: "default" },
  cart: { value: "no", source: "default" },
  pages: { value: 2, source: "default" },
  per_kind: { value: 1, source: "default" },
  max_minutes: { value: 1, source: "default" },
  first: { value: [], source: "default" },
  never: { value: [], source: "default" },
};

let store: http.Server;
let address: string;
let folder: string;

beforeAll(async () => {
  store = http.createServer((_request, response) => response.writeHead(404).end());
  await new Promise<void>((done) => store.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(store.address() as AddressInfo).port}/`;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-only-"));
});

beforeEach(() => {
  opened.length = 0;
});

afterAll(async () => {
  await new Promise((done) => store.close(done));
  fs.rmSync(folder, { recursive: true, force: true });
});

function expectPlain(): void {
  expect(opened).toHaveLength(1);
  expect(opened[0]).not.toHaveProperty("proxy");
  expect(opened[0]).not.toHaveProperty("guard");
}

describe("a research visit's egress point and guard stay its own", () => {
  it("a run's session has neither", async () => {
    await expect(
      openSurface("web", { scope: createSiteScope(address), startUrl: address, version: "0.0.0" }),
    ).rejects.toThrow("enough seen");
    expectPlain();
  });

  it("an exploration's session has neither", async () => {
    await expect(
      runExplore({
        url: address,
        version: "0.0.0",
        pack: loadPack(path.resolve(import.meta.dirname, "../../../packs/sa-commerce")),
        profile: PROFILE,
        config: null,
        preferences: PREFERENCES,
        mapFile: path.join(folder, "meyar.map.json"),
        scenariosFile: path.join(folder, "meyar.scenarios.yaml"),
        outDir: path.join(folder, "explore"),
        proposalFile: path.join(folder, "meyar.proposal.yaml"),
        sandbox: false,
        headed: false,
        pauseMs: 0,
        today: "2026-12-14",
      }),
    ).rejects.toThrow("enough seen");
    expectPlain();
  });

  it("no other part of the tool hands a session a proxy or a guard", () => {
    const source = path.resolve(import.meta.dirname, "../src");
    const callers: string[] = [];
    for (const file of fs.readdirSync(source, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || file === path.join("browser", "session.ts")) continue;
      const text = fs.readFileSync(path.join(source, file), "utf8");
      for (const call of text.split("createBrowserSession({").slice(1)) {
        const options = call.slice(0, call.indexOf("});"));
        if (/(?<![.\w])(?:proxy|guard)\s*[:,\n]/u.test(options)) {
          callers.push(file.replaceAll(path.sep, "/"));
        }
      }
    }
    expect(callers).toEqual(["research/visit.ts"]);
  });
});
