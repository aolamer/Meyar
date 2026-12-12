import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  startForeignSite,
} from "./helpers.js";

/*
 * The research harness itself (spec 009, T018): the real address policy over a fake resolver,
 * the confirmation under a temporary state directory, and a visit that runs `meyar research`
 * in process against the foreign fixture. The refusals here come before any visit, so no
 * request reaches the fixture from them.
 */

const TIMEOUT = 60_000;

describe("the research visit harness", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  it("resolves the fixture names, and nothing outside them", async () => {
    await expect(harness.policy.checkAddress(site.address)).resolves.toEqual({ ok: true });
    await expect(harness.policy.checkAddress("http://blog.shop.example.test/")).resolves.toEqual({
      ok: true,
    });
    await expect(harness.policy.checkAddress("http://www.shop.example.test/")).resolves.toEqual({
      ok: true,
    });
    await expect(harness.policy.checkAddress("http://unknown.test/")).resolves.toEqual({
      ok: false,
      reason: "dns_failed",
    });
  });

  it("the real policy still refuses the loopback and an internal name", async () => {
    await expect(harness.policy.checkAddress("http://127.0.0.1/")).resolves.toEqual({
      ok: false,
      reason: "ip_range",
    });
    // The policy judges the port before the address, so the fixture's :1 spelling refuses as a
    // port, not as a loopback address; the bare loopback is the ip_range case.
    await expect(harness.policy.checkAddress("http://127.0.0.1:1/")).resolves.toEqual({
      ok: false,
      reason: "port",
    });
    await expect(harness.policy.checkAddress("http://localhost/")).resolves.toEqual({
      ok: false,
      reason: "internal_name",
    });
  });

  it("a refusal makes no request to the fixture", async () => {
    const before = site.requests.length;
    await harness.policy.checkAddress("http://unknown.test/");
    await harness.policy.checkAddress("http://127.0.0.1/");
    await harness.policy.checkAddress("http://localhost/");
    expect(site.requests.length, "requests the refusals made").toBe(before);
    expect(before).toBe(0);
  });

  describe("a confirmed visit of the fixture", () => {
    let run: ResearchVisit;

    beforeAll(async () => {
      harness.confirm("example.test");
      run = await harness.visit([site.address, "--max-pages", "4"]);
      if (run.folder === null) throw new Error(`the visit wrote no folder: ${run.err}`);
    }, TIMEOUT);

    it("exits 0 and writes a dated visit folder", () => {
      expect(run.code, run.err).toBe(0);
      expect(path.basename(run.folder ?? "")).toMatch(/^shop\.example\.test-\d{4}-\d{2}-\d{2}/u);
      expect(fs.existsSync(path.join(run.folder ?? "", "research.json"))).toBe(true);
    });

    it("the record shows the fixture's home page, reached through the fixture name", () => {
      const record = JSON.parse(
        fs.readFileSync(path.join(run.folder ?? "", "research.json"), "utf8"),
      ) as { host: string; address: string; pages: { title: string }[] };
      expect(record.host).toBe(site.host);
      expect(record.address).toBe(site.address);
      expect(record.pages[0]?.title).toBe("متجر تجريبي");
    });
  });
});
