import type { DefinedElement } from "../ai/regress.js";
import { resolveProject } from "./resolve.js";

/**
 * The elements a check may measure and the constants a rule may use: the pack's, read with the project's config, as
 * `meyar proposals accept` and `meyar ai regress` both need them.
 */
export function rulesContextOf(input: {
  config: string | null;
  pack: string | null;
  dir: string;
}): { defined: Map<string, DefinedElement>; constants: ReadonlyMap<string, number> } {
  const { pack } = resolveProject(
    { config: input.config, pack: input.pack, countries: null, stage: null, flags: [] },
    input.dir,
  );
  const defined = new Map<string, DefinedElement>(
    [...pack.elements].map(([name, definition]) => [
      name,
      { type: definition.type, many: definition.many === true },
    ]),
  );
  return { defined, constants: pack.constants };
}
