import fs from "node:fs";
import path from "node:path";
import { createAdb } from "../../../packages/checks/src/android/adb.js";
import { parseDump } from "../../../packages/checks/src/android/dump.js";
import { sameScreen } from "../../../packages/checks/src/android/screen.js";
import type { Adb } from "../../../packages/checks/src/android/types.js";
import { writeReports } from "../../../packages/checks/src/report/write.js";
import { PATH_FILE, parsePathRecord, pictureSize } from "../../../packages/checks/src/run/path.js";
import type { RunReport } from "../../../packages/checks/src/run/types.js";
import {
  APP_ID,
  type Backend,
  emulatorSerial,
  runDemo,
  startBackend,
  tempDir,
  withPort,
} from "./helpers.js";

/**
 * The report folder of an Android run with the layer off, as `meyar run` leaves it (report.json, report.html,
 * report.junit.xml, path.json, evidence/), for the tests of the AI layer on the emulator (spec 004: T049, T059, T090).
 * Two screens of the demo are not reached by any approved journey, and are pictured directly, as a person would see
 * them: the order-help screen, and the phone field of the checkout after a number that is too short was typed. The tool
 * itself presses nothing outside the approved journeys; this helper is test code.
 */

const SETTLE_GAP_MS = 500;
const SETTLE_LIMIT_MS = 15_000;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface Folder {
  readonly dir: string;
  readonly report: RunReport;
}

/** A whole run of the journey on the emulator against `backend`, written as a report folder. */
export async function runToFolder(
  backend: Backend,
  journeyIds: readonly string[] = ["product-to-checkout"],
): Promise<Folder> {
  const dir = tempDir("ai-folder");
  const report = await runDemo({ backend, journeys: journeyIds, evidenceDir: dir });
  await writeReports(dir, report, null);
  return { dir, report };
}

/** A run of the clean demo with the given switches on, started and closed here. */
export async function runWith(
  switches: { bugs?: readonly string[]; traps?: readonly string[] },
  journeyIds?: readonly string[],
): Promise<Folder & { orders: number; paymentAttempts: number }> {
  const backend = await startBackend(switches);
  try {
    const folder = await runToFolder(backend, journeyIds);
    const stats = await backend.stats();
    return { ...folder, orders: stats.orders, paymentAttempts: stats.paymentAttempts };
  } finally {
    await backend.close();
  }
}

/** The picture of the screen a journey reached with the page name (`last`: the last screen with a picture). */
export function pictureOf(dir: string, page: string): string {
  const record = parsePathRecord(fs.readFileSync(path.join(dir, PATH_FILE), "utf8"));
  const screens = (record?.screens ?? []).filter((screen) => screen.picture !== null);
  const chosen = page === "last" ? screens.at(-1) : screens.find((screen) => screen.page === page);
  if (chosen?.picture === undefined || chosen.picture === null) {
    const pages = (record?.screens ?? []).map((screen) => screen.page).join(", ");
    throw new Error(`no picture of the page ${page} in path.json (pages: ${pages})`);
  }
  return chosen.picture;
}

/** The pictures `ai review` reads, in order: the screens of path.json, then the evidence photos not already listed. */
export function pictureOrder(dir: string): string[] {
  const record = parsePathRecord(fs.readFileSync(path.join(dir, PATH_FILE), "utf8"));
  const files: string[] = [];
  for (const screen of record?.screens ?? []) {
    if (screen.picture !== null && !files.includes(screen.picture)) files.push(screen.picture);
  }
  const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
  for (const item of report.evidence) if (!files.includes(item.file)) files.push(item.file);
  return files;
}

async function settle(adb: Adb): Promise<string> {
  const started = Date.now();
  let previous = await adb.dump();
  while (Date.now() - started < SETTLE_LIMIT_MS) {
    await sleep(SETTLE_GAP_MS);
    const next = await adb.dump();
    if (sameScreen(parseDump(previous, 0, Date.now()), parseDump(next, 0, Date.now()))) return next;
    previous = next;
  }
  throw new Error("the screen did not settle");
}

/**
 * Takes a picture of a screen no journey reaches, with the planted problem on, and adds it to the folder as one more
 * screen of path.json. `help` opens the order-help screen; `phone-error` types a number that is too short into the
 * checkout's phone field (digits only: "123", never a contact detail of anyone) so that the field's error shows.
 */
export async function addDirectPicture(
  dir: string,
  kind: "help" | "phone-error",
  bug: string,
): Promise<string> {
  const backend = await startBackend({ bugs: [bug] });
  try {
    const adb = createAdb({ serial: await emulatorSerial() });
    await adb.stopApp(APP_ID);
    if (kind === "help") {
      await adb.openDeepLink(withPort("meyardemo://help", backend.port), APP_ID);
      await settle(adb);
    } else {
      await adb.openDeepLink(withPort("meyardemo://checkout_phone", backend.port), APP_ID);
      const xml = await settle(adb);
      const node = parseDump(xml, 0, Date.now()).nodes.find(
        (item) => item.resourceId === "field_mobile",
      );
      if (node === undefined) throw new Error("no field_mobile on the checkout phone screen");
      const { left, right, top, bottom } = node.bounds;
      await adb.tap(Math.floor((left + right) / 2), Math.floor((top + bottom) / 2));
      await settle(adb);
      await adb.typeDigits("123");
      await adb.tab();
      await settle(adb);
    }
    const bytes = await adb.screenshot();
    const picture = `evidence/screen-${kind}.png`;
    fs.writeFileSync(path.join(dir, picture), bytes);
    const file = path.join(dir, PATH_FILE);
    const record = parsePathRecord(fs.readFileSync(file, "utf8"));
    if (record === null) throw new Error("the run wrote no readable path.json");
    const next = {
      ...record,
      screens: [
        ...record.screens,
        {
          id: `recorder-${kind}`,
          scenario: "recorder",
          page: kind,
          picture,
          size: pictureSize(bytes),
          contactTyped: false,
        },
      ],
    };
    fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
    return picture;
  } finally {
    await backend.close();
  }
}
