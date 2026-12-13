import path from "node:path";
import { exploreInterview, writeExploreBlock } from "../config/explore-interview.js";
import type { ConfigFile } from "../config/schema.js";
import { entryStepsBeside } from "../entry/load.js";
import { type AppTarget, exploreApp } from "../explore/app.js";
import { EXPLORE_PAUSE_MS, type ExploreOutcome, runExplore } from "../explore/explore.js";
import {
  type KeptPreferences,
  type PreferenceOptions,
  packGroups,
  resolvePreferences,
} from "../explore/preferences.js";
import { kindsNotReachedLine } from "../explore/text.js";
import { notMacosError } from "../ios/types.js";
import type { LoadedPack } from "../pack/load.js";
import type { Profile } from "../profile.js";
import type { Exploration, SkipReason } from "../report/explore-file.js";
import { ENTRY_TEXT } from "../report/text.js";
import type { AdbFactory } from "../run/android.js";
import type { IosSimFactory } from "../run/ios.js";
import { RunError } from "../scan/errors.js";
import type { ExploreArgs } from "./args.js";
import type { Io } from "./io.js";
import {
  NO_PROFILE_NOTICE,
  type ResolvedProject,
  resolveAndroidRun,
  resolveIosRun,
  resolveRun,
} from "./resolve.js";

/** What the command needs from main: the version, the pause (tests set zero), the date and whether input is a terminal. */
export interface ExploreDeps {
  readonly version: string;
  readonly pauseMs?: number;
  readonly today?: string;
  readonly interactive?: boolean;
  /** The runner; tests may pass a stand-in that does not open a browser. */
  readonly run?: typeof runExplore;
  /** Android: the sink an app exploration talks to; tests pass a fake. Absent: the real one over adb. */
  readonly connect?: AdbFactory;
  /** iOS: builds the Simulator's sink; tests pass a fake. Absent: the real one. */
  readonly iosConnect?: IosSimFactory;
  /** The host's platform for an iOS exploration; process.platform when absent. */
  readonly platform?: string;
}

const EMPTY_PREFERENCE_OPTIONS: PreferenceOptions = {
  interests: [],
  languages: [],
  cart: null,
  pages: null,
  maxMinutes: null,
  first: [],
  never: [],
};

const SKIP_WORDS: Record<SkipReason, string> = {
  off_site: "off site",
  action: "action",
  robots: "robots",
  never: "never",
  variant: "variant",
  kind_full: "kind full",
  budget: "budget",
  time_cap: "time cap",
  file: "file",
  language: "language",
};

const STOPPED_WORDS: Record<Exploration["stopped_by"], string | null> = {
  done: null,
  budget: "Stopped at the page budget.",
  time_cap: "Stopped at the time cap.",
  wall: "Stopped at a bot wall; it was not passed.",
  error: "Stopped by an error.",
};

function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The presses, as contracts/cli.md shows them; a page opened by a journey is not a press. */
const PRESS_WORDS = [
  ["add_to_cart", "add to cart"],
  ["checkout", "checkout"],
  ["sort", "sort"],
  ["search", "search"],
  ["fill_contact", "fill contact"],
] as const;

/** "Presses: none." after looking around; with a second pass, the journeys walked and the presses by verb. */
function pressesLine(exploration: Exploration): string {
  const pressed = PRESS_WORDS.filter(([verb]) => exploration.presses[verb] > 0)
    .map(([verb, words]) => `${words} ${exploration.presses[verb]}`)
    .join(", ");
  const presses = `Presses: ${pressed === "" ? "none" : pressed}.`;
  const walked = exploration.walks.filter((walk) => walk.walked).length;
  if (exploration.walks.length === 0) return presses;
  return `Walked ${plural(walked, "approved journey", "approved journeys")}. ${presses}`;
}

/** The files map accept must be told about: none when they are its defaults (contracts/cli.md). */
function acceptFiles(files: ExploreOutcome["files"]): string {
  const accepted = files.accepted ?? "meyar.map.json";
  if (files.map === "meyar.map.proposed.json" && accepted === "meyar.map.json") return "";
  return ` --from ${files.map} --map ${accepted}`;
}

/** The summary of contracts/cli.md: what was opened and skipped, what was proposed, where it went, and what is next. */
export function formatExploreSummary(outcome: ExploreOutcome): string {
  const { exploration, files } = outcome;
  const skipped = Object.entries(exploration.skipped.counts) as [SkipReason, number][];
  const skippedTotal = skipped.reduce((sum, [, count]) => sum + count, 0);
  const skippedText =
    skippedTotal === 0
      ? "no link left unfollowed"
      : `${plural(skippedTotal, "link", "links")} not followed (${skipped
          .map(([reason, count]) => `${SKIP_WORDS[reason]} ${count}`)
          .join(", ")})`;
  const lines = [
    `Explored ${exploration.store} in ${duration(outcome.seconds)}: ${plural(
      exploration.pages.length,
      "page",
      "pages",
    )} opened (budget ${exploration.preferences.pages.value}), ${skippedText}.`,
    pressesLine(exploration),
  ];
  const stopped = STOPPED_WORDS[exploration.stopped_by];
  if (stopped !== null) lines.push(stopped);
  const notReached = kindsNotReachedLine(exploration.kinds_not_reached);
  if (notReached !== null) lines.push(notReached);
  const stayed = (exploration.covers ?? []).filter((cover) => cover.handledBy === null).length;
  lines.push(...ENTRY_TEXT.coverLines(stayed, exploration.store));
  if (files.map === null || files.journeys === null) {
    lines.push(`Nothing proposed. Report: ${files.report}`);
    return `${lines.join("\n")}\n`;
  }
  const count = (status: string): number =>
    exploration.elements.filter((element) => element.status === status).length;
  // Named here, so an agent that reads only the terminal knows what to pick (FR-017). The names are the pack's.
  const named = (status: string): string => {
    const ids = exploration.elements
      .filter((element) => element.status === status)
      .map((element) => element.element);
    return ids.length === 0 ? "0" : `${ids.length} (${ids.join(", ")})`;
  };
  const leftOut = exploration.elements.flatMap((element) =>
    element.status === "not_looked_for" ? [element.why] : [],
  );
  const whys = [...new Set(leftOut)];
  const leftOutText =
    whys.length === 0
      ? ""
      : ` (${whys
          .map((why) => {
            const words = why === "cart_not_allowed" ? "cart not allowed" : "interest";
            return whys.length === 1
              ? words
              : `${words} ${leftOut.filter((w) => w === why).length}`;
          })
          .join(", ")})`;
  lines.push(
    `Proposed: ${plural(count("proposed"), "element", "elements")}, ${plural(
      Object.keys(exploration.slots).length,
      "slot",
      "slots",
    )}, ${plural(exploration.journeys.proposed.length, "journey", "journeys")}. Ties: ${named(
      "tie",
    )}. Not found: ${named("not_found")}. Not looked for: ${leftOut.length}${leftOutText}.`,
    `Map: ${files.map}   Journeys: ${files.journeys}   Report: ${files.report}`,
    `Next: read the report, then \`meyar map accept --all${acceptFiles(files)}\` and \`meyar scenarios approve --from ${files.journeys}\`.`,
  );
  return `${lines.join("\n")}\n`;
}

/** The preferences of this exploration: the kept answers, the first-run interview when a terminal can answer it, and the overrides. */
async function preferencesOf(
  args: ExploreArgs,
  io: Io,
  deps: ExploreDeps,
  project: {
    readonly config: ConfigFile | null;
    readonly configFile: string | null;
    readonly pack: LoadedPack;
    readonly profile: Profile;
  },
): Promise<ReturnType<typeof resolvePreferences>> {
  const { config, configFile, pack, profile } = project;
  const say = args.json ? io.err : io.out;
  let kept: KeptPreferences | null = config?.explore ?? null;
  if (kept === null) {
    if (
      deps.interactive === true &&
      !args.defaults &&
      io.ask !== undefined &&
      configFile !== null
    ) {
      const defaults = resolvePreferences(null, profile, EMPTY_PREFERENCE_OPTIONS, pack);
      const answers = await exploreInterview(defaults, packGroups(pack), io.ask);
      writeExploreBlock(configFile, answers);
      kept = answers;
      say("Saved your answers in meyar.config.yaml (explore).\n");
    } else {
      say("No questions asked: using the defaults (no explore section in meyar.config.yaml).\n");
    }
  }
  return resolvePreferences(
    kept,
    profile,
    {
      interests: args.interests,
      languages: args.languages,
      cart: args.cart,
      pages: args.pages,
      maxMinutes: args.maxMinutes,
      first: args.first,
      never: args.never,
    },
    pack,
  );
}

/**
 * `meyar explore --platform android|ios`: the app is named by the config and resolved as a run resolves it (the backend,
 * `--confirm-production`). It starts the app, reads what the developer lists, and proposes the app's part of the map.
 */
async function exploreAppCommand(
  args: ExploreArgs,
  platform: "android" | "ios",
  io: Io,
  deps: ExploreDeps,
): Promise<number> {
  const common = {
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
    map: args.map,
    confirmProduction: args.confirmProduction === true,
    productionScope: args.productionScope ?? null,
  };
  const cwd = process.cwd();
  let project: ResolvedProject;
  let target: AppTarget;
  if (platform === "android") {
    const resolved = resolveAndroidRun({ ...common, serial: args.serial ?? null }, cwd, {
      mapOptional: true,
      forRun: true,
    });
    project = resolved;
    const connect = deps.connect === undefined ? {} : { connect: deps.connect };
    target = { platform: "android", android: { ...resolved.android, ...connect } };
  } else {
    if ((deps.platform ?? process.platform) !== "darwin") throw notMacosError();
    const resolved = resolveIosRun({ ...common, udid: args.udid ?? null }, cwd, {
      mapOptional: true,
      forRun: true,
    });
    project = resolved;
    target = {
      platform: "ios",
      ios: {
        ...resolved.ios,
        ...(deps.iosConnect === undefined ? {} : { connect: deps.iosConnect }),
        ...(deps.platform === undefined ? {} : { platform: deps.platform }),
      },
    };
  }
  if (project.pack.exploreHints === null || project.pack.exploreHints === undefined) {
    throw new RunError(
      "invalid_options",
      "The rule pack has no explore.yaml, so it cannot be explored with. Give a pack that has one.",
    );
  }
  const preferences = await preferencesOf(args, io, deps, project);
  const outcome = await exploreApp({
    ...target,
    version: deps.version,
    pack: project.pack,
    profile: project.profile,
    config: project.config,
    preferences,
    mapFile: path.resolve(args.map),
    scenariosFile: path.resolve(args.scenarios),
    outDir: path.resolve(args.out),
    proposalFile: path.resolve(args.proposalOut),
    today: deps.today ?? new Date().toISOString().slice(0, 10),
  });
  // With no deep link listed, only the start screen is read: the developer is told what would let the explorer see more.
  const onlyStart =
    preferences.first.value.length === 0
      ? "Only the start screen was read. Declaring deep links (explore.first, or --first) or approving journeys would let the explorer see more.\n"
      : "";
  io.out(
    args.json
      ? `${JSON.stringify(outcome.exploration, null, 2)}\n`
      : `${formatExploreSummary({
          ...outcome,
          files: {
            map:
              outcome.files.map === null
                ? null
                : path.join(path.dirname(args.map), path.basename(outcome.files.map)),
            journeys: outcome.files.journeys === null ? null : args.proposalOut,
            report: path.join(args.out, "explore.html"),
            accepted: args.map,
          },
        })}${onlyStart}`,
  );
  return outcome.code;
}

/**
 * `meyar explore`: resolves the project as a run does (an audit config's permission names one store), takes the
 * preferences, explores, and prints the summary. Exit 0 when a proposal was written; 2 when nothing could be proposed.
 * With `--platform android|ios` the app is explored instead (explore/app.ts).
 */
export async function exploreCommand(
  args: ExploreArgs,
  io: Io,
  deps: ExploreDeps,
): Promise<number> {
  if (args.platform === "android" || args.platform === "ios") {
    return await exploreAppCommand(args, args.platform, io, deps);
  }
  const { url, pack, profile, config, configFile } = resolveRun({
    url: args.url,
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
  });
  // Said once, and nothing else changes: an explore with no profile works as before (spec 010, FR-004).
  if (configFile === null) io.err(`${NO_PROFILE_NOTICE}\n`);
  if (pack.exploreHints === null || pack.exploreHints === undefined) {
    throw new RunError(
      "invalid_options",
      "The rule pack has no explore.yaml, so it cannot be explored with. Give a pack that has one.",
    );
  }
  const preferences = await preferencesOf(args, io, deps, { config, configFile, pack, profile });
  const explore = deps.run ?? runExplore;
  const entrySteps = entryStepsBeside(args.map);
  const outcome = await explore({
    url,
    version: deps.version,
    pack,
    profile,
    config,
    preferences,
    mapFile: path.resolve(args.map),
    scenariosFile: path.resolve(args.scenarios),
    outDir: path.resolve(args.out),
    proposalFile: path.resolve(args.proposalOut),
    sandbox: args.sandbox,
    headed: false,
    entrySteps,
    pauseMs: deps.pauseMs ?? EXPLORE_PAUSE_MS,
    today: deps.today ?? new Date().toISOString().slice(0, 10),
  });
  io.out(
    args.json
      ? `${JSON.stringify(outcome.exploration, null, 2)}\n`
      : formatExploreSummary({
          ...outcome,
          files: {
            map:
              outcome.files.map === null
                ? null
                : path.join(path.dirname(args.map), path.basename(outcome.files.map)),
            journeys: outcome.files.journeys === null ? null : args.proposalOut,
            report: path.join(args.out, "explore.html"),
            accepted: args.map,
          },
        }),
  );
  return outcome.code;
}
