import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

// What `meyar` carries to the developer: the helper's source and its project, so the helper can be built on
// the developer's own Mac, and nothing a build or a test leaves behind. Text only; nothing here needs a Mac.

const PACKAGE = path.join(import.meta.dirname, "..");
const SCRIPT = path.join(PACKAGE, "scripts", "copy-assets.mjs");
const windows = process.platform === "win32";

/**
 * The paths `npm pack --dry-run` would put in the package, after the helper's copy of `copy-assets.mjs` is made. Only the
 * helper is copied: the other copies (rule packs, skills) are read by other test files at the same time.
 */
function packedPaths(): string[] {
  execFileSync(process.execPath, [SCRIPT, "helper-ios"], { cwd: PACKAGE, stdio: "pipe" });
  // `--ignore-scripts`: the build that `prepack` runs is not what is being checked, only which files would be packed.
  const output = execFileSync(
    windows ? "npm.cmd" : "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts"],
    { cwd: PACKAGE, encoding: "utf8", shell: windows, stdio: ["ignore", "pipe", "pipe"] },
  );
  const listed = JSON.parse(output) as { files: { path: string }[] }[];
  return (listed[0]?.files ?? []).map((file) => file.path.replaceAll("\\", "/"));
}

describe("the package carries the helper as source", () => {
  const packed = packedPaths();

  it.each([
    "helper-ios/Sources/MeyarHelper/Server.swift",
    "helper-ios/Sources/MeyarHelper/Snapshot.swift",
    "helper-ios/Sources/MeyarHelper/State.swift",
    "helper-ios/Sources/MeyarHelper/Routes.swift",
    "helper-ios/Tests/MeyarHelperTests.swift",
    "helper-ios/project.yml",
    "helper-ios/README.md",
  ])("includes %s", (file) => {
    expect(packed).toContain(file);
  });

  it("includes no built bundle, no result of a test and no derived data", () => {
    const helper = packed.filter((file) => file.startsWith("helper-ios/"));
    expect(helper.length).toBeGreaterThan(0);
    const never =
      /(^|\/)(build|DerivedData|xcuserdata|\.build|\.swiftpm)\/|\.(app|xctest|xcresult|xctestrun|dSYM|ipa)(\/|$)/u;
    expect(helper.filter((file) => never.test(file))).toEqual([]);
  });

  it("includes only the kinds of file the helper's folder holds", () => {
    const kinds = new Set([".swift", ".yml", ".md", ".pbxproj", ".xcworkspacedata"]);
    const helper = packed.filter((file) => file.startsWith("helper-ios/"));
    expect(helper.filter((file) => !kinds.has(path.extname(file).toLowerCase()))).toEqual([]);
  });
});

interface HelperFilter {
  neverCopied(relative: string): boolean;
  carriedFromHelper(relative: string, isDirectory: boolean): boolean;
}

describe("the filter of what the package copies from the helper's folder", async () => {
  const filter = (await import(
    pathToFileURL(path.join(PACKAGE, "scripts", "helper-files.mjs")).href
  )) as HelperFilter;

  it.each([
    "Sources/MeyarHelper/Routes.swift",
    "Tests/MeyarHelperTests.swift",
    "project.yml",
    "README.md",
    "MeyarHelper.xcodeproj/project.pbxproj",
    "MeyarHelper.xcodeproj/project.xcworkspace/contents.xcworkspacedata",
  ])("carries %s", (file) => {
    expect(filter.carriedFromHelper(file, false)).toBe(true);
  });

  it.each([
    "build/Build/Products/Debug-iphonesimulator/MeyarHelperUITests-Runner.app",
    "Build/Products/x.xctestrun",
    "DerivedData/Logs/Test/run.xcresult",
    "deriveddata/x.swift",
    "MeyarHelper.xcarchive",
    "Frameworks/Thing.framework",
    "libthing.dylib",
    "Sources/MeyarHelper/Routes.o",
    "Sources/MeyarHelper/Routes.swiftmodule",
    "MeyarHelper.xcodeproj/xcuserdata/amer.xcuserdatad/xcschemes/x.xcscheme",
    ".build/debug/x.swift",
    "something.bin",
    "notes.txt",
  ])("leaves out %s", (file) => {
    expect(filter.carriedFromHelper(file, false)).toBe(false);
  });

  it("walks into folders, and not into a folder of a build", () => {
    expect(filter.carriedFromHelper("Sources", true)).toBe(true);
    expect(filter.carriedFromHelper("Sources/MeyarHelper", true)).toBe(true);
    expect(filter.carriedFromHelper("build", true)).toBe(false);
    expect(filter.carriedFromHelper("Build", true)).toBe(false);
    expect(filter.carriedFromHelper("Foo.app", true)).toBe(false);
  });
});
