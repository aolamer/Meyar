import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writeExploration } from "../src/explore/report.js";
import { EXPLORATION_TITLE, NOT_FOUND_NOTE, STORE_FINDINGS_TITLE } from "../src/explore/text.js";
import { UNTRUSTED_NOTICE } from "../src/map/inspect.js";
import {
  type Candidate,
  type Exploration,
  parseExplorationFile,
} from "../src/report/explore-file.js";
import { ANDROID_TEXT } from "../src/report/text.js";
import { type PathRecord, parsePathRecord } from "../src/run/path.js";

const STARTED = "2026-12-10T09:00:00.000Z";
const FINISHED = "2026-12-10T09:04:00.000Z";
const HOSTILE = "<script>alert(1)</script>";

type Files = Parameters<typeof writeExploration>[2];

const SCREENS = new Map<string, Uint8Array>([
  ["evidence/screen-1.jpg", new Uint8Array([0xff, 0xd8, 1, 2, 3])],
  ["evidence/screen-2.jpg", new Uint8Array([0xff, 0xd8, 4, 5, 6])],
]);
const PHOTOS = new Map<string, Uint8Array>([
  ["evidence/screenshot-1.jpg", new Uint8Array([0xff, 0xd8, 7, 8, 9])],
  ["evidence/screenshot-2.jpg", new Uint8Array([0xff, 0xd8, 10, 11, 12])],
]);

/** A small, valid exploration: two pages, three elements (proposed, not found, not looked for), one finding, one skip. */
function sample(): Exploration {
  const chosen: Candidate = {
    id: "c1",
    page: 2,
    page_name: "checkout",
    find: { role: "definition", after: "الإجمالي" },
    order: "after",
    text: "الإجمالي 120 ر.س",
    photo: "evidence/screenshot-1.jpg",
    hints: ["الإجمالي"],
    verdict: "chosen",
    why: null,
  };
  const rejected: Candidate = {
    id: "c2",
    page: 2,
    page_name: "checkout",
    find: { css: ".total" },
    order: "css",
    text: HOSTILE,
    photo: "evidence/screenshot-2.jpg",
    hints: [],
    verdict: "rejected",
    why: "look_alike",
  };
  return {
    version: 1,
    notice: UNTRUSTED_NOTICE,
    meyar: { version: "0.9.0" },
    started: STARTED,
    finished: FINISHED,
    store: "https://shop.example.test/",
    platform: "web",
    mode: "audit",
    stage: "live",
    pack: { id: "sa-commerce", version: "1.0.0" },
    preferences: {
      interests: { value: ["checkout"], source: "default" },
      languages: { value: ["ar"], source: "kept" },
      cart: { value: "no", source: "option" },
      pages: { value: 10, source: "default" },
      per_kind: { value: 2, source: "default" },
      max_minutes: { value: 5, source: "option" },
      first: { value: [], source: "default" },
      never: { value: ["/logout"], source: "kept" },
    },
    pages: [
      {
        n: 1,
        address: "https://shop.example.test/",
        kind: "home",
        language: "ar",
        hints: ["الرئيسية"],
        title: "المتجر",
        screen: "evidence/screen-1.jpg",
        wall: null,
      },
      {
        n: 2,
        address: "https://shop.example.test/checkout",
        kind: "checkout",
        language: "ar",
        hints: ["الدفع"],
        title: "الدفع",
        screen: "evidence/screen-2.jpg",
        wall: null,
      },
    ],
    skipped: {
      counts: { off_site: 1, action: 1 },
      first: [
        { address: "https://other.example.test/", reason: "off_site" },
        { address: "https://shop.example.test/cart/add", reason: "action" },
      ],
    },
    walks: [
      {
        journey: "buy-one",
        walked: false,
        why_not: "not_approved",
        steps: [],
        stopped_at: null,
        used_proposed: [],
      },
    ],
    presses: { open: 2, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
    elements: [
      {
        element: "checkout.total",
        status: "proposed",
        compared: "new",
        chosen,
        others: [rejected],
      },
      {
        element: "checkout.vat",
        status: "not_found",
        chosen: null,
        others: [],
        looked_on: [1, 2],
        looked_for: ["ضريبة القيمة المضافة", "VAT"],
      },
      {
        element: "product.buy",
        status: "not_looked_for",
        chosen: null,
        others: [],
        why: "cart_not_allowed",
      },
    ],
    slots: { product: "/product/1" },
    journeys: {
      proposed: ["buy-one"],
      not_proposed: [{ id: "contact-us", why: "not_supplied" }],
    },
    findings: [{ kind: "unnamed_control", page: 2, text: "زر بلا اسم" }],
    stopped_by: "done",
  };
}

function files(overrides: Partial<Files> = {}): Files {
  return { screens: SCREENS, photos: PHOTOS, path: null, ...overrides };
}

const made: string[] = [];

/** A new empty folder under the system temporary folder, removed after the tests. */
function freshFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), "meyar-explore-report-"));
  made.push(folder);
  return folder;
}

afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

describe("exploration folder", () => {
  it("writes explore.json that parses back to the same exploration", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const text = readFileSync(path.join(folder, "explore.json"), "utf8");
    expect(parseExplorationFile(text)).toEqual(sample());
  });

  it("writes every picture under evidence/ with its bytes", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    for (const [name, bytes] of [...SCREENS, ...PHOTOS]) {
      expect(new Uint8Array(readFileSync(path.join(folder, ...name.split("/"))))).toEqual(bytes);
    }
  });

  it("refuses an exploration the schema does not accept, and writes nothing", async () => {
    const folder = freshFolder();
    const invalid = { ...sample(), version: 2 } as unknown as Exploration;
    await expect(writeExploration(folder, invalid, files())).rejects.toThrow(/explore\.json/u);
    expect(existsSync(path.join(folder, "explore.json"))).toBe(false);
    expect(existsSync(path.join(folder, "explore.html"))).toBe(false);
  });

  it("refuses a picture that is not named evidence/<name>", async () => {
    const folder = freshFolder();
    const outside = new Map<string, Uint8Array>([["../secret.jpg", new Uint8Array([1])]]);
    await expect(writeExploration(folder, sample(), files({ screens: outside }))).rejects.toThrow(
      "evidence/",
    );
    expect(existsSync(path.join(folder, "explore.json"))).toBe(false);
  });

  it("writes path.json when a path record is given, and not when it is not", async () => {
    const withPath = freshFolder();
    const record: PathRecord = {
      version: "1.0",
      platform: "web",
      startedAt: STARTED,
      screens: [],
      presses: [],
    };
    await writeExploration(withPath, sample(), files({ path: record }));
    expect(parsePathRecord(readFileSync(path.join(withPath, "path.json"), "utf8"))).toEqual(record);

    const withoutPath = freshFolder();
    await writeExploration(withoutPath, sample(), files());
    expect(existsSync(path.join(withoutPath, "path.json"))).toBe(false);
  });
});

describe("explore.html", () => {
  it("loads nothing from a remote address", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const html = readFileSync(path.join(folder, "explore.html"), "utf8");
    expect(html).not.toMatch(
      /\b(?:src|href|action|srcset|poster)\s*=\s*["']?\s*(?:https?:)?\/\//iu,
    );
    expect(html).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//iu);
    expect(html).not.toMatch(/<(?:link|iframe|object|embed)\b/iu);
    expect(html).not.toMatch(/@import/iu);
  });

  it("shows each picture by its relative evidence path", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const html = readFileSync(path.join(folder, "explore.html"), "utf8");
    expect(html).toContain('src="data:image/jpeg;base64,');
    expect(html).not.toContain('src="evidence/');
    expect(html).toContain('href="evidence/screen-1.jpg"');
  });

  it("escapes a hostile candidate text and never writes it raw", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const html = readFileSync(path.join(folder, "explore.html"), "utf8");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("states its words in Arabic and in English", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const html = readFileSync(path.join(folder, "explore.html"), "utf8");
    expect(html).toContain(EXPLORATION_TITLE.ar);
    expect(html).toContain(EXPLORATION_TITLE.en);
    expect(html).toContain(STORE_FINDINGS_TITLE.ar);
    expect(html).toContain(STORE_FINDINGS_TITLE.en);
    expect(html).toContain('<html lang="ar" dir="rtl">');
  });

  it("says under an element not found that only the developer confirms an absence (FR-016)", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const html = readFileSync(path.join(folder, "explore.html"), "utf8");
    const start = html.indexOf("checkout.vat");
    const section = html.slice(start, html.indexOf("</article>", start));
    expect(section).toContain(NOT_FOUND_NOTE.ar);
    expect(section).toContain(NOT_FOUND_NOTE.en);
    // Only a not-found element carries it: the sample has one.
    expect(html.split(NOT_FOUND_NOTE.en)).toHaveLength(2);
  });

  it("names an app's backend as the run report does, production at its level, and none on the web", async () => {
    const production = {
      url: "http://10.0.2.2:4100",
      confirmedNotProduction: "",
      signedIn: false,
      kind: "production" as const,
      scope: "read_only" as const,
      confirmedProduction: "2026-12-10",
    };
    const app = freshFolder();
    await writeExploration(app, { ...sample(), platform: "android", backend: production }, files());
    const appHtml = readFileSync(path.join(app, "explore.html"), "utf8");
    expect(appHtml).toContain(ANDROID_TEXT.backendLabelProduction("read_only").en);
    expect(appHtml).toContain(ANDROID_TEXT.backendLabelProduction("read_only").ar);
    expect(appHtml).toContain("http://10.0.2.2:4100");

    const test = freshFolder();
    const { kind: _kind, scope: _scope, confirmedProduction: _date, ...testBackend } = production;
    await writeExploration(
      test,
      { ...sample(), platform: "android", backend: testBackend },
      files(),
    );
    const testHtml = readFileSync(path.join(test, "explore.html"), "utf8");
    expect(testHtml).toContain(ANDROID_TEXT.backend.ar);
    expect(testHtml).not.toContain(ANDROID_TEXT.backendLabelProduction("read_only").en);

    const web = freshFolder();
    await writeExploration(web, sample(), files());
    expect(readFileSync(path.join(web, "explore.html"), "utf8")).not.toContain(
      ANDROID_TEXT.backend.ar,
    );
  });

  it("starts the store text under the untrusted notice", async () => {
    const folder = freshFolder();
    await writeExploration(folder, sample(), files());
    const html = readFileSync(path.join(folder, "explore.html"), "utf8");
    expect(html).toContain(UNTRUSTED_NOTICE.replace(/'/gu, "&#39;"));
  });
});
