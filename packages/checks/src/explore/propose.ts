import { type Find, isAbsent, type MapElement, type MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { groupOf, type Profile } from "../profile.js";
import type { ElementResult } from "../report/explore-file.js";
import { type Proposal, proposeScenarios, renderProposals } from "../scenarios/propose.js";
import type { ScenarioTemplate } from "../scenarios/template.js";

/**
 * The map an exploration proposes: the chosen candidate of each element whose status is proposed,
 * and nothing else. An element not found, or tied, is left out, never written as absent (FR-016).
 */
export function proposeMap(
  results: readonly ElementResult[],
  slots: Readonly<Record<string, string>>,
  store: string,
): MeyarMap {
  const elements: Record<string, MapElement> = {};
  for (const result of results) {
    if (result.status !== "proposed" || result.chosen === null) continue;
    elements[result.element] = { page: result.chosen.page_name, find: result.chosen.find };
  }
  return { version: 1, store, slots: { ...slots }, elements };
}

/** Two finds are the same when every field they can have is the same. */
function sameFind(a: Find, b: Find): boolean {
  return a.css === b.css && a.role === b.role && a.name === b.name && a.after === b.after;
}

/**
 * How each proposed element compares with the developer's map: new when the map lacks it (or there
 * is no map), same when its page and find are equal, and different otherwise. An absent entry in the
 * map counts as different, so it is never silently replaced.
 */
export function compareWithMap(
  proposal: MeyarMap,
  map: MeyarMap | null,
): Map<string, "new" | "same" | "different"> {
  const marks = new Map<string, "new" | "same" | "different">();
  for (const [id, element] of Object.entries(proposal.elements)) {
    if (isAbsent(element)) continue;
    const existing: MapElement | undefined = map?.elements[id];
    if (existing === undefined) {
      marks.set(id, "new");
    } else if (isAbsent(existing)) {
      marks.set(id, "different");
    } else if (existing.page === element.page && sameFind(existing.find, element.find)) {
      marks.set(id, "same");
    } else {
      marks.set(id, "different");
    }
  }
  return marks;
}

/** The page a step lands on: its own page name, or `checkout` for a checkout step that names none, as the runner does. */
export function stepPageOf(step: {
  readonly verb: string;
  readonly page: string | null;
}): string | null {
  return step.page ?? (step.verb === "checkout" ? "checkout" : null);
}

/**
 * The rule groups a journey feeds: a rule is fed when it needs an element whose explore.yaml page is
 * one of the journey's step pages (research 10). A pack without explore.yaml feeds nothing.
 */
export function journeyFeeds(template: ScenarioTemplate, pack: LoadedPack): Set<string> {
  const groups = new Set<string>();
  const hints = pack.exploreHints?.elements;
  if (hints === undefined) return groups;
  const pages = new Set<string>();
  for (const step of template.steps) {
    const page = stepPageOf(step);
    if (page !== null) pages.add(page);
  }
  for (const rule of pack.rules) {
    const feeds = rule.needs.some((need) => {
      const hint = hints.get(need.element);
      return hint !== undefined && pages.has(hint.page);
    });
    if (feeds) groups.add(groupOf(rule.id));
  }
  return groups;
}

/** A journey that types contact details: its step is `fill_contact`. */
function typesContact(template: ScenarioTemplate): boolean {
  return template.steps.some((step) => step.verb === "fill_contact");
}

/**
 * The reason code of a skip that proposeScenarios gives in words. A wording it does not know is
 * `not_proposable`, so a change of its text cannot write a sentence into the file.
 */
function skipCode(why: string): string {
  if (why.startsWith("already in the scenarios file (a journey of another platform")) {
    return "already_in_file_other_platform";
  }
  if (why === "already in the scenarios file") return "already_in_file";
  if (why.startsWith("needs the verb ")) return "verb_unavailable";
  if (why.startsWith("needs slots.")) return "slot_missing";
  if (why.startsWith("more than ")) return "too_many";
  return "not_proposable";
}

/**
 * The journeys to propose for this project. proposeScenarios decides what fits; this keeps only the
 * journeys that feed an interest and, for a contact journey, only when the contact details are kept.
 * Everything left out has a reason. The text is the proposal file (renderProposals). Writes nothing.
 */
export function proposeJourneys(input: {
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly slots: Readonly<Record<string, string>>;
  readonly interests: readonly string[];
  readonly existing: ReadonlySet<string>;
  readonly date: string;
  /**
   * Whether the developer's contact details are kept (`contact` in meyar.config.yaml). The Profile type
   * does not carry them, so the caller says so; absent means no.
   */
  readonly contact?: boolean;
}): { text: string; proposed: string[]; notProposed: { id: string; why: string }[] } {
  const templates = new Map(input.pack.templates.map((template) => [template.id, template]));
  const found = proposeScenarios({
    templates: input.pack.templates,
    profile: input.profile,
    platform: "web",
    slots: input.slots,
    existing: input.existing,
  });
  const wanted = new Set(input.interests);
  const kept: Proposal[] = [];
  const notProposed: { id: string; why: string }[] = [];
  for (const proposal of found.proposals) {
    const template = templates.get(proposal.id);
    if (template === undefined) {
      notProposed.push({ id: proposal.id, why: "not_proposable" });
    } else if (typesContact(template) && input.contact !== true) {
      notProposed.push({ id: proposal.id, why: "no_contact" });
    } else if (![...journeyFeeds(template, input.pack)].some((group) => wanted.has(group))) {
      notProposed.push({ id: proposal.id, why: "interest" });
    } else {
      kept.push(proposal);
    }
  }
  for (const skip of found.skipped) {
    notProposed.push({ id: skip.id, why: skipCode(skip.why) });
  }
  return {
    text: renderProposals(kept, input.date),
    proposed: kept.map((proposal) => proposal.id),
    notProposed,
  };
}
