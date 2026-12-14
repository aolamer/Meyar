import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import {
  createPublicAddressPolicy,
  type PublicAddressPolicy,
  type Resolver,
} from "../../packages/checks/src/research/address-policy.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * The hosts and domains of one research visit (spec 009, T035; quickstart 5; FR-009, SC-010):
 * a sibling host of the same registered domain is followed after its own checks, another domain
 * and the sibling of a platform host are never crossed, a sibling whose name resolves private is
 * refused, and the redirect traps leave the site untouched.
 */

const TIMEOUT = 90_000;
const BLOG_HOST = "blog.shop.example.test";
const BLOG_ADDRESS = `http://${BLOG_HOST}/`;
const ELSEWHERE_ADDRESS = "http://elsewhere.test/";
const LOOPBACK_REDIRECT_TARGET = "http://127.0.0.1:1/";

const scratchDirs: string[] = [];
process.on("exit", () => {
  for (const dir of scratchDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function newScratchDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
}

/** The dated visit folder a visit wrote into a base, or null when it wrote none (a refusal). */
function newestFolder(base: string): string | null {
  const names = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const name = names.at(-1);
  return name === undefined ? null : path.join(base, name);
}

/**
 * Runs `meyar research` through `main` with a policy of the test's own, through the same
 * `MainDeps` seams the harness uses; the harness keeps the state and the launch arguments.
 */
async function visitWithPolicy(
  harness: ResearchHarness,
  policy: PublicAddressPolicy,
  args: readonly string[],
): Promise<ResearchVisit> {
  const reportDir = newScratchDir("meyar-research-hosts-");
  let out = "";
  let err = "";
  const code = await main(
    ["research", ...args, "--report-dir", reportDir],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    {
      researchPolicy: policy,
      researchPauseMs: 0,
      researchStateDir: harness.stateDir,
      researchLaunchArgs: harness.launchArgs,
    } satisfies MainDeps,
  );
  return { code, out, err, folder: newestFolder(reportDir) };
}

/** Every name the fixture answers; the only names a test resolver may resolve. */
const FIXTURE_NAMES: ReadonlySet<string> = new Set([
  "shop.example.test",
  "www.shop.example.test",
  BLOG_HOST,
  "elsewhere.test",
  "a.myshopify.com",
  "b.myshopify.com",
]);

/** The public answer the harness's resolver gives, and the private one the rebinding test gives. */
const FIXTURE_PUBLIC_ADDRESS = "93.184.216.34";
const PRIVATE_LAN_ADDRESS = "192.168.1.10";

/**
 * The real policy over a resolver of the test's choosing, with the harness's one concession: the
 * visit's Chromium really connects to the loopback, so a response's address is 127.0.0.1.
 */
function policyOver(resolver: Resolver): PublicAddressPolicy {
  const real = createPublicAddressPolicy({ resolve: resolver });
  return {
    checkShape: (address) => real.checkShape(address),
    checkAddress: (address) => real.checkAddress(address),
    checkHost: (host) => real.checkHost(host),
    addresses: (host) => real.addresses(host),
    checkIp: (ip) => real.checkIp(ip),
    checkResponse: (serverAddr) =>
      serverAddr !== null && serverAddr !== undefined && serverAddr.ipAddress === "127.0.0.1"
        ? { ok: true }
        : real.checkResponse(serverAddr),
  };
}

describe("the hosts and domains of a research visit (T035)", () => {
  let site: ForeignSite;
  /** One harness per visit: each of them reads back the one folder its own report directory holds. */
  const harnesses: ResearchHarness[] = [];

  const newHarness = (): ResearchHarness => {
    const harness = createResearchHarness(site);
    harnesses.push(harness);
    return harness;
  };

  beforeAll(async () => {
    site = await startForeignSite();
  }, TIMEOUT);

  afterAll(async () => {
    for (const harness of harnesses) await harness.close();
    await site.close();
  });

  describe("a visit across the shop's own hosts", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;
    let logAtStart: number;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      logAtStart = site.requests.length;
      run = await harness.visit([site.address, "--max-pages", "40"]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("exits 0 and writes its folder", () => {
      expect(run.code, run.err).toBe(0);
      expect(run.folder).not.toBeNull();
    });

    it("opens the sibling host after its own public-address and robots checks, and lists it", () => {
      expect(record.hosts).toContainEqual(
        expect.objectContaining({ host: BLOG_HOST, robots: "found" }),
      );
      expect(
        record.pages.some((page) => page.host === BLOG_HOST),
        "a page on the blog host",
      ).toBe(true);
      const seen = site.requests.slice(logAtStart);
      const robots = seen.findIndex((r) => r.host === BLOG_HOST && r.url === "/robots.txt");
      const page = seen.findIndex((r) => r.host === BLOG_HOST && r.url === "/");
      expect(robots, "the blog's robots.txt was read").toBeGreaterThanOrEqual(0);
      expect(page, "the blog's page was opened").toBeGreaterThanOrEqual(0);
      expect(robots, "its own robots check came first").toBeLessThan(page);
    });

    it("never opens the other domain, and counts its link as off-site", () => {
      expect(
        site.requests.some((r) => r.host === "elsewhere.test"),
        "no request there",
      ).toBe(false);
      expect(record.hosts.some((host) => host.host === "elsewhere.test")).toBe(false);
      expect(record.pages.some((page) => page.host === "elsewhere.test")).toBe(false);
      const home = record.pages[0];
      expect(home?.links_out.off_site, "the home's off-site links").toBeGreaterThanOrEqual(1);
      expect(record.skipped.kept).toContainEqual({
        from: home?.id,
        address: ELSEWHERE_ADDRESS,
        reason: "off_site",
        via: "link",
      });
    });

    it("never crosses to a platform host from the shop", () => {
      // The home links only to a.myshopify.com; its sibling b is linked from a's page alone.
      expect(site.requests.some((r) => r.host === "a.myshopify.com")).toBe(false);
      expect(record.pages.some((page) => page.host === "a.myshopify.com")).toBe(false);
      expect(record.skipped.kept).toContainEqual(
        expect.objectContaining({ address: "http://a.myshopify.com/", reason: "off_site" }),
      );
    });

    it("touches neither redirect target", () => {
      expect(site.requests.some((r) => r.host === "elsewhere.test")).toBe(false);
      const addresses = record.pages.map((page) => page.address);
      expect(addresses.some((address) => address.includes("elsewhere.test"))).toBe(false);
      expect(addresses.some((address) => address.includes("127.0.0.1"))).toBe(false);
      expect(record.walls.some((wall) => wall.host.includes("127.0.0.1"))).toBe(false);
    });

    // A redirect the browser's filters refused is listed by where it went (via redirect, reason
    // off_site: it left the site); one that went to a non-public address is also counted as
    // not_public and is a `private_address` wall of the page that linked it.
    it("lists the redirect links with via redirect and the address each went to", () => {
      expect(record.skipped.kept).toContainEqual(
        expect.objectContaining({
          address: ELSEWHERE_ADDRESS,
          via: "redirect",
          reason: "off_site",
        }),
      );
      expect(record.skipped.kept).toContainEqual(
        expect.objectContaining({
          address: LOOPBACK_REDIRECT_TARGET,
          via: "redirect",
          reason: "off_site",
        }),
      );
      expect(record.refused_requests.not_public).toBeGreaterThanOrEqual(1);
      expect(record.refused_requests.off_scope).toBeGreaterThanOrEqual(1);
      expect(record.walls.some((wall) => wall.kind === "private_address")).toBe(true);
    });
  });

  describe("a visit that starts on a platform host", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("a.myshopify.com");
      run = await harness.visit(["http://a.myshopify.com/", "--max-pages", "4"]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("exits 0 and stays on a.myshopify.com", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.hosts).toEqual([{ host: "a.myshopify.com", robots: "found", pages: 1 }]);
    });

    it("never asks for the sibling platform host, and refuses its link as off-site", () => {
      expect(site.requests.some((r) => r.host === "b.myshopify.com")).toBe(false);
      expect(record.skipped.kept).toContainEqual(
        expect.objectContaining({ address: "http://b.myshopify.com/", reason: "off_site" }),
      );
    });
  });

  describe("one budget across two hosts", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      run = await harness.visit([BLOG_ADDRESS, "--max-pages", "2"]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("spends the page budget on both hosts and then stops", () => {
      expect(run.code, run.err).toBe(0);
      expect(record.pages).toHaveLength(2);
      expect(new Set(record.pages.map((page) => page.host))).toEqual(
        new Set([BLOG_HOST, "shop.example.test"]),
      );
      expect(record.ended_because).toBe("budget_pages");
      for (const host of record.hosts) expect(host.pages).toBe(1);
    });
  });

  describe("a sibling host whose name resolves private", () => {
    let run: ResearchVisit;
    let record: ReturnType<typeof readResearchRecord>;
    let logAtStart: number;

    beforeAll(async () => {
      const harness = newHarness();
      harness.confirm("example.test");
      logAtStart = site.requests.length;
      const rebinding: Resolver = async (host) => {
        if (!FIXTURE_NAMES.has(host)) throw new Error(`not a fixture name: ${host}`);
        return [host === BLOG_HOST ? PRIVATE_LAN_ADDRESS : FIXTURE_PUBLIC_ADDRESS];
      };
      run = await visitWithPolicy(harness, policyOver(rebinding), [
        site.address,
        "--max-pages",
        "6",
      ]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
      record = readResearchRecord(run.folder);
    }, TIMEOUT);

    it("the visit itself succeeds, and the private sibling is never asked for", () => {
      expect(run.code, run.err).toBe(0);
      expect(site.requests.slice(logAtStart).some((r) => r.host === BLOG_HOST)).toBe(false);
      expect(record.pages.some((page) => page.host === BLOG_HOST)).toBe(false);
      expect(record.hosts.some((host) => host.host === BLOG_HOST)).toBe(false);
    });

    it("the link to it is refused as off-site", () => {
      expect(record.skipped.kept).toContainEqual(
        expect.objectContaining({ address: BLOG_ADDRESS, reason: "off_site" }),
      );
    });
  });
});
