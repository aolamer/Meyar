import { createAdb } from "../android/adb.js";
import {
  confirmEmulator,
  type Environment,
  messageAdbMissing,
  messageAppMissing,
  messageAppNotInstalled,
  messageBackendMissing,
  messageSerialNotEmulator,
  PreflightError,
  readEnvironment,
  readNightMode,
  selectDevice,
} from "../android/device.js";
import { AndroidSurface } from "../android/session.js";
import { type Adb, AdbError } from "../android/types.js";
import type { MapElement, MeyarMap } from "../map/schema.js";
import { RunError } from "../scan/errors.js";
import type { AndroidApp, AndroidBackend, AndroidEnvironment } from "./types.js";

/** The default time cap of an Android run: a dump takes 2 s and a settle check 4.5 s on the CI emulator (`spike.md`). */
export const DEFAULT_ANDROID_MAX_MINUTES = 15;

/** What one step may take on a device before it is given up as failed (`spike.md`). */
export const ANDROID_STEP_LIMIT_MS = 30_000;

/** Builds the sink for an emulator serial; `undefined` is only good for listing devices. A test hands in the fake. */
export type AdbFactory = (serial: string | undefined) => Adb;

/** What an Android run needs beyond a web run: the app, the declared backend and which emulator. */
export interface AndroidRunOptions {
  readonly app: string;
  readonly backend: {
    readonly url: string;
    readonly confirmedNotProduction: string;
  };
  /** The developer says the emulator was prepared with a signed-in test account. */
  readonly signedIn?: boolean;
  /** `--serial`, or `android.serial` when the flag is absent. */
  readonly serial?: string;
  /** The program to run; `adb` on the PATH when absent. */
  readonly adbPath?: string;
  /** Builds the sink. The default is the real one over `adb`. */
  readonly connect?: AdbFactory;
  /** A deep link that starts the app again after a departure; none when absent. */
  readonly restartLink?: string | null;
}

/** What the preflight found: the sink, the emulator and what the report states about them. */
export interface AndroidPreflight {
  readonly adb: Adb;
  readonly serial: string;
  readonly app: AndroidApp;
  readonly environment: AndroidEnvironment;
  readonly backend: AndroidBackend;
}

export function adbFactoryOf(options: AndroidRunOptions): AdbFactory {
  return (
    options.connect ??
    ((serial) =>
      createAdb({
        serial,
        ...(options.adbPath === undefined ? {} : { adbPath: options.adbPath }),
      }))
  );
}

/** A surface for one journey: the app is stopped first, so the journey starts from a cold app and its own first step opens it. */
export async function openAndroidSurface(
  preflight: AndroidPreflight,
  options: Pick<AndroidRunOptions, "restartLink">,
): Promise<AndroidSurface> {
  await preflight.adb.stopApp(preflight.app.id);
  const surface = new AndroidSurface({
    adb: preflight.adb,
    app: preflight.app.id,
    restartLink: options.restartLink ?? null,
  });
  await surface.begin();
  return surface;
}

/** A number, or `"unknown"` when the reading is not one. */
function numberOrUnknown(value: string): number | "unknown" {
  if (value === "unknown" || value.trim() === "") return "unknown";
  const n = Number(value);
  return Number.isFinite(n) ? n : "unknown";
}

/** The environment of the device, in the numbers the report states; a value that could not be read stays `"unknown"`. */
export function reportEnvironment(env: Environment): AndroidEnvironment {
  const { window, transition, animator } = env.animations;
  const [windowScale, transitionScale, animatorScale] = [window, transition, animator].map(
    numberOrUnknown,
  );
  const animations =
    typeof windowScale === "number" &&
    typeof transitionScale === "number" &&
    typeof animatorScale === "number"
      ? { window: windowScale, transition: transitionScale, animator: animatorScale }
      : ("unknown" as const);
  return {
    serial: env.serial,
    androidRelease: env.androidRelease,
    sdk: numberOrUnknown(env.sdk),
    screen: env.screen,
    locale: env.locale,
    fontScale: numberOrUnknown(env.fontScale),
    animations,
  };
}

/**
 * Everything that has to be true before anything is sent to the device that changes it: the app and the declared test
 * backend are named, `adb` runs, exactly one emulator is chosen, it reports itself as an emulator, and the app is on
 * it. Only reads happen here. A failure is a `PreflightError` with the fixed wording of `config-and-cli.md` section 4.
 */
export async function preflightAndroid(options: AndroidRunOptions): Promise<AndroidPreflight> {
  if (options.app.trim() === "") throw new PreflightError("app_missing", messageAppMissing());
  if (options.backend.url.trim() === "" || options.backend.confirmedNotProduction.trim() === "") {
    throw new PreflightError("backend_missing", messageBackendMissing());
  }
  const connect = adbFactoryOf(options);
  let serial: string;
  try {
    const lines = await connect(undefined).devices();
    serial = selectDevice(lines, options.serial).serial;
  } catch (error) {
    if (error instanceof AdbError) {
      if (error.kind === "adb_missing") {
        throw new PreflightError("adb_missing", messageAdbMissing());
      }
      throw new RunError("prerequisite_missing", "adb did not answer the list of devices");
    }
    throw error;
  }
  const adb = connect(serial);
  if (!(await confirmEmulator(adb))) {
    throw new PreflightError("serial_not_emulator", messageSerialNotEmulator(serial));
  }
  let installed: boolean;
  try {
    installed = await adb.installed(options.app);
  } catch {
    throw new RunError("prerequisite_missing", "adb did not answer the list of packages");
  }
  if (!installed) {
    throw new PreflightError("app_not_installed", messageAppNotInstalled(options.app, serial));
  }
  const env = await readEnvironment(adb, options.app, serial);
  const nightMode = await readNightMode(adb);
  return {
    adb,
    serial,
    app: { id: options.app, versionName: env.appVersionName },
    environment: { ...reportEnvironment(env), nightMode },
    backend: {
      url: options.backend.url,
      confirmedNotProduction: options.backend.confirmedNotProduction,
      signedIn: options.signedIn === true,
    },
  };
}

/**
 * The map the shared run reads for an Android run: the Android entries, shaped as the web's (`screen` becomes `page`;
 * a field's `error` find becomes an entry of its own with the same page). The web part of the map is not read. The
 * `find` of such an entry is an Android find; only the Android surface reads it.
 */
export function androidMapView(map: MeyarMap): MeyarMap {
  const elements: Record<string, MapElement> = {};
  for (const [id, entry] of Object.entries(map.android?.elements ?? {})) {
    if ("state" in entry) {
      elements[id] = { page: entry.screen, state: "absent", confirmed: entry.confirmed };
      continue;
    }
    const shaped = {
      page: entry.screen,
      find: entry.find,
      ...(entry.error === undefined ? {} : { error: { page: entry.screen, find: entry.error } }),
    };
    elements[id] = shaped as unknown as MapElement;
  }
  return { ...map, elements };
}
