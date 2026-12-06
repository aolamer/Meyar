import type { AndroidEnvironment, RunReport } from "../run/types.js";
import { ANDROID_TEXT, type Bilingual } from "./text.js";

/** One line of the Android header: a label and its value, both in Arabic and English. */
export interface AndroidRow {
  readonly label: Bilingual;
  readonly value: Bilingual;
}

/** Control characters are removed from any value the terminal or a page shows. */
export function plainText(text: string): string {
  return [...text]
    .filter((char) => (char.codePointAt(0) ?? 0) > 0x1f && char !== "\u007f")
    .join("");
}

function both(text: string): Bilingual {
  return { ar: text, en: text };
}

function shownValue(value: string | number | undefined): string {
  return value === undefined ? "unknown" : plainText(String(value));
}

function environmentOf(report: RunReport): Partial<AndroidEnvironment> {
  return report.environment ?? {};
}

/** The header rows in the order the contract gives: platform, app, emulator, Android version, screen, language, text size. */
export function androidRows(report: RunReport): AndroidRow[] {
  const env = environmentOf(report);
  const screen =
    env.screen === undefined || env.screen === "unknown"
      ? "unknown"
      : `${env.screen.width}x${env.screen.height}`;
  return [
    { label: ANDROID_TEXT.platform, value: ANDROID_TEXT.platformValue },
    {
      label: ANDROID_TEXT.app,
      value: both(`${shownValue(report.app?.id)} ${shownValue(report.app?.versionName)}`.trim()),
    },
    { label: ANDROID_TEXT.emulator, value: both(shownValue(env.serial)) },
    { label: ANDROID_TEXT.androidVersion, value: both(shownValue(env.androidRelease)) },
    { label: ANDROID_TEXT.screen, value: both(screen) },
    { label: ANDROID_TEXT.language, value: both(shownValue(env.locale)) },
    { label: ANDROID_TEXT.textSize, value: both(shownValue(env.fontScale)) },
  ];
}

/** The fixed backend statement, with the declared address as plain text. */
export function backendLine(report: RunReport): Bilingual {
  return ANDROID_TEXT.backendStatement(shownValue(report.backend?.url));
}

/**
 * Warnings that apply to this run: a language other than Arabic, or a text size other than 1.0.
 * A value that could not be read counts as not Arabic and not 1.0, so the reader is told.
 */
export function androidWarnings(report: RunReport): Bilingual[] {
  const env = environmentOf(report);
  const warnings: Bilingual[] = [];
  const locale = env.locale === undefined ? "unknown" : env.locale;
  if (!locale.startsWith("ar")) warnings.push(ANDROID_TEXT.languageWarning);
  if (env.fontScale !== 1) {
    warnings.push(ANDROID_TEXT.textSizeWarning(shownValue(env.fontScale)));
  }
  return warnings;
}

/** Whether a sign-in the developer prepared is stated in the report. */
export function signedIn(report: RunReport): boolean {
  return report.backend?.signedIn === true;
}
