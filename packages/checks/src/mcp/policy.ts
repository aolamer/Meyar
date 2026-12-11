import fs from "node:fs";
import path from "node:path";
import { isLoopbackHost } from "../config/detect.js";
import { DEFAULT_CONFIG_FILE, loadConfig } from "../config/load.js";
import { FileError } from "../files.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";

/** The files an agent reaches through the server. They sit in the project folder and are fixed. */
export const PROJECT_FILES = {
  config: DEFAULT_CONFIG_FILE,
  map: "meyar.map.json",
  mapBackup: "meyar.map.previous.json",
  proposedMap: "meyar.map.proposed.json",
  scenarios: "meyar.scenarios.yaml",
  tracking: "meyar.tracking.yaml",
  proposed: "meyar.scenarios.proposed.yaml",
  reportDir: "meyar-report",
  mapCheckDir: "meyar-map-check",
  exploreDir: "meyar-explore",
} as const;

export class PolicyError extends Error {}

/**
 * Which store an agent may point Meyar at. A tool call comes from a model that has read a store's
 * pages, and a page can say anything, so the model never decides the target: an address that is this
 * machine by its name (localhost, 127.x.x.x, ::1) is allowed, and any other must be the host the
 * developer wrote into meyar.config.yaml as target.url, which no tool can change. A name such as
 * shop.test or shop.local is not enough on its own: it may resolve to another computer on the
 * network. (For an audit of a store that is not theirs, loading the config also requires the
 * permission `meyar init` recorded.) Anything else is refused with what the developer can do.
 */
export function checkAddress(projectDir: string, address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new PolicyError("The store address is not a valid address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PolicyError("The store address must start with http:// or https://.");
  }
  if (url.username !== "" || url.password !== "") {
    throw new PolicyError("The store address must not contain a user name or password.");
  }
  if (isLoopbackHost(url.hostname)) return url.href;
  const file = path.join(projectDir, PROJECT_FILES.config);
  let target: string | undefined;
  try {
    target = fs.existsSync(file) ? loadConfig(file).target?.url : undefined;
  } catch (error) {
    if (error instanceof FileError) {
      throw new PolicyError(`${PROJECT_FILES.config} cannot be used yet: ${error.message}`);
    }
    throw error;
  }
  let allowed: string | null = null;
  try {
    allowed = target === undefined ? null : new URL(target).host.toLowerCase();
  } catch {
    allowed = null;
  }
  if (allowed === null || allowed !== url.host.toLowerCase()) {
    throw new PolicyError(
      `This address is not the one in ${PROJECT_FILES.config}. Meyar only visits localhost or the store the developer named as target.url there. The developer names the store by running "meyar init" in a terminal (for an audit it asks them to confirm that they own the store or may test it), or by setting target.url in the file.`,
    );
  }
  return url.href;
}

/**
 * An app tool names its app by the config (`android.app` or `ios.app`), never by an address. An address given with
 * `platform: "android"` or `platform: "ios"` is refused here, so no page or model can point the emulator or the
 * Simulator run at anything else.
 */
export function checkNoAddress(
  address: string | undefined,
  platform: "android" | "ios" = "android",
): void {
  if (address !== undefined) {
    const [label, key] = platform === "ios" ? ["iOS", "ios.app"] : ["Android", "android.app"];
    throw new PolicyError(
      `An ${label} run takes no address. The app is named by ${key} in ${PROJECT_FILES.config}.`,
    );
  }
}

/** The ids a map holds as absent, with the exact entry, so a changed entry can be told from a kept one. */
function absentEntries(map: MeyarMap): Map<string, string> {
  const out = new Map<string, string>();
  for (const [id, element] of Object.entries(map.elements)) {
    if (isAbsent(element)) out.set(id, JSON.stringify(element));
  }
  return out;
}

/**
 * Saying that a store does not have something is the developer's word, never a model's: it makes a
 * rule fail. A saved map must keep the absent entries the file already holds exactly as they are, and
 * may not add or change one: dropping one would turn a failure into "could not test", and a new one is
 * a claim the developer has not made. The developer edits those by hand after seeing the page.
 */
export function absenceChanges(
  before: MeyarMap | null,
  after: MeyarMap,
): { readonly added: string[]; readonly changed: string[]; readonly dropped: string[] } {
  const was = before === null ? new Map<string, string>() : absentEntries(before);
  const now = absentEntries(after);
  const ids = (keep: (id: string) => boolean, from: Map<string, string>): string[] =>
    [...from.keys()].filter(keep).sort();
  return {
    added: ids((id) => !was.has(id), now),
    changed: ids((id) => was.has(id) && now.has(id) && was.get(id) !== now.get(id), now),
    dropped: ids((id) => !now.has(id), was),
  };
}
