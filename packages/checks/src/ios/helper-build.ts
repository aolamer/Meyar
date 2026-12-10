import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { isSimulatorIdentifier } from "./device.js";

// The pure parts of building and starting the helper. Nothing here starts a process or opens a connection: `sim.ts`
// runs the commands that these functions describe, and it is the only module that does. The token is never written to
// an argument list or to a file: it travels in the environment of the one `xcodebuild` process that starts the helper.

/** The longest the helper build may run. A build over this is stopped and reported with the build-cap message. */
export const BUILD_CAP_MS = 10 * 60_000;

/** The scheme that builds the helper, as `helper-ios/project.yml` names it. */
const SCHEME = "MeyarHelper";

/** The destination of the build: any iOS Simulator, so the build does not need a booted one. */
const BUILD_DESTINATION = "generic/platform=iOS Simulator";

/** The folder that holds the helper for one helper version and one Xcode version, under the user's cache folder. */
const CACHE_TAIL = ["meyar", "ios-helper"] as const;

/** A control character, which no value written into an argument may contain. */
const CONTROL = /\p{Cc}/u;

// ---------------------------------------------------------------------------------------------------------------------
// The cache folder

export interface CacheOptions {
  /** The platform to pick the default base for. Defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform;
  /** The home folder used for the default base. Defaults to `os.homedir()`. */
  readonly home?: string;
}

/**
 * The folder where the helper built for this helper version and this Xcode version is cached:
 * `<base>/meyar/ios-helper/<helper version>-<xcode version>`. The base is `$XDG_CACHE_HOME` when it is an absolute path,
 * else `~/Library/Caches` on macOS and `~/.cache` elsewhere. A new Xcode or a new helper gets a new folder, so a build
 * made for one is never started with the other. The versions are cleaned to letters, digits, `.`, `_` and `-`.
 */
export function cacheFolder(
  env: Readonly<Record<string, string | undefined>>,
  helperVersion: string,
  xcodeVersion: string,
  options: CacheOptions = {},
): string {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? os.homedir();
  const xdg = env.XDG_CACHE_HOME;
  let base: string;
  if (xdg !== undefined && path.isAbsolute(xdg)) base = xdg;
  else if (platform === "darwin") base = path.join(home, "Library", "Caches");
  else base = path.join(home, ".cache");
  const version = `${cleanSegment(helperVersion, "helper version")}-${cleanSegment(xcodeVersion, "Xcode version")}`;
  return path.join(base, ...CACHE_TAIL, version);
}

function cleanSegment(text: string, what: string): string {
  const cleaned = text.replace(/[^A-Za-z0-9._-]/gu, "_");
  if (cleaned.length === 0)
    throw new Error(`The ${what} is empty, so no cache folder can be named.`);
  return cleaned;
}

/** The path of the log of a helper build, in the cache folder. A failed build names this path. */
export function buildLogPath(cache: string): string {
  return path.join(cache, "helper-build.log");
}

// ---------------------------------------------------------------------------------------------------------------------
// The token

/**
 * A new run token: 128 random bits as 32 hexadecimal characters. The random source is injectable so a test can check
 * the encoding; the default is the system's cryptographic source.
 */
export function newToken(random: (bytes: number) => Uint8Array = randomBytes): string {
  const bytes = random(16);
  if (bytes.length !== 16) throw new Error("The random source must return 16 bytes for a token.");
  return Buffer.from(bytes).toString("hex");
}

// ---------------------------------------------------------------------------------------------------------------------
// The argument lists of the two commands. `sim.ts` runs them with no host shell.

export interface BuildPaths {
  /** The `.xcodeproj` that `helper-ios/` generates. */
  readonly project: string;
  /** Where the build writes its products, so the same build is found again by the start. */
  readonly derivedData: string;
}

/** The argument list of `xcodebuild` that builds the helper for the Simulator, without signing. */
export function buildArgs({ project, derivedData }: BuildPaths): string[] {
  checkedArgument(project, "project");
  checkedArgument(derivedData, "derived data folder");
  return [
    "build-for-testing",
    "-project",
    project,
    "-scheme",
    SCHEME,
    "-destination",
    BUILD_DESTINATION,
    "-derivedDataPath",
    derivedData,
    "CODE_SIGNING_ALLOWED=NO",
  ];
}

export interface StartPlan {
  /** The `.xctestrun` that Xcode wrote into the build's products folder. */
  readonly xctestrun: string;
  /** The identifier of a booted Simulator. Only a Simulator is started on; never a physical device. */
  readonly udid: string;
  /**
   * Where `xcodebuild` writes its result bundle: a path in a private folder that the sink removes when the helper stops.
   * Xcode's own activity log is in that bundle, and it names the digits the helper types, so it is not left in the
   * developer's derived data.
   */
  readonly resultBundle?: string;
}

/**
 * The argument list of `xcodebuild` that starts the helper on one Simulator from the `.xctestrun` Xcode wrote. The
 * port, the token and the app's identifier are not here: they travel in the environment of the process.
 */
export function startArgs({ xctestrun, udid, resultBundle }: StartPlan): string[] {
  checkedArgument(xctestrun, "xctestrun");
  if (!isSimulatorIdentifier(udid)) throw new Error("The Simulator identifier is not a UUID.");
  const args = ["test-without-building", "-xctestrun", xctestrun, "-destination", `id=${udid}`];
  if (resultBundle === undefined) return args;
  checkedArgument(resultBundle, "resultBundle");
  return [...args, "-resultBundlePath", resultBundle];
}

/**
 * A path or identifier that goes into an argument list. It must not be empty, must not start with `-` (which
 * `xcodebuild` would read as an option), and must not carry a control character.
 */
function checkedArgument(value: string, name: string): void {
  if (value.length === 0 || value.startsWith("-") || CONTROL.test(value)) {
    throw new Error(`The ${name} cannot be passed to xcodebuild.`);
  }
}
