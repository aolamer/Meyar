import { buildLogPath, cacheFolder } from "../ios/helper-build.js";
import { createSim } from "../ios/sim.js";
import { IosRunError, notMacosError, type Sim, xcodeMissingError } from "../ios/types.js";
import { defaultHelperLocation, HELPER_VERSION } from "../run/ios.js";
import type { Io } from "./io.js";

/** The bundle identifier the helper's Simulator sink names; a build does not use it, so it is only a valid placeholder. */
const HELPER_BUNDLE = "dev.meyar.helper";

/** The identifier the listing uses: a build needs no Simulator, so none is named. */
const NO_SIMULATOR = "00000000-0000-0000-0000-000000000000";

/** The seams of `meyar helper build`: the host and the Simulator sink. The real command passes nothing. */
export interface HelperDeps {
  /** The platform the host runs; `process.platform` when absent. */
  readonly platform?: string;
  /** Builds the sink. The default is the real one over `xcrun` and `xcodebuild`. */
  readonly connect?: (udid: string | undefined) => Sim;
}

function defaultConnect(udid: string | undefined): Sim {
  const location = defaultHelperLocation();
  return createSim({
    udid: udid ?? NO_SIMULATOR,
    app: HELPER_BUNDLE,
    urlSchemes: [],
    helperProject: location.helperProject,
    helperVersion: location.helperVersion,
  });
}

/**
 * `meyar helper build`: builds the helper with Xcode and caches it, then stops. It prints the Xcode used, the cache
 * folder and the build log, and says whether anything was built. A host that is not macOS stops with the host message
 * (exit 2); a failed or over-long build is exit 1, because the command ran and the build did not succeed.
 */
export async function runHelperBuild(io: Io, deps: HelperDeps = {}): Promise<number> {
  // The first check is the host: Xcode is only on a Mac, and nothing else is touched before it.
  if ((deps.platform ?? process.platform) !== "darwin") throw notMacosError();
  const sim = (deps.connect ?? defaultConnect)(undefined);
  const xcode = await sim.toolsVersion();
  if (xcode === null) throw xcodeMissingError();
  const cache = cacheFolder(process.env, HELPER_VERSION, xcode.xcode);
  io.out(
    `Xcode ${xcode.xcode} (${xcode.build})\nHelper cache: ${cache}\nBuild log: ${buildLogPath(cache)}\n`,
  );
  try {
    const build = await sim.helperBuild();
    io.out(build.cached ? "The helper is up to date.\n" : "The helper was built.\n");
    return 0;
  } catch (error) {
    if (
      error instanceof IosRunError &&
      (error.code === "helper_build_failed" || error.code === "helper_build_cap")
    ) {
      io.err(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}
