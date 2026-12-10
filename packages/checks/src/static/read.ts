import type { LoadedPack } from "../pack/load.js";
import type { Observation } from "../run/types.js";
import type { SiteScope } from "../safety/scope.js";
import { fetchStaticPage } from "./fetch.js";
import { hasLinkLike, isEmptyShell, readStaticPage } from "./page.js";

export interface StaticReadInput {
  readonly storeUrl: URL;
  readonly scope: SiteScope;
  readonly pack: LoadedPack;
  /** The static elements the active rules need. */
  readonly ids: readonly string[];
  readonly userAgent: string;
  readonly deadline: number;
}

/**
 * Reads the store's address once, without a browser, and answers every static element from it. What
 * cannot be read is `missing` with the reason, never a guess; a link that is not there is `missing`
 * too, because only the developer's confirmation in the map makes an absence a failure.
 */
export async function readStaticElements(
  input: StaticReadInput,
): Promise<Map<string, Observation>> {
  const observations = new Map<string, Observation>();
  if (input.ids.length === 0) return observations;
  const fetched = await fetchStaticPage(input.storeUrl, {
    scope: input.scope,
    userAgent: input.userAgent,
    deadline: input.deadline,
  });
  if (!fetched.ok) {
    for (const id of input.ids) observations.set(id, { state: "missing", reason: fetched.why });
    return observations;
  }
  const page = readStaticPage(fetched.html);
  for (const id of input.ids) {
    if (isEmptyShell(page)) {
      observations.set(id, { state: "missing", reason: "empty_shell" });
      continue;
    }
    const definition = input.pack.elements.get(id);
    const found =
      definition?.type === "link" &&
      definition.label_any !== undefined &&
      hasLinkLike(page, definition.label_any, definition.label_none);
    observations.set(
      id,
      found
        ? { state: "found", value: null, readings: { present: 1 } }
        : { state: "missing", reason: "not_found_unconfirmed" },
    );
  }
  return observations;
}
