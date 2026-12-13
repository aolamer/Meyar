import { stringify } from "yaml";
import {
  AVAILABLE_MODES,
  CUSTOMER_TYPES,
  type CustomerType,
  MODES,
  type Mode,
  STAGES,
  type Stage,
} from "../profile.js";
import { RunError } from "../scan/errors.js";
import { type Detected, environmentOf } from "./detect.js";
import { type ConfigFile, ConfigFileSchema, KNOWN_PAYMENT_METHODS } from "./schema.js";

/** What `meyar init` asks, at most. The audit permission confirmation is a consent, not a question. */
export const MAX_QUESTIONS = 9;

/** What the developer may answer when asked which backend a mobile-app run may use. */
export type AppAnswer = "test" | "read_only" | "full";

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
  /** Audit mode: the developer confirmed they own the store or may test it. */
  readonly permissionConfirmed: boolean;
}

export type Preset = Partial<Answers>;
type AnswerKey = Exclude<keyof Answers, "permissionConfirmed">;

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

export const QUESTIONS: readonly Question[] = [
  {
    id: "mode",
    option: "--mode <builder|audit>",
    prompt: "Which mode? builder tests your own project, audit tests a store you own or may test",
    choices: MODES,
    defaultText: () => "builder",
    parse: oneOf(MODES, "one mode"),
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
      detected.countries.length > 0 ? detected.countries.join(" ") : "SA",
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
    prompt: "Which languages does the store speak? (two-letter codes)",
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

/**
 * The app question of contract production-runs.md section 7, asked last. It has no default: the
 * line shows no bracketed default, an empty answer asks again, and an unknown word stops the
 * interview. It is asked only when the project holds an app and there is somebody to ask.
 */
const APP_CHOICES: readonly AppAnswer[] = ["test", "read_only", "full"];
const APPS_PROMPT =
  "When Meyar tests your mobile app, which backend may it use? test (a test backend only), read_only (also production, looking only) or full (also production, with the journeys you approve)";
const APPS_OPTION = "--apps <test|read_only|full>";
const APPS_ERROR = "choose test, read_only or full.";

/** What an interview nobody could finish says: the open questions, each with the option that answers it. */
function unanswered(open: readonly Pick<Question, "prompt" | "option">[]): RunError {
  return new RunError(
    "invalid_options",
    [
      "Nobody answered, so nothing was written. Still open:",
      ...open.map((question) => `  ${question.option}\n      ${question.prompt}`),
      "Give the answers as these options, or run meyar init in your own terminal. Add --defaults to take the default of every question left.",
    ].join("\n"),
  );
}

/**
 * The answers for a project: a preset value is never asked about, and with no `ask` (--defaults) every other
 * question takes its default. An `ask` that answers null has nobody behind it: the interview stops there, and no
 * default is taken for a question nobody saw (spec 010, FR-001, FR-002). Nothing here reads or writes a file.
 */
export async function interview(
  detected: Detected,
  preset: Preset,
  ask: Ask | null,
): Promise<Answers> {
  const answers: Record<string, unknown> = {};
  const appsAsked = preset.apps === undefined && detected.hasApp;
  const stillOpen = (): RunError =>
    unanswered([
      ...QUESTIONS.filter(({ id }) => answers[id] === undefined && preset[id] === undefined),
      ...(appsAsked ? [{ option: APPS_OPTION, prompt: APPS_PROMPT }] : []),
    ]);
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
  const givenApps = preset.apps;
  if (givenApps !== undefined) {
    answers.apps = givenApps;
  } else if (appsAsked && ask !== null) {
    for (let attempt = 1; ; attempt += 1) {
      const reply = await ask(`${APPS_PROMPT}: `);
      if (reply === null) throw stillOpen();
      const word = reply.trim().toLowerCase();
      if ((APP_CHOICES as readonly string[]).includes(word)) {
        answers.apps = word as AppAnswer;
        break;
      }
      if (attempt >= MAX_TRIES) {
        throw new RunError("invalid_options", `apps: ${APPS_ERROR}`);
      }
    }
  }
  let permissionConfirmed = preset.permissionConfirmed ?? false;
  if (answers.mode === "audit" && !permissionConfirmed && ask !== null) {
    const reply = await ask(
      "Meyar visits the store like a shopper but never buys. Do you own this store or have permission to test it? (yes/no) [no]: ",
    );
    permissionConfirmed = ["yes", "y", "نعم"].includes((reply ?? "").trim().toLowerCase());
  }
  return { ...(answers as unknown as Omit<Answers, "permissionConfirmed">), permissionConfirmed };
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
    scope: "all",
    ...(answers.mode === "audit" ? { permission: { confirmed: today } } : {}),
    ...(answers.apps == null
      ? {}
      : { apps: { production: answers.apps === "test" ? ("none" as const) : answers.apps } }),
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
