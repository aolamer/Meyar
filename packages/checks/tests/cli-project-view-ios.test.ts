import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { PROPOSALS_DIR } from "../src/ai/proposals.js";
import { buildProjectView, platformOfProposal, platformOfReport } from "../src/cli/project-view.js";

/*
 * The project view of the AI layer on an iOS project: it reads the app's `ios` part of the map (the slots that are links,
 * and the elements with their screen), reads the surface of a report folder or a proposal as iOS when it says so, and
 * refuses an iOS view of a map with no iOS part. The twin of cli-ai-regress-android.test.ts, for the part that is the view.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO_IOS_APP = path.join(ROOT, "fixtures", "demo-ios-app");
const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-view-ios-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function inputFor(map: string, platform?: "web" | "android" | "ios") {
  return {
    dir: DEMO_IOS_APP,
    config: null,
    pack: PACK_DIR,
    map,
    scenarios: "meyar.scenarios.yaml",
    ...(platform === undefined ? {} : { platform }),
  };
}

describe("the project view of an iOS project", () => {
  it("reads the ios part of the map: its elements with their screen, and the slots that are links", async () => {
    const view = await buildProjectView(inputFor("meyar.map.json", "ios"));
    expect(view.platform).toBe("ios");
    expect(view.elements.length).toBeGreaterThan(0);
    expect(view.pages.length).toBeGreaterThan(0);
    // A slot is a link of the app (a scheme, ://, and a path); a store path is not one.
    expect(Object.keys(view.slots).length).toBeGreaterThan(0);
    for (const value of Object.values(view.slots))
      expect(value).toMatch(/^[a-z][a-z0-9+.-]*:\/\/\S+$/iu);
  });

  it("offers the verbs of an app, and the approved iOS journeys with their steps", async () => {
    const view = await buildProjectView(inputFor("meyar.map.json", "ios"));
    expect(view.verbs).not.toContain("hover");
    expect(view.journeys.length).toBeGreaterThan(0);
    // An `open` step shows the name of the slot, never the link itself.
    for (const journey of view.journeys) {
      for (const step of journey.steps) {
        if (step.verb === "open") expect(step.target).not.toMatch(/:\/\//u);
      }
    }
  });

  it("refuses an iOS view of a map that has no ios part, and says what to run", async () => {
    const map = path.join(root, "web.map.json");
    fs.writeFileSync(
      map,
      JSON.stringify({ version: 1, elements: { "x.y": { page: "p", find: { css: "main" } } } }),
    );
    await expect(buildProjectView({ ...inputFor(map, "ios"), dir: root })).rejects.toThrow(
      /no ios part.*meyar inspect --platform ios/su,
    );
  });

  it("is of the web, and never reads the ios part, when no platform is named", async () => {
    const view = await buildProjectView(inputFor("meyar.map.json"));
    expect(view.platform).toBe("web");
    expect(view.elements).toEqual([]);
  });
});

function reportFolder(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(root, "report-"));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(content));
  }
  return dir;
}

const PATH_FILE_BODY = {
  version: "1.0",
  startedAt: "2026-12-07T05:40:00.000Z",
  screens: [],
  presses: [],
};

describe("the surface of a report folder", () => {
  it("is iOS when path.json says so", () => {
    const dir = reportFolder({ "path.json": { ...PATH_FILE_BODY, platform: "ios" } });
    expect(platformOfReport(dir)).toBe("ios");
  });

  it("is iOS when only report.json says so (an old folder with no path.json)", () => {
    expect(platformOfReport(reportFolder({ "report.json": { platform: "ios" } }))).toBe("ios");
  });

  it("is Android and the web as before, and the web for anything else", () => {
    expect(platformOfReport(reportFolder({ "report.json": { platform: "android" } }))).toBe(
      "android",
    );
    expect(platformOfReport(reportFolder({ "report.json": { platform: "web" } }))).toBe("web");
    expect(platformOfReport(reportFolder({ "report.json": { platform: "tvos" } }))).toBe("web");
    expect(platformOfReport(path.join(root, "no-such-folder"))).toBe("web");
  });
});

function writeProposal(id: string, kind: "journey" | "check", payload: Record<string, unknown>) {
  const dir = path.join(root, PROPOSALS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${id}.yaml`),
    stringify({
      kind,
      id,
      proposed_by: {
        model: "m",
        interface: "chat",
        on: "2026-12-07",
        from: { report: null, pictures: [] },
      },
      reason: "r",
      needs_map_entry: [],
      payload,
    }),
  );
}

describe("the surface of a proposal", () => {
  it("is iOS for a journey that names ios, and for a check that applies to ios only", async () => {
    writeProposal("journey-ios", "journey", { id: "journey-ios", platform: "ios", steps: [] });
    writeProposal("check-ios", "check", { id: "check-ios", applies_to: { platforms: ["ios"] } });
    expect(await platformOfProposal(root, "journey-ios")).toBe("ios");
    expect(await platformOfProposal(root, "check-ios")).toBe("ios");
  });

  it("is Android and the web as before; a check for two platforms is the web", async () => {
    writeProposal("journey-a", "journey", { id: "journey-a", platform: "android", steps: [] });
    writeProposal("check-both", "check", {
      id: "check-both",
      applies_to: { platforms: ["android", "ios"] },
    });
    writeProposal("journey-w", "journey", { id: "journey-w", steps: [] });
    expect(await platformOfProposal(root, "journey-a")).toBe("android");
    expect(await platformOfProposal(root, "check-both")).toBe("web");
    expect(await platformOfProposal(root, "journey-w")).toBe("web");
    expect(await platformOfProposal(root, "missing")).toBe("web");
  });
});
