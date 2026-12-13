import type { UnconfirmedField } from "../config/schema.js";
import { type AppliesTo, appliesTo, inScope, type Profile } from "../profile.js";

/** A fact the profile took by default, and the rules that default alone kept out of the run (FR-005). */
export interface UnconfirmedFact {
  readonly fact: UnconfirmedField;
  /** Ids of rules, sorted, that did not apply and would if only this fact were different. */
  readonly rulesKeptOut: readonly string[];
}

/** A rule as this check reads it: its id and the conditions it applies under. */
export interface RuleCondition {
  readonly id: string;
  readonly appliesTo: AppliesTo;
}

/**
 * For each fact the profile took by default, the rules it kept out. A rule counts only when
 * `appliesTo` says it does not apply, and says it would once that one part of the profile is replaced
 * by a value the rule accepts. A rule another condition keeps out is not listed, and neither is a rule
 * the chosen scope leaves out. A fact that is not a condition of any rule (mode, url) keeps none out.
 */
export function unconfirmedFacts(
  fields: readonly UnconfirmedField[],
  rules: readonly RuleCondition[],
  profile: Profile,
): UnconfirmedFact[] {
  return fields.map((fact) => ({
    fact,
    rulesKeptOut: rules
      .filter((rule) => inScope(rule.id, profile) && keptOutBy(fact, rule, profile))
      .map((rule) => rule.id)
      .sort(),
  }));
}

function keptOutBy(fact: UnconfirmedField, rule: RuleCondition, profile: Profile): boolean {
  if (appliesTo(rule.appliesTo, profile)) return false;
  const replaced = withValueFor(fact, rule.appliesTo, profile);
  return replaced !== null && appliesTo(rule.appliesTo, replaced);
}

/**
 * The profile with one part replaced by a value the rule accepts, or null when the fact is not one
 * of the rule's conditions (or the rule names no value for it).
 */
function withValueFor(
  fact: UnconfirmedField,
  applies: AppliesTo,
  profile: Profile,
): Profile | null {
  switch (fact) {
    case "countries": {
      const country = applies.countries?.[0];
      return country === undefined ? null : { ...profile, countries: [country] };
    }
    case "stage": {
      const stage = applies.stages?.[0];
      return stage === undefined ? null : { ...profile, stage };
    }
    case "customer_type": {
      const customerType = applies.customerTypes?.[0];
      return customerType === undefined ? null : { ...profile, customerType };
    }
    case "languages": {
      const language = applies.languages?.[0];
      return language === undefined ? null : { ...profile, languages: [language] };
    }
    case "payment_methods": {
      const method = applies.paymentMethods?.[0];
      return method === undefined ? null : { ...profile, paymentMethods: [method] };
    }
    case "vat_registered":
      return applies.flags?.includes("vat_registered")
        ? { ...profile, flags: [...new Set([...profile.flags, "vat_registered"])] }
        : null;
    case "mode":
    case "url":
      return null;
  }
}
