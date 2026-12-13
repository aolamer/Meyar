import { describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import {
  ALWAYS,
  type AppliesTo,
  normalizeProfile,
  type Profile,
  type ProfileInput,
} from "../src/profile.js";
import { renderHtml } from "../src/report/html.js";
import { UNCONFIRMED_TEXT, unconfirmedLine } from "../src/report/text.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";
import { type UnconfirmedFact, unconfirmedFacts } from "../src/run/unconfirmed.js";

const HOSTILE = '<img src=x onerror="alert(1)">';
const NO_PHOTOS = new Map<string, Uint8Array>();

/** A profile in which every fact is set, so a test changes only the part it is about. */
function profileOf(overrides: Partial<ProfileInput>): Profile {
  return normalizeProfile({
    countries: ["SA"],
    mode: "builder",
    stage: "live",
    customerType: "b2c",
    languages: ["ar"],
    paymentMethods: ["mada"],
    ...overrides,
  });
}

/** A rule that applies only where `applies` says; its id is the only thing a test reads back. */
function rule(id: string, applies: Partial<AppliesTo>): { id: string; appliesTo: AppliesTo } {
  return { id, appliesTo: { ...ALWAYS, ...applies } };
}

function factOf(facts: readonly UnconfirmedFact[], name: string): readonly string[] {
  const found = facts.find((fact) => fact.fact === name);
  if (found === undefined) throw new Error(`no fact ${name}`);
  return found.rulesKeptOut;
}

describe("unconfirmedFacts: the rules a default kept out (FR-005)", () => {
  it("names the countries when a rule needs a country the default did not give", () => {
    const rules = [rule("tax.ae", { countries: ["AE"] })];
    const facts = unconfirmedFacts(["countries"], rules, profileOf({ countries: ["SA"] }));
    expect(factOf(facts, "countries")).toEqual(["tax.ae"]);
  });

  it("names the stage when a rule needs a stage the default did not give", () => {
    const rules = [rule("launch.checklist", { stages: ["pre_launch"] })];
    const facts = unconfirmedFacts(["stage"], rules, profileOf({ stage: "live" }));
    expect(factOf(facts, "stage")).toEqual(["launch.checklist"]);
  });

  it("names the customer type when a rule needs another one", () => {
    const rules = [rule("b2b.terms", { customerTypes: ["b2b"] })];
    const facts = unconfirmedFacts(["customer_type"], rules, profileOf({ customerType: "b2c" }));
    expect(factOf(facts, "customer_type")).toEqual(["b2b.terms"]);
  });

  it("names the languages when a rule needs a language the default did not give", () => {
    const rules = [rule("en.copy", { languages: ["en"] })];
    const facts = unconfirmedFacts(["languages"], rules, profileOf({ languages: ["ar"] }));
    expect(factOf(facts, "languages")).toEqual(["en.copy"]);
  });

  it("names the payment methods when a rule needs a method the default did not give", () => {
    const rules = [rule("tabby.terms", { paymentMethods: ["tabby"] })];
    const facts = unconfirmedFacts(
      ["payment_methods"],
      rules,
      profileOf({ paymentMethods: ["mada"] }),
    );
    expect(factOf(facts, "payment_methods")).toEqual(["tabby.terms"]);
  });

  it("names vat_registered when a rule needs the flag and the default left it out", () => {
    const rules = [rule("vat.invoice", { flags: ["vat_registered"] })];
    const facts = unconfirmedFacts(["vat_registered"], rules, profileOf({ flags: [] }));
    expect(factOf(facts, "vat_registered")).toEqual(["vat.invoice"]);
  });

  it("lists a rule for neither fact when two facts keep it out together", () => {
    const rules = [rule("tax.ae", { countries: ["AE"], stages: ["pre_launch"] })];
    const facts = unconfirmedFacts(
      ["countries", "stage"],
      rules,
      profileOf({ countries: ["SA"], stage: "live" }),
    );
    expect(factOf(facts, "countries")).toEqual([]);
    expect(factOf(facts, "stage")).toEqual([]);
  });

  it("does not list a rule another condition keeps out", () => {
    const rules = [rule("tax.ae", { countries: ["AE"], languages: ["en"] })];
    const facts = unconfirmedFacts(
      ["countries"],
      rules,
      profileOf({ countries: ["SA"], languages: ["ar"] }),
    );
    expect(factOf(facts, "countries")).toEqual([]);
  });

  it("never lists a rule of another platform", () => {
    const rules = [rule("ios.tax", { countries: ["AE"], platforms: ["ios"] })];
    const facts = unconfirmedFacts(["countries"], rules, profileOf({ countries: ["SA"] }));
    expect(factOf(facts, "countries")).toEqual([]);
  });

  it("never lists a rule that already applies", () => {
    const rules = [rule("tax.sa", { countries: ["SA"] })];
    const facts = unconfirmedFacts(["countries"], rules, profileOf({ countries: ["SA"] }));
    expect(factOf(facts, "countries")).toEqual([]);
  });

  it("never lists a rule the chosen scope leaves out", () => {
    const rules = [rule("tax.ae", { countries: ["AE"] })];
    const profile = normalizeProfile({
      countries: ["SA"],
      scope: ["trust"],
    });
    expect(factOf(unconfirmedFacts(["countries"], rules, profile), "countries")).toEqual([]);
  });

  it("names mode and url with no rule kept out, and still names them", () => {
    const rules = [rule("tax.ae", { countries: ["AE"] })];
    const facts = unconfirmedFacts(["mode", "url"], rules, profileOf({ countries: ["SA"] }));
    expect(facts).toEqual([
      { fact: "mode", rulesKeptOut: [] },
      { fact: "url", rulesKeptOut: [] },
    ]);
  });

  it("sorts the ids of the rules a fact kept out", () => {
    const rules = [rule("tax.b", { countries: ["AE"] }), rule("tax.a", { countries: ["AE"] })];
    const facts = unconfirmedFacts(["countries"], rules, profileOf({ countries: ["SA"] }));
    expect(factOf(facts, "countries")).toEqual(["tax.a", "tax.b"]);
  });
});

function report(extra: Partial<RunReport> = {}): RunReport {
  const results: RuleResult[] = [];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-13T10:30:00.000Z",
    tool: { name: "meyar", version: "0.4.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: "http://127.0.0.1:3000",
    profile: profileOf({ countries: ["SA"], flags: [] }),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

const KEPT_OUT: UnconfirmedFact[] = [
  { fact: "countries", rulesKeptOut: ["tax.ae"] },
  { fact: "vat_registered", rulesKeptOut: [] },
];

const htmlOf = (run: RunReport): string =>
  renderHtml(run, { evidence: NO_PHOTOS, diff: null, signals: null });

describe("the report says which facts were taken by default (FR-005)", () => {
  it("puts the section in the HTML, open, with the value used and the rule kept out", () => {
    const html = htmlOf(report({ unconfirmed: KEPT_OUT }));
    expect(html).toContain('<details class="unconfirmed" open>');
    expect(html).toContain(UNCONFIRMED_TEXT.heading.en);
    expect(html).toContain(UNCONFIRMED_TEXT.heading.ar);
    expect(html).toContain("the countries you sell to: SA. Checks this kept out: tax.ae");
    expect(html).toContain(UNCONFIRMED_TEXT.way.en);
    expect(html).toContain(UNCONFIRMED_TEXT.way.ar);
  });

  it("says in both languages when a default kept out no check", () => {
    const html = htmlOf(report({ unconfirmed: [{ fact: "vat_registered", rulesKeptOut: [] }] }));
    expect(html).toContain('<details class="unconfirmed">');
    expect(html).toContain("not registered for VAT. It kept no check out.");
    expect(html).toContain(UNCONFIRMED_TEXT.nothingKept.ar);
  });

  it("states a VAT default as the flag was used", () => {
    const en = unconfirmedLine({ fact: "vat_registered", rulesKeptOut: [] }, profileOf({}));
    expect(en.en).toContain("not registered for VAT");
    const registered = unconfirmedLine(
      { fact: "vat_registered", rulesKeptOut: [] },
      profileOf({ flags: ["vat_registered"] }),
    );
    expect(registered.en).toContain("registered for VAT");
    expect(registered.en).not.toContain("not registered");
  });

  it("shows no value for url", () => {
    const line = unconfirmedLine({ fact: "url", rulesKeptOut: [] }, profileOf({}));
    expect(line.en).toBe(`${UNCONFIRMED_TEXT.facts.url.en}. It kept no check out.`);
  });

  it("escapes a hostile id and a hostile value in the HTML", () => {
    const hostile = report({
      unconfirmed: [{ fact: "countries", rulesKeptOut: [HOSTILE] }],
      profile: profileOf({ countries: [HOSTILE] }),
    });
    const html = htmlOf(hostile);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("says in the HTML that the profile records no confirmations when the list is null", () => {
    const html = htmlOf(report({ unconfirmed: null }));
    expect(html).toContain('<details class="unconfirmed">');
    expect(html).toContain(UNCONFIRMED_TEXT.notRecorded.en);
    expect(html).toContain(UNCONFIRMED_TEXT.notRecorded.ar);
  });

  it("writes the same HTML for an absent field and for an empty list", () => {
    const base = htmlOf(report());
    expect(htmlOf(report({ unconfirmed: [] }))).toBe(base);
    expect(htmlOf(report({ unconfirmed: undefined }))).toBe(base);
    expect(base).not.toContain("unconfirmed");
  });

  it("writes the same terminal text for an absent field and for an empty list", () => {
    const base = formatReport(report(), null);
    expect(formatReport(report({ unconfirmed: [] }), null)).toBe(base);
    expect(base).not.toContain(UNCONFIRMED_TEXT.heading.en);
  });

  it("puts short lines in the terminal before the results, and the way to confirm", () => {
    const text = formatReport(report({ unconfirmed: KEPT_OUT }), null);
    expect(text).toContain(UNCONFIRMED_TEXT.heading.en);
    expect(text).toContain("the countries you sell to: SA. Checks this kept out: tax.ae");
    expect(text).toContain("not registered for VAT. It kept no check out.");
    expect(text).toContain("meyar init --force");
    expect(text.indexOf(UNCONFIRMED_TEXT.heading.en)).toBeGreaterThan(text.indexOf("Meyar 0.4.0"));
    expect(text.indexOf(UNCONFIRMED_TEXT.heading.en)).toBeLessThan(text.indexOf("passed,"));
  });

  it("says in the terminal that the profile records no confirmations when the list is null", () => {
    const text = formatReport(report({ unconfirmed: null }), null);
    expect(text).toContain(UNCONFIRMED_TEXT.notRecorded.en);
  });
});
