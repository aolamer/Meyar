import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { afterAll, describe, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { PATH_FILE, parsePathRecord, pictureSize } from "../../packages/checks/src/run/path.js";

/*
 * T039: records the web cases of the AI layer from the demo store, for the routine tests that run the layer over real
 * pictures with a stand-in model (`packages/checks/tests/ai-cases.test.ts`) and for `meyar ai measure`.
 *
 * It is not a proof: it only runs when `MEYAR_RECORD_AI_CASES` names the folder to write (normally `fixtures/ai/cases`),
 * and it asserts nothing. For each case it starts the demo store with one planted visual problem (or none), makes a real
 * `meyar run` of it, and keeps the files `ai review` reads: `report.json`, `report.html`, `path.json` and the pictures.
 * `expected.json` says which picture carries the planted problem, in which category (null for a clean case).
 *
 * Two of the problems are not reached by any journey a run can take: the order-help page of `dead-end`, and the error
 * `vague-error` shows only after the payment form is sent with a bad number, which Meyar never does. For those two the
 * case is a real run of the clean store plus one more picture that this recorder takes of that page, and one more
 * screen in `path.json` for it. The recorder never types a contact detail of anyone and takes no order: the demo store
 * only validates the form.
 *
 * `answers.json` is NOT written here: the answers of a stand-in are written by a person who looked at the pictures,
 * and are labelled "authored" (see fixtures/ai/README.md). A re-recording changes the pictures; the test that reads the
 * cases then fails on a changed hash, so a change of the demo shows up as a diff to review.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const OUT = process.env.MEYAR_RECORD_AI_CASES ?? "";
const FIELDS = ["report.json", "report.html", PATH_FILE];

type Category =
  | "cut_off_or_overlap"
  | "not_translated"
  | "layout_breaks"
  | "confusing_wording"
  | "dead_end";

interface Case {
  readonly id: string;
  readonly bug: BugId | null;
  readonly category: Category | null;
  /** The page name (of path.json) whose picture carries the problem, for a case a run reaches. */
  readonly page?: string;
  /** For a case no journey reaches: the page this recorder takes a picture of. */
  readonly direct?: "help" | "payment-error";
}

const CASES: readonly Case[] = [
  { id: "web-overlap", bug: "overlap", category: "cut_off_or_overlap", page: "cart" },
  { id: "web-narrow-break", bug: "narrow-break", category: "layout_breaks", page: "cart" },
  {
    id: "web-untranslated-label",
    bug: "untranslated-label",
    category: "not_translated",
    page: "cart",
  },
  { id: "web-clipped-text", bug: "clipped-text", category: "cut_off_or_overlap", page: "product" },
  {
    id: "web-vague-error",
    bug: "vague-error",
    category: "confusing_wording",
    direct: "payment-error",
  },
  { id: "web-dead-end", bug: "dead-end", category: "dead_end", direct: "help" },
  { id: "web-clean", bug: null, category: null },
];

const ADDRESS: Record<string, string> = {
  fullName: "محمد علي",
  buildingNumber: "1234",
  street: "شارع الملك فهد",
  district: "الملز",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "6789",
  mobile: "12",
};

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** A real run of the store at `address`, written to a new folder. */
async function runDemo(address: string): Promise<string> {
  const dir = temp("meyar-ai-case-run-");
  await main(
    [
      "run",
      address,
      "--all",
      "--pack",
      PACK,
      "--map",
      DEMO_MAP,
      "--scenarios",
      DEMO_SCENARIOS,
      "--report-dir",
      dir,
      "--no-sandbox",
    ],
    { out: () => {}, err: () => {} },
  );
  return dir;
}

/** A picture of the page a person reaches by the link, or by sending the form with a phone number that is too short. */
async function takePicture(address: string, direct: "help" | "payment-error"): Promise<Buffer> {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: "ar-SA",
    });
    const page = await context.newPage();
    if (direct === "help") {
      await page.goto(`${address}/help`);
    } else {
      await context.request.post(`${address}/cart`, {
        form: { action: "add", slug: "dates-sukkari", quantity: "2" },
      });
      await page.goto(`${address}/checkout`);
      for (const [name, value] of Object.entries(ADDRESS)) {
        await page.fill(`form[action="/payment"] [name="${name}"]`, value);
      }
      // The browser would stop the form on its own format rules; the page under test is the store's answer.
      await page.evaluate(() => {
        const form = document.querySelector('form[action="/payment"]');
        if (form instanceof HTMLFormElement) form.noValidate = true;
      });
      await Promise.all([
        page.waitForURL(`${address}/payment`),
        page.click('form[action="/payment"] button[type="submit"]'),
      ]);
    }
    return await page.screenshot({ type: "jpeg", quality: 80 });
  } finally {
    await browser.close();
  }
}

describe.skipIf(OUT === "")("record the web cases of the AI layer (T039)", () => {
  for (const item of CASES) {
    it(`${item.id}`, { timeout: 5 * 60_000 }, async () => {
      const planted =
        item.bug === null || item.direct !== undefined
          ? await startDemoStore({})
          : await startDemoStore({ bugs: [item.bug] });
      try {
        const run = await runDemo(planted.address);
        const dir = path.resolve(OUT, item.id);
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
        for (const file of FIELDS) fs.copyFileSync(path.join(run, file), path.join(dir, file));
        for (const entry of fs.readdirSync(path.join(run, "evidence"))) {
          fs.copyFileSync(path.join(run, "evidence", entry), path.join(dir, "evidence", entry));
        }

        let record = parsePathRecord(fs.readFileSync(path.join(dir, PATH_FILE), "utf8"));
        if (record === null) throw new Error(`${item.id}: the run wrote no readable path.json`);
        let picture: string | null = null;

        if (item.direct !== undefined && item.bug !== null) {
          // The store with the problem on, for the one page no journey reaches.
          const buggy = await startDemoStore({ bugs: [item.bug] });
          try {
            const bytes = await takePicture(buggy.address, item.direct);
            picture = `evidence/screen-${item.direct}.jpg`;
            fs.writeFileSync(path.join(dir, picture), bytes);
            record = {
              ...record,
              screens: [
                ...record.screens,
                {
                  id: `recorder-${item.direct}`,
                  scenario: "recorder",
                  page: item.direct,
                  picture,
                  size: pictureSize(bytes),
                  contactTyped: false,
                },
              ],
            };
            fs.writeFileSync(path.join(dir, PATH_FILE), `${JSON.stringify(record, null, 2)}\n`);
          } finally {
            await buggy.close();
          }
        } else if (item.page !== undefined) {
          picture =
            record.screens.find((screen) => screen.page === item.page && screen.picture !== null)
              ?.picture ?? null;
          if (picture === null) throw new Error(`${item.id}: no picture of the page ${item.page}`);
        }

        const expected =
          item.category === null || picture === null
            ? { planted: null }
            : { planted: { category: item.category, picture } };
        fs.writeFileSync(path.join(dir, "expected.json"), `${JSON.stringify(expected, null, 2)}\n`);
      } finally {
        await planted.close();
      }
    });
  }
});
