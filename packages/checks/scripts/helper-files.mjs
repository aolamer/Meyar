import path from "node:path";

/**
 * What the package never carries from anywhere it copies: a build's products, a developer's Xcode state, a test's
 * results and any built Apple artifact. Case does not matter (a Mac volume is not case sensitive).
 */
const NEVER_COPIED =
  /(^|[\\/])(build|deriveddata|xcuserdata|\.build|\.swiftpm|\.git)([\\/]|$)|\.(app|appex|bundle|xctest|xcresult|xctestrun|dsym|ipa|xcarchive|framework|dylib|swiftmodule|a|o|so)$/iu;

/** The kinds of file the helper's folder holds: its Swift, its project, its notes. Nothing else is packed from it. */
const HELPER_EXTENSIONS = new Set([
  ".swift",
  ".yml",
  ".md",
  ".pbxproj",
  ".xcworkspacedata",
  ".xcscheme",
  ".plist",
  ".xcconfig",
]);

/** Whether a path (relative to the folder being copied) is left out of every copy. */
export function neverCopied(relative) {
  return NEVER_COPIED.test(relative);
}

/**
 * Whether a path of `helper-ios/` goes into the package: not a never-copied one, and either a folder or a file of a
 * kind the helper holds. An allow-list on top of the deny-list, so an artifact of a kind not thought of is left out too.
 */
export function carriedFromHelper(relative, isDirectory) {
  if (NEVER_COPIED.test(relative)) return false;
  return isDirectory || HELPER_EXTENSIONS.has(path.extname(relative).toLowerCase());
}
