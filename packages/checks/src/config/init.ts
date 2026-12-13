import { stringify } from "yaml";
import type { Area } from "../pack/areas.js";
import {
  AVAILABLE_MODES,
  CUSTOMER_TYPES,
  type CustomerType,
  type Mode,
  STAGES,
  type Stage,
} from "../profile.js";
import { RunError } from "../scan/errors.js";
import { type Detected, environmentOf } from "./detect.js";
import {
  type ConfigFile,
  ConfigFileSchema,
  KNOWN_PAYMENT_METHODS,
  type UnconfirmedField,
} from "./schema.js";

/**
 * What `meyar init` asks, at most: the eight questions of QUESTIONS, the scope question, and the app
 * question when the project holds an app. The audit permission confirmation is a consent, not a question.
 */
export const MAX_QUESTIONS = 10;

/** What the developer may answer when asked which backend a mobile-app run may use. */
export type AppAnswer = "test" | "read_only" | "full";

/** What a plain run checks: every rule, or the ids of areas (the part of a rule id before the dot). */
export type ScopeAnswer = "all" | readonly string[];

export interface Answers {
  readonly mode: Mode;
  /** Where the project runs, for example a local development server. */
  readonly url: string | null;
  readonly countries: readonly string[];
  readonly customerType: CustomerType;
  readonly languages: readonly string[];
  readonly paymentMethods: readonly string[];
  readonly stage: Stage;
  readonly vatRegistered: boolean;
  /**
   * Which backend a mobile-app run may use, asked only when the project holds an app. Absent when
   * the question was never asked or answered; `test` is written to the config as `none`.
   */
  readonly apps?: AppAnswer | null;
  /**
   * What a plain run checks. Null when nobody chose (--defaults): the file then has no scope, and a
   * plain run asks what to check.
   */
  readonly scope?: ScopeAnswer | null;
  /** The facts that took a default because nobody answered (--defaults), by their names in the file. */
  readonly unconfirmed?: readonly UnconfirmedField[];
  /** Audit mode: the developer confirmed they own the store or may test it. */
  readonly permissionConfirmed: boolean;
}

/** What an option gave. A scope given as an option is always a value, never null. */
export type Preset = Partial<Omit<Answers, "unconfirmed" | "scope">> & {
  readonly scope?: ScopeAnswer;
};
type AnswerKey = Exclude<keyof Answers, "permissionConfirmed" | "unconfirmed">;

/** The areas of the bundled packs that serve these countries. init.ts never loads a pack itself. */
export type AreasOf = (countries: readonly string[]) => readonly Area[];
const noAreas: AreasOf = () => [];

interface Question {
  readonly id: AnswerKey;
  /** The option of `meyar init` that answers it, as it is typed. */
  readonly option: string;
  readonly prompt: string;
  readonly choices?: readonly string[];
  /** The default, written the way the developer would type it. */
  readonly defaultText: (detected: Detected, so: Preset) => string;
  /** The value of the text, or a message saying what is wrong with it. */
  readonly parse: (text: string) => { value: unknown } | { error: string };
}

const list = (text: string): string[] =>
  text
    .split(/[\s,،]+/u)
    .map((part) => part.trim())
    .filter((part) => part !== "");

function oneOf<T extends string>(choices: readonly T[], what: string) {
  return (text: string): { value: T } | { error: string } => {
    const value = text.trim().toLowerCase();
    return (choices as readonly string[]).includes(value)
      ? { value: value as T }
      : { error: `Choose ${what}: ${choices.join(", ")}.` };
  };
}

/** The country a project is taken for when nothing was detected. */
const DEFAULT_COUNTRY = "SA";

export const QUESTIONS: readonly Question[] = [
  {
    id: "mode",
    option: "--mode <builder|audit>",
    prompt: "Which mode? builder tests your own project, audit tests a store you own or may test",
    choices: AVAILABLE_MODES,
    defaultText: () => "builder",
    parse: oneOf(AVAILABLE_MODES, "one mode"),
  },
  {
    id: "url",
    option: "--url <address>",
    prompt: "Where does the project run? (an address; leave empty to give it to each run)",
    defaultText: (detected) => detected.devUrl ?? "",
    parse: (text) => {
      const trimmed = text.trim();
      if (trimmed === "") return { value: null };
      try {
        const url = new URL(trimmed);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("scheme");
        if (url.username !== "" || url.password !== "") throw new Error("credentials");
        return { value: url.href };
      } catch {
        return {
          error: "Give an address that starts with http:// or https:// and has no user name.",
        };
      }
    },
  },
  {
    id: "countries",
    option: "--country <code>",
    prompt: "Which countries do you sell to? (two-letter codes)",
    defaultText: (detected) =>
      detected.countries.length > 0 ? detected.countries.join(" ") : DEFAULT_COUNTRY,
    parse: (text) => {
      const codes = list(text).map((code) => code.toUpperCase());
      return codes.length > 0 && codes.every((code) => /^[A-Z]{2}$/u.test(code))
        ? { value: [...new Set(codes)] }
        : { error: "Give one or more two-letter country codes such as SA." };
    },
  },
  {
    id: "customerType",
    option: "--customer <b2c|b2b|both>",
    prompt: "Who buys? b2c is consumers, b2b is businesses",
    choices: CUSTOMER_TYPES,
    defaultText: () => "b2c",
    parse: oneOf(CUSTOMER_TYPES, "one"),
  },
  {
    id: "languages",
    option: "--language <code>",
    prompt: "Which languages does the store speak, the main one first? (two-letter codes)",
    defaultText: (detected) =>
      detected.languages.length > 0 ? detected.languages.join(" ") : "ar en",
    parse: (text) => {
      const codes = list(text).map((code) => code.toLowerCase());
      return codes.length > 0 && codes.every((code) => /^[a-z]{2}$/u.test(code))
        ? { value: [...new Set(codes)] }
        : { error: "Give one or more two-letter language codes such as ar en." };
    },
  },
  {
    id: "paymentMethods",
    option: "--payment <name>",
    prompt: `Which payment methods does it offer? (${KNOWN_PAYMENT_METHODS.join(", ")})`,
    defaultText: (detected) => detected.paymentMethods.join(" "),
    parse: (text) => {
      const ids = list(text).map((id) => id.toLowerCase());
      return ids.every((id) => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(id))
        ? { value: [...new Set(ids)] }
        : { error: "Give payment method names such as mada apple-pay cod." };
    },
  },
  {
    id: "stage",
    option: "--stage <prototype|pre_launch|live>",
    prompt: "Which stage is the project at? prototype, pre_launch or live",
    choices: STAGES,
    defaultText: (_detected, so) => (so.mode === "audit" ? "live" : "pre_launch"),
    parse: oneOf(STAGES, "one stage"),
  },
  {
    id: "vatRegistered",
    option: "--vat-registered <yes|no>",
    prompt: "Is the business registered for VAT? (yes or no)",
    choices: ["yes", "no"],
    defaultText: (detected) => (detected.vatNumberFound ? "yes" : "no"),
    parse: (text) => {
      const value = text.trim().toLowerCase();
      if (["yes", "y", "نعم"].includes(value)) return { value: true };
      if (["no", "n", "لا"].includes(value)) return { value: false };
      return { error: "Answer yes or no." };
    },
  },
];

/** Asks one question. Null when nobody can answer: an empty text is a person taking the default shown. */
export type Ask = (prompt: string) => Promise<string | null>;

const MAX_TRIES = 3;

/** The name each question's fact has under `unconfirmed` in the config file. */
const UNCONFIRMED_NAME: Partial<Record<AnswerKey, UnconfirmedField>> = {
  mode: "mode",
  url: "url",
  countries: "countries",
  customerType: "customer_type",
  languages: "languages",
  paymentMethods: "payment_methods",
  stage: "stage",
  vatRegistered: "vat_registered",
};

/** The field of Detected whose labels give the reason for a question's suggestion. */
const EVIDENCE_OF: Partial<Record<AnswerKey, string>> = {
  url: "devUrl",
  countries: "countries",
  languages: "languages",
  paymentMethods: "paymentMethods",
  vatRegistered: "vat",
};

const SCOPE_OPTION = "--scope <all|later|area ...>";

/** The answer that leaves the choice open: the profile gets no scope, and each run asks or lists. */
const SCOPE_LATER = "later";

const SCOPE_NONE = "none: answer all";

/**
 * The scope question is asked after the countries, because its areas are those of the bundled packs
 * that serve them. It has no default: an empty line asks again, as the app question does.
 */
function scopePrompt(areas: readonly Area[]): string {
  if (areas.length === 0) return "What should a plain meyar run check? all, or later";
  const named = areas.map((area) => `${area.id} (${area.title.en})`).join(", ");
  return `What should a plain meyar run check? all, later (each run then asks), or some areas: ${named}`;
}

/** Reads the answer to scope: all, later (null), or one or more area ids. An unknown id is named with the known ones. */
function parseScope(areas: readonly Area[]) {
  const known = areas.map((area) => area.id);
  return (text: string): { value: ScopeAnswer | null } | { error: string } => {
    const ids = list(text).map((id) => id.toLowerCase());
    const knownText = known.length > 0 ? known.join(", ") : SCOPE_NONE;
    if (ids.length === 0)
      return { error: `Give all, later, or one or more area ids: ${knownText}.` };
    if (ids.includes("all")) {
      return ids.length === 1 ? { value: "all" } : { error: "all goes alone, with no area." };
    }
    if (ids.includes(SCOPE_LATER)) {
      return ids.length === 1 ? { value: null } : { error: "later goes alone, with no area." };
    }
    const unknown = ids.filter((id) => !known.includes(id));
    if (unknown.length > 0) {
      return { error: `Unknown area ${unknown.join(", ")}. The known areas are: ${knownText}.` };
    }
    return { value: [...new Set(ids)] };
  };
}

/** A scope given as an option is checked as an answer is, before anything is asked. */
function checkedScope(given: ScopeAnswer, areas: readonly Area[]): ScopeAnswer | null {
  const parsed = parseScope(areas)(given === "all" ? "all" : given.join(" "));
  if ("error" in parsed) throw new RunError("invalid_options", `--scope: ${parsed.error}`);
  return parsed.value;
}

const APP_CHOICES: readonly AppAnswer[] = ["test", "read_only", "full"];
const APPS_PROMPT =
  "When Meyar tests your mobile app, which backend may it use? test (a test backend only), read_only (also production, looking only) or full (also production, with the journeys you approve)";
const APPS_OPTION = "--apps <test|read_only|full>";
const APPS_ERROR = "choose test, read_only or full.";

function parseApps(text: string): { value: AppAnswer } | { error: string } {
  const word = text.trim().toLowerCase();
  return (APP_CHOICES as readonly string[]).includes(word)
    ? { value: word as AppAnswer }
    : { error: APPS_ERROR };
}

/** The audit consent: a yes or no the developer gives, never an agent. */
const AUDIT_QUESTION =
  "Meyar visits the store like a shopper but never buys. Do you own this store or have permission to test it?";
const AUDIT_OPTION = "--confirm-permission";

/** A question still open, as `meyar init --questions` lists it. Names are the answers' keys. */
export interface OpenQuestion {
  readonly id: string;
  readonly question: string;
  readonly choices: readonly string[] | null;
  /** The value the question would take if answered by default, or null when there is none to suggest. */
  readonly suggestion: string | null;
  /** The detected evidence behind the suggestion; null when nothing was detected. */
  readonly why: string | null;
  /** The option of `meyar init` that answers it. */
  readonly option: string;
  /** The condition under which the question applies, or null when it always does. */
  readonly when: string | null;
}

/** Asks until the answer parses. An empty or unknown answer asks again; MAX_TRIES of them stop the interview. */
async function askUntil<T>(
  ask: Ask,
  prompt: string,
  parse: (text: string) => { value: T } | { error: string },
  stillOpen: () => RunError,
  label: string,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const reply = await ask(prompt);
    if (reply === null) throw stillOpen();
    const parsed = parse(reply);
    if ("value" in parsed) return parsed.value;
    if (attempt >= MAX_TRIES) throw new RunError("invalid_options", `${label}: ${parsed.error}`);
  }
}

/** An option gave this answer. */
function givenBy(preset: Preset, id: string): boolean {
  return preset[id as keyof Preset] !== undefined;
}

function countriesOf(detected: Detected, preset: Preset): readonly string[] {
  if (preset.countries !== undefined) return preset.countries;
  return detected.countries.length > 0 ? detected.countries : [DEFAULT_COUNTRY];
}

/** The suggestion a question has, and the detected evidence that gives its reason. */
function suggestionOf(
  question: Question,
  detected: Detected,
  preset: Preset,
): { suggestion: string | null; why: string | null } {
  const text = question.defaultText(detected, preset);
  const field = EVIDENCE_OF[question.id];
  const labels: readonly string[] | undefined =
    field === undefined ? undefined : detected.evidence[field];
  const why =
    labels !== undefined && labels.length > 0
      ? labels.join("; ")
      : question.id === "vatRegistered" && detected.filesScanned > 0
        ? "no VAT number found in the project"
        : null;
  return { suggestion: text === "" ? null : text, why };
}

/**
 * The questions still open, in the order they are asked: the eight of QUESTIONS, scope, the app question
 * when the project holds an app, and the audit consent last. `given` tells which answers are already known.
 */
function describeOpen(
  detected: Detected,
  preset: Preset,
  areas: readonly Area[],
  given: (id: string) => boolean,
): OpenQuestion[] {
  const open: OpenQuestion[] = [];
  for (const question of QUESTIONS) {
    if (given(question.id)) continue;
    const { suggestion, why } = suggestionOf(question, detected, preset);
    open.push({
      id: question.id,
      question: question.prompt,
      choices: question.choices === undefined ? null : [...question.choices],
      suggestion,
      why,
      option: question.option,
      when: null,
    });
  }
  if (!given("scope")) {
    open.push({
      id: "scope",
      question: scopePrompt(areas),
      choices: ["all", SCOPE_LATER, ...areas.map((area) => area.id)],
      suggestion: null,
      why: null,
      option: SCOPE_OPTION,
      when: null,
    });
  }
  if (detected.hasApp && !given("apps")) {
    open.push({
      id: "apps",
      question: APPS_PROMPT,
      choices: [...APP_CHOICES],
      suggestion: null,
      why: null,
      option: APPS_OPTION,
      when: null,
    });
  }
  // The permission is an audit's. Once the mode is known to be another, it is no open question.
  if (!given("permissionConfirmed") && (preset.mode === undefined || preset.mode === "audit")) {
    open.push({
      id: "permissionConfirmed",
      question: `${AUDIT_QUESTION} Only the developer can give this; an agent must not answer it.`,
      choices: null,
      suggestion: null,
      why: null,
      option: AUDIT_OPTION,
      when: "mode is audit",
    });
  }
  return open;
}

/**
 * The questions `meyar init` would ask for this project, with the options that answer them. Nothing is
 * asked and nothing is read from a file: an option given in `preset` is left out.
 */
export function openQuestions(
  detected: Detected,
  preset: Preset,
  areasOf: AreasOf = noAreas,
): OpenQuestion[] {
  const areas = areasOf(countriesOf(detected, preset));
  if (preset.scope !== undefined) checkedScope(preset.scope, areas);
  return describeOpen(detected, preset, areas, (id) => givenBy(preset, id));
}

/** The open questions as text, for a person or an agent reading the terminal. Writes nothing. */
export function questionsText(open: readonly OpenQuestion[]): string {
  if (open.length === 0) {
    return "Nothing is open: every question is answered by an option. Run meyar init to write the file.\n";
  }
  const blocks = open.map((question) => {
    const lines = [question.question];
    if (question.choices !== null) lines.push(`  choices: ${question.choices.join(", ")}`);
    if (question.suggestion !== null) {
      const reason = question.why === null ? "Meyar's default, nothing was detected" : question.why;
      lines.push(`  suggested: ${question.suggestion} (${reason})`);
    }
    if (question.when !== null) lines.push(`  only when: ${question.when}`);
    lines.push(`  answer with: ${question.option}`);
    return lines.join("\n");
  });
  return `Still open: ${open.length}. Nothing is written by --questions.\n\n${blocks.join("\n\n")}\n`;
}

/** What an interview nobody could finish says: the open questions, each with the option that answers it. */
function unanswered(open: readonly OpenQuestion[]): RunError {
  return new RunError(
    "invalid_options",
    [
      "Nobody answered, so nothing was written. Still open:",
      ...open.map((question) => `  ${question.option}\n      ${question.question}`),
      "Give the answers as these options, or run meyar init in your own terminal. Add --defaults to take the default of every question left.",
    ].join("\n"),
  );
}

/**
 * The answers for a project: a preset value is never asked about, and with no `ask` (--defaults) every other
 * question takes its default and is recorded as unconfirmed, and scope is not chosen at all. An `ask` that
 * answers null has nobody behind it: the interview stops there, and no default is taken for a question nobody
 * saw (spec 010, FR-001, FR-002). Nothing here reads or writes a file.
 */
export async function interview(
  detected: Detected,
  preset: Preset,
  ask: Ask | null,
  areasOf: AreasOf = noAreas,
): Promise<Answers> {
  const answers: Record<string, unknown> = {};
  const unconfirmed: UnconfirmedField[] = [];
  const areasNow = (): readonly Area[] =>
    areasOf(
      answers.countries === undefined
        ? countriesOf(detected, preset)
        : (answers.countries as readonly string[]),
    );
  const stillOpen = (): RunError =>
    unanswered(
      describeOpen(
        detected,
        preset,
        areasNow(),
        (id) => answers[id] !== undefined || givenBy(preset, id),
      ),
    );
  for (const question of QUESTIONS) {
    const given = preset[question.id];
    if (given !== undefined) {
      answers[question.id] = given;
      continue;
    }
    const fallback = question.defaultText(detected, answers as Preset);
    const parsedDefault = question.parse(fallback);
    if (ask === null) {
      if ("error" in parsedDefault) throw new RunError("invalid_options", "No usable default");
      answers[question.id] = parsedDefault.value;
      const name = UNCONFIRMED_NAME[question.id];
      if (name !== undefined) unconfirmed.push(name);
      continue;
    }
    const choices = question.choices === undefined ? "" : ` (${question.choices.join("/")})`;
    for (let attempt = 1; ; attempt += 1) {
      const text = await ask(`${question.prompt}${choices} [${fallback}]: `);
      if (text === null) throw stillOpen();
      const parsed = question.parse(text.trim() === "" ? fallback : text);
      if ("value" in parsed) {
        answers[question.id] = parsed.value;
        break;
      }
      if (attempt >= MAX_TRIES) {
        throw new RunError("invalid_options", `${question.id}: ${parsed.error}`);
      }
    }
  }
  let scope: ScopeAnswer | null = null;
  if (preset.scope !== undefined) {
    scope = checkedScope(preset.scope, areasNow());
  } else if (ask !== null) {
    scope = await askUntil(
      ask,
      `${scopePrompt(areasNow())}: `,
      parseScope(areasNow()),
      stillOpen,
      "scope",
    );
  }
  if (preset.apps !== undefined) {
    answers.apps = preset.apps;
  } else if (detected.hasApp && ask !== null) {
    answers.apps = await askUntil(ask, `${APPS_PROMPT}: `, parseApps, stillOpen, "apps");
  }
  let permissionConfirmed = preset.permissionConfirmed ?? false;
  if (answers.mode === "audit" && !permissionConfirmed && ask !== null) {
    const reply = await ask(`${AUDIT_QUESTION} (yes/no) [no]: `);
    permissionConfirmed = ["yes", "y", "نعم"].includes((reply ?? "").trim().toLowerCase());
  }
  return {
    ...(answers as unknown as Omit<Answers, "permissionConfirmed" | "scope" | "unconfirmed">),
    scope,
    unconfirmed,
    permissionConfirmed,
  };
}

/** The config file an interview's answers make. An audit with no permission is refused here. */
export function buildConfig(answers: Answers, today: string): ConfigFile {
  if (answers.mode === "audit" && !answers.permissionConfirmed) {
    throw new RunError(
      "invalid_options",
      "Audit mode needs your confirmation that you own the store or have permission to test it",
    );
  }
  const config: ConfigFile = {
    version: 1,
    mode: answers.mode,
    ...(answers.url === null
      ? {}
      : { target: { url: answers.url, environment: environmentOf(answers.url) } }),
    project: { business_type: "store", customer_type: answers.customerType },
    countries: [...answers.countries],
    languages: [...answers.languages],
    payment_methods: [...answers.paymentMethods],
    stage: answers.stage,
    flags: answers.vatRegistered ? ["vat_registered"] : [],
    ...(answers.scope == null
      ? {}
      : { scope: answers.scope === "all" ? ("all" as const) : [...answers.scope] }),
    ...(answers.mode === "audit" ? { permission: { confirmed: today } } : {}),
    ...(answers.apps == null
      ? {}
      : { apps: { production: answers.apps === "test" ? ("none" as const) : answers.apps } }),
    // Always written, even when empty: a file with no facts unconfirmed is then told from an older file (FR-005).
    unconfirmed: [...(answers.unconfirmed ?? [])],
  };
  return ConfigFileSchema.parse(config);
}

const HEADER = `# Meyar project profile. Every report states it, and rules are chosen by it.
# Edit it by hand, or run \`meyar init --force\` to ask again.
# mode: builder | audit | research (monitor is coming soon; it is only recorded; research runs with \`meyar research <address>\`, not \`meyar run\`).
# flags are facts you declare, such as vat_registered; Meyar never guesses them from a store.
`;

/** The text of the config file, with what was detected as comments (short labels, never file content). */
export function renderConfig(config: ConfigFile, detected: Detected | null): string {
  const notes: string[] = [];
  if (detected !== null && detected.filesScanned > 0) {
    notes.push(`# Detected from ${detected.filesScanned} project files:`);
    for (const [field, labels] of Object.entries(detected.evidence)) {
      notes.push(`#   ${field}: ${labels.join("; ")}`);
    }
  }
  const comingSoon =
    config.mode === "monitor"
      ? "# monitor mode is coming soon: it is recorded here and `meyar run` does not support it yet.\n"
      : config.mode === "research"
        ? "# research mode visits a public site you do not own with `meyar research <address>`; `meyar run` does not run it.\n"
        : "";
  return `${HEADER}${notes.join("\n")}${notes.length > 0 ? "\n" : ""}${comingSoon}\n${stringify(config, { lineWidth: 0 })}`;
}

export function isModeAvailable(mode: Mode): boolean {
  return AVAILABLE_MODES.includes(mode);
}
