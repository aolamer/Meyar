import type { IosEnvironmentReport, RunReport } from "../run/types.js";
import type { AndroidRow } from "./android.js";
import { plainText } from "./android.js";
import { ANDROID_TEXT, type Bilingual, IOS_TEXT } from "./text.js";

/**
 * The iOS versions the iOS proof has run on (plan.md, research 13): the runtimes of the macOS CI jobs. A run on another
 * version still works, and its report says that the result is not proven on it. Extend this list only with the proof.
 */
export const PROVEN_IOS_VERSIONS: readonly string[] = [
  "26.2",
  "26.4",
  "26.5",
  "27.0",
  "27.1",
  "27.2",
];

/** The Simulator environment of an iOS report, or undefined for a report of another platform. */
export function iosEnvironmentOf(report: RunReport): IosEnvironmentReport | undefined {
  const environment = report.environment;
  return environment !== undefined && "helper" in environment ? environment : undefined;
}

function both(text: string): Bilingual {
  return { ar: text, en: text };
}

function shown(value: string | number | undefined): string {
  return value === undefined || value === "" ? "unknown" : plainText(String(value));
}

/** The iOS version as the report states it: "26.5", without any "iOS" in front of it. */
function versionOf(env: IosEnvironmentReport | undefined): string {
  return shown(env?.iosVersion).replace(/^iOS\s+/u, "");
}

/**
 * The header rows of an iOS run in the contract's order: platform, app, the Simulator (device, iOS version, screen,
 * language, text size, appearance), then the helper and the Xcode it was built with. The profile and the persona are
 * written by the shared header, as for every platform.
 */
export function iosRows(report: RunReport): AndroidRow[] {
  const env = iosEnvironmentOf(report);
  const app = report.app;
  const build = app !== undefined && "build" in app ? ` (${shown(app.build)})` : "";
  const screen =
    env === undefined || env.screen === "unknown"
      ? "unknown"
      : `${Math.round(env.screen.width * env.screen.scale)}x${Math.round(env.screen.height * env.screen.scale)}`;
  return [
    { label: ANDROID_TEXT.platform, value: IOS_TEXT.platformValue },
    {
      label: ANDROID_TEXT.app,
      value: both(`${shown(app?.id)} ${shown(app?.versionName)}${build}`.trim()),
    },
    { label: IOS_TEXT.device, value: both(shown(env?.device)) },
    { label: IOS_TEXT.iosVersion, value: both(versionOf(env)) },
    { label: ANDROID_TEXT.screen, value: both(screen) },
    { label: ANDROID_TEXT.language, value: both(shown(env?.language)) },
    { label: ANDROID_TEXT.textSize, value: both(shown(env?.textSize)) },
    { label: IOS_TEXT.appearance, value: both(shown(env?.appearance)) },
    {
      label: IOS_TEXT.helper,
      value: both(`${shown(env?.helper.name)} ${shown(env?.helper.version)}`.trim()),
    },
    { label: IOS_TEXT.xcode, value: both(shown(env?.xcode)) },
  ];
}

/** The fixed helper statement, with the helper's name and version as read. */
export function iosHelperLine(report: RunReport): Bilingual {
  const env = iosEnvironmentOf(report);
  return IOS_TEXT.helperStatement(
    `${shown(env?.helper.name)} ${shown(env?.helper.version)}`.trim(),
  );
}

/**
 * Warnings that apply to this iOS run, as lines under the header. A value that could not be read counts as not Arabic,
 * not large and not proven, so the reader is told. The app's own language is never read in the first release, so its
 * warning is always stated.
 */
export function iosWarnings(report: RunReport): Bilingual[] {
  const env = iosEnvironmentOf(report);
  const warnings: Bilingual[] = [];
  if (!shown(env?.language).startsWith("ar")) warnings.push(IOS_TEXT.languageWarning);
  const textSize = shown(env?.textSize);
  if (textSize !== "large") warnings.push(IOS_TEXT.textSizeWarning(textSize));
  warnings.push(IOS_TEXT.appLanguageNotRead);
  const version = versionOf(env);
  if (!PROVEN_IOS_VERSIONS.includes(version)) {
    warnings.push(IOS_TEXT.unprovenVersionWarning(version));
  }
  return warnings;
}

/** The walls of the run: each step a system window stopped, by scenario and step number. Never any text from the window. */
export function iosWalls(
  report: RunReport,
): { readonly scenario: string; readonly step: number }[] {
  return report.steps
    .filter((step) => step.outcome === "wall")
    .map((step) => ({ scenario: step.scenario, step: step.index }));
}
