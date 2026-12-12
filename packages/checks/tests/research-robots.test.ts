import { describe, expect, it } from "vitest";
import {
  ALLOW_ALL,
  DISALLOW_ALL,
  type loadRobots,
  parseRobots,
  type RobotsAnswer,
  type RobotsRules,
} from "../src/explore/robots.js";
import { createRobotsKeeper, type RobotsKeeperOptions } from "../src/research/robots.js";

const SHOP = "https://shop.example.test";

type FakeFile = { rules: RobotsRules; answer: RobotsAnswer };

/** A robots reader that answers from a table of files and records every origin it was asked to read. */
function fakeLoad(files: Record<string, FakeFile>) {
  const origins: string[] = [];
  const deadlines: number[] = [];
  const load: typeof loadRobots = async (origin, options) => {
    origins.push(origin);
    deadlines.push(options.deadline);
    const file = files[origin];
    if (file === undefined) throw new Error(`unexpected load of ${origin}`);
    return file;
  };
  return { load, origins, deadlines };
}

/** A found file, parsed by the real parser, so the keeper is tested against real rules. */
function found(text: string): FakeFile {
  return { rules: parseRobots(text), answer: "found" };
}

function optionsFor(overrides: Partial<RobotsKeeperOptions> = {}): RobotsKeeperOptions {
  return {
    userAgent: "Mozilla/5.0 Meyar/0.2.0",
    deadline: Date.now() + 60_000,
    hostAllowed: async () => true,
    ...overrides,
  };
}

describe("the robots keeper of a research visit", () => {
  it("refuses a closed path and allows an open one", async () => {
    const { load } = fakeLoad({ [SHOP]: found("User-agent: *\nDisallow: /private/") });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows(`${SHOP}/private/x`)).toBe(false);
    expect(await keeper.allows(`${SHOP}/open`)).toBe(true);
  });

  it("a `Disallow: /` closes every address of the host", async () => {
    const { load } = fakeLoad({ [SHOP]: { rules: DISALLOW_ALL, answer: "found" } });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows(`${SHOP}/`)).toBe(false);
    expect(await keeper.allows(`${SHOP}/anything?x=1`)).toBe(false);
  });

  it("a missing file (a 404) allows everything, read once", async () => {
    const { load, origins } = fakeLoad({ [SHOP]: { rules: ALLOW_ALL, answer: "missing" } });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows(`${SHOP}/`)).toBe(true);
    expect(await keeper.allows(`${SHOP}/a/b?c=1`)).toBe(true);
    expect(origins).toEqual([SHOP]);
  });

  it("a server error closes every address of the host", async () => {
    const { load } = fakeLoad({ [SHOP]: { rules: DISALLOW_ALL, answer: "unreachable" } });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows(`${SHOP}/a`)).toBe(false);
    expect(await keeper.allows(`${SHOP}/b`)).toBe(false);
  });

  it("a run past its deadline hands its deadline on and reads as unreachable", async () => {
    let received = 0;
    const load: typeof loadRobots = async (_origin, options) => {
      received = options.deadline;
      return options.deadline <= Date.now()
        ? { rules: DISALLOW_ALL, answer: "unreachable" }
        : { rules: ALLOW_ALL, answer: "missing" };
    };
    const deadline = Date.now() - 1;
    const keeper = createRobotsKeeper(optionsFor({ load, deadline }));
    expect(await keeper.allows(`${SHOP}/`)).toBe(false);
    expect(received).toBe(deadline);
    expect(keeper.hosts()).toEqual([
      { host: "shop.example.test", answer: "unreachable", pages: 0 },
    ]);
  });

  it("the group naming Meyar beats the group for *", async () => {
    const text = "User-agent: *\nDisallow: /\n\nUser-agent: Meyar\nDisallow: /cart";
    const { load } = fakeLoad({ [SHOP]: found(text) });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    // The Meyar group disallows /cart; /shop is allowed because the group for * does not apply.
    expect(await keeper.allows(`${SHOP}/cart`)).toBe(false);
    expect(await keeper.allows(`${SHOP}/shop`)).toBe(true);
  });

  it("the start address is not exempt: a closed / refuses it", async () => {
    const { load } = fakeLoad({ [SHOP]: { rules: DISALLOW_ALL, answer: "found" } });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows(`${SHOP}/`)).toBe(false);
  });

  it("many addresses of one origin read the file once", async () => {
    const { load, origins } = fakeLoad({ [SHOP]: found("User-agent: *\nDisallow: /never") });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    for (const path of ["/a", "/b", "/never", "/c"]) await keeper.allows(`${SHOP}${path}`);
    expect(origins).toEqual([SHOP]);
  });

  it("two hosts read two files", async () => {
    const other = "https://other.example.test";
    const { load, origins } = fakeLoad({
      [SHOP]: found("User-agent: *\nDisallow: /a"),
      [other]: { rules: ALLOW_ALL, answer: "missing" },
    });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows(`${SHOP}/a`)).toBe(false);
    expect(await keeper.allows(`${SHOP}/b`)).toBe(true);
    expect(await keeper.allows(`${other}/a`)).toBe(true);
    expect(origins).toEqual([SHOP, other]);
  });

  it("hosts() reports each answer and the count of allowed addresses", async () => {
    const lost = "https://lost.example.test";
    const gone = "https://gone.example.test";
    const { load } = fakeLoad({
      [SHOP]: found("User-agent: *\nDisallow: /private"),
      [lost]: { rules: ALLOW_ALL, answer: "missing" },
      [gone]: { rules: DISALLOW_ALL, answer: "unreachable" },
    });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    await keeper.allows(`${SHOP}/`);
    await keeper.allows(`${SHOP}/private`);
    await keeper.allows(`${lost}/x`);
    await keeper.allows(`${gone}/y`);
    expect(keeper.hosts()).toEqual([
      { host: "shop.example.test", answer: "found", pages: 1 },
      { host: "lost.example.test", answer: "missing", pages: 1 },
      { host: "gone.example.test", answer: "unreachable", pages: 0 },
    ]);
  });

  it("a host the policy refuses is never fetched and its robots reads as unreachable", async () => {
    const { load, origins } = fakeLoad({ [SHOP]: { rules: ALLOW_ALL, answer: "missing" } });
    const keeper = createRobotsKeeper(
      optionsFor({ load, hostAllowed: async (host) => host !== "shop.example.test" }),
    );
    expect(await keeper.allows(`${SHOP}/`)).toBe(false);
    expect(await keeper.allows(`${SHOP}/x`)).toBe(false);
    expect(origins).toEqual([]);
    expect(keeper.hosts()).toEqual([
      { host: "shop.example.test", answer: "unreachable", pages: 0 },
    ]);
  });

  it("an address that does not parse is refused without any fetch", async () => {
    const { load, origins } = fakeLoad({ [SHOP]: { rules: ALLOW_ALL, answer: "missing" } });
    const keeper = createRobotsKeeper(optionsFor({ load }));
    expect(await keeper.allows("not-an-address")).toBe(false);
    expect(await keeper.allows("ftp://shop.example.test/x")).toBe(false);
    expect(origins).toEqual([]);
    expect(keeper.hosts()).toEqual([]);
  });
});
