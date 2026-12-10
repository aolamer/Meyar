import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  messageBackendBothDates,
  messageBackendConfirmProduction,
  messageBackendFlagsOnTest,
  messageBackendNotPermitted,
  messageBackendScopeAbove,
} from "../src/android/device.js";
import { IOS_MESSAGE_TEMPLATES } from "../src/ios/types.js";
import { ANDROID_TEXT } from "../src/report/text.js";
import { readOnlyRefusal } from "../src/run/scenario.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const read = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

/** The read-only refusal with the placeholders the documents quote it with. */
function readOnlyRefusalText(): string {
  return readOnlyRefusal({ id: "<id>", step: 1, verb: "<verb>" }).replace("step 1", "step <n>");
}

describe("the documents of production runs say what the code does", () => {
  const android = read("docs", "android.md");
  const ios = read("docs", "ios.md");

  it("docs/android.md quotes every new refusal exactly as the Android code words it", () => {
    for (const refusal of [
      messageBackendBothDates(),
      messageBackendFlagsOnTest(),
      messageBackendNotPermitted(),
      messageBackendScopeAbove(),
      messageBackendConfirmProduction("<url>", "<scope>"),
      readOnlyRefusalText(),
    ]) {
      expect(android, refusal).toContain(refusal);
    }
  });

  it("docs/ios.md quotes every new refusal exactly as the iOS code words it", () => {
    for (const refusal of [
      IOS_MESSAGE_TEMPLATES.backendBothDates,
      IOS_MESSAGE_TEMPLATES.backendFlagsOnTest,
      IOS_MESSAGE_TEMPLATES.backendNotPermitted,
      IOS_MESSAGE_TEMPLATES.backendScopeAbove,
      IOS_MESSAGE_TEMPLATES.backendConfirmProduction,
      readOnlyRefusalText(),
    ]) {
      expect(ios, refusal).toContain(refusal);
    }
  });

  it("both pages name the config keys and the two flags", () => {
    for (const doc of [android, ios]) {
      for (const name of [
        "apps.production",
        "confirmed_production",
        "--confirm-production",
        "--production-scope",
      ]) {
        expect(doc, name).toContain(name);
      }
    }
  });

  it("docs/dashboard.md shows the two production label words", () => {
    const dashboard = read("docs", "dashboard.md");
    expect(dashboard).toContain("Production · read-only");
    expect(dashboard).toContain("Production · full");
  });

  it("the Arabic sheet's section H holds the production Arabic of report/text.ts", () => {
    const sheet = read("specs", "004-ai-layer-dashboard", "arabic-review.md");
    const start = sheet.indexOf("## H. Production runs of an app (spec 006)");
    expect(start, "the section H heading").toBeGreaterThanOrEqual(0);
    const section = sheet.slice(start);
    // The placeholders the sheet writes are the ones the template is filled with here.
    const url = "$" + "{url}";
    const date = "$" + "{date}";
    for (const word of [
      ANDROID_TEXT.backendLabelProduction("read_only").ar,
      ANDROID_TEXT.backendLabelProduction("full").ar,
      ANDROID_TEXT.backendStatementProduction(url, date, "read_only").ar,
      ANDROID_TEXT.backendStatementProduction(url, date, "full").ar,
      "إنتاج · للقراءة فقط",
      "إنتاج · كامل",
    ]) {
      expect(section, word).toContain(word);
    }
  });

  it("the README names the --apps option of init", () => {
    expect(read("README.md")).toContain("--apps");
  });
});
