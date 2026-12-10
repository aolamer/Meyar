import { describe, expect, it } from "vitest";
import {
  type EnvironmentSim,
  isSimulatorIdentifier,
  type PreflightSim,
  parseAppearance,
  parseAppInfo,
  parseAppleLanguages,
  parseContentSize,
  parseSimctlDevices,
  preflight,
  readIosEnvironment,
  runtimeName,
  selectSimulator,
} from "../src/ios/device.js";
import { IosRunError, type SimDevice } from "../src/ios/types.js";

// The formats below are the ones `xcrun simctl` documents. The first Simulator recording (facts F2, F6 and F14 of the
// spike) does not exist yet, so these are hand-made from the documented shapes; they are replaced by the recorded
// outputs when T104 lands.

const IPHONE_BOOTED = "5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6";
const IPAD_SHUTDOWN = "9A7B6C5D-4E3F-4A2B-8C1D-0E9F8A7B6C5D";
const IPHONE_OLD = "1F2E3D4C-5B6A-4798-8A9B-0C1D2E3F4A5B";
const PHYSICAL = "00008110-000A1D2E3F4A5B6C";
const BUNDLE = "dev.meyar.demo.store";

const LIST_DEVICES_JSON = JSON.stringify({
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
      {
        dataPath: "/Users/amer/Library/Developer/CoreSimulator/Devices/5C2E8F0A",
        udid: IPHONE_BOOTED,
        isAvailable: true,
        deviceTypeIdentifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
        state: "Booted",
        name: "iPhone 17",
      },
      {
        udid: IPAD_SHUTDOWN,
        isAvailable: true,
        deviceTypeIdentifier: "com.apple.CoreSimulator.SimDeviceType.iPad-Air-11-inch-M3",
        state: "Shutdown",
        name: "iPad (11-inch)",
      },
      {
        udid: "DEADBEEF-0000-4000-8000-000000000000",
        isAvailable: false,
        availabilityError: "runtime profile not found",
        state: "Shutdown",
        name: "iPhone 14",
      },
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-18-6": [
      {
        udid: IPHONE_OLD,
        isAvailable: true,
        state: "Shutdown",
        name: "iPhone SE (3rd generation)",
      },
    ],
  },
});

const sim = (name: string, udid: string, booted: boolean): SimDevice => ({
  udid,
  name,
  runtime: "iOS 26.0",
  booted,
});

const APP_INFO_TEXT = [
  "{",
  `    CFBundleIdentifier = "${BUNDLE}";`,
  '    CFBundleShortVersionString = "1.4.2";',
  '    CFBundleVersion = "318";',
  "}",
].join("\n");

const APP_INFO_XML = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<plist version="1.0"><dict>',
  "  <key>CFBundleIdentifier</key>",
  `  <string>${BUNDLE}</string>`,
  "  <key>CFBundleShortVersionString</key>",
  "  <string>1.4.2</string>",
  "  <key>CFBundleVersion</key>",
  "  <string>318</string>",
  "</dict></plist>",
].join("\n");

/** A Simulator that answers every read the preflight makes; each test overrides what it changes. */
function fakeSim(overrides: Partial<PreflightSim> = {}): PreflightSim {
  return {
    toolsVersion: async () => ({ xcode: "26.6", build: "17G100" }),
    licenceAccepted: async () => true,
    devices: async () => parseSimctlDevices(LIST_DEVICES_JSON),
    appInfo: async () => ({ installed: true, version: "1.4.2", build: "318" }),
    contentSize: async () => "large",
    appearance: async () => "light",
    languages: async () => ["en-US"],
    ...overrides,
  } as PreflightSim;
}

const CONFIG = {
  app: BUNDLE,
  backend: { url: "https://test.example.invalid", confirmed_not_production: true },
  udid: undefined,
};

async function refusal(promise: Promise<unknown>): Promise<IosRunError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof IosRunError) return error;
    throw error;
  }
  throw new Error("expected a refusal");
}

describe("parseSimctlDevices (assumed format of list devices -j)", () => {
  it("lists every available Simulator with its runtime name and booted state", () => {
    const devices = parseSimctlDevices(LIST_DEVICES_JSON);
    expect(devices).toEqual([
      { udid: IPHONE_BOOTED, name: "iPhone 17", runtime: "iOS 26.0", booted: true },
      { udid: IPAD_SHUTDOWN, name: "iPad (11-inch)", runtime: "iOS 26.0", booted: false },
      {
        udid: IPHONE_OLD,
        name: "iPhone SE (3rd generation)",
        runtime: "iOS 18.6",
        booted: false,
      },
    ]);
  });

  it("skips an entry that simctl marks unavailable", () => {
    const udids = parseSimctlDevices(LIST_DEVICES_JSON).map((device) => device.udid);
    expect(udids).not.toContain("DEADBEEF-0000-4000-8000-000000000000");
  });

  it("answers an empty device map with no devices", () => {
    expect(parseSimctlDevices(JSON.stringify({ devices: {} }))).toEqual([]);
  });

  it("refuses text that is not the JSON object", () => {
    expect(() => parseSimctlDevices("xcrun: error: unable to find utility")).toThrow(/JSON/u);
    expect(() => parseSimctlDevices(JSON.stringify({ devices: [] }))).toThrow(/devices object/u);
  });

  it("names a runtime identifier from its SimRuntime tail", () => {
    expect(runtimeName("com.apple.CoreSimulator.SimRuntime.iOS-26-0")).toBe("iOS 26.0");
    expect(runtimeName("com.apple.CoreSimulator.SimRuntime.xrOS-2-1")).toBe("xrOS 2.1");
    expect(runtimeName("something-else")).toBe("something-else");
  });
});

describe("selectSimulator", () => {
  it("uses the one booted Simulator when none is named", () => {
    const devices = parseSimctlDevices(LIST_DEVICES_JSON);
    expect(selectSimulator(devices, undefined).udid).toBe(IPHONE_BOOTED);
  });

  it("refuses when no Simulator is booted, and says how to boot one", async () => {
    const devices = [sim("iPad (11-inch)", IPAD_SHUTDOWN, false)];
    const error = await refusal(Promise.resolve().then(() => selectSimulator(devices, undefined)));
    expect(error.code).toBe("no_booted_simulator");
    expect(error.message).toBe(
      'No iOS Simulator is booted. Boot one (for example: xcrun simctl boot "iPhone 17") and wait until it has booted.',
    );
  });

  it("refuses several booted Simulators with the list when none is named", () => {
    const devices = [
      sim("iPhone 17", IPHONE_BOOTED, true),
      sim("iPad (11-inch)", IPAD_SHUTDOWN, true),
      sim("iPhone SE (3rd generation)", IPHONE_OLD, false),
    ];
    expect(() => selectSimulator(devices, undefined)).toThrow(IosRunError);
    try {
      selectSimulator(devices, undefined);
    } catch (error) {
      expect((error as IosRunError).code).toBe("several_booted");
      expect((error as IosRunError).message).toBe(
        `Several Simulators are booted (iPhone 17 ${IPHONE_BOOTED}, iPad (11-inch) ${IPAD_SHUTDOWN}). Say which with --udid or ios.udid.`,
      );
    }
  });

  it("uses a named booted Simulator even when several are booted", () => {
    const devices = [
      sim("iPhone 17", IPHONE_BOOTED, true),
      sim("iPad (11-inch)", IPAD_SHUTDOWN, true),
    ];
    expect(selectSimulator(devices, IPAD_SHUTDOWN).name).toBe("iPad (11-inch)");
  });

  it("accepts a named identifier in lower case", () => {
    const devices = [sim("iPhone 17", IPHONE_BOOTED, true)];
    expect(selectSimulator(devices, IPHONE_BOOTED.toLowerCase()).udid).toBe(IPHONE_BOOTED);
  });

  it("refuses a named Simulator that is shut down", () => {
    const devices = [
      sim("iPhone 17", IPHONE_BOOTED, true),
      sim("iPad (11-inch)", IPAD_SHUTDOWN, false),
    ];
    try {
      selectSimulator(devices, IPAD_SHUTDOWN);
      throw new Error("expected a refusal");
    } catch (error) {
      expect((error as IosRunError).code).toBe("identifier_not_booted");
      expect((error as IosRunError).message).toBe(
        `The identifier ${IPAD_SHUTDOWN} is not a booted iOS Simulator. Only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach.`,
      );
    }
  });

  it("refuses a physical device's identifier with the physical-device message", () => {
    const devices = [sim("iPhone 17", IPHONE_BOOTED, true)];
    expect(isSimulatorIdentifier(PHYSICAL)).toBe(false);
    try {
      selectSimulator(devices, PHYSICAL);
      throw new Error("expected a refusal");
    } catch (error) {
      expect((error as IosRunError).code).toBe("identifier_not_booted");
      expect((error as IosRunError).message).toContain(
        `The identifier ${PHYSICAL} is not a booted`,
      );
    }
  });

  it("refuses a UUID that no listed Simulator has", () => {
    const devices = [sim("iPhone 17", IPHONE_BOOTED, true)];
    const unknown = "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE";
    expect(() => selectSimulator(devices, unknown)).toThrow(/not a booted iOS Simulator/u);
  });
});

describe("preflight", () => {
  it("refuses a host that is not macOS before reading anything else", async () => {
    const error = await refusal(preflight(fakeSim(), "linux", CONFIG));
    expect(error.code).toBe("not_macos");
    expect(error.message).toBe(
      "An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.",
    );
  });

  it("refuses a missing app and an undeclared or unconfirmed backend", async () => {
    const app = await refusal(preflight(fakeSim(), "darwin", { ...CONFIG, app: undefined }));
    expect(app.code).toBe("app_missing");
    expect(app.message).toBe(
      "The project does not name the app. Add ios.app (the bundle identifier) to meyar.config.yaml.",
    );
    const undeclared = await refusal(
      preflight(fakeSim(), "darwin", { ...CONFIG, backend: undefined }),
    );
    expect(undeclared.code).toBe("backend_missing");
    const unconfirmed = await refusal(
      preflight(fakeSim(), "darwin", {
        ...CONFIG,
        backend: { url: "https://test.example.invalid", confirmed_not_production: false },
      }),
    );
    expect(unconfirmed.code).toBe("backend_missing");
  });

  it("refuses when Xcode is not found", async () => {
    const error = await refusal(
      preflight(fakeSim({ toolsVersion: async () => null }), "darwin", CONFIG),
    );
    expect(error.code).toBe("xcode_missing");
    expect(error.message).toBe(
      "Xcode was not found (xcrun could not run). Install Xcode and select it with xcode-select.",
    );
  });

  it("refuses when the licence is not accepted, or cannot be read", async () => {
    for (const licence of [false, null]) {
      const error = await refusal(
        preflight(fakeSim({ licenceAccepted: async () => licence }), "darwin", CONFIG),
      );
      expect(error.code).toBe("licence_not_accepted");
      expect(error.message).toBe(
        "The Xcode licence has not been accepted. Open Xcode once, or run: sudo xcodebuild -license accept",
      );
    }
  });

  it("refuses when no Simulator is booted", async () => {
    const error = await refusal(
      preflight(
        fakeSim({ devices: async () => [sim("iPad (11-inch)", IPAD_SHUTDOWN, false)] }),
        "darwin",
        CONFIG,
      ),
    );
    expect(error.code).toBe("no_booted_simulator");
  });

  it("refuses several booted Simulators with the list", async () => {
    const error = await refusal(
      preflight(
        fakeSim({
          devices: async () => [
            sim("iPhone 17", IPHONE_BOOTED, true),
            sim("iPad (11-inch)", IPAD_SHUTDOWN, true),
          ],
        }),
        "darwin",
        CONFIG,
      ),
    );
    expect(error.code).toBe("several_booted");
    expect(error.message).toContain("Several Simulators are booted (iPhone 17");
  });

  it("refuses when the app is not installed on the chosen Simulator", async () => {
    const error = await refusal(
      preflight(
        fakeSim({ appInfo: async () => ({ installed: false, version: null, build: null }) }),
        "darwin",
        CONFIG,
      ),
    );
    expect(error.code).toBe("app_not_installed");
    expect(error.message).toBe(
      `The app ${BUNDLE} is not installed on iPhone 17. Install your debug build on it (xcrun simctl install). Meyar never installs or changes the app.`,
    );
  });

  it("returns the booted Simulator and its environment when every check passes", async () => {
    const result = await preflight(fakeSim(), "darwin", CONFIG);
    expect(result.device.udid).toBe(IPHONE_BOOTED);
    expect(result.environment).toEqual({
      udid: IPHONE_BOOTED,
      device: "iPhone 17",
      iosVersion: "iOS 26.0",
      xcode: { xcode: "26.6", build: "17G100" },
      language: "en-US",
      textSize: "large",
      appearance: "light",
      appVersionName: "1.4.2",
      build: "318",
      appInstalled: true,
    });
  });
});

describe("parseContentSize, parseAppearance (assumed output of ui content_size and ui appearance)", () => {
  it("accepts one of the 12 names and nothing else", () => {
    expect(parseContentSize("large\n")).toBe("large");
    expect(parseContentSize("accessibility-extra-extra-extra-large")).toBe(
      "accessibility-extra-extra-extra-large",
    );
    expect(parseContentSize("huge")).toBe("unknown");
    expect(parseContentSize("")).toBe("unknown");
  });

  it("reads light and dark, and nothing else", () => {
    expect(parseAppearance("dark\n")).toBe("dark");
    expect(parseAppearance("light")).toBe("light");
    expect(parseAppearance("auto")).toBe("unknown");
  });
});

describe("parseAppleLanguages (assumed output of defaults read NSGlobalDomain AppleLanguages)", () => {
  it("returns the first entry of the array", () => {
    expect(parseAppleLanguages('(\n    "ar-SA",\n    "en-US"\n)\n')).toBe("ar-SA");
    expect(parseAppleLanguages("(\n    en,\n    ar\n)")).toBe("en");
  });

  it("returns null for an empty array or text with no array", () => {
    expect(parseAppleLanguages("(\n)\n")).toBeNull();
    expect(parseAppleLanguages("The domain does not exist")).toBeNull();
  });
});

describe("parseAppInfo (assumed output of appinfo: the app's Info.plist)", () => {
  it("reads the version and build of the app in the old text form", () => {
    expect(parseAppInfo(APP_INFO_TEXT, BUNDLE)).toEqual({
      installed: true,
      version: "1.4.2",
      build: "318",
    });
  });

  it("reads the same fields in the XML form", () => {
    expect(parseAppInfo(APP_INFO_XML, BUNDLE)).toEqual({
      installed: true,
      version: "1.4.2",
      build: "318",
    });
  });

  it("is not installed when the bundle identifier differs or the text is empty", () => {
    expect(parseAppInfo(APP_INFO_TEXT, "dev.meyar.other").installed).toBe(false);
    expect(parseAppInfo("", BUNDLE)).toEqual({ installed: false, version: null, build: null });
  });
});

describe("readIosEnvironment", () => {
  const device = sim("iPhone 17", IPHONE_BOOTED, true);
  const xcode = { xcode: "26.6", build: "17G100" };

  it("answers unknown for each value that cannot be read, and never refuses for it", async () => {
    const unreadable: EnvironmentSim = {
      contentSize: async () => {
        throw new Error("simctl timed out");
      },
      appearance: async () => "unknown",
      languages: async () => null,
      appInfo: async () => ({ installed: true, version: null, build: null }),
    };
    const environment = await readIosEnvironment(unreadable, device, BUNDLE, xcode);
    expect(environment.textSize).toBe("unknown");
    expect(environment.appearance).toBe("unknown");
    expect(environment.language).toBe("unknown");
    expect(environment.appVersionName).toBe("unknown");
    expect(environment.build).toBe("unknown");
    expect(environment.appInstalled).toBe(true);
  });

  it("reads the first Simulator language entry", async () => {
    const readings: EnvironmentSim = {
      contentSize: async () => "extra-large",
      appearance: async () => "dark",
      languages: async () => ["ar-SA"],
      appInfo: async () => ({ installed: true, version: "2.0", build: "9" }),
    };
    const environment = await readIosEnvironment(readings, device, BUNDLE, xcode);
    expect(environment.language).toBe("ar-SA");
    expect(environment.textSize).toBe("extra-large");
    expect(environment.appearance).toBe("dark");
  });
});
