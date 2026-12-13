import { createHash } from "node:crypto";
import { createInterface } from "node:readline/promises";
import {
  dayAfter,
  ensureStateDir,
  loadOrCreateKey,
  readKey,
  readStateFile,
  sameMac,
  signText,
  utcDay,
  utcMidnight,
  writeStateFileAtomic,
} from "../approval/signed-state.js";
import type { LiveOrders } from "../config/orders.js";
import { RunError } from "../scan/errors.js";
import {
  permissionPrompt,
  permissionStatement,
  permissionWritten,
  runPrompt,
  runStatement,
} from "./permission-text.js";

/*
 * The permission for automatic orders on a live store (spec 010, FR-080): given in the developer's terminal, kept outside
 * every project, signed for this machine, void when a limit changes, and lapsed after 30 days. Nothing here reads the
 * environment or the clock: the folder, the day and the tool's version come in as inputs. The Arabic and English words are
 * in permission-text.ts.
 */

export { permissionText } from "./permission-text.js";

export const PERMISSION_FILE = "orders-permission.json";
export const PERMISSION_KEY_FILE = "orders-permission.key";
export const PERMISSION_DAYS = 30;
const PERMISSION_VERSION = 1;
const HEX_64 = /^[0-9a-f]{64}$/u;
const ARABIC_INDIC_DIGITS = /[٠-٩]/gu;

/** The one way to read each field of orders.live, in a fixed order. A field added to LiveOrders fails to compile here. */
type FieldReaders = { readonly [K in keyof LiveOrders]-?: (live: LiveOrders) => unknown };

const LIVE_FIELDS: FieldReaders = {
  address: (live) => live.address,
  handover: (live) => live.handover,
  automatic: (live) => live.automatic,
  account: (live) =>
    live.account === undefined ? null : [live.account.user, live.account.password],
  products: (live) => live.products ?? null,
  limits: (live) =>
    live.limits === undefined
      ? null
      : [live.limits.per_order, live.limits.per_day, live.limits.orders_per_day],
};

/** SHA-256 over every field of `orders.live`, in a fixed order of names. JSON of fixed arrays keeps two blocks apart. */
export function liveHash(live: LiveOrders): string {
  const rows = Object.entries(LIVE_FIELDS).map(([name, read]) => [name, read(live) ?? null]);
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

export type PermissionRefusal =
  | "none"
  | "lapsed"
  | "limits_changed"
  | "bad_mac"
  | "no_key"
  | "unreadable";

export type PermissionCheck =
  | {
      readonly valid: true;
      readonly host: string;
      readonly date: string;
      readonly validUntil: string;
    }
  | { readonly valid: false; readonly reason: PermissionRefusal };

export type AllowResult =
  | { readonly ok: true; readonly host: string; readonly validUntil: string }
  | { readonly ok: false; readonly reason: "not_a_terminal" | "nothing_automatic" | "mismatch" };

/** The same shape as the research confirmation's terminal; defined here so that orders/ never imports research/. */
export interface TerminalIo {
  readonly stdin: { readonly isTTY?: boolean };
  readonly stdout: { readonly isTTY?: boolean; write(text: string): unknown };
}

export interface RunQuestion {
  readonly host: string;
  readonly orders: number;
  /** The most the orders can cost, in riyals with VAT and shipping. */
  readonly most: number;
}

interface PermissionRecord {
  readonly host: string;
  /** The day the permission was given, YYYY-MM-DD in UTC. */
  readonly date: string;
  readonly tool_version: string;
  readonly hash: string;
  /** HMAC-SHA-256 of the record's host, day, hash and version, as a JSON array, under the key. */
  readonly mac: string;
}

const FILE_FIELDS = ["records", "version"] as const;
const RECORD_FIELDS = ["date", "hash", "host", "mac", "tool_version"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** Exactly these keys and no others. Both lists are in sorted order. */
function hasExactly(value: Record<string, unknown>, names: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  return keys.length === names.length && keys.every((key, index) => key === names[index]);
}

function parseRecord(value: unknown): PermissionRecord | null {
  if (!isRecord(value) || !hasExactly(value, RECORD_FIELDS)) return null;
  const { host, date, tool_version: version, hash, mac } = value;
  if (
    typeof host !== "string" ||
    host === "" ||
    typeof date !== "string" ||
    utcMidnight(date) === null ||
    typeof version !== "string" ||
    typeof hash !== "string" ||
    !HEX_64.test(hash) ||
    typeof mac !== "string" ||
    !HEX_64.test(mac)
  ) {
    return null;
  }
  return { host, date, tool_version: version, hash, mac };
}

/**
 * The records of the permission file. A missing file holds none. A file that cannot be read, has another version, an
 * unknown field, a malformed entry or a second record for one host yields null: it is refused, never guessed at.
 */
function readRecords(dir: string): readonly PermissionRecord[] | null {
  const read = readStateFile(dir, PERMISSION_FILE);
  if (read.kind === "missing") return [];
  if (read.kind === "unreadable") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(read.text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !hasExactly(parsed, FILE_FIELDS)) return null;
  if (parsed.version !== PERMISSION_VERSION || !isList(parsed.records)) return null;
  const records: PermissionRecord[] = [];
  for (const entry of parsed.records) {
    const record = parseRecord(entry);
    if (record === null || records.some((kept) => kept.host === record.host)) return null;
    records.push(record);
  }
  return records;
}

/** The records for a writer: the file must be readable, and the writer refuses rather than replace it. */
function recordsForWriter(dir: string): readonly PermissionRecord[] {
  const records = readRecords(dir);
  if (records === null) {
    throw new RunError(
      "prerequisite_missing",
      `${PERMISSION_FILE} in the Meyar configuration folder cannot be read, so no permission is written. Look at it; Meyar will not replace it. Remove it if you are sure, then give the permission again.`,
    );
  }
  return records;
}

/** The text that is signed: the host, the day, the hash and the tool's version, as a JSON array. */
function signedText(record: Omit<PermissionRecord, "mac">): string {
  return JSON.stringify([record.host, record.date, record.hash, record.tool_version]);
}

/** The host a browser compares for the live store, or null when the address is not one. */
function hostOf(live: LiveOrders): string | null {
  try {
    return new URL(live.address).host;
  } catch {
    return null;
  }
}

function validDay(now: Date): string | null {
  return Number.isNaN(now.getTime()) ? null : utcDay(now);
}

export function checkPermission(live: LiveOrders, now: Date, dir: string): PermissionCheck {
  const records = readRecords(dir);
  if (records === null) return { valid: false, reason: "unreadable" };
  const host = hostOf(live);
  const record = records.find((entry) => entry.host === host);
  const day = validDay(now);
  if (host === null || record === undefined || day === null) {
    return { valid: false, reason: "none" };
  }
  const key = readKey(dir, PERMISSION_KEY_FILE);
  if (key === null) return { valid: false, reason: "no_key" };
  if (!sameMac(record.mac, signText(key, signedText(record)))) {
    return { valid: false, reason: "bad_mac" };
  }
  if (record.hash !== liveHash(live)) return { valid: false, reason: "limits_changed" };
  const validUntil = dayAfter(record.date, PERMISSION_DAYS);
  if (validUntil === null || record.date > day || day > validUntil) {
    return { valid: false, reason: "lapsed" };
  }
  return { valid: true, host, date: record.date, validUntil };
}

function isTerminal(io: TerminalIo): boolean {
  return io.stdin.isTTY === true && io.stdout.isTTY === true;
}

function askProcess(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  return terminal.question(question).finally(() => {
    terminal.close();
  });
}

export interface PermissionDeps {
  readonly now: Date;
  /** The user-level configuration folder; never a folder a project can write. */
  readonly dir: string;
  readonly version: string;
  readonly lang: "ar" | "en";
  /** Reads one line after showing `question`. Tests inject it; the default uses the process terminal. */
  readonly prompt?: (question: string) => Promise<string>;
}

/** Writes the host's record, and keeps every other host's record as it was. Reads the file again first. */
function writeRecord(live: LiveOrders, host: string, day: string, version: string, dir: string) {
  ensureStateDir(dir);
  const records = recordsForWriter(dir);
  const unsigned = { host, date: day, tool_version: version, hash: liveHash(live) };
  const mac = signText(loadOrCreateKey(dir, PERMISSION_KEY_FILE), signedText(unsigned));
  const fresh: PermissionRecord = { ...unsigned, mac };
  const replaced = records.some((entry) => entry.host === host);
  const next = replaced
    ? records.map((entry) => (entry.host === host ? fresh : entry))
    : [...records, fresh];
  writeStateFileAtomic(
    dir,
    PERMISSION_FILE,
    `${JSON.stringify({ version: PERMISSION_VERSION, records: next }, null, 2)}\n`,
  );
}

/** Shows the limits and asks for the store's host. Only that host, trimmed and without case, is a yes. */
export async function allowInTerminal(
  live: LiveOrders,
  io: TerminalIo,
  deps: PermissionDeps,
): Promise<AllowResult> {
  if (!isTerminal(io)) return { ok: false, reason: "not_a_terminal" };
  if (live.automatic.length === 0) return { ok: false, reason: "nothing_automatic" };
  const host = hostOf(live);
  const day = validDay(deps.now);
  const validUntil = day === null ? null : dayAfter(day, PERMISSION_DAYS);
  if (host === null || day === null || validUntil === null) {
    throw new RunError(
      "invalid_options",
      "orders.live: the address must be an https address, and the clock must give a date",
    );
  }
  const { account, products, limits } = live;
  if (account === undefined || products === undefined || limits === undefined) {
    throw new RunError(
      "invalid_options",
      "orders.live: automatic orders need account, products and limits: add them to the config",
    );
  }
  recordsForWriter(deps.dir);
  io.stdout.write(
    `${
      permissionStatement({
        host,
        automatic: live.automatic,
        handover: live.handover,
        products,
        perOrder: limits.per_order,
        perDay: limits.per_day,
        ordersPerDay: limits.orders_per_day,
        accountUser: account.user,
        accountPassword: account.password,
        days: PERMISSION_DAYS,
      })[deps.lang]
    }\n`,
  );
  const answer = await (deps.prompt ?? askProcess)(permissionPrompt(host)[deps.lang]);
  if (answer.trim().toLowerCase() !== host) return { ok: false, reason: "mismatch" };
  writeRecord(live, host, day, deps.version, deps.dir);
  io.stdout.write(`${permissionWritten(validUntil)[deps.lang]}\n`);
  return { ok: true, host, validUntil };
}

/** Asked before every live run that could place an order. Writes nothing; no option skips it. */
export async function askBeforeRun(
  question: RunQuestion,
  io: TerminalIo,
  deps: { readonly lang: "ar" | "en"; readonly prompt?: (question: string) => Promise<string> },
): Promise<boolean> {
  if (!isTerminal(io)) return false;
  io.stdout.write(`${runStatement(question)[deps.lang]}\n`);
  const answer = await (deps.prompt ?? askProcess)(runPrompt(question.orders)[deps.lang]);
  const typed = answer
    .trim()
    .replace(ARABIC_INDIC_DIGITS, (digit) => String(digit.charCodeAt(0) - 0x0660));
  return typed === String(question.orders);
}
