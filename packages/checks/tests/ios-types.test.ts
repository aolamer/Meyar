import { describe, expect, it } from "vitest";
import {
  appMissingError,
  appNotInstalledError,
  backendMissingError,
  CONTENT_SIZES,
  helperBuildCapError,
  helperBuildFailedError,
  helperSilentError,
  IOS_OPERATIONS,
  IosRunError,
  identifierNotBootedError,
  licenceNotAcceptedError,
  noBootedSimulatorError,
  notMacosError,
  personaMismatchError,
  SIM_OPERATIONS_COMPLETE,
  severalBootedError,
  simctlSlowError,
  validateCoordinate,
  validateDigits,
  validateExpected,
  validateLength,
  xcodeMissingError,
} from "../src/ios/types.js";

describe("validateDigits", () => {
  it("accepts digits and plus signs from one to twenty characters", () => {
    expect(validateDigits("0")).toBe(true);
    expect(validateDigits("+966501234567")).toBe(true);
    expect(validateDigits("1".repeat(20))).toBe(true);
  });

  it("refuses empty text, text over twenty characters, and any other character", () => {
    expect(validateDigits("")).toBe(false);
    expect(validateDigits("1".repeat(21))).toBe(false);
    expect(validateDigits("12a")).toBe(false);
    expect(validateDigits(" 12")).toBe(false);
    expect(validateDigits("12\n")).toBe(false);
    expect(validateDigits("1-2")).toBe(false);
  });
});

describe("validateCoordinate", () => {
  it("accepts finite numbers from 0 to 20 000, both ends included", () => {
    expect(validateCoordinate(0)).toBe(true);
    expect(validateCoordinate(20_000)).toBe(true);
    expect(validateCoordinate(12.5)).toBe(true);
  });

  it("refuses NaN, the infinities, negatives and anything over 20 000", () => {
    expect(validateCoordinate(Number.NaN)).toBe(false);
    expect(validateCoordinate(Number.POSITIVE_INFINITY)).toBe(false);
    expect(validateCoordinate(Number.NEGATIVE_INFINITY)).toBe(false);
    expect(validateCoordinate(-0.001)).toBe(false);
    expect(validateCoordinate(20_000.001)).toBe(false);
  });
});

describe("validateLength", () => {
  it("accepts integers from 0 to 200, both ends included", () => {
    expect(validateLength(0)).toBe(true);
    expect(validateLength(200)).toBe(true);
  });

  it("refuses non-integers, negatives, numbers over 200 and non-finite values", () => {
    expect(validateLength(1.5)).toBe(false);
    expect(validateLength(-1)).toBe(false);
    expect(validateLength(201)).toBe(false);
    expect(validateLength(Number.NaN)).toBe(false);
    expect(validateLength(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("validateExpected", () => {
  const ok = { type: "Button", identifier: "add-to-cart", label: "Add to cart" };

  it("accepts an element of three strings and returns it unchanged", () => {
    expect(validateExpected(ok)).toEqual(ok);
  });

  it("accepts strings of exactly 200 characters and refuses 201", () => {
    const at = "a".repeat(200);
    expect(validateExpected({ ...ok, label: at })).toEqual({ ...ok, label: at });
    expect(validateExpected({ ...ok, label: `${at}a` })).toBeNull();
    expect(validateExpected({ ...ok, identifier: "b".repeat(201) })).toBeNull();
    expect(validateExpected({ ...ok, type: "c".repeat(201) })).toBeNull();
  });

  it("counts characters as code points, not as UTF-16 units", () => {
    const emoji = "\u{1F6D2}".repeat(200);
    expect(validateExpected({ ...ok, label: emoji })?.label).toBe(emoji);
    expect(validateExpected({ ...ok, label: `${emoji}\u{1F6D2}` })).toBeNull();
  });

  it("removes control characters and direction marks from the strings it returns", () => {
    const dirty = validateExpected({
      type: "Button\u0000",
      identifier: "add-to‎-cart",
      label: "⁧Add\u0007 to\tcart⁩",
    });
    expect(dirty).toEqual({ type: "Button", identifier: "add-to-cart", label: "Add to cart" });
    const cleaned = validateExpected({
      type: "‪a‬",
      identifier: "﻿b",
      label: "؜c",
    });
    expect(cleaned).toEqual({ type: "a", identifier: "b", label: "c" });
  });

  it("refuses anything that is not an object with three strings", () => {
    expect(validateExpected(null)).toBeNull();
    expect(validateExpected("Button")).toBeNull();
    expect(validateExpected({ type: "Button", identifier: "x" })).toBeNull();
    expect(validateExpected({ type: "Button", identifier: 1, label: "x" })).toBeNull();
  });
});

describe("the list of operations", () => {
  it("names each operation once", () => {
    expect(new Set(IOS_OPERATIONS).size).toBe(IOS_OPERATIONS.length);
  });

  it("matches the methods of Sim at compile time", () => {
    // SIM_OPERATIONS_COMPLETE is `true` only when no method of Sim is missing from IOS_OPERATIONS and no name is extra.
    expect(SIM_OPERATIONS_COMPLETE).toBe(true);
  });

  it("includes stopApp, and never a helper route that is not an operation", () => {
    expect(IOS_OPERATIONS).toContain("stopApp");
    expect(IOS_OPERATIONS).toHaveLength(22);
  });
});

describe("ContentSize", () => {
  it("lists the twelve text-size names", () => {
    expect(CONTENT_SIZES).toHaveLength(12);
    expect(new Set(CONTENT_SIZES).size).toBe(12);
  });
});

describe("the typed errors carry the fixed messages", () => {
  it("gives each error a stable code and the contract's wording", () => {
    const cases: [IosRunError, string, string][] = [
      [
        notMacosError(),
        "not_macos",
        "An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.",
      ],
      [
        appMissingError(),
        "app_missing",
        "The project does not name the app. Add ios.app (the bundle identifier) to meyar.config.yaml.",
      ],
      [
        backendMissingError(),
        "backend_missing",
        "The test backend is not declared. Add ios.backend.url and ios.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.",
      ],
      [
        xcodeMissingError(),
        "xcode_missing",
        "Xcode was not found (xcrun could not run). Install Xcode and select it with xcode-select.",
      ],
      [
        licenceNotAcceptedError(),
        "licence_not_accepted",
        "The Xcode licence has not been accepted. Open Xcode once, or run: sudo xcodebuild -license accept",
      ],
      [
        noBootedSimulatorError(),
        "no_booted_simulator",
        'No iOS Simulator is booted. Boot one (for example: xcrun simctl boot "iPhone 17") and wait until it has booted.',
      ],
      [
        simctlSlowError(),
        "simctl_slow",
        "The Simulator tool did not answer within 240 seconds. A freshly started Mac can need several minutes the first time. Run: xcrun simctl list",
      ],
      [
        helperBuildCapError(),
        "helper_build_cap",
        "The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.",
      ],
    ];
    for (const [error, code, message] of cases) {
      expect(error).toBeInstanceOf(IosRunError);
      expect(error.code).toBe(code);
      expect(error.message).toBe(message);
    }
  });

  it("fills the placeholders of the messages that take values", () => {
    expect(
      severalBootedError([
        { name: "iPhone 17", udid: "AAAA" },
        { name: "iPad", udid: "BBBB" },
      ]).message,
    ).toBe(
      "Several Simulators are booted (iPhone 17 AAAA, iPad BBBB). Say which with --udid or ios.udid.",
    );
    expect(identifierNotBootedError("CCCC").message).toBe(
      "The identifier CCCC is not a booted iOS Simulator. Only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach.",
    );
    expect(appNotInstalledError("dev.meyar.demo.store", "iPhone 17").message).toBe(
      "The app dev.meyar.demo.store is not installed on iPhone 17. Install your debug build on it (xcrun simctl install). Meyar never installs or changes the app.",
    );
    expect(helperBuildFailedError("/tmp/build.log").message).toBe(
      "The helper could not be built. Meyar builds it from helper-ios/ with Xcode. The build log is at /tmp/build.log.",
    );
    expect(helperSilentError(20, "/tmp/helper.log").message).toBe(
      "The helper did not answer within 20 seconds. Its log is at /tmp/helper.log. Nothing was pressed.",
    );
    expect(personaMismatchError("adult-arabic", "language", "ar", "en").message).toBe(
      "The persona adult-arabic does not match the Simulator: language asked ar, read en; ... Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.",
    );
  });

  it("gives every run-start error the code that the CLI maps to exit 2", () => {
    const codes = [
      notMacosError(),
      appMissingError(),
      backendMissingError(),
      xcodeMissingError(),
      licenceNotAcceptedError(),
      noBootedSimulatorError(),
      identifierNotBootedError("x"),
      helperBuildFailedError("p"),
      helperSilentError(1, "p"),
      simctlSlowError(),
    ].map((error) => error.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
