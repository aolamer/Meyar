import { identifyingNames, splitParams } from "./identifying.js";
import type { ParamValue, RawParamValue, TrackingEvent } from "./types.js";

/**
 * The Firebase analytics debug log of an app under test (spec 008, research 12). The reader keeps
 * the event name and the parameters a tracking plan names, and nothing else: each line is read and
 * dropped, and the raw line never leaves the function that read it.
 */

/** The platform every app-log event carries. */
export const APP_LOG_PLATFORM = "firebase";

/**
 * An `FA-SVC` line with the same name as an `FE` line this close to it is the same event, logged
 * twice (research 12).
 */
export const DUPLICATE_WINDOW_MS = 1000;

/** The iOS code of a logged event (research 12). Other messages from the same subsystem are noise. */
const IOS_EVENT_CODE = "[I-ACS023051]";

/** The prototype keys a parameter must never set, as the JSON parser refuses them (json.ts). */
const UNSAFE_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/**
 * `adb logcat -v epoch`: the epoch seconds, the process and thread ids, the priority, the tag and
 * the message. The epoch is required: the duplicate window needs it, and a line without one is
 * not read.
 */
const ANDROID_LINE = /^\s*(\d+\.\d+)\s+(?:\d+\s+\d+\s+)?[VDIWEF]\s+(FA|FA-SVC)\s*:\s*(.*)$/;
const ANDROID_FE = /^Logging event \(FE\): (.*)$/;
const ANDROID_SVC = /^Logging event: origin=[^,]*,name=([^,]*),params=(Bundle\[.*)$/;

/** The iOS line that starts a logged event: origin, name, then `{`. */
const IOS_HEADER = /Logging event: origin, name, params: [^,]+, (.+), \{\s*$/;
/** One `name (short) = value;` line of the iOS block. */
const IOS_FIELD = /^\s*([^\s(=]+)(?:\s*\([^)]*\))?\s*=\s*(.*?);\s*$/;
const IOS_TIMESTAMP = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?([+-]\d{2})(\d{2})$/;

/** The options a reader needs: where its events go, and what a tracking plan names. */
export interface AppLogOptions {
  /** The endpoint id the events are reported under, from the tracking plan. */
  readonly endpoint: string;
  /** The planned parameter names of an event, by platform and event name. */
  readonly plannedParams: (platform: string, name: string) => readonly string[];
  /** The pack's identifying names; the built-in ones are always added (identifying.ts). */
  readonly identifying: readonly string[];
  /** The run's start in epoch milliseconds; an event's `atMs` counts from here. */
  readonly startMs: number;
}

/** An event as read, before its parameters are split. Lives only inside one feed call. */
interface ReadEvent {
  readonly name: string;
  readonly params: Record<string, RawParamValue>;
  /** Epoch milliseconds. */
  readonly epochMs: number;
}

/** The long name of `name(short)`; a name without a short form is kept as it is. */
export function longName(text: string): string {
  return text.replace(/\([^()]*\)$/, "").trim();
}

/**
 * Split at `separator` where no bracket is open, so a nested `Bundle[{...}]` stays whole. An
 * unbalanced line still splits: the caller reads what it gets.
 */
export function splitTop(text: string, separator: string): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (ch === "[" || ch === "{" || ch === "(") depth += 1;
    else if (ch === "]" || ch === "}" || ch === ")") depth -= 1;
    else if (depth === 0 && text.startsWith(separator, i)) {
      pieces.push(text.slice(start, i));
      i += separator.length - 1;
      start = i + 1;
    }
  }
  pieces.push(text.slice(start));
  return pieces;
}

/** A number when the text is one, else the text, as the web parsers read values (ga4.ts). */
function scalarOf(text: string): ParamValue {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) ? value : text;
}

/**
 * An iOS list value, `[{ key = value; key = value }, { ... }]`, as a list of item records. The
 * iOS block writes items this way (research 12 and the demo app's recorded journey). A value this
 * cannot read gives undefined, and the caller keeps it as text.
 */
function iosItemsOf(text: string): Record<string, ParamValue>[] | undefined {
  if (!text.startsWith("[{") || !text.endsWith("}]")) return undefined;
  const items: Record<string, ParamValue>[] = [];
  for (const piece of splitTop(text.slice(1, -1), ", ")) {
    const item = piece.trim();
    if (!item.startsWith("{") || !item.endsWith("}")) return undefined;
    const record: Record<string, ParamValue> = {};
    for (const field of splitTop(item.slice(1, -1), ";")) {
      const pair = field.trim();
      if (pair === "") continue;
      const equals = pair.indexOf("=");
      const name = equals > 0 ? pair.slice(0, equals).trim() : "";
      if (name === "" || UNSAFE_KEYS.has(name)) return undefined;
      record[name] = scalarOf(pair.slice(equals + 1).trim());
    }
    items.push(record);
  }
  return items;
}

/** An iOS field value: an item list when it is one, else a scalar. */
function iosValueOf(text: string): RawParamValue {
  return iosItemsOf(text.trim()) ?? scalarOf(text.trim());
}

/** The inner text of a whole `Bundle[{...}]`, or undefined when the text is not one (a cut-off line). */
function bundleInner(text: string): string | undefined {
  if (!text.startsWith("Bundle[{") || !text.endsWith("}]")) return undefined;
  return text.slice("Bundle[{".length, -"}]".length);
}

/** The parameters of a bundle's inner text: long name to value. A list value is a list of items. */
function parseBody(inner: string): Record<string, RawParamValue> {
  const params: Record<string, RawParamValue> = {};
  for (const piece of splitTop(inner, ", ")) {
    const equals = piece.indexOf("=");
    if (equals <= 0) continue;
    const name = longName(piece.slice(0, equals));
    if (name === "" || UNSAFE_KEYS.has(name)) continue;
    params[name] = valueOfText(piece.slice(equals + 1));
  }
  return params;
}

/** A nested item bundle, as one record of scalar values; a deeper list is not kept (UNVERIFIED). */
function itemOf(inner: string): Record<string, ParamValue> {
  const item: Record<string, ParamValue> = {};
  for (const [name, value] of Object.entries(parseBody(inner))) {
    if (typeof value === "string" || typeof value === "number") item[name] = value;
  }
  return item;
}

/** A parameter value: a `[Bundle[{...}], ...]` list becomes a list of item records; anything else a scalar. */
function valueOfText(text: string): RawParamValue {
  if (!text.startsWith("[") || !text.endsWith("]")) return scalarOf(text);
  const items: Record<string, ParamValue>[] = [];
  for (const piece of splitTop(text.slice(1, -1), ", ")) {
    const inner = bundleInner(piece);
    if (inner !== undefined) items.push(itemOf(inner));
  }
  return items;
}

/** One event from its name text and its `Bundle[{...}]` text, or undefined when either is not whole. */
function eventOf(nameText: string, bundleText: string, epochMs: number): ReadEvent | undefined {
  const name = longName(nameText);
  const inner = bundleInner(bundleText);
  if (name === "" || inner === undefined) return undefined;
  return { name, params: parseBody(inner), epochMs };
}

/** The epoch milliseconds of an iOS record's timestamp, or NaN when it is not one. */
function iosEpochMs(text: unknown): number {
  if (typeof text !== "string") return Number.NaN;
  const match = IOS_TIMESTAMP.exec(text);
  if (!match) return Number.NaN;
  const [, date = "", time = "", fraction = "0", zoneHours = "00", zoneMinutes = "00"] = match;
  const millis = fraction.slice(0, 3).padEnd(3, "0");
  return Date.parse(`${date}T${time}.${millis}${zoneHours}:${zoneMinutes}`);
}

/**
 * One iOS event from a record's message: the header line to the closing brace. A message with no
 * closing brace is cut off, and gives no event.
 */
function iosEventOf(message: string, epochMs: number): ReadEvent | undefined {
  const lines = message.split("\n");
  const start = lines.findIndex((line) => line.includes(IOS_EVENT_CODE));
  if (start < 0) return undefined;
  const header = IOS_HEADER.exec(lines[start] ?? "");
  if (!header) return undefined;
  const end = lines.findIndex((line, index) => index > start && line.trim() === "}");
  if (end < 0) return undefined;

  const name = longName(header[1] ?? "");
  if (name === "") return undefined;
  const params: Record<string, RawParamValue> = {};
  for (const line of lines.slice(start + 1, end)) {
    const field = IOS_FIELD.exec(line);
    if (!field) continue;
    const key = field[1] ?? "";
    if (key === "" || UNSAFE_KEYS.has(key)) continue;
    params[key] = iosValueOf(field[2] ?? "");
  }
  return { name, params, epochMs };
}

/**
 * Reads the app's Firebase debug log, one line or record at a time. Android lines come from
 * `adb logcat`, iOS records from `log stream --style ndjson`. Each call returns the events the line
 * or record holds, already split to the planned parameters; it keeps no line text.
 *
 * The one state is the Android duplicate window: an `FE` line is remembered by name, and an
 * `FA-SVC` line of that name within the window is dropped. An `FA-SVC` line with no `FE` line
 * before it is kept, because then the `FE` line was not logged (UNVERIFIED on a real device).
 */
export class AppLogReader {
  private readonly endpoint: string;
  private readonly plannedParams: (platform: string, name: string) => readonly string[];
  private readonly identifying: readonly string[];
  private readonly startMs: number;
  private readonly lastFeMs = new Map<string, number>();

  constructor(options: AppLogOptions) {
    this.endpoint = options.endpoint;
    this.plannedParams = options.plannedParams;
    this.identifying = identifyingNames(options.identifying);
    this.startMs = options.startMs;
  }

  /** One `adb logcat -v epoch` line from the `FA` or `FA-SVC` tag; any other line gives nothing. */
  feedAndroidLine(line: string): TrackingEvent[] {
    const match = ANDROID_LINE.exec(line);
    if (!match) return [];
    const [, epoch = "", tag = "", message = ""] = match;
    const epochMs = Math.round(Number(epoch) * 1000);

    if (tag === "FA") {
      const fe = ANDROID_FE.exec(message);
      if (!fe) return [];
      const rest = fe[1] ?? "";
      const at = rest.indexOf(", Bundle[");
      if (at < 0) return [];
      const event = eventOf(rest.slice(0, at), rest.slice(at + 2), epochMs);
      if (!event) return [];
      this.lastFeMs.set(event.name, epochMs);
      return this.emit(event);
    }

    const svc = ANDROID_SVC.exec(message);
    if (!svc) return [];
    const event = eventOf(svc[1] ?? "", svc[2] ?? "", epochMs);
    if (!event) return [];
    const seen = this.lastFeMs.get(event.name);
    if (seen !== undefined && Math.abs(epochMs - seen) <= DUPLICATE_WINDOW_MS) return [];
    return this.emit(event);
  }

  /**
   * One `log stream --style ndjson` record, as a JSON line. The event's message runs from its
   * `[I-ACS023051]` header to the closing brace; a record that is not JSON or holds no event gives
   * nothing.
   */
  feedIosRecord(line: string): TrackingEvent[] {
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      return [];
    }
    if (typeof record !== "object" || record === null) return [];
    const { eventMessage, timestamp } = record as Record<string, unknown>;
    if (typeof eventMessage !== "string") return [];
    const epochMs = iosEpochMs(timestamp);
    const event = iosEventOf(eventMessage, epochMs);
    return event ? this.emit(event) : [];
  }

  /**
   * The event as the recorder takes it, or nothing when it was logged before the run started: a log can hold lines from
   * an earlier launch, and Meyar does not clear the device's log to be rid of them (constitution 9.0.0).
   */
  private emit(event: ReadEvent): TrackingEvent[] {
    if (Number.isFinite(event.epochMs) && event.epochMs < this.startMs) return [];
    return [this.toTrackingEvent(event)];
  }

  private toTrackingEvent(event: ReadEvent): TrackingEvent {
    const split = splitParams(
      event.params,
      this.plannedParams(APP_LOG_PLATFORM, event.name),
      this.identifying,
    );
    const atMs = Number.isFinite(event.epochMs) ? Math.max(0, event.epochMs - this.startMs) : 0;
    return {
      platform: APP_LOG_PLATFORM,
      endpoint: this.endpoint,
      name: event.name,
      atMs,
      consentSignal: null,
      // The app sent the event itself; nothing in Meyar can refuse it (research 12).
      delivered: true,
      params: split.params,
      identifying: split.identifying,
      otherNames: split.otherNames,
    };
  }
}
