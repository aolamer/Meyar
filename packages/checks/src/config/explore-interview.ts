import fs from "node:fs";
import { isMap, parseDocument } from "yaml";
import { FileError } from "../files.js";
import { LANGUAGE_CODE } from "../profile.js";
import type { ExplorePreferences } from "../report/explore-file.js";
import { RunError } from "../scan/errors.js";
import type { Ask } from "./init.js";
import { loadConfig } from "./load.js";
import { type ExploreConfig, ExploreSchema } from "./schema.js";

const MAX_TRIES = 3;
const GROUP_ID = /^[a-z][a-z0-9_]*$/u;
const LINK_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;

type Parsed<T> = { value: T } | { error: string };

const list = (text: string): string[] =>
  text
    .split(/[\s,،]+/u)
    .map((part) => part.trim())
    .filter((part) => part !== "");

const words = (text: string): string[] =>
  text
    .trim()
    .split(/\s+/u)
    .filter((part) => part !== "");

async function askQuestion<T>(
  id: string,
  prompt: string,
  fallback: string,
  parse: (text: string) => Parsed<T>,
  ask: Ask,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const text = await ask(`${prompt} [${fallback}]: `);
    if (text === null) {
      throw new RunError(
        "invalid_options",
        "The questions were not answered, so nothing was saved and nothing was explored. Answer them in your own terminal, or give --defaults.",
      );
    }
    const parsed = parse(text.trim() === "" ? fallback : text);
    if ("value" in parsed) return parsed.value;
    if (attempt >= MAX_TRIES) {
      throw new RunError("invalid_options", `${id}: ${parsed.error}`);
    }
  }
}

function parseInterests(text: string, groups: readonly string[]): Parsed<string[]> {
  const parts = list(text).map((part) => part.toLowerCase());
  if (parts.length === 1 && parts[0] === "all") {
    if (groups.length === 0 || groups.length > 30) {
      return { error: "No rule groups are available to choose." };
    }
    return { value: [...groups] };
  }
  const unique = [...new Set(parts)];
  if (
    unique.length === 0 ||
    unique.length > 30 ||
    !unique.every((part) => GROUP_ID.test(part) && groups.includes(part))
  ) {
    return { error: `Choose from ${groups.join(", ")}, or all.` };
  }
  return { value: unique };
}

function parseLanguages(text: string): Parsed<string[]> {
  const codes = [...new Set(list(text).map((code) => code.toLowerCase()))];
  if (codes.length === 0 || codes.length > 10 || !codes.every((code) => LANGUAGE_CODE.test(code))) {
    return { error: "Give one to ten two-letter language codes such as ar en." };
  }
  return { value: codes };
}

function parseCart(text: string): Parsed<"yes" | "no"> {
  const value = text.trim().toLowerCase();
  if (["yes", "y", "نعم"].includes(value)) return { value: "yes" };
  if (["no", "n", "لا"].includes(value)) return { value: "no" };
  return { error: "Answer yes or no." };
}

function parseBudget(text: string): Parsed<{ pages: number; max_minutes: number }> {
  const parts = list(text);
  const pagesText = parts[0];
  const minutesText = parts[1];
  if (
    parts.length !== 2 ||
    pagesText === undefined ||
    minutesText === undefined ||
    !/^\d{1,4}$/u.test(pagesText) ||
    !/^\d{1,4}$/u.test(minutesText)
  ) {
    return {
      error: "Give two whole numbers: pages (1 to 200) and minutes (1 to 60), such as 30 10.",
    };
  }
  const pages = Number(pagesText);
  const maxMinutes = Number(minutesText);
  if (pages < 1 || pages > 200 || maxMinutes < 1 || maxMinutes > 60) {
    return { error: "Pages must be 1 to 200, and minutes 1 to 60." };
  }
  return { value: { pages, max_minutes: maxMinutes } };
}

function parseFirst(text: string): Parsed<string[]> {
  const parts = words(text);
  if (parts.length === 1 && parts[0]?.toLowerCase() === "none") return { value: [] };
  if (
    parts.length === 0 ||
    parts.length > 20 ||
    !parts.every((part) => part.length <= 500 && (part.startsWith("/") || LINK_SCHEME.test(part)))
  ) {
    return {
      error: "Give up to 20 paths starting with / or links (such as https://...), or none.",
    };
  }
  return { value: [...new Set(parts)] };
}

function parseNever(text: string): Parsed<string[]> {
  const parts = words(text);
  if (parts.length === 1 && parts[0]?.toLowerCase() === "none") return { value: [] };
  if (
    parts.length === 0 ||
    parts.length > 50 ||
    !parts.every((part) => part.startsWith("/") && part.length <= 300)
  ) {
    return { error: "Give up to 50 paths starting with /, or none." };
  }
  return { value: [...new Set(parts)] };
}

/** Asks the six first-run questions of `meyar explore` and returns the validated `explore:` block. */
export async function exploreInterview(
  defaults: ExplorePreferences,
  groups: readonly string[],
  ask: Ask,
): Promise<ExploreConfig> {
  const allGroups =
    groups.length > 0 &&
    groups.every((group) => defaults.interests.value.includes(group)) &&
    defaults.interests.value.every((group) => groups.includes(group));
  const defaultInterests =
    allGroups || defaults.interests.value.length === 0 ? "all" : defaults.interests.value.join(" ");
  const defaultLanguages =
    defaults.languages.value.length > 0 ? defaults.languages.value.join(" ") : "ar en";
  const defaultBudget = `${defaults.pages.value} ${defaults.max_minutes.value}`;
  const defaultFirst = defaults.first.value.length > 0 ? defaults.first.value.join(" ") : "none";
  const defaultNever = defaults.never.value.length > 0 ? defaults.never.value.join(" ") : "none";

  const interests = await askQuestion(
    "interests",
    `Which rule groups do you care about? (${groups.join(", ")}, or all)`,
    defaultInterests,
    (text) => parseInterests(text, groups),
    ask,
  );
  const languages = await askQuestion(
    "languages",
    "Which languages should be explored? (two-letter codes)",
    defaultLanguages,
    parseLanguages,
    ask,
  );
  const cart = await askQuestion(
    "cart",
    "May a later exploration walk journeys that add to the cart? (yes/no)",
    defaults.cart.value,
    parseCart,
    ask,
  );
  const budget = await askQuestion(
    "pages",
    "Page budget (1-200) and time cap in minutes (1-60)",
    defaultBudget,
    parseBudget,
    ask,
  );
  const first = await askQuestion(
    "first",
    "Pages to open first (paths or links, up to 20, or none)",
    defaultFirst,
    parseFirst,
    ask,
  );
  const never = await askQuestion(
    "never",
    "Pages never to open (paths starting with /, up to 50, or none)",
    defaultNever,
    parseNever,
    ask,
  );

  return ExploreSchema.parse({
    interests,
    languages,
    cart,
    pages: budget.pages,
    max_minutes: budget.max_minutes,
    first,
    never,
  });
}

/** Writes the `explore:` block into an existing `meyar.config.yaml`, keeping its comments and key order. */
export function writeExploreBlock(file: string, block: ExploreConfig): void {
  const valid = ExploreSchema.parse(block);
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(valid)) {
    if (value !== undefined) clean[key] = value;
  }
  loadConfig(file);
  const doc = parseDocument(fs.readFileSync(file, "utf8"), { uniqueKeys: true });
  if (!isMap(doc.contents)) {
    throw new FileError({ file, line: 1, message: "The config file is not a YAML mapping" });
  }
  doc.set("explore", doc.createNode(clean));
  fs.writeFileSync(file, doc.toString({ lineWidth: 0 }));
}
