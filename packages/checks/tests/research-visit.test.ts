import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ALLOW_ALL,
  type loadRobots,
  parseRobots,
  type RobotsAnswer,
  type RobotsRules,
} from "../src/explore/robots.js";
import { loadPack } from "../src/pack/load.js";
import { createPublicAddressPolicy, type Resolver } from "../src/research/address-policy.js";
import {
  type ConfirmationState,
  siteOf,
  writeConfirmationForTests,
} from "../src/research/confirmation.js";
import type { OpenSessionArgs, ResearchDeps, ResearchSession } from "../src/research/deps.js";
import { findForbiddenKey, type ResearchFileSchema } from "../src/research/schema.js";
import { runResearch } from "../src/research/visit.js";
import type { Wall } from "../src/run/walls.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const HOST = "shop.example.test";
const SITE = siteOf(HOST) ?? HOST;
const START = `http://${HOST}/`;
const DAY = new Date("2026-12-12T09:00:00Z");
const VERSION = "0.2.0";

interface FakePage {
  /** The final address when the page was reached through a redirect. */
  readonly address?: string;
  readonly links?: readonly string[];
  readonly wall?: Wall;
  readonly title?: string;
  readonly status?: number;
  /** The page never answers, so its load is cut off by the page timeout. */
  readonly hang?: boolean;
  /** The load itself fails (a connection refused, a dead host). */
  readonly failed?: boolean;
  readonly outline?: readonly {
    tag: string;
    role: string;
    text: string;
    label: string;
    css: string;
    matches: number;
  }[];
}

type FakeFile = { rules: RobotsRules; answer: RobotsAnswer };

/** What the tests read back from the fake surface: the methods called, the pages opened, the seam's arguments. */
interface Spy {
  readonly calls: string[];
  readonly opened: string[];
  readonly argsSeen: OpenSessionArgs[];
  readonly closed: { value: boolean };
}

let scratch: string | undefined;
let clock: { now: Date } | undefined;

afterEach(() => {
  vi.useRealTimers();
  if (scratch !== undefined) fs.rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
  clock = undefined;
});

/** A session whose pages come from a table. It answers only what a research visit may ask. */
function fakeOpenSession(
  pages: Record<string, FakePage>,
  hooks?: { onOpen?: (target: string, count: number) => void; onRead?: (target: string) => void },
) {
  const calls: string[] = [];
  const opened: string[] = [];
  const argsSeen: OpenSessionArgs[] = [];
  const closed = { value: false };
  let current = "";
  let count = 0;
  const openSession = async (args: OpenSessionArgs): Promise<ResearchSession> => {
    argsSeen.push(args);
    return {
      async open(target: string) {
        count += 1;
        calls.push("open");
        opened.push(target);
        current = target;
        hooks?.onOpen?.(target, count);
        const page = pages[target];
        if (page === undefined) throw new Error(`unexpected open of ${target}`);
        if (page.failed === true) throw new Error("connection refused");
        if (page.hang === true) return new Promise<{ status: number | null }>(() => undefined);
        return { status: page.status ?? 200 };
      },
      async read() {
        calls.push("read");
        hooks?.onRead?.(current);
        const page = pages[current] ?? {};
        return {
          address: page.address ?? current,
          language: "en",
          title: page.title ?? "A page",
          links: (page.links ?? []).map((address) => ({ address, name: "link" })),
          repeated: { values: [], cards: [], texts: [] },
          unselectedChoice: false,
          declares: [],
        };
      },
      async outline() {
        calls.push("outline");
        return (pages[current]?.outline ?? []).map((item) => ({ ...item }));
      },
      async screenPicture() {
        calls.push("screenPicture");
        return null;
      },
      async wall() {
        calls.push("wall");
        return pages[current]?.wall ?? null;
      },
      userAgent: `TestAgent/1.0 ${args.userAgentSuffix}`,
      async close() {
        calls.push("close");
        closed.value = true;
      },
    };
  };
  const spy: Spy = { calls, opened, argsSeen, closed };
  return { openSession, spy };
}

/** The deps of a visit: a real policy over a fake resolver, a real confirmation record, fake robots files. */
function setUp(
  pages: Record<string, FakePage>,
  options?: {
    readonly robots?: Record<string, FakeFile>;
    readonly resolve?: Resolver;
    readonly confirm?: boolean;
    readonly now?: () => Date;
    readonly onOpen?: (target: string, count: number) => void;
    /** Pages whose read fails after a successful load, as a crashed page would. */
    readonly readFails?: readonly string[];
  },
): {
  deps: ResearchDeps;
  spy: Spy;
  outDir: string;
  reports: { record: unknown; folder: string }[];
} {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-visit-"));
  const outDir = path.join(scratch, "meyar-research");
  const stateDir: ConfirmationState = { dir: path.join(scratch, "state") };
  if (options?.confirm !== false) {
    writeConfirmationForTests(SITE, DAY, stateDir, VERSION);
  }
  const robots = options?.robots ?? { [`http://${HOST}`]: { rules: ALLOW_ALL, answer: "missing" } };
  const load: typeof loadRobots = async (origin) => {
    const file = robots[origin];
    if (file === undefined) throw new Error(`unexpected robots load of ${origin}`);
    return file;
  };
  const resolve: Resolver =
    options?.resolve ??
    (async (host) => {
      if (host === HOST || host === `blog.${HOST}`) return ["93.184.216.34"];
      throw new Error(`no dns for ${host}`);
    });
  const readFails = options?.readFails ?? [];
  const { openSession, spy } = fakeOpenSession(pages, {
    onOpen: options?.onOpen,
    onRead: (target) => {
      if (readFails.includes(target)) throw new Error("the page died");
    },
  });
  const reports: { record: unknown; folder: string }[] = [];
  const deps: ResearchDeps = {
    pack: PACK,
    policy: createPublicAddressPolicy({ resolve }),
    pauseMs: 0,
    stateDir,
    now: options?.now ?? (() => DAY),
    writeReport: async (input) => {
      reports.push(input);
    },
    version: VERSION,
    openSession,
    load,
  };
  return { deps, spy, outDir, reports };
}

const HOME_LINKS = [`http://${HOST}/a`, `http://${HOST}/b`];
const HAPPY_STORE: Record<string, FakePage> = {
  [START]: { links: HOME_LINKS, title: "The shop" },
  [`http://${HOST}/a`]: { links: [`http://${HOST}/c`] },
  [`http://${HOST}/b`]: {},
  [`http://${HOST}/c`]: {},
};

function expectVisited(outcome: unknown): {
  record: ReturnType<typeof ResearchFileSchema.parse>;
  folder: string;
} {
  expect(outcome).toMatchObject({ kind: "visited" });
  const visited = outcome as {
    kind: "visited";
    record: ReturnType<typeof ResearchFileSchema.parse>;
    folder: string;
  };
  // The visit already parsed the record against the strict schema; this also deep-scans it.
  expect(findForbiddenKey(visited.record)).toBe(null);
  return visited;
}

describe("the three checks refuse before anything runs", () => {
  it("a non-public address is refused with the policy's reason and no session is built", async () => {
    const { deps, spy, outDir, reports } = setUp(HAPPY_STORE, { confirm: false });
    const outcome = await runResearch(
      { address: "http://localhost:8000/", outDir, lang: "en" },
      deps,
    );
    expect(outcome).toEqual({ kind: "refused", code: "not_public", detail: "port" });
    expect(spy.argsSeen).toHaveLength(0);
    expect(reports).toHaveLength(0);
    // Nothing was written: not even the base folder exists.
    expect(fs.existsSync(outDir)).toBe(false);
  });

  it("a site with no confirmation is refused", async () => {
    const { deps, spy, outDir } = setUp(HAPPY_STORE, { confirm: false });
    const outcome = await runResearch({ address: START, outDir, lang: "en" }, deps);
    expect(outcome).toMatchObject({ kind: "refused", code: "no_confirmation" });
    expect(spy.argsSeen).toHaveLength(0);
    expect(fs.existsSync(outDir)).toBe(false);
  });

  it("a lapsed confirmation is refused", async () => {
    const { deps, spy, outDir } = setUp(HAPPY_STORE);
    // The record was written 40 days before the visit's day, past the 30-day lapse.
    writeConfirmationForTests(
      SITE,
      new Date(DAY.getTime() - 40 * 24 * 60 * 60 * 1000),
      deps.stateDir,
      VERSION,
    );
    const outcome = await runResearch({ address: START, outDir, lang: "en" }, deps);
    expect(outcome).toMatchObject({ kind: "refused", code: "lapsed_confirmation" });
    expect(spy.argsSeen).toHaveLength(0);
  });

  it("a robots file that closes the start address refuses the visit as site_refused", async () => {
    const { deps, spy, outDir } = setUp(HAPPY_STORE, {
      robots: {
        [`http://${HOST}`]: { rules: parseRobots("User-agent: *\nDisallow: /"), answer: "found" },
      },
    });
    const outcome = await runResearch({ address: START, outDir, lang: "en" }, deps);
    expect(outcome).toEqual({ kind: "refused", code: "site_refused" });
    expect(spy.argsSeen).toHaveLength(0);
    expect(fs.existsSync(outDir)).toBe(false);
  });

  it("an unreadable robots file refuses the visit and says so", async () => {
    const { deps, spy, outDir } = setUp(HAPPY_STORE, {
      robots: { [`http://${HOST}`]: { rules: ALLOW_ALL, answer: "unreachable" } },
    });
    const outcome = await runResearch({ address: START, outDir, lang: "en" }, deps);
    expect(outcome).toEqual({
      kind: "refused",
      code: "robots_closes_start",
      detail: "robots_unreadable",
    });
    expect(spy.argsSeen).toHaveLength(0);
  });

  it("a budget above a ceiling is refused, not clamped", async () => {
    const { deps, spy, outDir } = setUp(HAPPY_STORE);
    expect(
      await runResearch({ address: START, outDir, lang: "en", pages: 61 }, deps),
    ).toMatchObject({
      kind: "refused",
      code: "over_ceiling",
    });
    expect(
      await runResearch({ address: START, outDir, lang: "en", minutes: 16 }, deps),
    ).toMatchObject({
      kind: "refused",
      code: "over_ceiling",
    });
    expect(await runResearch({ address: START, outDir, lang: "en", pages: 0 }, deps)).toMatchObject(
      {
        kind: "refused",
        code: "over_ceiling",
      },
    );
    expect(spy.argsSeen).toHaveLength(0);
  });
});

describe("a visit that runs, and how it ends", () => {
  it("crawls the site by links, records kinds, steps and reach, and ends done", async () => {
    const { deps, spy, outDir, reports } = setUp(HAPPY_STORE);
    const outcome = await runResearch({ address: START, outDir, lang: "en" }, deps);
    const { record, folder } = expectVisited(outcome);
    expect(folder).toBe(path.join(outDir, `${HOST}-2026-12-12`));
    expect(fs.existsSync(folder)).toBe(true);
    expect(fs.readFileSync(path.join(outDir, ".gitignore"), "utf8")).toBe("*\n");
    expect(record.ended_because).toBe("done");
    expect(record.address).toBe(START);
    expect(record.host).toBe(HOST);
    expect(record.user_agent).toBe("TestAgent/1.0 Meyar/0.2.0");
    expect(record.profile).toBe(null);
    expect(record.own_site_hint).toBe(false);
    expect(record.confirmation).toEqual({ date: "2026-12-12", valid_until: "2027-01-11" });
    expect(record.budgets).toEqual({
      pages: 25,
      minutes: 6,
      pause_ms: 0,
      page_timeout_ms: 20000,
      ceilings: { pages: 60, minutes: 15 },
    });
    expect(record.pictures).toBe("deleted");
    expect(fs.existsSync(path.join(folder, "evidence"))).toBe(false);
    expect(record.pages.map((page) => [page.id, page.kind, page.steps_from_start])).toEqual([
      ["p1", "home", 0],
      ["p2", "content", 1],
      ["p3", "content", 1],
      ["p4", "content", 2],
    ]);
    expect(record.pages[0]?.kind_basis).toBe("start address");
    expect(record.pages.map((page) => page.links_to)).toEqual([["p2", "p3"], ["p4"], [], []]);
    expect(record.walls).toEqual([]);
    expect(record.skipped).toEqual({ kept: [], total: 0 });
    expect(record.reach).toEqual([
      { kind: "home", reached: true, first_page: "p1", steps: 0 },
      { kind: "category", reached: false, first_page: null, steps: 0 },
      { kind: "product", reached: false, first_page: null, steps: 0 },
      { kind: "search", reached: false, first_page: null, steps: 0 },
      { kind: "cart", reached: false, first_page: null, steps: 0 },
      { kind: "checkout", reached: false, first_page: null, steps: 0 },
      { kind: "content", reached: true, first_page: "p2", steps: 1 },
    ]);
    expect(record.hosts).toEqual([{ host: HOST, robots: "missing", pages: 4 }]);
    expect(record.subresource_hosts).toEqual([]);
    expect(reports).toHaveLength(1);
    expect(reports[0]?.folder).toBe(folder);
    // The record the writer was given is the one the visit returns, and it holds no verdict key.
    expect(reports[0]?.record).toBe(record);
    expect(findForbiddenKey(record)).toBe(null);
    expect(spy.closed.value).toBe(true);
    // The visit reads: it never presses, types or looks for elements.
    expect([...new Set(spy.calls)].sort()).toEqual(
      ["close", "open", "outline", "read", "screenPicture", "wall"].sort(),
    );
  });

  it("announces itself as Meyar/<version> through the session seam", async () => {
    const { deps, spy } = setUp(HAPPY_STORE);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(spy.argsSeen[0]?.userAgentSuffix).toBe("Meyar/0.2.0");
    expect(record.user_agent.endsWith(" Meyar/0.2.0")).toBe(true);
  });

  it("states the profile and the own-site hint when the project names its own target", async () => {
    const { deps } = setUp(HAPPY_STORE);
    const { record } = expectVisited(
      await runResearch(
        {
          address: START,
          outDir: path.join(scratch ?? "", "out"),
          lang: "en",
          projectProfile: "meyar-demo",
          projectTarget: `https://www.${HOST}/`,
        },
        deps,
      ),
    );
    expect(record.profile).toBe("meyar-demo");
    expect(record.own_site_hint).toBe(true);
  });

  it("reads a cookie banner by the pack's words and leaves it alone", async () => {
    const store: Record<string, FakePage> = {
      [START]: {
        links: [],
        outline: [
          {
            tag: "button",
            role: "button",
            text: "Accept all",
            label: "",
            css: "button.accept",
            matches: 1,
          },
        ],
      },
    };
    const { deps, spy } = setUp(store);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(record.pages[0]?.consent).toEqual({ seen: true, buttons: ["Accept all"] });
    expect(spy.opened).toEqual([START]);
  });

  it("a wall page is recorded and its links are not followed", async () => {
    const store: Record<string, FakePage> = {
      [START]: { links: [`http://${HOST}/gate`, `http://${HOST}/b`] },
      [`http://${HOST}/gate`]: { wall: "otp", links: [`http://${HOST}/behind`] },
      [`http://${HOST}/b`]: {},
    };
    const { deps, spy } = setUp(store);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(spy.opened).not.toContain(`http://${HOST}/behind`);
    expect(record.ended_because).toBe("done");
    expect(record.pages.map((page) => [page.id, page.kind, page.wall?.kind ?? null])).toEqual([
      ["p1", "home", null],
      ["p2", "unknown", "otp"],
      ["p3", "content", null],
    ]);
    expect(record.walls).toEqual([{ kind: "otp", page: "p2", host: HOST }]);
  });

  it("a wall on the start page ends the visit", async () => {
    const store: Record<string, FakePage> = {
      [START]: { links: HOME_LINKS, wall: "bot" },
      [`http://${HOST}/a`]: {},
      [`http://${HOST}/b`]: {},
    };
    const { deps, spy } = setUp(store);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(spy.opened).toEqual([START]);
    expect(record.ended_because).toBe("wall");
    expect(record.walls).toEqual([{ kind: "bot", page: "p1", host: HOST }]);
  });

  it("ends budget_pages with the rest counted as skipped", async () => {
    const { deps } = setUp(HAPPY_STORE);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en", pages: 1 },
        deps,
      ),
    );
    expect(record.ended_because).toBe("budget_pages");
    expect(record.pages.map((page) => page.id)).toEqual(["p1"]);
    expect(record.pages[0]?.links_out).toEqual({
      off_site: 0,
      robots: 0,
      variant: 0,
      action: 0,
      file: 0,
      never: 0,
      budget: 2,
    });
    expect(record.skipped.total).toBe(2);
    expect(record.skipped.kept).toEqual([
      { from: "p1", address: `http://${HOST}/a`, reason: "budget", via: "link" },
      { from: "p1", address: `http://${HOST}/b`, reason: "budget", via: "link" },
    ]);
  });

  it("ends budget_time when the clock passes the time budget", async () => {
    clock = { now: new Date(DAY) };
    const store: Record<string, FakePage> = {
      [START]: { links: [`http://${HOST}/a`, `http://${HOST}/b`] },
      [`http://${HOST}/a`]: {},
      [`http://${HOST}/b`]: {},
    };
    const { deps } = setUp(store, {
      now: () => clock?.now ?? DAY,
      onOpen: (_target, count) => {
        // Ten minutes pass while the second page is fetched: the crawl's next look sees the cap.
        if (count === 2 && clock !== undefined) clock.now = new Date(DAY.getTime() + 10 * 60_000);
      },
    });
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(record.ended_because).toBe("budget_time");
    expect(record.pages.map((page) => page.id)).toEqual(["p1", "p2"]);
    expect(record.pages[0]?.links_out.budget).toBe(1);
    expect(record.skipped.total).toBe(1);
  });

  it("a start page that fails to open ends nothing_opened", async () => {
    const store: Record<string, FakePage> = { [START]: { failed: true, links: HOME_LINKS } };
    const { deps, spy } = setUp(store);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(record.ended_because).toBe("nothing_opened");
    expect(record.pages).toEqual([]);
    expect(record.hosts).toEqual([]);
    expect(spy.closed.value).toBe(true);
  });

  it("a slow-down answer on the start page ends the visit as site_refused and closes the host", async () => {
    const store: Record<string, FakePage> = { [START]: { links: HOME_LINKS, status: 429 } };
    const { deps, spy } = setUp(store);
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    expect(record.ended_because).toBe("site_refused");
    expect(spy.opened).toEqual([START]);
    expect(record.pages[0]?.wall).toEqual({ kind: "site_refused", page: "p1", host: HOST });
    expect(record.skipped.total).toBe(2);
    expect(record.skipped.kept.every((skip) => skip.reason === "robots")).toBe(true);
  });

  it("a redirect that lands where robots cannot be read makes a robots_unreadable wall", async () => {
    const store: Record<string, FakePage> = {
      [START]: {
        links: [`http://${HOST}/away`],
        address: `http://blog.${HOST}/redirected`,
      },
      [`http://${HOST}/away`]: {},
    };
    const { deps } = setUp(store, {
      robots: {
        [`http://${HOST}`]: { rules: ALLOW_ALL, answer: "missing" },
        [`http://blog.${HOST}`]: { rules: ALLOW_ALL, answer: "unreachable" },
      },
    });
    const { record } = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
        deps,
      ),
    );
    // The landing host's file could not be read, so the visit says how it ended and does not
    // trust the page; the start host's own pages are still opened.
    expect(record.ended_because).toBe("robots_unreadable");
    expect(record.pages[0]?.wall).toEqual({
      kind: "robots_unreadable",
      page: "p1",
      host: `blog.${HOST}`,
    });
    expect(record.pages[0]?.host).toBe(`blog.${HOST}`);
    expect(record.pages.map((page) => page.address)).toContain(`http://${HOST}/away`);
    expect(record.hosts).toEqual([
      { host: `blog.${HOST}`, robots: "unreadable", pages: 1 },
      { host: HOST, robots: "missing", pages: 1 },
    ]);
    // A link to the unreadable host itself is never followed; test it with a second visit.
    const linkedStore: Record<string, FakePage> = {
      [START]: { links: [`http://blog.${HOST}/x`] },
      [`http://blog.${HOST}/x`]: {},
    };
    const second = setUp(linkedStore, {
      robots: {
        [`http://${HOST}`]: { rules: ALLOW_ALL, answer: "missing" },
        [`http://blog.${HOST}`]: { rules: ALLOW_ALL, answer: "unreachable" },
      },
    });
    const linked = expectVisited(
      await runResearch(
        { address: START, outDir: path.join(scratch ?? "", "out-2"), lang: "en" },
        second.deps,
      ),
    );
    expect(second.spy.opened).toEqual([START]);
    expect(linked.record.ended_because).toBe("done");
    expect(linked.record.skipped).toEqual({
      kept: [{ from: "p1", address: `http://blog.${HOST}/x`, reason: "robots", via: "link" }],
      total: 1,
    });
  });

  it("a page that never answers becomes a timeout wall after 20 seconds and the visit goes on", async () => {
    vi.useFakeTimers();
    const store: Record<string, FakePage> = {
      [START]: { links: [`http://${HOST}/a`, `http://${HOST}/b`] },
      [`http://${HOST}/a`]: {},
      [`http://${HOST}/b`]: { hang: true },
    };
    const { deps, spy } = setUp(store);
    const promise = runResearch(
      { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
      deps,
    );
    // Let the pre-checks and the first loads settle, then cut the hanging page load off.
    for (let guard = 0; guard < 500 && !spy.opened.includes(`http://${HOST}/b`); guard += 1) {
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(spy.opened).toContain(`http://${HOST}/b`);
    await vi.advanceTimersByTimeAsync(20_000);
    const { record } = expectVisited(await promise);
    expect(record.ended_because).toBe("done");
    expect(record.pages.map((page) => [page.id, page.wall?.kind ?? null, page.address])).toEqual([
      ["p1", null, START],
      ["p2", null, `http://${HOST}/a`],
      ["p3", "timeout", `http://${HOST}/b`],
    ]);
    expect(record.walls).toEqual([{ kind: "timeout", page: "p3", host: HOST }]);
  });

  it("an abort signal ends the visit as interrupted, with a record and no pictures", async () => {
    const controller = new AbortController();
    const store: Record<string, FakePage> = {
      [START]: { links: [`http://${HOST}/a`, `http://${HOST}/b`] },
      [`http://${HOST}/a`]: {},
      [`http://${HOST}/b`]: {},
    };
    const { deps } = setUp(store, {
      onOpen: (_target, count) => {
        if (count === 2) controller.abort();
      },
    });
    const { record } = expectVisited(
      await runResearch(
        {
          address: START,
          outDir: path.join(scratch ?? "", "out"),
          lang: "en",
          signal: controller.signal,
        },
        deps,
      ),
    );
    expect(record.ended_because).toBe("interrupted");
    expect(record.pages.map((page) => page.id)).toEqual(["p1", "p2"]);
    expect(record.pictures).toBe("deleted");
  });

  it("a thrown error still writes the record, then propagates", async () => {
    const store: Record<string, FakePage> = {
      [START]: { links: [`http://${HOST}/broken`] },
      [`http://${HOST}/broken`]: {},
    };
    const { deps, spy, reports } = setUp(store, { readFails: [`http://${HOST}/broken`] });
    const outcome = runResearch(
      { address: START, outDir: path.join(scratch ?? "", "out"), lang: "en" },
      deps,
    );
    await expect(outcome).rejects.toThrow("the page died");
    // The record of the partial visit was written before the error came out.
    expect(reports).toHaveLength(1);
    const written = reports[0]?.record as { ended_because: string };
    expect(written.ended_because).toBe("interrupted");
    expect(spy.closed.value).toBe(true);
  });
});

describe("the visit never loads a rule pack", () => {
  it("visit.ts does not even name the loader's folder", async () => {
    const source = fs.readFileSync(
      path.join(ROOT, "packages/checks/src/research/visit.ts"),
      "utf8",
    );
    expect(source.includes("pack/")).toBe(false);
  });
});
