import { describe, expect, it } from "vitest";
import * as text from "../src/research/text.js";

const VERDICT_WORDS = /\b(pass|passed|fail|failed|score|grade|rank)\b/iu;

function allBilingual(): [string, text.RefusalCode | string, { ar: string; en: string }][] {
  const out: [string, string, { ar: string; en: string }][] = [];
  const add = (name: string, key: string, value: { ar: string; en: string }) =>
    out.push([name, key, value]);
  add("RESEARCH_LABEL", "", text.RESEARCH_LABEL);
  add("RESEARCH_TITLE", "", text.RESEARCH_TITLE);
  add("NOT_YOUR_SITE", "", text.NOT_YOUR_SITE);
  add("UNTRUSTED_TEXT_NOTE", "", text.UNTRUSTED_TEXT_NOTE);
  add("NOT_REACHED", "", text.NOT_REACHED);
  add("NO_PICTURES_KEPT", "", text.NO_PICTURES_KEPT);
  add("NOT_LEGAL_ADVICE", "", text.NOT_LEGAL_ADVICE);
  add("ROBOTS_NOT_PERMISSION", "", text.ROBOTS_NOT_PERMISSION);
  add("NO_VERDICT_NOT_YOURS", "", text.NO_VERDICT_NOT_YOURS);
  add("NO_RULE_RUN", "", text.NO_RULE_RUN);
  add("WALL_NOTE", "", text.WALL_NOTE);
  add("OWN_SITE_HINT", "", text.OWN_SITE_HINT);
  add("STORIES_LABEL", "", text.STORIES_LABEL);
  add("PICTURES_DELETED_NOTE", "", text.PICTURES_DELETED_NOTE);
  add("profileLine(null)", "", text.profileLine(null));
  add("profileLine(x)", "", text.profileLine("store"));
  add("confirmationStatement", "", text.confirmationStatement("shop.example", 30));
  add("confirmationPrompt", "", text.confirmationPrompt("shop.example"));
  add("confirmationWritten", "", text.confirmationWritten("2027-01-10"));
  add(
    "firstMessage",
    "",
    text.firstMessage({
      host: "shop.example",
      pages: 25,
      minutes: 6,
      pauseSeconds: 2,
      confirmedOn: "2026-12-12",
      validUntil: "2027-01-11",
      folder: "meyar-research/shop.example-2026-12-12",
      keepPictures: false,
      readsPerPage: 20,
    }),
  );
  add("READS_TITLE", "", text.READS_TITLE);
  add("READS_SENT", "", text.READS_SENT);
  add("NO_READ_SENT", "", text.NO_READ_SENT);
  add("EGRESS_CHECKED", "", text.EGRESS_CHECKED);
  add("andMore", "", text.andMore(3));
  for (const k of text.REFUSED_REASONS)
    add("REFUSED_REASON_LABEL", k, text.REFUSED_REASON_LABEL[k]);
  for (const code of text.REFUSAL_CODES) add("REFUSAL", code, text.REFUSAL[code]);
  for (const k of text.ENDED_BECAUSE) add("ENDED_BECAUSE_LABEL", k, text.ENDED_BECAUSE_LABEL[k]);
  for (const k of text.WALL_KINDS) add("WALL_LABEL", k, text.WALL_LABEL[k]);
  for (const k of text.RESEARCH_PAGE_KINDS)
    add("RESEARCH_KIND_LABEL", k, text.RESEARCH_KIND_LABEL[k]);
  return out;
}

describe("the words of a research visit", () => {
  it("every id has both languages, and no string is empty", () => {
    for (const [name, key, value] of allBilingual()) {
      expect(value.ar.trim(), `${name} ${key} ar`).not.toBe("");
      expect(value.en.trim(), `${name} ${key} en`).not.toBe("");
    }
  });

  it("every refusal code, wall kind, ending and page kind has a label", () => {
    expect(Object.keys(text.REFUSAL).sort()).toEqual([...text.REFUSAL_CODES].sort());
    expect(Object.keys(text.WALL_LABEL).sort()).toEqual([...text.WALL_KINDS].sort());
    expect(Object.keys(text.ENDED_BECAUSE_LABEL).sort()).toEqual([...text.ENDED_BECAUSE].sort());
    expect(Object.keys(text.RESEARCH_KIND_LABEL).sort()).toEqual(
      [...text.RESEARCH_PAGE_KINDS].sort(),
    );
  });

  it("the label says observed, public and automated, and holds no verdict word", () => {
    expect(text.RESEARCH_LABEL.en).toBe("Observed from public pages by an automated visit");
    expect(text.RESEARCH_LABEL.en).not.toMatch(VERDICT_WORDS);
  });

  it("the statement names the site, the duty, robots and the lapse", () => {
    const statement = text.confirmationStatement("shop.example", 30).en;
    expect(statement).toContain("shop.example");
    expect(statement).toContain("responsible");
    expect(statement).toContain("robots file is not permission");
    expect(statement).toContain("30 days");
    expect(statement).toContain("Do not commit or publish");
  });

  it("the first message repeats the duty and says what happens to pictures", () => {
    const base = {
      host: "shop.example",
      pages: 25,
      minutes: 6,
      pauseSeconds: 2,
      confirmedOn: "2026-12-12",
      validUntil: "2027-01-11",
      folder: "meyar-research/x",
      readsPerPage: 20,
    };
    expect(text.firstMessage({ ...base, keepPictures: false }).en).toContain(
      "deleted when the visit ends",
    );
    expect(text.firstMessage({ ...base, keepPictures: true }).en).toContain(
      "Pictures will be kept",
    );
    expect(text.firstMessage({ ...base, keepPictures: false }).en).toContain(
      "responsible for the site's terms",
    );
  });

  it("the refusal for a missing confirmation names the command the person types", () => {
    expect(text.REFUSAL.no_confirmation.en).toContain("meyar research confirm <address>");
    expect(text.REFUSAL.lapsed_confirmation.en).toContain("meyar research confirm <address>");
  });
});
