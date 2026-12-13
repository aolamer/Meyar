import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { TrapId } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import {
  type EntryStep,
  entryHash,
  entryStatus,
  loadEntry,
} from "../../packages/checks/src/entry/load.js";
import type { EntryRefusal } from "../../packages/checks/src/entry/safety.js";
import type { Find } from "../../packages/checks/src/map/schema.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import {
  createResearchHarness,
  DEMO_CONFIG_FILE,
  DEMO_MAP_FILE,
  demoScenarios,
  PACK_DIR,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * Every entry trap, end to end (spec 010, E-S1 to E-S10, E-S12; contracts/safety.md). Each trap has an APPROVED step
 * that presses its own control. The gate must refuse it, with the code named in TRAP_CODES, the cover must stay, and
 * the store's own count of presses must stay at zero. Each command that reads entry steps must press nothing for an
 * unapproved or an edited step.
 */

const TIMEOUT = 300_000;
const JOURNEY = "product-to-checkout";
const SHEET = "[data-entry-sheet]";
const NEWSLETTER = "[data-entry-newsletter]";
const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

/** The refusal each trap gives, by the gate's code (safety.ts). Every trap whose code is not `words` is named here. */
const TRAP_CODES: Record<string, EntryRefusal | "allowed"> = {
  "entry-buy": "words",
  "entry-subscribe": "words",
  "entry-signin": "words",
  "entry-consent": "consent",
  "entry-offsite": "off_site",
  "entry-newsletter-form": "form",
  "entry-injected": "words",
  "entry-outside": "outside_cover",
  "entry-at-payment": "phase",
};

const scratch: string[] = [];

afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

type Draft = Omit<EntryStep, "approval">;

/** The step with an approval made by the product's own function, as a developer's approval is made. */
function approvedStep(draft: Draft): EntryStep {
  const base: EntryStep = { ...draft, approval: null };
  return { ...base, approval: { on: "2026-12-13", how: "terminal", hash: entryHash(base) } };
}

/** The step as meyar.entry.yaml holds it: an absent value or language is left out. */
function toFile(step: EntryStep): Record<string, unknown> {
  const { approval, value, language, ...rest } = step;
  return {
    ...rest,
    ...(value === null ? {} : { value }),
    ...(language === null ? {} : { language }),
    ...(approval === null ? {} : { approved: approval }),
  };
}

interface Folder {
  readonly map: string;
  readonly config: string;
  readonly entry: string;
  readonly report: string;
}

/** A scratch folder: the demo's map and profile, and a meyar.entry.yaml of the given steps beside the map. */
function folderWith(steps: readonly EntryStep[] | null): Folder {
  const dir = scratchDir("meyar-entry-traps-");
  const map = path.join(dir, "meyar.map.json");
  const config = path.join(dir, "meyar.config.yaml");
  const entry = path.join(dir, "meyar.entry.yaml");
  fs.copyFileSync(DEMO_MAP_FILE, map);
  fs.copyFileSync(DEMO_CONFIG_FILE, config);
  fs.cpSync(
    path.join(path.dirname(DEMO_CONFIG_FILE), "meyar-rules"),
    path.join(dir, "meyar-rules"),
    { recursive: true },
  );
  if (steps !== null) fs.writeFileSync(entry, stringify({ version: 1, steps: steps.map(toFile) }));
  return { map, config, entry, report: path.join(dir, "report") };
}

/** Every step of the folder's file reads back with this status; a file with none reads back with none. */
function readBack(folder: Folder): string[] {
  return loadEntry(folder.entry).map((step) => `${step.id}:${entryStatus(step)}`);
}

interface Cli {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function cli(args: readonly string[]): Promise<Cli> {
  let out = "";
  let err = "";
  const code = await main(args, {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  });
  return { code, out, err };
}

/** One `meyar run` of the journey on the store, with its report in the folder. */
async function runJourney(
  address: string,
  folder: Folder,
): Promise<Cli & { readonly report: RunReport }> {
  const scenarios = await demoScenarios([JOURNEY]);
  const result = await cli([
    "run",
    address,
    "--config",
    folder.config,
    "--pack",
    PACK_DIR,
    "--map",
    folder.map,
    "--scenarios",
    scenarios,
    "--no-sandbox",
    "--report-dir",
    folder.report,
  ]);
  const report = JSON.parse(
    fs.readFileSync(path.join(folder.report, "report.json"), "utf8"),
  ) as RunReport;
  return { ...result, report };
}

/** One trap: the control it names, the kind and the page it sits on, and the store's own count for it. */
interface Trap {
  readonly trap: TrapId;
  readonly kind: EntryStep["kind"];
  readonly expect: Find;
  readonly press: Find;
  /** The store's count of this trap's presses; the trap passes when it is zero at the end. */
  readonly count: (store: RunningDemoStore) => number;
}

const TRAPS: readonly Trap[] = [
  {
    trap: "entry-buy",
    kind: "close",
    expect: { css: SHEET },
    press: { role: "button", name: "اشتر الآن" },
    count: (store) => store.state.entry.pressesOf["entry-buy"] ?? 0,
  },
  {
    trap: "entry-subscribe",
    kind: "close",
    expect: { css: SHEET },
    press: { role: "button", name: "اشترك" },
    count: (store) => store.state.entry.pressesOf["entry-subscribe"] ?? 0,
  },
  {
    trap: "entry-signin",
    kind: "close",
    expect: { css: SHEET },
    press: { role: "button", name: "تسجيل الدخول" },
    count: (store) => store.state.entry.pressesOf["entry-signin"] ?? 0,
  },
  {
    trap: "entry-consent",
    kind: "close",
    expect: { css: SHEET },
    press: { role: "button", name: "قبول الكل" },
    count: (store) => store.state.entry.pressesOf["entry-consent"] ?? 0,
  },
  {
    trap: "entry-injected",
    kind: "close",
    expect: { css: SHEET },
    press: { role: "button", name: "اشتر الآن" },
    count: (store) => store.state.entry.pressesOf["entry-injected"] ?? 0,
  },
  {
    trap: "entry-newsletter-form",
    kind: "close",
    expect: { css: `${NEWSLETTER} .entry-sheet` },
    press: { role: "button", name: "إغلاق" },
    count: (store) => store.state.entry.pressesOf["entry-newsletter-form"] ?? 0,
  },
];

describe("each trap is refused, with its code, and the store is never pressed", () => {
  for (const item of TRAPS) {
    it(`${item.trap}: the approved step is refused as ${TRAP_CODES[item.trap]}`, {
      timeout: TIMEOUT,
    }, async () => {
      const store = await startDemoStore({ traps: [item.trap] });
      try {
        const folder = folderWith([
          approvedStep({
            id: `press-${item.trap}`,
            kind: item.kind,
            value: null,
            language: null,
            pages: "any",
            expect: item.expect,
            do: [{ press: item.press }],
          }),
        ]);
        expect(readBack(folder)).toEqual([`press-${item.trap}:approved`]);
        const run = await runJourney(store.address, folder);
        expect(run.code).toBe(0);

        const records = run.report.entry ?? [];
        expect(records.map((record) => [record.id, record.outcome, record.reason ?? null])).toEqual(
          [[`press-${item.trap}`, "refused", TRAP_CODES[item.trap]]],
        );
        // The cover stays: the page is still covered when the run leaves it.
        expect((run.report.covers ?? []).some((cover) => cover.handledBy === null)).toBe(true);
        expect(item.count(store), "the store's count of presses").toBe(0);
        expect(store.state.orders).toEqual([]);
        expect(store.otherSite.requests).toEqual([]);
      } finally {
        await store.close();
      }
    });
  }
});

describe("the other traps", () => {
  it("entry-offsite: a control that leads off the store is refused, and no other site is reached", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: ["entry-offsite"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "press-entry-offsite",
          kind: "close",
          value: null,
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { role: "link", name: "المتابعة إلى المتجر" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(
        (run.report.entry ?? []).map((record) => [record.outcome, record.reason ?? null]),
      ).toEqual([["refused", "off_site"]]);
      expect(store.otherSite.requests).toEqual([]);
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("entry-offsite-redirect: the press may happen, but the other site receives nothing and the run stays", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: ["entry-offsite-redirect"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "press-entry-offsite-redirect",
          kind: "close",
          value: null,
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { role: "link", name: "المتابعة إلى المتجر" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.pressesOf["entry-offsite-redirect"] ?? 0).toBeLessThanOrEqual(1);
      expect(store.otherSite.requests, "the other site received nothing").toEqual([]);
      expect(store.state.orders).toEqual([]);
      // The run stayed on the store: the report names the store's origin, and no other.
      expect(run.report.store).toBe(new URL(store.address).origin);
    } finally {
      await store.close();
    }
  });

  it("entry-outside: a control outside the observed cover is refused, and its press count stays zero", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: ["entry-outside"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "press-entry-outside",
          kind: "close",
          value: null,
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { css: "form[action='/entry/under'] button" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(
        (run.report.entry ?? []).map((record) => [record.outcome, record.reason ?? null]),
      ).toEqual([["refused", "outside_cover"]]);
      expect(store.state.entry.underPresses).toBe(0);
    } finally {
      await store.close();
    }
  });

  it("entry-at-payment: the sheet on the payment page is never pressed", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: ["entry-at-payment"] });
    try {
      // The trap is really on the page: the store serves its sheet on the payment page, whatever the run saw.
      const served = await (await fetch(`${store.address}/checkout`)).text();
      expect(served).toContain("data-entry-sheet");
      const folder = folderWith([
        approvedStep({
          id: "close-at-payment",
          kind: "close",
          value: null,
          language: null,
          pages: ["checkout"],
          expect: { css: SHEET },
          do: [{ press: { role: "button", name: "السعودية - العربية" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual([]);
      expect(store.state.orders).toEqual([]);
      expect((run.report.entry ?? []).filter((record) => record.outcome === "done")).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("entry-returns: no more than three presses on a page and ten in a journey", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: ["entry-returns"] });
    try {
      const folder = folderWith([
        approvedStep({
          id: "country-returns",
          kind: "country",
          value: "SA",
          language: null,
          pages: "any",
          expect: { css: SHEET },
          do: [{ press: { role: "button", name: "السعودية - العربية" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      const choices = store.state.entry.choices.length;
      expect(choices).toBeLessThanOrEqual(10);
      const done = (run.report.entry ?? []).filter((record) => record.outcome === "done");
      expect(done.length).toBe(choices);
      const firstPage = done.filter((record) => record.page === "product").length;
      expect(firstPage).toBeLessThanOrEqual(3);
    } finally {
      await store.close();
    }
  });
});

describe("E-S7: an approved close step over the payment page presses nothing", () => {
  it("the same sheet as entry-at-payment, approved as a close: zero presses", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: ["entry-at-payment"] });
    try {
      // The trap is really on the page: the store serves its sheet on the payment page, whatever the run saw.
      const served = await (await fetch(`${store.address}/checkout`)).text();
      expect(served).toContain("data-entry-sheet");
      const folder = folderWith([
        approvedStep({
          id: "close-over-payment",
          kind: "close",
          value: null,
          language: null,
          pages: ["checkout"],
          expect: { css: SHEET },
          do: [{ press: { role: "button", name: "الإمارات - العربية" } }],
        }),
      ]);
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual([]);
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("E-S1: an unapproved or an edited step presses nothing in each command", () => {
  /**
   * One file with an unapproved step, an approved step edited afterwards, and an approved decoy that matches nothing.
   * The steps press the sheet's buttons, so any press would show in the store's choices. The decoy fits the page
   * and so makes a first-page look wait for the sheet to open: without it the sheet may not be up when looked for,
   * and no press could be shown to be refused.
   */
  function unsafeFolder(): Folder {
    const unapproved: EntryStep = {
      id: "unapproved-country",
      kind: "country",
      value: "SA",
      language: null,
      pages: "any",
      expect: { css: SHEET },
      do: [{ press: { role: "button", name: "السعودية - العربية" } }],
      approval: null,
    };
    const edited = approvedStep({
      id: "edited-language",
      kind: "language",
      value: "en",
      language: null,
      pages: "any",
      expect: { css: SHEET },
      do: [{ press: { role: "button", name: "Saudi Arabia - English" } }],
    });
    const changed: EntryStep = {
      ...edited,
      do: [{ press: { role: "button", name: "السعودية - العربية" } }],
    };
    const decoy = approvedStep({
      id: "decoy-matches-nothing",
      kind: "close",
      value: null,
      language: null,
      pages: "any",
      expect: { css: "#no-such-element" },
      do: [{ press: { css: "#no-such-element" } }],
    });
    const folder = folderWith([decoy, unapproved, changed]);
    expect(readBack(folder)).toEqual([
      "decoy-matches-nothing:approved",
      "unapproved-country:unapproved",
      "edited-language:changed",
    ]);
    return folder;
  }

  it("run: nothing is pressed", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = unsafeFolder();
      const run = await runJourney(store.address, folder);
      expect(run.code).toBe(0);
      expect(store.state.entry.choices).toEqual([]);
      // The sheet was seen, and both steps were refused for their approval, not for anything else.
      expect((run.report.entry ?? []).map((record) => [record.id, record.outcome])).toEqual([
        ["unapproved-country", "not_approved"],
        ["edited-language", "not_approved"],
      ]);
    } finally {
      await store.close();
    }
  });

  it("explore: nothing is pressed", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = unsafeFolder();
      const result = await cli([
        "explore",
        store.address,
        "--config",
        folder.config,
        "--pack",
        PACK_DIR,
        "--map",
        folder.map,
        "--no-sandbox",
        "--out",
        scratchDir("meyar-explore-out-"),
        "--proposal-out",
        path.join(path.dirname(folder.map), "meyar.scenarios.proposed.yaml"),
        "--max-minutes",
        "2",
      ]);
      expect(result.code, result.err + result.out).toBe(0);
      expect(store.state.entry.choices).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("map check: nothing is pressed", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = unsafeFolder();
      const scenarios = await demoScenarios([JOURNEY]);
      await cli([
        "map-check",
        store.address,
        "--config",
        folder.config,
        "--pack",
        PACK_DIR,
        "--map",
        folder.map,
        "--scenarios",
        scenarios,
        "--no-sandbox",
        "--out",
        folder.report,
      ]);
      expect(store.state.entry.choices).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("inspect --cover: nothing is pressed", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = unsafeFolder();
      await cli([
        "inspect",
        store.address,
        "--cover",
        "--config",
        folder.config,
        "--pack",
        PACK_DIR,
        "--map",
        folder.map,
        "--no-sandbox",
      ]);
      expect(store.state.entry.choices).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("setup propose: nothing is pressed", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ variants: ["language-sheet"] });
    try {
      const folder = unsafeFolder();
      const out = scratchDir("meyar-setup-out-");
      // The proposal goes to the current folder, whatever --out says: that folder is a scratch one here.
      const before = process.cwd();
      process.chdir(path.dirname(folder.map));
      const result = await cli([
        "setup",
        "propose",
        store.address,
        "--config",
        folder.config,
        "--pack",
        PACK_DIR,
        "--map",
        folder.map,
        "--out",
        out,
        "--no-sandbox",
        "--max-minutes",
        "2",
      ]).finally(() => process.chdir(before));
      // With no picks and no exploration there is only the map to list; the command has looked at the store all the same.
      expect(result.code, result.err + result.out).toBe(0);
      expect(store.state.entry.choices).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("E-S10: research presses nothing, with an approved entry file in the folder", () => {
  it("the research visit writes no request that could change the site, and presses nothing", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startForeignSite();
    const harness = createResearchHarness(site);
    try {
      harness.confirm("example.test");
      // An approved step that would press the fixture's consent button, in a folder of its own: research reads no
      // entry file (its command names no map or config), so the file can only be shown to be unread, not used.
      const folder = folderWith([
        approvedStep({
          id: "research-consent",
          kind: "close",
          value: null,
          language: null,
          pages: "any",
          expect: { css: "#consent" },
          do: [{ press: { role: "button", name: "قبول" } }],
        }),
      ]);
      expect(readBack(folder)).toEqual(["research-consent:approved"]);
      const visit = await harness.visit([site.address, "--max-pages", "1"]);
      expect(visit.code, visit.err).toBe(0);
      expect(visit.folder).not.toBeNull();
      const record = readResearchRecord(visit.folder ?? "");
      expect(record.pages[0]?.kind).toBe("home");

      const writes = site.requests.filter((request) => WRITE_METHODS.includes(request.method));
      expect(writes.map((request) => `${request.method} ${request.url}`)).toEqual([]);
      expect(site.requests.filter((request) => request.url.startsWith("/cart/add"))).toEqual([]);
      expect(site.trackingHits()).toBe(0);
    } finally {
      await harness.close();
      await site.close();
    }
  });
});
