import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILD_CAP_MS,
  buildArgs,
  buildLogPath,
  cacheFolder,
  newToken,
  startArgs,
} from "../src/ios/helper-build.js";
import { helperBuildCapError, helperBuildFailedError } from "../src/ios/types.js";

const UDID = "1A2B3C4D-1111-2222-3333-444455556666";

let scratch: string;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-helper-build-test-"));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

describe("cacheFolder", () => {
  const home = "/home/tester";

  it("ends in meyar/ios-helper with the helper version and the Xcode version", () => {
    const folder = cacheFolder({}, "1.0.0", "27.2", { platform: "linux", home });
    expect(folder).toBe(path.join(home, ".cache", "meyar", "ios-helper", "1.0.0-27.2"));
  });

  it("uses Library/Caches on macOS and ~/.cache elsewhere when XDG_CACHE_HOME is not set", () => {
    const mac = cacheFolder({}, "1.0.0", "27.2", { platform: "darwin", home });
    expect(mac).toBe(path.join(home, "Library", "Caches", "meyar", "ios-helper", "1.0.0-27.2"));
    const linux = cacheFolder({}, "1.0.0", "27.2", { platform: "linux", home });
    expect(linux.startsWith(path.join(home, ".cache"))).toBe(true);
  });

  it("uses XDG_CACHE_HOME when it is an absolute path, and ignores a relative one", () => {
    const xdg = path.join(scratch, "xdg");
    const folder = cacheFolder({ XDG_CACHE_HOME: xdg }, "1.0.0", "27.2", {
      platform: "darwin",
      home,
    });
    expect(folder).toBe(path.join(xdg, "meyar", "ios-helper", "1.0.0-27.2"));
    const relative = cacheFolder({ XDG_CACHE_HOME: "rel/cache" }, "1.0.0", "27.2", {
      platform: "linux",
      home,
    });
    expect(relative).toBe(path.join(home, ".cache", "meyar", "ios-helper", "1.0.0-27.2"));
  });

  it("changes when the Xcode version changes", () => {
    const a = cacheFolder({}, "1.0.0", "27.2", { platform: "linux", home });
    const b = cacheFolder({}, "1.0.0", "27.3", { platform: "linux", home });
    expect(a).not.toBe(b);
  });

  it("changes when the helper version changes", () => {
    const a = cacheFolder({}, "1.0.0", "27.2", { platform: "linux", home });
    const b = cacheFolder({}, "1.0.1", "27.2", { platform: "linux", home });
    expect(a).not.toBe(b);
  });

  it("cleans the versions to letters, digits, dot, underscore and dash", () => {
    const folder = cacheFolder({}, "1.0.0", "Xcode 27.2 (27C5)", { platform: "linux", home });
    expect(path.basename(folder)).toBe("1.0.0-Xcode_27.2__27C5_");
  });

  it("refuses an empty version, since no folder can be named for it", () => {
    expect(() => cacheFolder({}, "", "27.2", { platform: "linux", home })).toThrow(/empty/u);
  });
});

describe("newToken", () => {
  it("encodes 16 random bytes as 32 lowercase hexadecimal characters", () => {
    const token = newToken(() => Uint8Array.from({ length: 16 }, (_, i) => i));
    expect(token).toBe("000102030405060708090a0b0c0d0e0f");
  });

  it("is new for each call", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => newToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{32}$/u);
  });

  it("refuses a random source that does not return 16 bytes", () => {
    expect(() => newToken(() => new Uint8Array(8))).toThrow(/16 bytes/u);
  });
});

describe("build and start", () => {
  it("builds with the exact argument list of the workflow", () => {
    expect(
      buildArgs({ project: "helper-ios/MeyarHelper.xcodeproj", derivedData: "/cache/derived" }),
    ).toEqual([
      "build-for-testing",
      "-project",
      "helper-ios/MeyarHelper.xcodeproj",
      "-scheme",
      "MeyarHelper",
      "-destination",
      "generic/platform=iOS Simulator",
      "-derivedDataPath",
      "/cache/derived",
      "CODE_SIGNING_ALLOWED=NO",
    ]);
  });

  it("starts with the argument list of the spike, on one Simulator, and no value of the run in it", () => {
    expect(startArgs({ xctestrun: "/tmp/run/run.xctestrun", udid: UDID })).toEqual([
      "test-without-building",
      "-xctestrun",
      "/tmp/run/run.xctestrun",
      "-destination",
      `id=${UDID}`,
    ]);
  });

  it("adds the private result bundle after the destination, and only when it is given", () => {
    expect(
      startArgs({
        xctestrun: "/tmp/run.xctestrun",
        udid: UDID,
        resultBundle: "/tmp/m/helper.xcresult",
      }),
    ).toEqual([
      "test-without-building",
      "-xctestrun",
      "/tmp/run.xctestrun",
      "-destination",
      `id=${UDID}`,
      "-resultBundlePath",
      "/tmp/m/helper.xcresult",
    ]);
    expect(() =>
      startArgs({ xctestrun: "/tmp/run.xctestrun", udid: UDID, resultBundle: "-oops" }),
    ).toThrow();
  });

  it("refuses an identifier that is not a Simulator UUID", () => {
    expect(() => startArgs({ xctestrun: "/tmp/run.xctestrun", udid: "not-a-uuid" })).toThrow();
    expect(() => startArgs({ xctestrun: "/tmp/run.xctestrun", udid: "" })).toThrow();
  });

  it("refuses a path that xcodebuild would read as an option", () => {
    expect(() =>
      buildArgs({ project: "-showBuildSettings", derivedData: "/cache/derived" }),
    ).toThrow();
    expect(() => startArgs({ xctestrun: "-x", udid: UDID })).toThrow();
  });

  it("caps the build at ten minutes", () => {
    expect(BUILD_CAP_MS).toBe(600_000);
    expect(helperBuildCapError().message).toContain("10 minutes");
  });
});

describe("a failed build", () => {
  it("names the build log in its message", () => {
    const cache = cacheFolder({}, "1.0.0", "27.2", { platform: "linux", home: "/home/tester" });
    const log = buildLogPath(cache);
    expect(log.startsWith(cache)).toBe(true);
    expect(helperBuildFailedError(log).message).toContain(log);
  });
});
