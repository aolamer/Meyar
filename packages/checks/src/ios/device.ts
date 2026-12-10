import {
  appMissingError,
  appNotInstalledError,
  backendMissingError,
  CONTENT_SIZES,
  type ContentSize,
  identifierNotBootedError,
  licenceNotAcceptedError,
  noBootedSimulatorError,
  notMacosError,
  type Sim,
  type SimDevice,
  severalBootedError,
  xcodeMissingError,
} from "./types.js";

// The readers of the Simulator's answers. The formats are those `xcrun simctl` documents; each reader returns the
// fixed "unknown" (or null) when an answer does not have the expected shape, so a changed format shows as a difference
// in the report and never as a wrong value.

/** A Simulator identifier: a UUID, `8-4-4-4-12` hexadecimal. A physical device's identifier has another form. */
const UDID_PATTERN = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/iu;

/** True when the text has the form of a Simulator's identifier (it may not be a listed Simulator). */
export function isSimulatorIdentifier(text: string): boolean {
  return UDID_PATTERN.test(text);
}

/**
 * Reads the output of `xcrun simctl list devices -j`: an object whose `devices` maps each runtime identifier
 * (`com.apple.CoreSimulator.SimRuntime.iOS-26-0`) to the Simulators of that runtime. Entries that `simctl` marks as not
 * available are skipped; `state` is `Booted` for a running Simulator. Throws when the text is not that JSON at all.
 */
export function parseSimctlDevices(json: string): SimDevice[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("simctl list devices -j did not print JSON");
  }
  const runtimes =
    typeof parsed === "object" && parsed !== null
      ? (parsed as { devices?: unknown }).devices
      : undefined;
  if (typeof runtimes !== "object" || runtimes === null || Array.isArray(runtimes)) {
    throw new Error("simctl list devices -j has no devices object");
  }
  const devices: SimDevice[] = [];
  for (const [runtimeId, entries] of Object.entries(runtimes)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (typeof entry !== "object" || entry === null) continue;
      const { udid, name, state, isAvailable } = entry as Record<string, unknown>;
      if (typeof udid !== "string" || typeof name !== "string" || typeof state !== "string") {
        continue;
      }
      if (isAvailable === false) continue;
      devices.push({
        udid,
        name,
        runtime: runtimeName(runtimeId),
        booted: state === "Booted",
      });
    }
  }
  return devices;
}

/** `com.apple.CoreSimulator.SimRuntime.iOS-26-0` becomes `iOS 26.0`; an identifier of another form is kept as it is. */
export function runtimeName(runtimeId: string): string {
  const tail = runtimeId.replace(/^.*SimRuntime\./u, "");
  const match = /^([A-Za-z]+)-(\d+(?:-\d+)*)$/u.exec(tail);
  return match?.[1] !== undefined && match[2] !== undefined
    ? `${match[1]} ${match[2].replaceAll("-", ".")}`
    : tail;
}

/** The text-size name `xcrun simctl ui <udid> content_size` prints, or `unknown` when it is not one of the 12 names. */
export function parseContentSize(text: string): ContentSize | "unknown" {
  const word = lastWord(text);
  return (CONTENT_SIZES as readonly string[]).includes(word) ? (word as ContentSize) : "unknown";
}

/** The appearance `xcrun simctl ui <udid> appearance` prints: `light` or `dark`, else `unknown`. */
export function parseAppearance(text: string): "light" | "dark" | "unknown" {
  const word = lastWord(text);
  return word === "light" || word === "dark" ? word : "unknown";
}

/**
 * The first entry of `defaults read NSGlobalDomain AppleLanguages`, a property list array: `(` then the entries,
 * quoted or bare, separated by commas, then `)`. Null when the array has no entry.
 */
export function parseAppleLanguages(text: string): string | null {
  const open = text.indexOf("(");
  if (open === -1) return null;
  const close = text.indexOf(")", open);
  const body = close === -1 ? text.slice(open + 1) : text.slice(open + 1, close);
  const first = /"([^"]+)"|([^\s,"()]+)/u.exec(body);
  const value = first?.[1] ?? first?.[2];
  return value === undefined ? null : value;
}

export interface AppInfo {
  readonly installed: boolean;
  readonly version: string | null;
  readonly build: string | null;
}

/**
 * Reads `xcrun simctl appinfo <udid> <bundle id>`, which prints the app's Info.plist: either the old text form
 * (`CFBundleVersion = "34";`) or the XML form (`<key>CFBundleVersion</key><string>34</string>`). The app is installed
 * when its `CFBundleIdentifier` is the bundle identifier asked for.
 */
export function parseAppInfo(text: string, bundleId: string): AppInfo {
  const identifier = plistValue(text, "CFBundleIdentifier");
  return {
    installed: identifier === bundleId,
    version: plistValue(text, "CFBundleShortVersionString"),
    build: plistValue(text, "CFBundleVersion"),
  };
}

function plistValue(text: string, key: string): string | null {
  const legacy =
    new RegExp(`"?${key}"?\\s*=\\s*"([^"]*)"\\s*;`, "u").exec(text) ??
    new RegExp(`"?${key}"?\\s*=\\s*([^";\\s]+)\\s*;`, "u").exec(text);
  const xml = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`, "u").exec(text);
  const value = (legacy?.[1] ?? xml?.[1] ?? "").trim();
  return value === "" ? null : value;
}

function lastWord(text: string): string {
  const words = text.trim().split(/\s+/u);
  return words[words.length - 1] ?? "";
}

/**
 * Chooses the Simulator to run against. Only a booted Simulator is ever chosen. Without a named identifier, exactly one
 * booted Simulator is used; none or several are refused (several with the list). A named identifier must be a UUID and a
 * listed, booted Simulator; anything else, including a shut-down Simulator and a physical device's identifier, is
 * refused with the same message.
 */
export function selectSimulator(
  devices: readonly SimDevice[],
  requested: string | undefined,
): SimDevice {
  const booted = devices.filter((device) => device.booted);
  if (requested === undefined) {
    const [first, ...others] = booted;
    if (first === undefined) throw noBootedSimulatorError();
    if (others.length > 0) throw severalBootedError(booted);
    return first;
  }
  const wanted = requested.toUpperCase();
  const match = isSimulatorIdentifier(requested)
    ? devices.find((device) => device.udid.toUpperCase() === wanted)
    : undefined;
  if (match === undefined || !match.booted) throw identifierNotBootedError(requested);
  return match;
}

/** The Device and Test environment of data-model.md section 6 for an iOS run. `"unknown"` where a value cannot be read. */
export interface IosEnvironment {
  readonly udid: string;
  readonly device: string;
  readonly iosVersion: string;
  readonly xcode: { readonly xcode: string; readonly build: string };
  readonly language: string;
  readonly textSize: ContentSize | "unknown";
  readonly appearance: "light" | "dark" | "unknown";
  readonly appVersionName: string;
  readonly build: string;
  readonly appInstalled: true;
}

/** The reads the environment needs from the Simulator. `appInfo` is not caught: an app that cannot be asked about stops the run. */
export type EnvironmentSim = Pick<Sim, "contentSize" | "appearance" | "languages" | "appInfo">;

/**
 * Reads the environment of the chosen Simulator. A reading that fails or has no usable value is `unknown`; the app
 * not being installed is the one refusal, because the run cannot start without it.
 */
export async function readIosEnvironment(
  sim: EnvironmentSim,
  device: SimDevice,
  app: string,
  xcode: { readonly xcode: string; readonly build: string },
): Promise<IosEnvironment> {
  const textSize = await attempt(() => sim.contentSize());
  const appearance = await attempt(() => sim.appearance());
  const languages = await attempt(() => sim.languages());
  const info = await sim.appInfo(app);
  if (!info.installed) throw appNotInstalledError(app, device.name);
  const first = languages?.find((entry) => entry.trim() !== "")?.trim();
  return {
    udid: device.udid,
    device: device.name,
    iosVersion: device.runtime,
    xcode,
    language: first ?? "unknown",
    textSize: textSize ?? "unknown",
    appearance: appearance ?? "unknown",
    appVersionName: info.version ?? "unknown",
    build: info.build ?? "unknown",
    appInstalled: true,
  };
}

async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

/** The inputs of the preflight that come from the project's configuration (meyar.config.yaml, `ios` section). */
export interface PreflightConfig {
  readonly app: string | undefined;
  readonly backend:
    | {
        readonly url?: string | undefined;
        readonly confirmed_not_production?: boolean | undefined;
        readonly confirmed_production?: boolean | undefined;
      }
    | undefined;
  /** `--udid` or `ios.udid`, whichever was given. */
  readonly udid: string | undefined;
}

/** What a run that can start knows before anything is sent to the Simulator. */
export interface PreflightResult {
  readonly device: SimDevice;
  readonly environment: IosEnvironment;
}

/** The reads the preflight needs. */
export type PreflightSim = Pick<
  Sim,
  | "toolsVersion"
  | "licenceAccepted"
  | "devices"
  | "appInfo"
  | "contentSize"
  | "appearance"
  | "languages"
>;

/**
 * The checks of contracts/config-and-cli.md section 4, in its order: the host, the configuration, Xcode, the licence,
 * then the Simulator and the app. Each refusal is an `IosRunError` (exit 2). Nothing here changes the Simulator.
 * A licence that cannot be read is treated as not accepted, because a run cannot be shown to be safe without it.
 */
export async function preflight(
  sim: PreflightSim,
  platform: string,
  config: PreflightConfig,
): Promise<PreflightResult> {
  if (platform !== "darwin") throw notMacosError();
  if (config.app === undefined || config.app.trim() === "") throw appMissingError();
  if (
    config.backend?.url === undefined ||
    config.backend.url.trim() === "" ||
    !(
      config.backend.confirmed_not_production === true ||
      config.backend.confirmed_production === true
    )
  ) {
    throw backendMissingError();
  }
  const xcode = await sim.toolsVersion();
  if (xcode === null) throw xcodeMissingError();
  const licence = await sim.licenceAccepted();
  if (licence !== true) throw licenceNotAcceptedError();
  const device = selectSimulator(await sim.devices(), config.udid);
  const environment = await readIosEnvironment(sim, device, config.app, xcode);
  return { device, environment };
}
