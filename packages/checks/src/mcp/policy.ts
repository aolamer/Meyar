import fs from "node:fs";
import path from "node:path";
import { environmentOf } from "../config/detect.js";
import { DEFAULT_CONFIG_FILE, loadConfig } from "../config/load.js";
import { FileError } from "../files.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";

/** The files an agent reaches through the server. They sit in the project folder and are fixed. */
export const PROJECT_FILES = {
  config: DEFAULT_CONFIG_FILE,
  map: "meyar.map.json",
  mapBackup: "meyar.map.previous.json",
  scenarios: "meyar.scenarios.yaml",
  proposed: "meyar.scenarios.proposed.yaml",
  reportDir: "meyar-report",
  mapCheckDir: "meyar-map-check",
} as const;

export class PolicyError extends Error {}

/**
 * Which store an agent may point Meyar at. A tool call comes from a model that has read a store's
 * pages, and a page can say anything, so the model never decides the target: an address on this
 * machine is allowed, and any other must be the one the developer wrote into meyar.config.yaml as
 * target.url (for a store that is not local, `meyar init` recorded their confirmation that they own
 * it or may test it). Anything else is refused with what the developer can do.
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
  if (environmentOf(url.href) === "local") return url.href;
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
      `This address is not the one in ${PROJECT_FILES.config}. Meyar only visits a store on this machine or the store the developer named as target.url there. The developer runs "meyar init" in a terminal to name a store they own or may test; it asks them to confirm that.`,
    );
  }
  return url.href;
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
 * rule fail. A saved map may keep the absent entries the file already holds, and may drop them,
 * but a new or changed one is refused; the developer adds it by hand after seeing the page.
 */
export function newAbsences(before: MeyarMap | null, after: MeyarMap): string[] {
  const kept = before === null ? new Map<string, string>() : absentEntries(before);
  return [...absentEntries(after)]
    .filter(([id, entry]) => kept.get(id) !== entry)
    .map(([id]) => id)
    .sort();
}
