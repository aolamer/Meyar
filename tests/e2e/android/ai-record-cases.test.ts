import fs from "node:fs";
import path from "node:path";
import { describe, it } from "vitest";
import { addDirectPicture, pictureOf, runWith } from "./ai-folder.js";
import { JOURNEY_TIMEOUT_MS } from "./helpers.js";

/*
 * T049: records the Android cases of the AI layer from the emulator, for `meyar ai measure` and for the routine tests
 * (`packages/checks/tests/ai-cases.test.ts`). It is not a proof: it only runs when `MEYAR_RECORD_AI_CASES` names the
 * folder to write (the record mode of the `android` workflow sets it) and asserts nothing. The twin of
 * `tests/e2e/ai-record-cases.test.ts` of the web: one case for each planted problem and a clean one; a real run of the
 * journey with the problem on, and for the two screens no journey reaches (`dead-end`, `vague-error`) a real run of the
 * clean app plus one more picture, taken directly with the problem on. `answers.json` is authored later by a person who
 * looked at the pictures (see fixtures/ai/README.md); it is not written here.
 */

const OUT = process.env.MEYAR_RECORD_AI_CASES ?? "";

interface Case {
  readonly id: string;
  readonly bug: string | null;
  readonly category: string | null;
  /** The page whose picture carries the problem (`last`: the last screen the journey reached). */
  readonly page?: string;
  readonly direct?: "help" | "phone-error";
}

const CASES: readonly Case[] = [
  { id: "android-overlap", bug: "overlap", category: "cut_off_or_overlap", page: "cart" },
  { id: "android-narrow-break", bug: "narrow-break", category: "layout_breaks", page: "cart" },
  {
    id: "android-clipped-label",
    bug: "clipped-label",
    category: "cut_off_or_overlap",
    page: "last",
  },
  {
    id: "android-untranslated-label",
    bug: "untranslated-label",
    category: "not_translated",
    page: "last",
  },
  {
    id: "android-vague-error",
    bug: "vague-error",
    category: "confusing_wording",
    direct: "phone-error",
  },
  { id: "android-dead-end", bug: "dead-end", category: "dead_end", direct: "help" },
  { id: "android-clean", bug: null, category: null },
];

describe.skipIf(OUT === "")("record the Android cases of the AI layer (T049)", () => {
  for (const item of CASES) {
    it(item.id, { timeout: JOURNEY_TIMEOUT_MS }, async () => {
      const direct = item.direct !== undefined;
      const folder = await runWith(item.bug === null || direct ? {} : { bugs: [item.bug] });
      let picture: string | null = null;
      if (item.direct !== undefined && item.bug !== null) {
        picture = await addDirectPicture(folder.dir, item.direct, item.bug);
      } else if (item.page !== undefined) {
        picture = pictureOf(folder.dir, item.page);
      }
      const out = path.resolve(OUT, item.id);
      fs.rmSync(out, { recursive: true, force: true });
      fs.mkdirSync(out, { recursive: true });
      for (const entry of ["report.json", "report.html", "path.json"]) {
        fs.copyFileSync(path.join(folder.dir, entry), path.join(out, entry));
      }
      fs.cpSync(path.join(folder.dir, "evidence"), path.join(out, "evidence"), { recursive: true });
      const expected =
        item.category === null || picture === null
          ? { planted: null }
          : { planted: { category: item.category, picture } };
      fs.writeFileSync(path.join(out, "expected.json"), `${JSON.stringify(expected, null, 2)}\n`);
    });
  }
});
