import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { buildProjectView, platformOfReport } from "../src/cli/project-view.js";
import { loadPack } from "../src/pack/load.js";
import { withProjectRules } from "../src/pack/overlay.js";
import { type FakeModel, recorded } from "./support/fake-model.js";

/*
 * The regression check on an Android project (FR-053, the Android half): the project view of the AI layer reads the app's
 * part of the map when the report folder is an Android run's, so `ai regress` proposes a check for the Android surface, and
 * `proposals accept` and `rules approve` carry it to an approved rule that applies to Android only. The model is a stand-in.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO_APP = path.join(ROOT, "fixtures", "demo-app");
const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");

const LAYER_ON = [
  "version: 1",
  "mode: builder",
  "countries:",
  "  - SA",
  "languages: [ar]",
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

const FINDINGS = {
  version: "1.0",
  model: { interface: "chat", name: "llava:13b", where: "local" },
  label: { ar: "ملاحظات", en: "Findings" },
  findings: [
    {
      id: "f1",
      picture: "evidence/screen-1.png",
      pictureSha256: "00",
      category: "layout_breaks",
      region: null,
      note: "The screen reads left to right.",
      relatesTo: null,
    },
  ],
  reportedNothing: [],
  dismissedLeftOut: 0,
};

const PATH_RECORD = {
  version: "1.0",
  platform: "android",
  startedAt: "2026-12-07T05:40:00.000Z",
  screens: [
    {
      id: "s1",
      scenario: "arabic-pages",
      page: "home",
      picture: "evidence/screen-1.png",
      size: null,
      contactTyped: false,
    },
  ],
  presses: [],
};

const CHECK = {
  id: "screen-reads-rtl",
  title_en: "The app's screen reads right to left",
  title_ar: "تُعرض شاشة التطبيق من اليمين إلى اليسار",
  severity: "advice",
  element: "layout.page",
  measure: "direction",
  expect_kind: "equals",
  expect_value: 1,
  reason: "The screen is laid out left to right in the buggy app",
};
const NO_JOURNEY = { id: "", reason: "", steps: [] };
const COVERABLE = { coverable: true, missing_measurement: "", check: CHECK, journey: NO_JOURNEY };

let root: string;
let before: string;

beforeEach(() => {
  before = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-regress-android-"));
  process.chdir(root);
  fs.writeFileSync("meyar.config.yaml", LAYER_ON);
  fs.copyFileSync(path.join(DEMO_APP, "meyar.map.json"), "meyar.map.json");
  fs.copyFileSync(path.join(DEMO_APP, "meyar.scenarios.yaml"), "meyar.scenarios.yaml");
});

afterEach(() => {
  process.chdir(before);
  fs.rmSync(root, { recursive: true, force: true });
});

async function cli(
  argv: readonly string[],
  deps: MainDeps = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(argv, io, deps);
  return { code, out, err };
}

function depsWith(model: FakeModel): MainDeps {
  return { makeAiClient: () => model };
}

function reportFolder(platform: "android" | "web" = "android"): string {
  const dir = path.join(root, "android-report");
  fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
  fs.writeFileSync(path.join(dir, "ai", "findings.json"), JSON.stringify(FINDINGS));
  fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify({ ...PATH_RECORD, platform }));
  return dir;
}

const REGRESS = (dir: string): string[] => ["ai", "regress", dir, "f1", "--pack", PACK_DIR];

describe("the project view of an Android project", () => {
  it("reads the app's part of the map: its screens, its deep links, its approved journeys and its verbs", async () => {
    const view = await buildProjectView({
      dir: DEMO_APP,
      config: path.join(DEMO_APP, "meyar.config.yaml"),
      pack: PACK_DIR,
      map: "meyar.map.json",
      scenarios: "meyar.scenarios.yaml",
      platform: "android",
    });
    expect(view.platform).toBe("android");
    expect(view.elements.map((element) => element.id)).toContain("layout.page");
    expect(view.elements.find((element) => element.id === "product.add_to_cart")?.page).toBe(
      "product",
    );
    expect(view.pages).toContain("cart");
    expect(Object.values(view.slots).every((value) => value.startsWith("meyardemo://"))).toBe(true);
    expect(view.journeys.map((journey) => journey.id).sort()).toEqual([
      "arabic-pages",
      "checkout-contact-forms",
      "product-to-checkout",
      "sort-by-price",
    ]);
    expect(view.verbs).toContain("add_to_cart");
  });

  it("refuses an Android view of a map that has no android part, and says what to run", async () => {
    fs.writeFileSync(
      "web.map.json",
      JSON.stringify({ version: 1, elements: { "x.y": { page: "p", find: { css: "main" } } } }),
    );
    await expect(
      buildProjectView({
        dir: root,
        config: null,
        pack: PACK_DIR,
        map: "web.map.json",
        scenarios: "meyar.scenarios.yaml",
        platform: "android",
      }),
    ).rejects.toThrow(/no android part/u);
  });

  it("is of the web when no platform is named, as before", async () => {
    const view = await buildProjectView({
      dir: DEMO_APP,
      config: null,
      pack: PACK_DIR,
      map: "meyar.map.json",
      scenarios: "meyar.scenarios.yaml",
    }).catch((error: unknown) => error);
    // The demo app's map has no web part: the web view of it has no element, and never reads the android part.
    expect(view).not.toBeInstanceOf(Error);
    expect((view as { platform: string; elements: unknown[] }).platform).toBe("web");
    expect((view as { elements: unknown[] }).elements).toEqual([]);
  });
});

describe("the surface of a report folder", () => {
  it("is read from path.json, and is the web for a folder with none", () => {
    expect(platformOfReport(reportFolder("android"))).toBe("android");
    fs.rmSync(path.join(root, "android-report"), { recursive: true });
    expect(platformOfReport(reportFolder("web"))).toBe("web");
    expect(platformOfReport(path.join(root, "no-such-folder"))).toBe("web");
  });
});

describe("meyar ai regress on an Android report: a check for the Android surface, from proposal to approved rule", () => {
  it("proposes a check that applies to Android only, with no map entry missing", async () => {
    const dir = reportFolder();
    const model = recorded([COVERABLE]);
    const result = await cli(REGRESS(dir), depsWith(model));
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain(`Check proposed: meyar-proposals/${CHECK.id}.yaml`);
    expect(result.out).not.toContain("Needs a map entry");
    expect(model.calls).toHaveLength(1);
    const proposal = parseYaml(
      fs.readFileSync(path.join("meyar-proposals", `${CHECK.id}.yaml`), "utf8"),
    ) as { payload: { applies_to: { platforms: string[] } } };
    expect(proposal.payload.applies_to.platforms).toEqual(["android"]);
  });

  it("accepts it as NOT approved, refuses to run it until approved, and then the pack has an Android-only rule", async () => {
    const dir = reportFolder();
    await cli(REGRESS(dir), depsWith(recorded([COVERABLE])));
    const accept = await cli(["proposals", "accept", CHECK.id, "--dir", root]);
    expect(accept.err).toBe("");
    expect(accept.code).toBe(0);
    expect(accept.out).toContain(
      `Added meyar-rules/rules/regress.${CHECK.id}.yaml as NOT approved.`,
    );

    // Not approved: the rule loader stops, naming the file.
    expect(() => withProjectRules(loadPack(PACK_DIR), root)).toThrow(/approve/u);

    const approve = await cli(["rules", "approve", `regress.${CHECK.id}`, "--dir", root, "--yes"]);
    expect(approve.err).toBe("");
    expect(approve.code).toBe(0);
    const pack = withProjectRules(loadPack(PACK_DIR), root);
    const rule = pack.rules.find((item) => item.id === `regress.${CHECK.id}`);
    expect(rule).toBeDefined();
    expect(rule?.appliesTo.platforms).toEqual(["android"]);
    expect(rule?.regression?.bugPresent).toBe(true);
  });

  it("a bug no reading can observe is not coverable on Android either, and writes no proposal", async () => {
    const dir = reportFolder();
    const model = recorded([
      {
        coverable: false,
        missing_measurement: "the width of the text box in pixels",
        check: null,
        journey: null,
      },
    ]);
    const result = await cli(REGRESS(dir), depsWith(model));
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain(
      "Not coverable by code yet. Missing: the width of the text box in pixels",
    );
    expect(fs.existsSync(path.join("meyar-proposals", `${CHECK.id}.yaml`))).toBe(false);
  });
});
