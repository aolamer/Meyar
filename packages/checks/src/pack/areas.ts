import type { LoadedPack } from "./load.js";

/** A group of a pack's rules that a developer checks together, such as checkout. */
export interface Area {
  readonly id: string;
  readonly title: { readonly ar: string; readonly en: string };
  /** The rule prefixes in the area: the part of a rule id before its first dot. */
  readonly rules: readonly string[];
}

/** The part of a rule id before its first dot: checkout for checkout.vat. */
export function prefixOf(ruleId: string): string {
  const dot = ruleId.indexOf(".");
  return dot === -1 ? ruleId : ruleId.slice(0, dot);
}

/**
 * The areas a pack's rules fall in. The declared areas come first, in file order, and only those that
 * hold a rule of this pack. Then each prefix that no declared area names gets an area of its own, in
 * the order the rules come, so every rule falls in some area.
 */
export function areasOf(pack: Pick<LoadedPack, "areas" | "rules">): readonly Area[] {
  const prefixes = pack.rules.map((rule) => prefixOf(rule.id));
  const held = new Set(prefixes);
  const named = new Set((pack.areas ?? []).flatMap((area) => area.rules));
  const declared = (pack.areas ?? []).filter((area) => area.rules.some((p) => held.has(p)));
  const own = [...new Set(prefixes)]
    .filter((prefix) => !named.has(prefix))
    .map((prefix) => ({ id: prefix, title: { ar: prefix, en: prefix }, rules: [prefix] }));
  return [...declared, ...own];
}

/** The id of the area a rule falls in: its own prefix when no area names that prefix. */
export function areaOfRule(areas: readonly Area[], ruleId: string): string {
  const prefix = prefixOf(ruleId);
  return areas.find((area) => area.rules.includes(prefix))?.id ?? prefix;
}

/**
 * The rule prefixes that names of a profile's `scope` stand for. An area id gives the prefixes of its area, and any other
 * name is a prefix itself, as 0.3.3 took it. An area and a prefix may share a name: checkout holds payments too.
 */
export function prefixesOfScope(
  scope: readonly string[],
  pack: Pick<LoadedPack, "areas" | "rules">,
): string[] {
  const areas = areasOf(pack);
  return [
    ...new Set(scope.flatMap((name) => areas.find((area) => area.id === name)?.rules ?? [name])),
  ];
}
