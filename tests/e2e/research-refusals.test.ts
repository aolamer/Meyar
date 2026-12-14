import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import {
  createPublicAddressPolicy,
  type PublicAddressPolicy,
} from "../../packages/checks/src/research/address-policy.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  startForeignSite,
} from "./helpers.js";

/*
 * Addresses that are not public are refused before any request (spec 009, T020; quickstart 2;
 * FR-004, SC-003). Every case of the quickstart is run through the real CLI in process: exit 2,
 * the policy's reason code in the refusal words, and no request the fixture server received.
 * The redirect case is the one visit that gets past the checks, so it is asserted separately:
 * the only request it may make is the public page itself, and the loopback target must see none.
 */

const TIMEOUT = 60_000;

/** One refusal case of quickstart 2: the address, and the reason the policy refuses it with. */
const CASES: readonly {
  readonly name: string;
  readonly address: string;
  readonly reason: string;
}[] = [
  { name: "the loopback address", address: "http://127.0.0.1", reason: "ip_range" },
  // The policy judges the port before the host's shape, so localhost on 3000 refuses as a port.
  { name: "localhost on a port", address: "http://localhost:3000", reason: "port" },
  { name: "a private 10/8 address", address: "http://10.0.0.5", reason: "ip_range" },
  { name: "a private 192.168/16 address", address: "http://192.168.1.10", reason: "ip_range" },
  { name: "the IPv6 loopback", address: "http://[::1]", reason: "ip_range" },
  { name: "a link-local address", address: "http://169.254.169.254", reason: "ip_range" },
  { name: "a .local name", address: "http://intranet.local", reason: "internal_name" },
  {
    name: "an address with a user and a password",
    address: "http://user:pass@shop.example.test",
    reason: "credentials",
  },
  { name: "a scheme that is not web", address: "ftp://shop.example.test", reason: "scheme" },
];

/** The host whose fake DNS answer is a private address; the case's resolver answers it alone. */
const PRIVATE_DNS_HOST = "private.example.test";

describe("addresses that are not public are refused before any request", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;
  /** The report directory of the one visit that runs with a policy of this file's own. */
  let ownReportDir: string;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    ownReportDir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-research-report-"));
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
    fs.rmSync(ownReportDir, { recursive: true, force: true });
  });

  /**
   * Runs the CLI with a policy of the test's own, over the harness's state and browser seams.
   * The harness's `visit` fixes the harness policy, which resolves fixture names only, so a case
   * that needs a different DNS answer goes through `main` directly.
   */
  async function visitWithPolicy(
    policy: PublicAddressPolicy,
    args: readonly string[],
  ): Promise<{ code: number; out: string; err: string }> {
    let out = "";
    let err = "";
    const code = await main(
      ["research", ...args, "--report-dir", ownReportDir],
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
        researchStartEgress: harness.startEgress,
      } satisfies MainDeps,
    );
    return { code, out, err };
  }

  for (const refusal of CASES) {
    it(`${refusal.name} exits 2 with (${refusal.reason}) and makes no request`, async () => {
      const before = site.requests.length;
      const run = await harness.visit([refusal.address]);
      expect(run.code, `${run.out}${run.err}`).toBe(2);
      expect(run.err).toContain(`(${refusal.reason})`);
      expect(site.requests.length, "requests the fixture received").toBe(before);
    });
  }

  it("a name whose DNS answer is private refuses as dns_private, with no request", async () => {
    const before = site.requests.length;
    const policy = createPublicAddressPolicy({
      resolve: async (host) =>
        host === PRIVATE_DNS_HOST
          ? ["192.168.50.20"]
          : Promise.reject(new Error(`no answer for ${host}`)),
    });
    const run = await visitWithPolicy(policy, [`http://${PRIVATE_DNS_HOST}/`]);
    expect(run.code, `${run.out}${run.err}`).toBe(2);
    expect(run.err).toContain("(dns_private)");
    expect(site.requests.length, "requests the fixture received").toBe(before);
  });

  describe("a start address that redirects to the loopback", () => {
    let run: ResearchVisit;
    let logged: typeof site.requests;

    beforeAll(async () => {
      // The address itself is public, so the visit needs a confirmation to reach the redirect.
      harness.confirm("example.test");
      const before = site.requests.length;
      run = await harness.visit([`${site.address}to-loopback`]);
      logged = site.requests.slice(before);
    }, TIMEOUT);

    it("exits 2", () => {
      expect(run.code, `${run.out}${run.err}`).toBe(2);
    });

    it("names not_public in its output", () => {
      expect(`${run.out}${run.err}`).toContain("not_public");
    });

    it("logs the robots file and the start page, both of the public fixture, and none to the target", () => {
      // The robots file is read before the start page opens (research.md 6), so two requests reach the public host.
      expect(
        logged.map((request) => request.url),
        JSON.stringify(logged),
      ).toEqual(["/robots.txt", "/to-loopback"]);
      for (const request of logged) {
        expect(request.host, `${request.method} ${request.url}`).toBe(site.host);
      }
      expect(logged.some((request) => request.host === "127.0.0.1")).toBe(false);
    });
  });
});
