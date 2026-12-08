import fs from "node:fs";
import { parse } from "yaml";
import type { AiSettings, NotesLanguage } from "./types.js";

export type AiConfigResult =
  | { readonly ok: true; readonly settings: AiSettings }
  | { readonly ok: false; readonly reason: "off" | "invalid"; readonly errors: readonly string[] };

export const AI_DEFAULTS = { maxImages: 40, maxMinutes: 10, maxImageKb: 1500 } as const;

/** The keys of the `ai` block; any other key is refused. The documents list exactly these (tests/docs.test.ts). */
export const AI_KEYS = [
  "enabled",
  "interface",
  "model",
  "where",
  "base_url",
  "key_env",
  "max_images",
  "max_minutes",
  "max_image_kb",
  "notes_in",
] as const;
const KNOWN_KEYS: ReadonlySet<string> = new Set<string>(AI_KEYS);

/** Names that would hold a key. They are compared without case, `-` or `_`, so `api-key` is `API_KEY`. */
const SECRET_NAMES = new Set([
  "key",
  "apikey",
  "token",
  "secret",
  "password",
  "authorization",
  "bearer",
]);
const KEY_VALUE_ERROR =
  "put the NAME of an environment variable in key_env; a key never goes in a file";
const KEY_ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/u;
const CONTROL_CHARACTER = /\p{Cc}/u;
const UNREADABLE = "the settings file could not be read";

function off(): AiConfigResult {
  return { ok: false, reason: "off", errors: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A field that is absent, null or undefined is treated the same: the default applies. */
function present(value: unknown): unknown {
  return value ?? undefined;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[-_]/gu, "");
}

/** An http or https address with no user name, password, query or fragment; null when it is not one. */
function httpUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.includes("?") || value.includes("#")) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  return url;
}

/** The address is this machine: localhost, any 127.x.x.x, or the IPv6 loopback. */
function isThisMachine(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  if (!/^127(\.\d{1,3}){3}$/u.test(hostname)) return false;
  return hostname.split(".").every((octet) => Number(octet) <= 255);
}

function wholeNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  name: string,
  errors: string[],
): number {
  const raw = present(value);
  if (raw === undefined) return fallback;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= min && raw <= max) return raw;
  errors.push(`${name} must be a whole number from ${min} to ${max}`);
  return fallback;
}

/** The notes language a file's `languages` list gives by default: its first entry when it is ar or en. */
function notesDefaultOf(languages: unknown): NotesLanguage {
  const first = Array.isArray(languages) ? languages[0] : undefined;
  return first === "ar" || first === "en" ? first : "en";
}

/** The `ai` block of the settings file at `file`. Off when there is no block or it is not enabled. */
export function readAiSettings(file: string): AiConfigResult {
  let data: unknown;
  try {
    data = parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { ok: false, reason: "invalid", errors: [UNREADABLE] };
  }
  if (!isRecord(data)) return off();
  return parseAiBlock(data.ai, notesDefaultOf(data.languages));
}

/** The same from an already parsed block; `defaultNotes` is used when `notes_in` is absent. */
export function parseAiBlock(block: unknown, defaultNotes: NotesLanguage): AiConfigResult {
  if (!isRecord(block) || block.enabled !== true) return off();
  const errors: string[] = [];

  const ifaceRaw = present(block.interface);
  const iface =
    ifaceRaw === "messages" || ifaceRaw === "chat" || ifaceRaw === "agent" ? ifaceRaw : null;
  if (iface === null) errors.push('interface must be "messages", "chat" or "agent"');

  const modelRaw = present(block.model);
  const model =
    typeof modelRaw === "string" &&
    modelRaw.length >= 1 &&
    modelRaw.length <= 100 &&
    !CONTROL_CHARACTER.test(modelRaw)
      ? modelRaw
      : null;
  if (model === null) {
    errors.push(
      "model must be the name the service gives the model: 1 to 100 characters, no control characters",
    );
  }

  const whereRaw = present(block.where);
  const where = whereRaw === "local" || whereRaw === "hosted" ? whereRaw : null;
  if (where === null) errors.push('where must be "local" or "hosted"');

  // The agent route sends nothing: an address would never be used, so it is refused; the https and
  // local-address rules apply to an address only, so none of them applies here.
  const baseRaw = present(block.base_url);
  let baseUrl: string | null = null;
  if (iface === "agent") {
    if (baseRaw !== undefined) {
      errors.push("with interface: agent Meyar sends nothing, so base_url is not used: remove it");
    }
  } else {
    const url = baseRaw === undefined ? null : httpUrl(baseRaw);
    if (url !== null) {
      baseUrl = url.toString().replace(/\/+$/u, "");
    } else if (baseRaw !== undefined) {
      errors.push(
        "base_url must be an http or https address with no user name, password, query or fragment",
      );
    } else if (iface === "chat") {
      errors.push("base_url is required for chat: the address of the model's service");
    }
    if (url !== null && where === "local" && !isThisMachine(url.hostname)) {
      errors.push("where: local is accepted only for an address on this machine");
    }
    if (url !== null && where === "hosted" && url.protocol !== "https:") {
      errors.push(
        "where: hosted needs an https base_url: pictures and the key must not travel in plain text",
      );
    }
    if (baseRaw === undefined && iface === "messages" && where === "local") {
      errors.push(
        "where: local with messages needs base_url: the address of the model on this machine",
      );
    }
  }

  // The agent route holds no key and needs none, whatever `where` says.
  const keyRaw = present(block.key_env);
  let keyEnv: string | null = null;
  if (iface === "agent") {
    if (keyRaw !== undefined) {
      errors.push("with interface: agent Meyar sends nothing, so key_env is not used: remove it");
    }
  } else {
    if (keyRaw !== undefined) {
      if (typeof keyRaw === "string" && KEY_ENV_NAME.test(keyRaw)) keyEnv = keyRaw;
      else errors.push("key_env must be the name of an environment variable");
    }
    if (where === "hosted" && keyRaw === undefined) {
      errors.push(
        "where: hosted needs key_env: the name of the environment variable that holds the key",
      );
    }
  }

  const maxImages = wholeNumber(
    block.max_images,
    AI_DEFAULTS.maxImages,
    1,
    500,
    "max_images",
    errors,
  );
  const maxMinutes = wholeNumber(
    block.max_minutes,
    AI_DEFAULTS.maxMinutes,
    1,
    60,
    "max_minutes",
    errors,
  );
  const maxImageKb = wholeNumber(
    block.max_image_kb,
    AI_DEFAULTS.maxImageKb,
    50,
    5000,
    "max_image_kb",
    errors,
  );

  const notesRaw = present(block.notes_in);
  let notesIn: NotesLanguage = defaultNotes;
  if (notesRaw === "ar" || notesRaw === "en") notesIn = notesRaw;
  else if (notesRaw !== undefined) errors.push('notes_in must be "ar" or "en"');

  // Names are checked last: a name is printed, so it is only ever shown for a field the file really has.
  let keyValueSeen = false;
  for (const name of Object.keys(block)) {
    if (SECRET_NAMES.has(normalizeName(name))) {
      if (!keyValueSeen) errors.push(KEY_VALUE_ERROR);
      keyValueSeen = true;
    } else if (!KNOWN_KEYS.has(name)) {
      errors.push(`unknown key "${name}"`);
    }
  }

  if (errors.length > 0 || iface === null || model === null || where === null) {
    return { ok: false, reason: "invalid", errors };
  }
  return {
    ok: true,
    settings: {
      enabled: true,
      interface: iface,
      model,
      where,
      baseUrl,
      keyEnv,
      maxImages,
      maxMinutes,
      maxImageKb,
      notesIn,
    },
  };
}

/** The key: the value of the variable `settings.keyEnv` names, or null when none is named or it is empty. */
export function keyFromEnv(
  settings: AiSettings,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (settings.keyEnv === null) return null;
  const value = env[settings.keyEnv];
  if (value === undefined || value.trim() === "") return null;
  return value;
}
