import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../../packages/checks/src/cli/main.js";
import {
  CONFIRMATION_LAPSE_DAYS,
  type ConfirmationState,
  checkConfirmation,
} from "../../packages/checks/src/research/confirmation.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  type ResearchVisit,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * The confirmation of a research visit, end to end (spec 009, T023; quickstart 6; FR-002, SC-012).
 * The visit is the real CLI in process; the state files are edited by hand in the harness's
 * temporary state directory, the way an agent or a colleague's copy would tamper with them.
 */

const TIMEOUT = 60_000;

/** One record of research-confirmations.json, as the module writes and the tests edit it. */
interface TamperableRecord {
  site: string;
  date: string;
  tool_version: string;
  mac: string;
}

const KEY_FILE = "research.key";
const RECORDS_FILE = "research-confirmations.json";

/** The UTC calendar day of a timestamp, as YYYY-MM-DD. */
function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The day `days` after `day`, still YYYY-MM-DD in UTC. */
function dayAfter(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return utcDay(at);
}

/** The site the confirmation remembers for every host of the fixture: its registrable domain. */
const SITE = "example.test";

describe("the confirmation of a research visit", () => {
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

  /** The records file of the harness's state directory, read back as data. */
  function readRecords(): { version: number; records: TamperableRecord[] } {
    const file = path.join(harness.stateDir.dir, RECORDS_FILE);
    return JSON.parse(fs.readFileSync(file, "utf8")) as {
      version: number;
      records: TamperableRecord[];
    };
  }

  /** Edits the site's record in the state file, the way a tamper would. The record is found by
   * its site, because a state file may hold records of several sites side by side. */
  function editRecord(mutation: (record: TamperableRecord) => void): void {
    const file = path.join(harness.stateDir.dir, RECORDS_FILE);
    const parsed = readRecords();
    const record = parsed.records.find((entry) => entry.site === SITE);
    if (record === undefined) throw new Error(`the state file holds no record for ${SITE}`);
    mutation(record);
    fs.writeFileSync(file, JSON.stringify(parsed, null, 2));
  }

  describe("with no record and no terminal", () => {
    it("a visit exits 2 naming the confirm command, and makes no request", async () => {
      const before = site.requests.length;
      const run = await harness.visit([site.address]);
      expect(run.code, `${run.out}${run.err}`).toBe(2);
      expect(run.err).toContain("meyar research confirm");
      expect(site.requests.length, "requests the fixture received").toBe(before);
    });

    it("confirm exits 2 and writes nothing to the state directory", async () => {
      let err = "";
      const code = await main(
        ["research", "confirm", site.address],
        {
          out: () => {},
          err: (text) => {
            err += text;
          },
        },
        // The state directory is the harness's own: even a bug that wrote must not reach the
        // real user configuration folder. A terminal is what writes, and vitest runs piped.
        { researchStateDir: harness.stateDir },
      );
      expect(code).toBe(2);
      expect(err).toContain("A confirmation can only be given by a person, in a terminal.");
      expect(fs.readdirSync(harness.stateDir.dir), "state directory after the refusal").toEqual([]);
    });
  });

  describe("with a tampered record", () => {
    let run: ResearchVisit;

    /** Confirms afresh, applies a tamper, and runs the visit the tamper should stop. */
    async function tamperedVisit(mutation: (record: TamperableRecord) => void): Promise<void> {
      harness.confirm("shop.example.test");
      editRecord(mutation);
      const before = site.requests.length;
      run = await harness.visit([site.address]);
      expect(site.requests.length, "requests the tampered visit received").toBe(before);
    }

    it("a changed date refuses", async () => {
      await tamperedVisit((record) => {
        record.date = "2026-06-01";
      });
      expect(run.code, `${run.out}${run.err}`).toBe(2);
    });

    it("a changed site refuses", async () => {
      await tamperedVisit((record) => {
        record.site = "elsewhere.test";
      });
      expect(run.code, `${run.out}${run.err}`).toBe(2);
    });

    it("one changed byte of the MAC refuses", async () => {
      await tamperedVisit((record) => {
        record.mac = `${record.mac.startsWith("ff") ? "00" : "ff"}${record.mac.slice(2)}`;
      });
      expect(run.code, `${run.out}${run.err}`).toBe(2);
    });

    it("a missing key refuses", async () => {
      harness.confirm("shop.example.test");
      fs.rmSync(path.join(harness.stateDir.dir, KEY_FILE));
      const before = site.requests.length;
      run = await harness.visit([site.address]);
      expect(site.requests.length, "requests the tampered visit received").toBe(before);
      expect(run.code, `${run.out}${run.err}`).toBe(2);
    });

    it("a record 31 days back refuses as lapsed", async () => {
      await tamperedVisit((record) => {
        // The date is signed, so a lapsed record needs the mac of the date it claims: this is
        // the strongest forgery a file editor can make, and only the lapse may refuse it.
        const date = dayAfter(utcDay(new Date()), -31);
        const key = fs.readFileSync(path.join(harness.stateDir.dir, KEY_FILE), "utf8").trim();
        record.date = date;
        record.mac = createHmac("sha256", Buffer.from(key, "hex"))
          .update(`${record.site}|${date}`)
          .digest("hex");
      });
      expect(run.code, `${run.out}${run.err}`).toBe(2);
      expect(run.err).toContain("has lapsed");
    });
  });

  it("a record for the site covers its sibling host", async () => {
    harness.confirm("shop.example.test");
    const run = await harness.visit(["http://blog.shop.example.test/", "--max-pages", "1"]);
    expect(run.code, `${run.out}${run.err}`).toBe(0);
    expect(run.err).not.toContain("meyar research confirm");
    expect(run.folder).not.toBeNull();
  });

  it("a meyar.config.yaml in a project claiming a confirmation is ignored", () => {
    // The CLI reads its project from its working directory and offers no working-directory seam,
    // so this file is the claim itself, never read here; the ignoring is proven at the module
    // seam: checkConfirmation reads only the state directory it is given, never a project folder.
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-research-project-"));
    try {
      fs.writeFileSync(
        path.join(project, "meyar.config.yaml"),
        [
          "version: 1",
          "mode: research",
          "languages: [en]",
          "target:",
          `  url: ${site.address}`,
          "# A forged claim: the tool must learn of a confirmation from no project file.",
          "research:",
          "  confirmed_on: 2026-01-01",
          "  confirmed_until: 2099-12-31",
          "",
        ].join("\n"),
      );
      // The project even holds a whole state: key and record together, copied from the real one.
      fs.copyFileSync(path.join(harness.stateDir.dir, KEY_FILE), path.join(project, KEY_FILE));
      fs.copyFileSync(
        path.join(harness.stateDir.dir, RECORDS_FILE),
        path.join(project, RECORDS_FILE),
      );
      const emptyState: ConfirmationState = {
        dir: fs.mkdtempSync(path.join(os.tmpdir(), "meyar-research-empty-")),
      };
      try {
        const verdict = checkConfirmation("shop.example.test", new Date(), emptyState);
        expect(verdict).toEqual({ valid: false, reason: "none" });
      } finally {
        fs.rmSync(emptyState.dir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  describe("a good visit", () => {
    let run: ResearchVisit;

    beforeAll(async () => {
      harness.confirm("shop.example.test");
      run = await harness.visit([site.address, "--max-pages", "2"]);
    }, TIMEOUT);

    it("exits 0 and writes its folder", () => {
      expect(run.code, `${run.out}${run.err}`).toBe(0);
      expect(run.folder).not.toBeNull();
    });

    it("the first message repeats the duty with the confirmation's dates", () => {
      const record = readResearchRecord(run.folder ?? "");
      expect(run.out).toContain("You are responsible for the site's terms");
      expect(run.out).toContain("a robots file is not permission");
      expect(run.out).toContain(
        `Confirmed ${record.confirmation.date}, valid until ${record.confirmation.valid_until}.`,
      );
    });

    it("the record carries the confirmation's date and its lapse", () => {
      const record = readResearchRecord(run.folder ?? "");
      expect(record.confirmation.date).toBe(utcDay(new Date()));
      expect(record.confirmation.valid_until).toBe(
        dayAfter(record.confirmation.date, CONFIRMATION_LAPSE_DAYS),
      );
    });
  });
});
