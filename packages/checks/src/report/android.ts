import { type AndroidEnvironment, platformOf, type RunReport } from "../run/types.js";
import { ANDROID_TEXT, APP_TRACKING_TEXT, type Bilingual } from "./text.js";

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
    // The row names the platform itself; the Android label stays for android.
    // iOS wording: added with the iOS report (spec 005, user story 6)
    {
      label: ANDROID_TEXT.platform,
      value:
        platformOf(report) === "android" ? ANDROID_TEXT.platformValue : both(platformOf(report)),
    },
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

/** The backend row's label: the production one on a production run, the test one otherwise. */
export function backendLabel(report: RunReport): Bilingual {
  const backend = report.backend;
  return backend?.kind === "production" && backend.scope !== undefined
    ? ANDROID_TEXT.backendLabelProduction(backend.scope)
    : ANDROID_TEXT.backend;
}

/**
 * The fixed backend statement, with the declared address as plain text: the production statement on
 * a production run (it carries `kind`, `scope` and `confirmedProduction`), today's test statement on
 * every other run.
 */
export function backendLine(report: RunReport): Bilingual {
  const statement = backendStatementOf(report);
  const tracking = appTrackingLine(report);
  return tracking === null
    ? statement
    : { ar: `${statement.ar} ${tracking.ar}`, en: `${statement.en} ${tracking.en}` };
}

/**
 * The app's tracking sentence on a run with a plan (spec 008, T044): the events were sent by the app, to the account the
 * build is set up for, with the backend's kind and level. Null when the run sent no tracking events of its own.
 */
export function appTrackingLine(report: RunReport): Bilingual | null {
  if (report.tracking?.delivery !== "app_sent") return null;
  const backend = report.backend;
  const parts: Bilingual[] = [
    APP_TRACKING_TEXT.sent(
      backend?.kind === "production" && backend.scope !== undefined
        ? { kind: "production", scope: backend.scope }
        : { kind: "test" },
    ),
  ];
  // The debug log's own facts, from the run's report block: codes and names only (spec 008, T044).
  const log = report.tracking.appLog;
  if (log !== undefined) {
    if (log.fallbackUsed) parts.push(APP_TRACKING_TEXT.fallback);
    if (log.refused !== null) parts.push(APP_TRACKING_TEXT.refused(log.refused));
    if (log.restoreFailed.length > 0) {
      parts.push(APP_TRACKING_TEXT.restoreFailed(log.restoreFailed));
    }
  }
  return {
    ar: parts.map((part) => part.ar).join(" "),
    en: parts.map((part) => part.en).join(" "),
  };
}

function backendStatementOf(report: RunReport): Bilingual {
  const backend = report.backend;
  if (
    backend?.kind === "production" &&
    backend.scope !== undefined &&
    backend.confirmedProduction !== undefined &&
    backend.confirmedProduction.trim() !== ""
  ) {
    return ANDROID_TEXT.backendStatementProduction(
      shownValue(backend.url),
      backend.confirmedProduction,
      backend.scope,
    );
  }
  return ANDROID_TEXT.backendStatement(shownValue(backend?.url));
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
