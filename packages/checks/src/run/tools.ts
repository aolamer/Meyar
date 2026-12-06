import path from "node:path";
import { ScreenshotSaver } from "../browser/screenshot.js";
import { createBrowserSession } from "../browser/session.js";
import { checkPageElements, type ElementCheck } from "../map/check.js";
import { formatOutline, outlinePage } from "../map/inspect.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { runScenario } from "./runner.js";
import type { Scenario } from "./scenario.js";

interface ToolOptions {
  readonly storeUrl: string;
  readonly version: string;
  readonly maxMinutes?: number;
  readonly sandbox?: boolean;
  readonly headed?: boolean;
}

function parseStore(storeUrl: string): URL {
  let url: URL;
  try {
    url = new URL(storeUrl);
  } catch {
    throw new RunError("invalid_options", "The store address is not a valid address");
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new RunError(
      "invalid_options",
      "The store address must be http:// or https:// without a user name or password",
    );
  }
  return url;
}

async function openSession(options: ToolOptions, url: URL) {
  return createBrowserSession({
    scope: createSiteScope(url.origin),
    startUrl: url.href,
    productName: PRODUCT_NAME,
    productVersion: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
  });
}

export interface InspectOptions extends ToolOptions {
  /** With these, the scenario runs (through the safety layers) and the page it stops on is outlined. */
  readonly journey?: {
    readonly scenario: Scenario;
    readonly pack: LoadedPack;
    readonly map: MeyarMap;
    readonly steps?: number;
  };
}

/** The outline of one page of the store, for building the map. Read only. */
export async function inspectStore(options: InspectOptions): Promise<string> {
  const url = parseStore(options.storeUrl);
  const session = await openSession(options, url);
  try {
    if (options.journey === undefined) {
      await session.goto(url.href);
    } else {
      await runScenario({
        session,
        scenario: options.journey.scenario,
        pack: options.journey.pack,
        map: options.journey.map,
        needsByPage: new Map(),
        storeUrl: url,
        deadline: Date.now() + (options.maxMinutes ?? 5) * 60_000,
        maxSteps: options.journey.steps,
      });
    }
    await session.checkPayment();
    const items = await outlinePage(session.page);
    return formatOutline(items, new URL(session.page.url()).pathname);
  } finally {
    await session.close();
  }
}

export interface MapCheckOptions extends ToolOptions {
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly outDir: string;
}

/** Walks the scenarios and checks every mapped element on the pages reached, with an outlined photo of each. */
export async function checkMap(options: MapCheckOptions): Promise<ElementCheck[]> {
  const url = parseStore(options.storeUrl);
  const saver = new ScreenshotSaver(path.resolve(options.outDir));
  const checks: ElementCheck[] = [];
  // One time cap for the whole check, not one for each scenario.
  const deadline = Date.now() + (options.maxMinutes ?? 5) * 60_000;
  for (const scenario of options.scenarios) {
    const session = await openSession(options, url);
    try {
      await runScenario({
        session,
        scenario,
        pack: options.pack,
        map: options.map,
        needsByPage: new Map(),
        storeUrl: url,
        deadline,
        afterPage: async (page) => {
          const seen = new Set(checks.map((check) => check.element));
          const found = await checkPageElements(session, page, options.map, options.pack, saver);
          checks.push(...found.filter((check) => !seen.has(check.element)));
        },
      });
    } finally {
      await session.close();
    }
  }
  const seen = new Set(checks.map((check) => check.element));
  for (const [element, mapped] of Object.entries(options.map.elements)) {
    if (!seen.has(element)) {
      checks.push({
        element,
        page: mapped.page,
        status: "not_reached",
        why: null,
        value: null,
        screenshot: null,
      });
    }
  }
  return checks;
}
