import { stringify } from "yaml";
import { appliesTo, type Platform, type Profile } from "../profile.js";
import { type RawStep, stepToFile, verbsOf } from "../run/scenario.js";
import { fillTemplate, type ScenarioTemplate } from "./template.js";

/** At most this many journeys are proposed at once, so the developer can read them all. */
export const MAX_PROPOSALS = 8;

export interface Proposal {
  readonly id: string;
  readonly title: string;
  /** The pack template the journey was proposed from; null for a journey drafted by an agent. */
  readonly from: string | null;
  readonly platform: Platform;
  /** The journey's language when the draft names one; absent otherwise. */
  readonly language?: string | null;
  readonly steps: readonly RawStep[];
}

export interface Skipped {
  readonly id: string;
  readonly why: string;
}

export interface Proposed {
  readonly proposals: readonly Proposal[];
  readonly skipped: readonly Skipped[];
}

/**
 * Chooses the templates that fit the project and fills their blanks from the store's map. A
 * template the project does not match is left out silently; one that fits but cannot be proposed
 * is listed with the reason, so the developer knows what to give. Nothing here opens a browser.
 */
export function proposeScenarios(input: {
  readonly templates: readonly ScenarioTemplate[];
  readonly profile: Profile;
  /** The platform the journeys are for; the web by default. */
  readonly platform?: Platform;
  readonly slots: Readonly<Record<string, string>>;
  /** Scenario ids already in the scenarios file, on any platform: they are never proposed again. */
  readonly existing: ReadonlySet<string>;
  /** The ids in the file that are journeys of the other platform. */
  readonly existingOnOtherPlatform?: ReadonlySet<string>;
}): Proposed {
  const proposals: Proposal[] = [];
  const skipped: Skipped[] = [];
  const platform: Platform = input.platform ?? "web";
  const profile: Profile = { ...input.profile, platform };
  const verbs = verbsOf(platform) as readonly string[];
  const arabic = profile.languages[0] === "ar";
  for (const template of input.templates) {
    if (!appliesTo(template.appliesTo, profile)) continue;
    if (input.existing.has(template.id)) {
      const otherPlatform = input.existingOnOtherPlatform?.has(template.id) === true;
      skipped.push({
        id: template.id,
        why: otherPlatform
          ? "already in the scenarios file (a journey of another platform; use another file with --scenarios)"
          : "already in the scenarios file",
      });
      continue;
    }
    const unavailable = template.steps.find((step) => !verbs.includes(step.verb));
    if (unavailable !== undefined) {
      skipped.push({
        id: template.id,
        why: `needs the verb ${unavailable.verb}, which is not available yet`,
      });
      continue;
    }
    const missing = template.slots.filter((name) => input.slots[name] === undefined);
    if (missing.length > 0) {
      skipped.push({
        id: template.id,
        why: `needs ${missing.map((name) => `slots.${name}`).join(", ")} in the store map`,
      });
      continue;
    }
    if (proposals.length >= MAX_PROPOSALS) {
      skipped.push({ id: template.id, why: `more than ${MAX_PROPOSALS} proposals at once` });
      continue;
    }
    const steps = fillTemplate(template, input.slots);
    if (steps === null) continue;
    proposals.push({
      id: template.id,
      title: arabic ? template.title.ar : template.title.en,
      from: template.id,
      platform,
      steps,
    });
  }
  return { proposals, skipped };
}

const HEADER = (date: string): string =>
  `# Proposed by meyar scenarios propose on ${date}. Nothing in this file runs.
# Read each journey, edit a step, delete a scenario or add your own, then approve:
#   meyar scenarios approve --from <this file>
# Approved scenarios are copied into meyar.scenarios.yaml with the date and a fingerprint.
`;

/** One proposed journey in the shape of a scenarios file, with no approval. */
function fileFormOf(proposal: Proposal): Record<string, unknown> {
  return {
    id: proposal.id,
    title: proposal.title,
    ...(proposal.from === null ? {} : { from: proposal.from }),
    // Every app journey names its platform, so that it loads as an app journey and not as a web one.
    ...(proposal.platform === "web" ? {} : { platform: proposal.platform }),
    ...(proposal.language ? { language: proposal.language } : {}),
    steps: proposal.steps.map(stepToFile),
  };
}

/**
 * The text of a proposal file: the same format as meyar.scenarios.yaml, with no approval. `kept` holds
 * the journeys already in the file, as they read: one with the id of a new proposal is replaced in its
 * place, every other stays as it is, and the new ones follow.
 */
export function renderProposals(
  proposals: readonly Proposal[],
  date: string,
  kept: readonly Record<string, unknown>[] = [],
): string {
  const fresh = new Map(proposals.map((proposal) => [proposal.id, fileFormOf(proposal)]));
  const keptIds = new Set(kept.map((entry) => entry.id));
  const inPlace = kept.map((entry) => fresh.get(String(entry.id)) ?? entry);
  const added = proposals
    .filter((proposal) => !keptIds.has(proposal.id))
    .map((proposal) => fileFormOf(proposal));
  const scenarios = [...inPlace, ...added];
  return `${HEADER(date)}${stringify({ version: 1, scenarios }, { lineWidth: 0 })}`;
}
