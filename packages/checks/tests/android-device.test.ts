import { describe, expect, it } from "vitest";
import {
  confirmEmulator,
  type Environment,
  environmentWarnings,
  isEmulatorSerial,
  messageAdbMissing,
  messageAppMissing,
  messageAppNotInstalled,
  messageBackendMissing,
  messageNoDevice,
  messageOnlyPhysical,
  messageSerialNotEmulator,
  messageSeveral,
  PreflightError,
  parseDevices,
  readEnvironment,
  readNightMode,
  selectDevice,
} from "../src/android/device.js";
import { type Adb, AdbError } from "../src/android/types.js";
import { readRecorded } from "./support/recorded.js";

const PHONE_USB = "R58M123ABC device usb:1-1 product:x model:Pixel device:x transport_id:3";
const PHONE_WIFI = "192.168.1.9:5555 device product:x model:Pixel device:x transport_id:4";
const EMU_OFFLINE = "emulator-5556 offline transport_id:5";
const PHONE_UNAUTHORIZED = "R58M123ABC unauthorized usb:1-1 transport_id:6";
const NO_SERIAL = "(no serial number) device usb:1-2 transport_id:7";

/** The recorded `adb devices -l` of the single emulator. */
function recordedLines() {
  return parseDevices(readRecorded("00-preflight/adb-devices-l.txt"));
}

/** Returns the PreflightError a call throws; fails the test when it throws anything else or nothing. */
function refusal(run: () => unknown): PreflightError {
  try {
    run();
  } catch (error) {
    if (error instanceof PreflightError) return error;
    throw error;
  }
  throw new Error("expected a PreflightError, nothing was thrown");
}

describe("parseDevices on the recorded and hand-written outputs", () => {
  it("reads the recorded single emulator line", () => {
    const lines = recordedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]?.serial).toBe("emulator-5554");
    expect(lines[0]?.state).toBe("device");
    expect(lines[0]?.fields.model).toBe("sdk_gphone64_x86_64");
  });

  it("skips daemon start lines and blank lines", () => {
    const text = [
      "* daemon not running; starting now at tcp:5037",
      "* daemon started successfully",
      "List of devices attached",
      "",
      "emulator-5554 device product:sdk_gphone64_x86_64 model:x device:emu64xa transport_id:2",
      "",
    ].join("\n");
    const lines = parseDevices(text);
    expect(lines.map((line) => line.serial)).toEqual(["emulator-5554"]);
  });

  it("reads a phone over USB, a phone over Wi-Fi, an offline emulator, an unauthorized phone and no serial", () => {
    const lines = parseDevices(
      [PHONE_USB, PHONE_WIFI, EMU_OFFLINE, PHONE_UNAUTHORIZED, NO_SERIAL].join("\n"),
    );
    expect(lines.map((line) => [line.serial, line.state])).toEqual([
      ["R58M123ABC", "device"],
      ["192.168.1.9:5555", "device"],
      ["emulator-5556", "offline"],
      ["R58M123ABC", "unauthorized"],
      ["(no serial number)", "device"],
    ]);
  });

  it("recognises only emulator serials", () => {
    expect(isEmulatorSerial("emulator-5554")).toBe(true);
    expect(isEmulatorSerial("emulator-")).toBe(false);
    expect(isEmulatorSerial("192.168.1.9:5555")).toBe(false);
    expect(isEmulatorSerial("R58M123ABC")).toBe(false);
    expect(isEmulatorSerial("(no serial number)")).toBe(false);
  });
});

describe("selectDevice", () => {
  it("chooses the recorded single emulator", () => {
    expect(selectDevice(recordedLines(), undefined)).toEqual({ serial: "emulator-5554" });
  });

  it("chooses the emulator beside a phone", () => {
    const lines = parseDevices(
      ["List of devices attached", PHONE_USB, "emulator-5554 device transport_id:2"].join("\n"),
    );
    expect(selectDevice(lines, undefined)).toEqual({ serial: "emulator-5554" });
  });

  it("refuses a phone alone with only_physical", () => {
    const error = refusal(() => selectDevice(parseDevices(PHONE_USB), undefined));
    expect(error.code).toBe("only_physical");
    expect(error.message).toBe(messageOnlyPhysical());
  });

  it("refuses a phone over Wi-Fi, an unauthorized phone, an offline emulator and no serial as only_physical", () => {
    for (const line of [PHONE_WIFI, PHONE_UNAUTHORIZED, EMU_OFFLINE, NO_SERIAL]) {
      expect(refusal(() => selectDevice(parseDevices(line), undefined)).code).toBe("only_physical");
    }
  });

  it("refuses zero lines as no_device", () => {
    const error = refusal(() => selectDevice(parseDevices(""), undefined));
    expect(error.code).toBe("no_device");
    expect(error.message).toBe(messageNoDevice());
  });

  it("refuses two emulators as several_emulators, listing them sorted", () => {
    const lines = parseDevices(
      "emulator-5556 device transport_id:3\nemulator-5554 device transport_id:2",
    );
    const error = refusal(() => selectDevice(lines, undefined));
    expect(error.code).toBe("several_emulators");
    expect(error.message).toBe(
      "Several emulators are running (emulator-5554, emulator-5556). Say which with --serial or android.serial.",
    );
  });

  it("chooses a requested serial that is a usable emulator", () => {
    const lines = parseDevices(
      "emulator-5556 device transport_id:3\nemulator-5554 device transport_id:2",
    );
    expect(selectDevice(lines, "emulator-5556")).toEqual({ serial: "emulator-5556" });
  });

  it("refuses a requested serial that is a phone, over USB or Wi-Fi", () => {
    const lines = parseDevices(
      [PHONE_USB, PHONE_WIFI, "emulator-5554 device transport_id:2"].join("\n"),
    );
    for (const serial of ["R58M123ABC", "192.168.1.9:5555"]) {
      const error = refusal(() => selectDevice(lines, serial));
      expect(error.code).toBe("serial_not_emulator");
      expect(error.message).toBe(`The serial ${serial} is not a running emulator.`);
    }
  });

  it("refuses a requested serial that is an offline or unauthorized emulator, or unknown", () => {
    const lines = parseDevices(
      ["emulator-5556 offline transport_id:5", "emulator-5558 unauthorized transport_id:6"].join(
        "\n",
      ),
    );
    for (const serial of ["emulator-5556", "emulator-5558", "emulator-5560"]) {
      expect(refusal(() => selectDevice(lines, serial)).code).toBe("serial_not_emulator");
    }
  });
});

describe("the fixed messages", () => {
  it("equal the texts of config-and-cli.md section 4", () => {
    expect(messageAppMissing()).toBe(
      "The project does not name the app. Add android.app (the application identifier) to meyar.config.yaml.",
    );
    expect(messageBackendMissing()).toBe(
      "The test backend is not declared. Add android.backend.url and android.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.",
    );
    expect(messageAdbMissing()).toBe(
      "adb was not found. Install Android platform-tools and put adb on PATH, or set ANDROID_HOME.",
    );
    expect(messageNoDevice()).toBe(
      "No Android emulator is running. Start one (for example: emulator -avd NAME -no-window) and wait until it has booted.",
    );
    expect(messageOnlyPhysical()).toBe(
      "Only a physical device was found. Meyar runs against an emulator only, because a real phone brings real accounts and wallets within reach. Start an emulator.",
    );
    expect(messageSerialNotEmulator("emulator-5558")).toBe(
      "The serial emulator-5558 is not a running emulator.",
    );
    expect(messageAppNotInstalled("dev.meyar.demo.store", "emulator-5554")).toBe(
      "The app dev.meyar.demo.store is not installed on emulator-5554. Install your debug build on it. Meyar never installs or changes the app.",
    );
    expect(messageSeveral(["emulator-5556", "emulator-5554"])).toBe(
      "Several emulators are running (emulator-5554, emulator-5556). Say which with --serial or android.serial.",
    );
  });
});

describe("confirmEmulator", () => {
  function stub(values: Record<string, string | null>): Pick<Adb, "property"> {
    return {
      property: async (name) => values[name] ?? null,
    };
  }

  it("is true when ro.boot.qemu is 1", async () => {
    expect(await confirmEmulator(stub({ "ro.boot.qemu": "1" }))).toBe(true);
  });

  it("is false when ro.boot.qemu is 0 even if ro.kernel.qemu is 1", async () => {
    expect(await confirmEmulator(stub({ "ro.boot.qemu": "0", "ro.kernel.qemu": "1" }))).toBe(false);
  });

  it("falls back to ro.kernel.qemu only when ro.boot.qemu is null", async () => {
    expect(await confirmEmulator(stub({ "ro.boot.qemu": null, "ro.kernel.qemu": "1" }))).toBe(true);
    expect(await confirmEmulator(stub({ "ro.boot.qemu": null, "ro.kernel.qemu": "0" }))).toBe(
      false,
    );
  });

  it("is false when both are null", async () => {
    expect(await confirmEmulator(stub({}))).toBe(false);
  });

  it("is false when the property cannot be read", async () => {
    const failing: Pick<Adb, "property"> = {
      property: async () => {
        throw new AdbError("failed", "getprop failed");
      },
    };
    expect(await confirmEmulator(failing)).toBe(false);
  });
});

describe("readEnvironment", () => {
  it("reads the recorded values", async () => {
    const properties = JSON.parse(readRecorded("00-preflight/properties.json")) as Record<
      string,
      string
    >;
    const adb: Pick<Adb, "property" | "displaySize" | "setting" | "packageInfo"> = {
      property: async (name) => properties[name] ?? null,
      displaySize: async () => ({ width: 1080, height: 2400 }),
      setting: async (_namespace, name) =>
        readRecorded(
          name === "font_scale"
            ? "00-preflight/settings-system-font_scale.txt"
            : `00-preflight/settings-global-${name}.txt`,
        ).trim(),
      packageInfo: async () => readRecorded("12-package/dumpsys-package.txt"),
    };
    const env = await readEnvironment(adb, "dev.meyar.demo.store", "emulator-5554");
    expect(env).toEqual({
      serial: "emulator-5554",
      androidRelease: "16",
      sdk: "36",
      screen: { width: 1080, height: 2400 },
      locale: "en-US",
      fontScale: "1.0",
      animations: { window: "0.0", transition: "0.0", animator: "0.0" },
      appVersionName: "1.0",
    });
    // The recorded emulator is en-US, which is not Arabic: that one warning, and nothing else.
    expect(environmentWarnings(env)).toEqual(["The emulator's language is en-US, not Arabic."]);
  });

  it("returns unknown for everything when every call throws, and throws nothing", async () => {
    const fail = async (): Promise<never> => {
      throw new AdbError("failed", "adb failed");
    };
    const adb: Pick<Adb, "property" | "displaySize" | "setting" | "packageInfo"> = {
      property: fail,
      displaySize: fail,
      setting: fail,
      packageInfo: fail,
    };
    const env = await readEnvironment(adb, "dev.meyar.demo.store", "emulator-5554");
    expect(env).toEqual({
      serial: "emulator-5554",
      androidRelease: "unknown",
      sdk: "unknown",
      screen: "unknown",
      locale: "unknown",
      fontScale: "unknown",
      animations: { window: "unknown", transition: "unknown", animator: "unknown" },
      appVersionName: "unknown",
    });
  });
});

describe("readNightMode", () => {
  it.each(["yes", "no", "auto"] as const)("passes %s through", async (mode) => {
    expect(await readNightMode({ nightMode: async () => mode })).toBe(mode);
  });

  it("is unknown when the sink cannot read it", async () => {
    expect(await readNightMode({ nightMode: async () => null })).toBe("unknown");
  });

  it("is unknown when the call throws, and throws nothing", async () => {
    const failing = {
      nightMode: async (): Promise<never> => {
        throw new AdbError("failed", "adb failed");
      },
    };
    expect(await readNightMode(failing)).toBe("unknown");
  });
});

describe("environmentWarnings", () => {
  const base: Environment = {
    serial: "emulator-5554",
    androidRelease: "16",
    sdk: "36",
    screen: { width: 1080, height: 2400 },
    locale: "ar-SA",
    fontScale: "1.0",
    animations: { window: "0.0", transition: "0.0", animator: "0.0" },
    appVersionName: "1.0",
  };

  it("warns when animations are on", () => {
    const env = { ...base, animations: { ...base.animations, window: "1.0" } };
    expect(environmentWarnings(env)).toEqual([
      "Animations are on (window_animation_scale is 1.0). Turn them off on the emulator for steadier readings.",
    ]);
  });

  it("warns when the locale is en-US, not Arabic", () => {
    expect(environmentWarnings(base)).toEqual([]);
    expect(environmentWarnings({ ...base, locale: "en-US" })).toEqual([
      "The emulator's language is en-US, not Arabic.",
    ]);
  });

  it("does not warn about the language when the locale starts with ar", () => {
    expect(environmentWarnings({ ...base, locale: "ar" })).toEqual([]);
  });

  it("warns when the text size is 1.3", () => {
    expect(environmentWarnings({ ...base, fontScale: "1.3" })).toEqual([
      "The text size is 1.3, not 1.0.",
    ]);
  });

  it("gives no warning for unknown values", () => {
    const env: Environment = {
      ...base,
      screen: "unknown",
      locale: "unknown",
      fontScale: "unknown",
      animations: { window: "unknown", transition: "unknown", animator: "unknown" },
      appVersionName: "unknown",
    };
    expect(environmentWarnings(env)).toEqual([]);
  });
});
