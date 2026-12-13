import fs from "node:fs";
import path from "node:path";
import { closestNames } from "../closest.js";
import { DEFAULT_CONFIG_FILE } from "../config/load.js";
import type { ConfigFile } from "../config/schema.js";
import {
  TEST_ORDER_DAYS,
  type TestOrderConfirmation,
  testOrderConfirmation,
} from "../config/watch.js";
import { entryStepsBeside } from "../entry/load.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import type { Profile } from "../profile.js";
import { type Bilingual, REASON_TEXT } from "../report/text.js";
import { walkToHandover } from "../run/handover.js";
import type { RunTracking } from "../run/run.js";
import {
  loadScenarios,
  type RunnableScenario,
  requireApproved,
  requireRunnable,
  type Scenario,
} from "../run/scenario.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import type { TrackingPlan } from "../signals/plan.js";
import { SignalRecorder } from "../signals/recorder.js";
import { WebSignals } from "../signals/web.js";
import { judgeWatched, type OrderOutcome, watchedNames } from "../watch/judge.js";
import {
  WATCHED_DIR,
  type WatchedFacts,
  type WatchedWhere,
  watchedExitCode,
  watchedReport,
  watchedText,
  writeWatched,
} from "../watch/report.js";
import { openWatchSession, WATCH_MINUTES, type WatchSession } from "../watch/session.js";
import type { WatchArgs } from "./args.js";
import type { Io } from "./io.js";
import { NO_PROFILE_NOTICE, resolveProject } from "./resolve.js";
import { planForRun } from "./run-plan.js";

// Spec 010 (US8, FR-058 to FR-066, W-S1 to W-S8): `meyar watch`. Meyar walks an approved journey to the payment step, or
// opens the store at its first page, and then hands the window to the person, who places the order. Every refusal comes
// before a page opens and before the question; the question is asked in the terminal each time.

/** The clock and the terminal, as a test passes them. The command line sets none of them (W-S3). */
export interface WatchCommandDeps {
  /** The date (YYYY-MM-DD, UTC) the confirmation is read against; tests set it. */
  readonly today?: string;
  /** True when a person types in a terminal. */
  readonly interactive?: boolean;
  /** True when a screen is there; absent on Linux means DISPLAY or WAYLAND_DISPLAY is set. */
  readonly hasScreen?: boolean;
  /** Whether the window is shown: true by default, so a person sees it. Tests pass false. */
  readonly headed?: boolean;
  /** Tests only: extra launch arguments for the window's browser. */
  readonly launchArgs?: readonly string[];
  readonly version: string;
}

/** The question asked each time, in English with the Arabic line under it. */
const QUESTION = {
  journey: {
    en: "Meyar walks to the payment step, then you place the order. Does this store take test orders only? (yes/no)",
    ar: "يصل معيار إلى خطوة الدفع، ثم تضع أنت الطلب. هل يقبل هذا المتجر طلبات الاختبار فقط؟ (نعم/لا)",
  },
  firstPage: {
    en: "Meyar opens the store, then hands you the window. Does this store take test orders only? (yes/no)",
    ar: "يفتح معيار المتجر، ثم يسلّم إليك النافذة. هل يقبل هذا المتجر طلبات الاختبار فقط؟ (نعم/لا)",
  },
} as const;

/** The question asked when the window closes. */
const CONFIRMED_QUESTION = {
  en: "Did the store confirm the order? (yes/no)",
  ar: "هل أكّد المتجر الطلب؟ (نعم/لا)",
} as const;

const REFUSED_REASON: Record<"live" | "audit" | "research", string> = {
  live: "this is your live store, and a watched window never opens on one",
  audit: "the profile is in audit mode, and a watched window never opens in audit",
  research: "the profile is in research mode, and a watched window never opens in research",
};

/** Every refusal, in the order the command checks them. Each names what to do. */
function refuse(message: string): never {
  throw new RunError("invalid_options", message);
}

/** Why the confirmation does not let a window open, in words that say what to do; null when it does. */
function confirmationProblem(confirmation: TestOrderConfirmation, today: string): string | null {
  const renew = `watch: { confirmed_test_orders: ${today} }`;
  switch (confirmation.state) {
    case "missing":
      return `No watched window opens without a confirmation. Add to meyar.config.yaml, once you have checked that this store takes test orders only: ${renew}`;
    case "refused":
      return `No watched window opens here: ${REFUSED_REASON[confirmation.reason]}. Nothing was opened.`;
    case "future":
      return `The confirmation date ${confirmation.date} is in the future. Write today's date instead: ${renew}`;
    case "expired":
      return `The confirmation of ${confirmation.date} is older than ${TEST_ORDER_DAYS} days. Confirm again with: ${renew}`;
    case "confirmed":
      return null;
  }
}

/** The host of an address, lower-cased, or null when it is not an address. */
function hostOf(address: string): string | null {
  try {
    return new URL(address).host.toLowerCase();
  } catch {
    return null;
  }
}

/** True when a screen can show a window: on Linux one of the display variables is set; elsewhere always. */
function screenThere(deps: WatchCommandDeps): boolean {
  if (deps.hasScreen !== undefined) return deps.hasScreen;
  if (process.platform !== "linux") return true;
  return (process.env.DISPLAY ?? "") !== "" || (process.env.WAYLAND_DISPLAY ?? "") !== "";
}

/** The answer to a yes/no question: `y`, `yes` and `نعم` are yes; anything else, an empty line included, is no. */
function isYes(answer: string | null): boolean {
  if (answer === null) return false;
  const word = answer.trim().toLowerCase();
  return word === "y" || word === "yes" || word === "نعم";
}

/** The answer after the window closed: yes, no, or nothing that counts as either. */
function wordOf(answer: string | null): "yes" | "no" | "not_answered" {
  if (answer === null) return "not_answered";
  const word = answer.trim().toLowerCase();
  if (word === "y" || word === "yes" || word === "نعم") return "yes";
  if (word === "n" || word === "no" || word === "لا") return "no";
  return "not_answered";
}

/** The reason a step stopped, in English, from the words a run uses; the code itself when none is written. */
function reasonEnglish(reason: string): string {
  const known = (REASON_TEXT as Record<string, Bilingual | undefined>)[reason];
  return known === undefined ? reason : known.en;
}

/** The plan's events' planned parameters, as the recorder keeps them in memory (run.ts reads them the same way). */
function plannedParamsOf(
  plan: TrackingPlan,
): (platform: string, name: string) => readonly string[] {
  return (platform, name) => [
    ...new Set(
      plan.events
        .filter((event) => event.name === name && (event.platform ?? platform) === platform)
        .flatMap((event) => Object.keys(event.params)),
    ),
  ];
}

/** The journeys of the file, or none when the file is not there (a window at the first page needs none). */
function journeysOf(file: string): Scenario[] {
  return fs.existsSync(file) ? loadScenarios(file, "web") : [];
}

/** The journey's title and id as the report holds them. */
function journeyFacts(scenario: Scenario | null): WatchedFacts["journey"] {
  return scenario === null ? null : { id: scenario.id, title: scenario.title };
}

/** The lines the window's visit is written with, in English and Arabic. */
function turnLines(options: {
  readonly journey: string | null;
  readonly minutes: number;
  readonly where: WatchedWhere;
}): { readonly en: string[]; readonly ar: string[] } {
  const en = [
    "It is your turn. Meyar is watching this window and presses nothing: place the order in it.",
    options.journey === null
      ? "Meyar opened the store at its first page."
      : `Meyar walked the journey ${options.journey}.`,
    "Once the store confirms the order, stay on that page for a few seconds: its events are sent there.",
    "Closing the window or pressing Ctrl+C ends the watch.",
    `The window closes by itself after ${options.minutes} minutes.`,
  ];
  const ar = [
    "دورك الآن. معيار يراقب هذه النافذة ولا يضغط شيئًا: ضع الطلب فيها.",
    options.journey === null
      ? "فتح معيار المتجر عند صفحته الأولى."
      : `سار معيار في الرحلة ${options.journey}.`,
    "بعد أن يؤكد المتجر الطلب، ابقَ في تلك الصفحة ثوانيَ قليلة: فمنها تُرسل أحداث الطلب.",
    "إغلاق النافذة أو الضغط على Ctrl+C ينهي المراقبة.",
    `تُغلق النافذة وحدها بعد ${options.minutes} دقيقة.`,
  ];
  if (options.where === "checkout") {
    en.push("Type the address in the window too, then choose the payment and place the order.");
    ar.push("اكتب العنوان في النافذة أيضًا، ثم اختر الدفع وضع الطلب.");
  }
  return { en, ar };
}

/**
 * `meyar watch`: the refusals, the question, the walk to the payment step, the window, the question about the order, and
 * the report. Returns the exit code: 0, 1 (a link failed), 2 (it could not start or was refused), 130 (Ctrl+C twice).
 */
export async function runWatch(args: WatchArgs, io: Io, deps: WatchCommandDeps): Promise<number> {
  const today = deps.today ?? new Date().toISOString().slice(0, 10);

  // 1. A profile, and one web address.
  const configFile = path.resolve(args.config ?? DEFAULT_CONFIG_FILE);
  if (!fs.existsSync(configFile)) {
    refuse(`${NO_PROFILE_NOTICE} meyar watch needs the profile with the store's confirmation.`);
  }
  const project = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
    tracking: args.tracking,
    noTracking: false,
  });
  const config = project.config;
  if (config === null) {
    refuse(`${NO_PROFILE_NOTICE} meyar watch needs the profile with the store's confirmation.`);
  }
  const storeUrl = config.target?.url;
  if (storeUrl === undefined) {
    refuse(
      "meyar watch needs a web store: set target.url in meyar.config.yaml. An app is not watched.",
    );
  }
  const address = args.url ?? storeUrl;
  if (args.url !== null && hostOf(args.url) !== hostOf(storeUrl)) {
    refuse(
      `The address on the command line is not the store in target.url (${hostOf(storeUrl) ?? storeUrl}). A watched window opens only on the store the confirmation is for.`,
    );
  }

  // 2. The dated confirmation that the store takes test orders only.
  const confirmation = testOrderConfirmation(config, today);
  const problem = confirmationProblem(confirmation, today);
  if (problem !== null) refuse(problem);

  // 3. A store that is not the live one: the profile's live address, when it names one, is refused.
  const liveAddress = config.orders?.live?.address;
  if (liveAddress !== undefined && hostOf(liveAddress) === hostOf(address)) {
    refuse("This is your live store: a watched window never opens on it. Nothing was opened.");
  }

  // 4. A tracking plan, valid as a run reads it.
  const map = loadMap(path.resolve(args.map));
  const journeysFile = path.resolve(args.scenarios);
  const journeys = journeysOf(journeysFile);
  const tracking: RunTracking = planForRun(project.tracking, project.pack, map, journeys);
  const plan = tracking.plan;
  if (plan === null) {
    refuse(
      "meyar watch needs a tracking plan: write meyar.tracking.yaml, or name one with --tracking <file>. meyar tracking check says what is wrong with one.",
    );
  }

  // 5. The journey, approved and unchanged, with no order step.
  let scenario: RunnableScenario | null = null;
  if (args.scenario !== null) {
    const found = journeys.find((candidate) => candidate.id === args.scenario);
    if (found === undefined) {
      const near = closestNames(
        args.scenario,
        journeys.map((candidate) => candidate.id),
      );
      refuse(
        `Journey ${args.scenario} is not in ${journeysFile}.${near.length === 0 ? "" : ` Did you mean: ${near.join(", ")}?`} Run meyar scenarios status to see the journeys.`,
      );
    }
    requireApproved([found], journeysFile, "web");
    const [runnable] = requireRunnable([found]);
    scenario = runnable ?? null;
  }

  // 6. The window's time: more than 0 and at most 30 minutes, 15 by default (checked when the options are read).
  const minutes = args.maxMinutes ?? WATCH_MINUTES;

  // 7. A person in a terminal, who answers the question there.
  if (deps.interactive !== true || io.ask === undefined) {
    refuse(
      "meyar watch needs a terminal: a person answers its question there, and nothing else can. Run it in your own terminal.",
    );
  }

  // 8. A screen for the window.
  if (!screenThere(deps)) {
    refuse(
      "meyar watch needs a screen: neither DISPLAY nor WAYLAND_DISPLAY is set, so no window can open. Run it in a desktop session.",
    );
  }

  // The question, each time.
  const question = scenario === null ? QUESTION.firstPage : QUESTION.journey;
  const answer = await io.ask(`${question.en}\n${question.ar}\n> `);
  if (io.interrupted?.() === true) return INTERRUPTED;
  if (!isYes(answer)) {
    refuse("Nothing was opened: the store was not confirmed as taking test orders only.");
  }

  // The recorder holds the names the plan follows in memory, and sends nothing (W-S5).
  const origin = new URL(address);
  const recorder = new SignalRecorder({
    identifying: project.pack.tracking?.identifying ?? [],
    plannedParams: plannedParamsOf(plan),
    followedParams: (platform, name) => watchedNames(plan, project.pack, platform, name),
    send: false,
  });
  const signals = new WebSignals({
    recorder,
    scope: createSiteScope(origin.origin),
    storeHost: origin.host,
    planEndpoints: plan.endpoints,
    packEndpoints: project.pack.tracking?.endpoints ?? [],
    send: false,
  });
  // Ctrl+C belongs to this command from here on, and the question's reader lets go of the terminal so that it arrives (W-S8).
  // Before the handover it ends the command. After it, the first one ends the window and the second ends the command.
  io.release?.();
  const interrupt = new InterruptWatch();
  let session: WatchSession | null = null;
  try {
    const opened = await openWatchSession({
      scope: createSiteScope(origin.origin),
      startUrl: address,
      version: deps.version,
      signals,
      sandbox: args.sandbox,
      headed: deps.headed ?? true,
      ...(deps.launchArgs === undefined ? {} : { launchArgs: deps.launchArgs }),
    });
    session = opened;
    const done = walkAndWatch({
      args,
      io,
      deps,
      session: opened,
      signals,
      recorder,
      scenario,
      plan,
      pack: project.pack,
      profile: project.profile,
      config,
      address,
      minutes,
      tracking,
      map,
      interrupt,
    });
    return await Promise.race([done, interrupt.ended]);
  } finally {
    interrupt.stop();
    await session?.close();
  }
}

/** The exit code of a command that Ctrl+C ended. */
const INTERRUPTED = 130;

/** Counts Ctrl+C from the moment the window opens. `ended` settles when one of them ends the command. */
class InterruptWatch {
  readonly ended: Promise<number>;
  #end: (code: number) => void = () => undefined;
  #window: AbortController | null = null;
  readonly #listener = (): void => {
    if (this.#window === null || this.#window.signal.aborted) this.#end(INTERRUPTED);
    else this.#window.abort();
  };

  constructor() {
    this.ended = new Promise((resolve) => {
      this.#end = resolve;
    });
    process.on("SIGINT", this.#listener);
  }

  /** From here on the first Ctrl+C ends the person's window, and not the command. */
  forWindow(): AbortSignal {
    this.#window = new AbortController();
    return this.#window.signal;
  }

  stop(): void {
    process.off("SIGINT", this.#listener);
  }
}

interface WalkOptions {
  readonly args: WatchArgs;
  readonly io: Io;
  readonly deps: WatchCommandDeps;
  readonly session: WatchSession;
  readonly signals: WebSignals;
  readonly recorder: SignalRecorder;
  readonly scenario: RunnableScenario | null;
  readonly plan: TrackingPlan;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly config: ConfigFile;
  readonly address: string;
  readonly minutes: number;
  readonly tracking: RunTracking;
  readonly map: MeyarMap;
  readonly interrupt: InterruptWatch;
}

/** The walk to the payment step (or none), the handover, the window, and the report. */
async function walkAndWatch(options: WalkOptions): Promise<number> {
  const { args, io, session, signals, recorder, scenario, plan, pack, profile, config } = options;
  const { minutes, address } = options;
  let handedAt: { step: number; verb: string } | null = null;
  let where: WatchedWhere = "first_page";
  let walked: Awaited<ReturnType<typeof walkToHandover>> | null = null;

  if (scenario !== null) {
    walked = await walkToHandover({
      surface: session.surface,
      scenario,
      pack,
      map: options.map,
      profile,
      storeUrl: new URL(address),
      plan,
      waitSeconds: options.tracking.waitSeconds,
      contact: config.contact ?? null,
      entrySteps: entryStepsBeside(args.map),
      deadline: Date.now() + minutes * 60_000,
    });
    if (!walked.arrived) {
      io.err(
        `Meyar stopped at step ${walked.stop.step} (${walked.stop.verb})${walked.stop.element === null ? "" : `, on ${walked.stop.element}`}: ${reasonEnglish(walked.stop.reason)}. Nothing was handed over, and no report was written.\n`,
      );
      return 2;
    }
    handedAt = walked.at;
    where = walked.where;
  }

  // The handover's visit: the journey's id, at the step after the last walked one; or the name `watch` at step 0.
  const scenarioName = scenario?.id ?? "watch";
  const orderStep = handedAt === null ? 0 : handedAt.step + 1;
  signals.openVisit({ scenario: scenarioName, step: orderStep, page: null });

  const window = await session.giveToPerson({ minutes, signal: options.interrupt.forWindow() });
  const lines = turnLines({ journey: scenario?.id ?? null, minutes, where });
  io.err(`${lines.en.join("\n")}\n${lines.ar.join("\n")}\n`);
  const end = await window.ended;

  // The person's word, then the judgement and the report.
  const confirmed = await io.ask?.(`${CONFIRMED_QUESTION.en}\n${CONFIRMED_QUESTION.ar}\n> `);
  if (io.interrupted?.() === true) return INTERRUPTED;
  const word = wordOf(confirmed ?? null);
  const visits = recorder.visits();
  const outcome: OrderOutcome = word === "yes" ? "confirmed" : "not_known";
  const walkedFacts = walked?.arrived === true ? walked.walked : null;
  const judged = judgeWatched({
    plan,
    pack,
    profile,
    journey: scenario,
    scenario: scenarioName,
    visits,
    steps: walkedFacts?.journeySteps ?? [],
    orderStep,
    pressed: walkedFacts?.pressed ?? [],
    measured: walkedFacts?.measured ?? [],
    outcome,
  });
  const report = watchedReport({
    generatedAt: new Date().toISOString(),
    toolVersion: options.deps.version,
    store: { host: new URL(address).host },
    profile: { countries: [...profile.countries], stage: profile.stage },
    pack: { id: pack.id, version: pack.version, currency: pack.currency },
    journey: journeyFacts(scenario),
    handedOverAt: handedAt,
    where,
    steps: (walkedFacts?.steps ?? []).map((step) => ({
      index: step.index,
      verb: step.verb,
      outcome: step.outcome,
    })),
    end: {
      how: end.how,
      leftStore: end.leftStore,
      cameBack: end.cameBack,
      popupsRefused: end.popupsRefused,
    },
    word,
    total: walkedFacts?.total ?? null,
    results: judged.results,
    chains: plan.chains.map((chain) => ({
      id: chain.id,
      first: chain.starts.event,
      links: [...chain.then],
    })),
    notInJourney: judged.notInJourney,
  });
  const dir = path.resolve(args.reportDir ?? WATCHED_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const written = await writeWatched(dir, report);
  if (args.json) {
    io.out(`${JSON.stringify(report, null, 2)}\n`);
    io.err(`Report: ${written.html}\n`);
  } else {
    io.out(`${watchedText(report)}Report: ${written.html}\n`);
  }
  return watchedExitCode(report);
}
