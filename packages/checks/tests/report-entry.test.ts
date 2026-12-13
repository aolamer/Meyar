import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PromptRecord } from "../src/browser/prompts.js";
import { formatReport } from "../src/cli/format.js";
import type { CoverRecord, EntryRecord } from "../src/entry/act.js";
import { normalizeProfile } from "../src/profile.js";
import { parsePreviousReport } from "../src/report/diff.js";
import { entrySectionHtml, esc, renderHtml } from "../src/report/html.js";
import { ReportReadError, readReportFolder } from "../src/report/read.js";
import { ENTRY_REFUSAL_TEXT, ENTRY_TEXT, ENTRY_WHAT_TEXT } from "../src/report/text.js";
import { sumPrompts } from "../src/run/run.js";
import { countResults, REPORT_VERSION, type RunReport, scoreOf } from "../src/run/types.js";

const NO_PHOTOS = new Map<string, Uint8Array>();
const STORE = "http://127.0.0.1:3000";
const HOSTILE = '<img src=x onerror="alert(1)">';
const BIDI = "‮evil";

/** The report of an older Meyar: the same fixture as before the entry fields, rendered by the code of the earlier version. */
const BEFORE_SPEC_010_HTML_SHA256 =
  "59344e69062c180283b0921488d954723c9cec8b914f2177f16eaafd574c3cbd";

function report(extra: Partial<RunReport> = {}): RunReport {
  const results: RunReport["results"] = [];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-13T10:30:00.000Z",
    tool: { name: "meyar", version: "0.4.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: STORE,
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "live",
      customerType: "b2c",
      languages: ["ar"],
      paymentMethods: ["card"],
      flags: [],
    }),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

function entry(over: Partial<EntryRecord>): EntryRecord {
  return {
    scenario: "checkout",
    step: 1,
    page: "home",
    id: "close-sheet",
    kind: "close",
    value: null,
    outcome: "done",
    control: "Accept all",
    ...over,
  };
}

function cover(over: Partial<CoverRecord>): CoverRecord {
  return {
    scenario: "checkout",
    step: 2,
    page: "cart",
    extent: "page",
    element: null,
    inFrame: false,
    photo: null,
    handledBy: null,
    returned: false,
    ...over,
  };
}

const htmlOf = (run: RunReport, evidence = NO_PHOTOS): string =>
  renderHtml(run, { evidence, diff: null, signals: null });

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the report's entry section (spec 010, FR-033 to FR-035)", () => {
  it("says each step taken as one sentence, with a count when the same step happened again", () => {
    const html = htmlOf(
      report({
        entry: [
          entry({ scenario: "a" }),
          entry({ scenario: "b" }),
          entry({
            id: "country",
            kind: "country",
            value: "SA",
            control: "Country list",
            page: "home",
          }),
        ],
      }),
    );
    expect(html).toContain(ENTRY_TEXT.heading.en);
    expect(html).toContain(ENTRY_TEXT.heading.ar);
    expect(html).toContain("Closed the sheet");
    expect(html).toContain(ENTRY_TEXT.times(2).en);
    expect(html.split("Accept all").length - 1).toBe(1);
    expect(html).toContain("Chose the country");
    expect(html).toContain('<bdi dir="ltr">SA</bdi>');
  });

  it("lists what did not work, each with its words and one sentence on what to do", () => {
    const html = htmlOf(
      report({
        entry: [
          entry({
            id: "cookies",
            outcome: "refused",
            reason: "consent",
            control: "Accept cookies",
          }),
          entry({ id: "late", outcome: "not_shown", control: undefined }),
          entry({ id: "old", outcome: "stale", control: "Buy" }),
          entry({ id: "slow", outcome: "failed", control: "Close" }),
          entry({ id: "new", outcome: "not_approved", control: undefined }),
        ],
      }),
    );
    expect(html).toContain(ENTRY_TEXT.didNotWork.en);
    expect(html).toContain(esc(ENTRY_REFUSAL_TEXT.consent.en));
    expect(html).toContain(esc(ENTRY_REFUSAL_TEXT.consent.ar));
    expect(html).toContain(esc(ENTRY_WHAT_TEXT.not_shown.en));
    expect(html).toContain("That is not a fault.");
    expect(html).toContain(esc(ENTRY_WHAT_TEXT.stale.en));
    expect(html).toContain(esc(ENTRY_WHAT_TEXT.failed.en));
    expect(html).toContain(esc(ENTRY_WHAT_TEXT.not_approved.en));
  });

  it("shows the covers that stayed with photo, page, journey and the command, and the frame and return sentences", () => {
    const photo = Uint8Array.from([1, 2, 3]);
    const html = htmlOf(
      report({
        covers: [
          cover({ photo: "evidence/cover-1.png" }),
          cover({ page: "pay", inFrame: true, returned: true }),
          cover({ page: "closed-page", handledBy: "close-sheet" }),
        ],
      }),
      new Map([["evidence/cover-1.png", photo]]),
    );
    expect(html).toContain(`data:image/png;base64,${Buffer.from(photo).toString("base64")}`);
    expect(html).toContain(`<bdi>cart</bdi>`);
    expect(html).toContain(esc(ENTRY_TEXT.coverFrame.en));
    expect(html).toContain(ENTRY_TEXT.returned.en);
    expect(html).toContain(`meyar inspect ${STORE} --cover`);
    expect(html).not.toContain("closed-page");
  });

  it("states the prompts in one sentence, with the counts added up", () => {
    const html = htmlOf(
      report({
        prompts: {
          dialogs: { alert: 1, confirm: 1, prompt: 0, beforeunload: 0 },
          permissions: { geolocation: 1, notifications: 0 },
        },
      }),
    );
    expect(html).toContain(
      "The store showed 2 message boxes and asked for the location once. Meyar dismissed the boxes and refused the requests.",
    );
  });

  it("counts the prompts of every session of a run, and shows nothing when none was seen", () => {
    const first: PromptRecord = {
      dialogs: { alert: 1, confirm: 0, prompt: 0, beforeunload: 0 },
      permissions: { geolocation: 0, notifications: 1 },
    };
    const second: PromptRecord = {
      dialogs: { alert: 0, confirm: 2, prompt: 0, beforeunload: 0 },
      permissions: { geolocation: 0, notifications: 0 },
    };
    expect(sumPrompts([first, second])).toEqual({
      dialogs: { alert: 1, confirm: 2, prompt: 0, beforeunload: 0 },
      permissions: { geolocation: 0, notifications: 1 },
    });
    // A store that asks without end is still a report Meyar can read back.
    const noisy = { ...first, dialogs: { ...first.dialogs, alert: 1000 } };
    expect(sumPrompts([noisy, noisy])?.dialogs.alert).toBe(2000);
    expect(sumPrompts([])).toBeNull();
    const none: PromptRecord = {
      dialogs: { alert: 0, confirm: 0, prompt: 0, beforeunload: 0 },
      permissions: { geolocation: 0, notifications: 0 },
    };
    expect(sumPrompts([none])).toBeNull();
  });

  it("escapes a hostile control name and isolates a bidi override, so both are text", () => {
    const html = htmlOf(
      report({
        entry: [entry({ control: HOSTILE }), entry({ id: "bidi", control: BIDI })],
      }),
    );
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain(`<bdi>${BIDI}</bdi>`);
  });

  it("is absent without data, and absent when every cover was closed", () => {
    expect(htmlOf(report())).not.toContain('class="entry"');
    expect(htmlOf(report({ entry: [], covers: [] }))).not.toContain('class="entry"');
    const closed = htmlOf(report({ covers: [cover({ handledBy: "close-sheet" })] }));
    expect(closed).not.toContain('class="entry"');
  });

  it("puts a chosen country, language and store in the head, beside the address, with the note", () => {
    const html = htmlOf(
      report({
        entry: [
          entry({ id: "country", kind: "country", value: "SA", control: "Country" }),
          entry({ id: "language", kind: "language", value: "ar", control: "Language" }),
          entry({ id: "store", kind: "store", value: "Riyadh", control: "Store" }),
        ],
      }),
    );
    const head = html.indexOf(ENTRY_TEXT.chosenHead.en);
    expect(head).toBeGreaterThan(html.indexOf(`${STORE}</bdi>`));
    expect(head).toBeLessThan(html.indexOf('class="summary"'));
    expect(html).toContain(ENTRY_TEXT.mayDepend.en);
    expect(html).toContain('<bdi dir="ltr">ar</bdi>');
  });

  it("writes the same HTML for an older report as before this section existed", () => {
    const digest = createHash("sha256").update(htmlOf(report())).digest("hex");
    expect(digest).toBe(BEFORE_SPEC_010_HTML_SHA256);
  });
});

describe("the terminal summary on entry (FR-033)", () => {
  it("says nothing when there is nothing on entry", () => {
    expect(formatReport(report(), null)).toBe(formatReport(report({ covers: [] }), null));
    expect(formatReport(report(), null)).not.toContain(ENTRY_TEXT.chosenHead.en);
  });

  it("gives at most three lines: what was chosen, the covers that stayed, and the command", () => {
    const text = formatReport(
      report({
        entry: [entry({ id: "country", kind: "country", value: "SA", control: "Country" })],
        covers: [cover({}), cover({ page: "pay" })],
      }),
      null,
    );
    expect(text).toContain("Chosen on entry: country SA");
    expect(text).toContain("Covers that stayed: 2.");
    expect(text).toContain(`meyar inspect ${STORE} --cover`);
  });
});

describe("reading reports that hold the entry fields", () => {
  it("reads a report with the fields back, and refuses a prompt record it does not understand", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-entry-"));
    tempDirs.push(dir);
    const full = report({
      entry: [entry({ outcome: "refused", reason: "gate" })],
      covers: [cover({ photo: null })],
      prompts: {
        dialogs: { alert: 1, confirm: 0, prompt: 0, beforeunload: 0 },
        permissions: { geolocation: 0, notifications: 0 },
      },
    });
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(full));
    const read = await readReportFolder(dir);
    expect(read.report.entry).toEqual(full.entry);
    expect(read.report.covers).toEqual(full.covers);
    expect(read.report.prompts).toEqual(full.prompts);

    const bad = { ...full, prompts: { dialogs: { alert: "two" } } };
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(bad));
    await expect(readReportFolder(dir)).rejects.toBeInstanceOf(ReportReadError);
  });

  it("keeps the earlier report of --previous readable with the new fields", () => {
    const text = JSON.stringify(
      report({
        entry: [entry({})],
        prompts: {
          dialogs: { alert: 1, confirm: 0, prompt: 0, beforeunload: 0 },
          permissions: { geolocation: 0, notifications: 0 },
        },
      }),
    );
    expect(() => parsePreviousReport("report.json", text)).not.toThrow();
  });
});

describe("the explorer's entry section is the report's own function (spec 010, FR-033)", () => {
  it("renders the same section from an exploration's entry and covers, with the explorer's photo and store", () => {
    // The explorer passes its covers with the page's number; the section ignores it and shows the page's name.
    const explored = { ...cover({ photo: "evidence/screenshot-9.jpg" }), n: 3 };
    const html = entrySectionHtml(
      { store: "https://shop.example.test", entry: [entry({})], covers: [explored] },
      (file) => `<figure data-photo="${esc(file ?? "")}"></figure>`,
    );
    expect(html).toContain(ENTRY_TEXT.heading.en);
    expect(html).toContain('data-photo="evidence/screenshot-9.jpg"');
    expect(html).toContain("meyar inspect https://shop.example.test --cover");
    expect(entrySectionHtml({ store: STORE }, () => "")).toBe("");
  });
});
