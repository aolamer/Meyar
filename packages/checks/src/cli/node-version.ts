/** The oldest Node.js this tool supports, as `engines.node` of package.json says. npm only warns about it. */
export const OLDEST_NODE = "22.12";

/** Why this Node.js cannot run the tool, or null when it can (spec 010, FR-043). */
export function nodeVersionProblem(version: string, oldest: string = OLDEST_NODE): string | null {
  const numbers = (text: string): [number, number] => {
    const [major = "0", minor = "0"] = text.replace(/^v/u, "").split(".");
    return [Number(major), Number(minor)];
  };
  const [major, minor] = numbers(version);
  const [oldestMajor, oldestMinor] = numbers(oldest);
  if (major > oldestMajor || (major === oldestMajor && minor >= oldestMinor)) return null;
  return `Meyar needs Node.js ${oldest} or later, and this is ${version.replace(/^v/u, "")}. Install a newer Node.js, then run the command again.`;
}
