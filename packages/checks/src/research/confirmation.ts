import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline/promises";
import { parse as parsePublicSuffix } from "tldts";
import { confirmationPrompt, confirmationStatement, confirmationWritten } from "./text.js";

/*
 * The remembered confirmation of research.md 7: a person says, in a terminal, that they alone are
 * responsible for a site's terms, and the tool remembers it per site in the user's own configuration
 * directory, outside every project. The record's date is signed under a key kept beside it, so a
 * record that a project file could have edited does not verify, and it lapses after 30 days.
 * Only the writer below writes the two state files; `writeConfirmationForTests` is its test door.
 */

export const CONFIRMATION_LAPSE_DAYS = 30;

export type ConfirmationRefusal = "none" | "lapsed" | "other_site" | "bad_mac" | "no_key";

export type ConfirmationCheck =
  | {
      readonly valid: true;
      readonly site: string;
      readonly date: string;
      readonly validUntil: string;
    }
  | { readonly valid: false; readonly reason: ConfirmationRefusal };

export interface ConfirmationState {
  /** The user-level state directory (defaultStateDir); never a folder a project can write. */
  readonly dir: string;
}

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/u;

/** The UTC calendar day of a timestamp, as YYYY-MM-DD. */
function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** Midnight UTC of a YYYY-MM-DD day, or null when the text is not a real day. */
function utcMidnight(day: string): Date | null {
  if (!DAY_SHAPE.test(day)) return null;
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** The day `days` later, still YYYY-MM-DD in UTC, or null when `day` is not a real day. */
function dayAfter(day: string, days: number): string | null {
  const at = utcMidnight(day);
  if (at === null) return null;
  at.setUTCDate(at.getUTCDate() + days);
  return utcDay(at);
}

export function defaultStateDir(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  home: string,
): string {
  // The join follows `platform`, not the running system, so the same call gives the same path on
  // every machine and a test can state a Windows path while running on Linux.
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  if (platform === "win32") {
    return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "meyar");
  }
  // An empty XDG_CONFIG_HOME counts as unset, as the base directory specification says.
  const config = env.XDG_CONFIG_HOME;
  return join(config === undefined || config === "" ? join(home, ".config") : config, "meyar");
}

export function siteOf(host: string): string | null {
  // tldts lower-cases the host, drops a trailing dot, and answers null for an IP literal (in any
  // spelling) and for a name with no public suffix. Private suffixes count, so two shops on one
  // platform domain are two sites, while every subdomain of one site is the same site.
  return parsePublicSuffix(host, { allowPrivateDomains: true }).domain ?? null;
}

const KEY_FILE = "research.key";
const RECORDS_FILE = "research-confirmations.json";
const RECORDS_VERSION = 1;
const HEX_64 = /^[0-9a-f]{64}$/u;

interface ConfirmationRecord {
  readonly site: string;
  /** The day the person confirmed, YYYY-MM-DD in UTC. */
  readonly date: string;
  readonly tool_version: string;
  /** HMAC-SHA-256 of `${site}|${date}` under the key, lower-case hex. */
  readonly mac: string;
}

function macOf(key: Buffer, site: string, date: string): string {
  return createHmac("sha256", key).update(`${site}|${date}`).digest("hex");
}

/** Constant-time equality of two mac texts; lengths are compared first, as timingSafeEqual demands. */
function sameMac(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The key file's hex text, or null when the file is missing or holds no 64 hex characters. */
function readKeyHex(state: ConfirmationState): string | null {
  try {
    const text = readFileSync(path.join(state.dir, KEY_FILE), "utf8").trim();
    return HEX_64.test(text) ? text : null;
  } catch {
    return null;
  }
}

/**
 * The records of the state file, skipping every entry the tool could not have written. An unreadable
 * or malformed file, an unknown version, or a record with a wrong-typed field yields an empty list,
 * which a check reads as no confirmation — never a throw.
 */
function readRecords(state: ConfirmationState): ConfirmationRecord[] {
  let text: string;
  try {
    text = readFileSync(path.join(state.dir, RECORDS_FILE), "utf8");
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const file = parsed as { version?: unknown; records?: unknown };
  if (file.version !== RECORDS_VERSION || !Array.isArray(file.records)) return [];
  const records: ConfirmationRecord[] = [];
  for (const entry of file.records) {
    if (typeof entry !== "object" || entry === null) continue;
    const candidate = entry as Partial<ConfirmationRecord>;
    if (
      typeof candidate.site !== "string" ||
      typeof candidate.date !== "string" ||
      typeof candidate.tool_version !== "string" ||
      typeof candidate.mac !== "string"
    ) {
      continue;
    }
    records.push({
      site: candidate.site,
      date: candidate.date,
      tool_version: candidate.tool_version,
      mac: candidate.mac,
    });
  }
  return records;
}

export function checkConfirmation(
  host: string,
  now: Date,
  state: ConfirmationState,
  lapseDays: number = CONFIRMATION_LAPSE_DAYS,
): ConfirmationCheck {
  const site = siteOf(host);
  if (site === null || Number.isNaN(now.getTime())) return { valid: false, reason: "none" };
  const record = readRecords(state).find((entry) => entry.site === site);
  if (record === undefined) return { valid: false, reason: "none" };
  const keyHex = readKeyHex(state);
  if (keyHex === null) return { valid: false, reason: "no_key" };
  if (!sameMac(record.mac, macOf(Buffer.from(keyHex, "hex"), site, record.date))) {
    return { valid: false, reason: "bad_mac" };
  }
  // Records are found by their site, so this cannot differ; it stands so that a lookup that ever
  // widens still refuses a foreign site instead of honouring it.
  if (record.site !== site) return { valid: false, reason: "other_site" };
  const validUntil = dayAfter(record.date, lapseDays);
  if (validUntil === null) return { valid: false, reason: "none" };
  const until = utcMidnight(validUntil);
  const nowAt = utcMidnight(utcDay(now));
  if (until === null || nowAt === null) return { valid: false, reason: "none" };
  if (nowAt.getTime() > until.getTime()) return { valid: false, reason: "lapsed" };
  return { valid: true, site, date: record.date, validUntil };
}

/** The key's bytes: the stored one when usable, else a fresh one written for the first confirmation. */
function loadKey(state: ConfirmationState): Buffer {
  const stored = readKeyHex(state);
  if (stored !== null) return Buffer.from(stored, "hex");
  const key = randomBytes(32);
  // Mode 0600 is asked at creation; on Windows no mode is enforced, and the docs say so (P1).
  writeFileSync(path.join(state.dir, KEY_FILE), key.toString("hex"), { mode: 0o600 });
  return key;
}

/** The only writer of the two state files: it makes the directory and the key when missing, and
 * replaces the site's record while leaving the other sites' records as they are. */
function writeRecord(site: string, day: string, state: ConfirmationState, version: string): void {
  mkdirSync(state.dir, { recursive: true, mode: 0o700 });
  const mac = macOf(loadKey(state), site, day);
  const fresh: ConfirmationRecord = { site, date: day, tool_version: version, mac };
  const records: ConfirmationRecord[] = [];
  let replaced = false;
  for (const entry of readRecords(state)) {
    if (entry.site === site) {
      records.push(fresh);
      replaced = true;
    } else {
      records.push(entry);
    }
  }
  if (!replaced) records.push(fresh);
  const next = { version: RECORDS_VERSION, records };
  writeFileSync(path.join(state.dir, RECORDS_FILE), `${JSON.stringify(next, null, 2)}\n`, {
    mode: 0o600,
  });
}

/** FOR TESTS ONLY (tests/support and the e2e harness): writes a confirmation as the terminal would,
 * without a person. Nothing under src/ other than this file may import or call it. */
export function writeConfirmationForTests(
  site: string,
  now: Date,
  state: ConfirmationState,
  version: string,
): void {
  writeRecord(site, utcDay(now), state, version);
}

export interface TerminalIo {
  readonly stdin: { readonly isTTY?: boolean };
  readonly stdout: { readonly isTTY?: boolean; write(text: string): unknown };
}

export interface ConfirmDeps {
  readonly now: Date;
  readonly state: ConfirmationState;
  readonly version: string;
  readonly lang: "ar" | "en";
  /** Reads one line after showing `question`. Tests inject it; the default uses the process terminal. */
  readonly prompt?: (question: string) => Promise<string>;
  readonly lapseDays?: number;
}

export type ConfirmResult =
  | { readonly ok: true; readonly site: string; readonly validUntil: string }
  | { readonly ok: false; readonly reason: "not_a_terminal" | "no_site" | "mismatch" };

function askProcess(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  return terminal.question(question).finally(() => {
    terminal.close();
  });
}

export async function confirmInTerminal(
  host: string,
  io: TerminalIo,
  deps: ConfirmDeps,
): Promise<ConfirmResult> {
  // The statement is only ever shown to a person who can answer it, so a pipe or a captured output
  // is refused before anything is printed, asked or written.
  if (io.stdin.isTTY !== true || io.stdout.isTTY !== true)
    return { ok: false, reason: "not_a_terminal" };
  const site = siteOf(host);
  if (site === null) return { ok: false, reason: "no_site" };
  const lapseDays = deps.lapseDays ?? CONFIRMATION_LAPSE_DAYS;
  const day = utcDay(deps.now);
  const validUntil = dayAfter(day, lapseDays);
  if (validUntil === null) return { ok: false, reason: "mismatch" };
  io.stdout.write(`${confirmationStatement(site, lapseDays)[deps.lang]}\n`);
  const answer = await (deps.prompt ?? askProcess)(confirmationPrompt(site)[deps.lang]);
  if (answer.trim().toLowerCase() !== site) return { ok: false, reason: "mismatch" };
  writeRecord(site, day, deps.state, deps.version);
  io.stdout.write(`${confirmationWritten(validUntil)[deps.lang]}\n`);
  return { ok: true, site, validUntil };
}
