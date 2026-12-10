import type { Adb, DeviceLine, NightMode } from "./types.js";

/**
 * Reads the output of `adb devices -l`: one line per device (serial, state, then `key:value` fields).
 * Lines that start with `*` (daemon start messages), the `List of devices attached` header and blank lines are
 * skipped. `(no serial number)` is a valid but unusable serial: the caller decides what to do with it.
 */
export function parseDevices(text: string): DeviceLine[] {
  const devices: DeviceLine[] = [];
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("*") || line.startsWith("List of devices")) continue;
    let serial: string;
    let rest: string;
    if (line.startsWith("(no serial number)")) {
      serial = "(no serial number)";
      rest = line.slice(serial.length).trim();
    } else {
      const match = /^(\S+)\s+(.*)$/u.exec(line);
      if (match === null) continue;
      serial = match[1] ?? "";
      rest = (match[2] ?? "").trim();
    }
    const fields: Record<string, string> = {};
    const fieldPattern = /(\w+):(\S+)/gu;
    const firstField = rest.search(/\b\w+:\S+/u);
    const statePart = (firstField === -1 ? rest : rest.slice(0, firstField)).trim();
    for (const found of rest.matchAll(fieldPattern)) {
      if (found[1] !== undefined && found[2] !== undefined) fields[found[1]] = found[2];
    }
    if (statePart === "") continue;
    devices.push({ serial, state: statePart, fields });
  }
  return devices;
}

/** The codes of a run that cannot start. The CLI exits 2 on any of them, before anything changes on the device. */
export type PreflightCode =
  | "adb_missing"
  | "no_device"
  | "only_physical"
  | "several_emulators"
  | "serial_not_emulator"
  | "app_not_installed"
  | "app_missing"
  | "backend_missing"
  | "backend_invalid";

export class PreflightError extends Error {
  readonly code: PreflightCode;
  constructor(code: PreflightCode, message: string) {
    super(message);
    this.name = "PreflightError";
    this.code = code;
  }
}

// The fixed texts of config-and-cli.md section 4: the tests compare them, so the wording must not change.

export function messageAppMissing(): string {
  return "The project does not name the app. Add android.app (the application identifier) to meyar.config.yaml.";
}

export function messageBackendMissing(): string {
  return "The test backend is not declared. Add android.backend.url and android.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.";
}

export function messageBackendBothDates(): string {
  return "The backend names both confirmed_not_production and confirmed_production. Name only one: the date you confirmed that it is not production, or the date you confirmed that it is production.";
}

export function messageBackendNotPermitted(): string {
  return "The project has not permitted production runs. This backend names confirmed_production, but apps.production is none. Run meyar init, or set apps.production to read_only or full in meyar.config.yaml.";
}

/** `scope` is the effective level of the run, shown as `read-only` or `full`. */
export function messageBackendConfirmProduction(url: string, scope: string): string {
  return `This run is against a PRODUCTION backend (${url}) at the ${scope} level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.`;
}

export function messageBackendScopeAbove(): string {
  return "--production-scope full is above the level this project permits (read_only). The flag can only lower the level.";
}

export function messageBackendFlagsOnTest(): string {
  return "--confirm-production and --production-scope belong to a production backend, but this backend is declared with confirmed_not_production. Remove the flags, or declare the backend as production.";
}

export function messageAdbMissing(): string {
  return "adb was not found. Install Android platform-tools and put adb on PATH, or set ANDROID_HOME.";
}

export function messageNoDevice(): string {
  return "No Android emulator is running. Start one (for example: emulator -avd NAME -no-window) and wait until it has booted.";
}

export function messageOnlyPhysical(): string {
  return "Only a physical device was found. Meyar runs against an emulator only, because a real phone brings real accounts and wallets within reach. Start an emulator.";
}

export function messageSeveral(serials: readonly string[]): string {
  return `Several emulators are running (${[...serials].sort().join(", ")}). Say which with --serial or android.serial.`;
}

export function messageSerialNotEmulator(serial: string): string {
  return `The serial ${serial} is not a running emulator.`;
}

export function messageAppNotInstalled(app: string, serial: string): string {
  return `The app ${app} is not installed on ${serial}. Install your debug build on it. Meyar never installs or changes the app.`;
}

/** True for a serial of the form `emulator-<digits>`. */
export function isEmulatorSerial(serial: string): boolean {
  return /^emulator-\d+$/u.test(serial);
}

/**
 * Chooses the emulator to run against. Only a line in state `device` with an emulator serial is usable. A requested
 * serial must be a usable emulator. Without a request, exactly one usable emulator is chosen; a physical device is
 * never chosen because it is the only one connected.
 */
export function selectDevice(
  lines: readonly DeviceLine[],
  requested: string | undefined,
): { serial: string } {
  const usable = lines
    .filter((line) => line.state === "device" && isEmulatorSerial(line.serial))
    .map((line) => line.serial);
  if (requested !== undefined) {
    if (usable.includes(requested)) return { serial: requested };
    throw new PreflightError("serial_not_emulator", messageSerialNotEmulator(requested));
  }
  const [first, ...others] = usable;
  if (first === undefined) {
    if (lines.length === 0) throw new PreflightError("no_device", messageNoDevice());
    throw new PreflightError("only_physical", messageOnlyPhysical());
  }
  if (others.length > 0) throw new PreflightError("several_emulators", messageSeveral(usable));
  return { serial: first };
}

/** True only when the device reports itself as an emulator: `ro.boot.qemu` is `1`, or it is absent and `ro.kernel.qemu` is `1`. */
export async function confirmEmulator(adb: Pick<Adb, "property">): Promise<boolean> {
  try {
    const boot = await adb.property("ro.boot.qemu");
    if (boot !== null) return boot.trim() === "1";
    const kernel = await adb.property("ro.kernel.qemu");
    return kernel !== null && kernel.trim() === "1";
  } catch {
    return false;
  }
}

/** The Device and Test environment of data-model.md section 6. `"unknown"` where a value cannot be read. */
export interface Environment {
  serial: string;
  androidRelease: string;
  sdk: string;
  screen: { width: number; height: number } | "unknown";
  locale: string;
  fontScale: string;
  animations: { window: string; transition: string; animator: string };
  appVersionName: string;
}

async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

function known(value: string | null | undefined): string {
  if (value === null || value === undefined) return "unknown";
  const trimmed = value.trim();
  return trimmed === "" ? "unknown" : trimmed;
}

/** Reads the environment at the start of a run. Nothing thrown by adb escapes: an unreadable value is `"unknown"`. */
export async function readEnvironment(
  adb: Pick<Adb, "property" | "displaySize" | "setting" | "packageInfo">,
  app: string,
  serial: string,
): Promise<Environment> {
  const release = known(await attempt(() => adb.property("ro.build.version.release")));
  const sdk = known(await attempt(() => adb.property("ro.build.version.sdk")));
  const size = await attempt(() => adb.displaySize());
  const persistLocale = known(await attempt(() => adb.property("persist.sys.locale")));
  const productLocale = known(await attempt(() => adb.property("ro.product.locale")));
  const fontScale = known(await attempt(() => adb.setting("system", "font_scale")));
  const windowScale = known(await attempt(() => adb.setting("global", "window_animation_scale")));
  const transitionScale = known(
    await attempt(() => adb.setting("global", "transition_animation_scale")),
  );
  const animatorScale = known(
    await attempt(() => adb.setting("global", "animator_duration_scale")),
  );
  const info = await attempt(() => adb.packageInfo(app));
  const versionMatch = info === null ? null : /versionName=([^\r\n]*)/u.exec(info);
  return {
    serial,
    androidRelease: release,
    sdk,
    screen: size === null ? "unknown" : { width: size.width, height: size.height },
    locale: persistLocale !== "unknown" ? persistLocale : productLocale,
    fontScale,
    animations: { window: windowScale, transition: transitionScale, animator: animatorScale },
    appVersionName: known(versionMatch?.[1]),
  };
}

/** The emulator's dark theme as it says it: yes, no or auto, or `"unknown"` when it cannot be read. Nothing thrown escapes. */
export async function readNightMode(adb: Pick<Adb, "nightMode">): Promise<NightMode | "unknown"> {
  return (await attempt(() => adb.nightMode())) ?? "unknown";
}

/** A scale or size as a number, or null when it is unknown or not a number. */
function numeric(value: string): number | null {
  if (value === "unknown" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** The preflight warnings of config-and-cli.md section 4. A warning never stops a run; unknown values give none. */
export function environmentWarnings(env: Environment): string[] {
  const warnings: string[] = [];
  const scales: Array<[string, string]> = [
    ["window_animation_scale", env.animations.window],
    ["transition_animation_scale", env.animations.transition],
    ["animator_duration_scale", env.animations.animator],
  ];
  const on = scales.filter(([, value]) => {
    const n = numeric(value);
    return n !== null && n !== 0;
  });
  const [firstOn] = on;
  if (firstOn !== undefined) {
    // The fixed wording names window_animation_scale; when only another scale is on, that scale is named instead.
    const [name, value] = on.find(([label]) => label === "window_animation_scale") ?? firstOn;
    warnings.push(
      `Animations are on (${name} is ${value}). Turn them off on the emulator for steadier readings.`,
    );
  }
  if (env.locale !== "unknown" && !env.locale.startsWith("ar")) {
    warnings.push(`The emulator's language is ${env.locale}, not Arabic.`);
  }
  const font = numeric(env.fontScale);
  if (font !== null && font !== 1) {
    warnings.push(`The text size is ${env.fontScale}, not 1.0.`);
  }
  return warnings;
}
