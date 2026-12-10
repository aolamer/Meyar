import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDisclosure,
  type DisclosureInput,
  hostOf,
  writeDisclosure,
} from "../src/ai/disclosure.js";
import {
  addDismissal,
  dismissFinding,
  parseDismissed,
  readDismissedFile,
} from "../src/ai/dismiss.js";
import {
  buildFindingsFile,
  type PictureReading,
  publishAdvisory,
  renderAdvisoryInner,
  writeFindings,
} from "../src/ai/findings.js";
import { AI_LABEL, CATEGORY_NAMES, REPORTED_NOTHING } from "../src/ai/text.js";
import type { AiSettings, CleanedAnswer } from "../src/ai/types.js";
import { ADVISORY_END, ADVISORY_START, advisoryNotUsedBlock } from "../src/report/advisory.js";
import {
  type DisclosureFile,
  type FindingsFile,
  parseDisclosureFile,
  parseFindingsFile,
} from "../src/report/ai-files.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);
const KEY = "sk-test-SECRET-KEY-VALUE-123456";

const SETTINGS: Pick<AiSettings, "interface" | "model" | "where"> = {
  interface: "chat",
  model: "llava:13b",
  where: "local",
};

const CLEAN_ANSWER = (findings: CleanedAnswer["findings"]): CleanedAnswer => ({
  findings,
  reportedNothing: findings.length === 0,
  droppedCategory: 0,
  droppedExtra: 0,
});

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-findings-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function readingsFixture(): PictureReading[] {
  return [
    {
      file: "evidence/screen-1.jpg",
      sha256: HASH_A,
      answer: CLEAN_ANSWER([]),
      relatesTo: null,
    },
    {
      file: "evidence/screen-2.jpg",
      sha256: HASH_B,
      answer: null,
      relatesTo: null,
    },
    {
      file: "evidence/screen-3.jpg",
      sha256: HASH_C,
      answer: CLEAN_ANSWER([
        {
          category: "cut_off_or_overlap",
          region: { x: 0.1, y: 0.62, w: 0.7, h: 0.06 },
          note: "The delivery fee line looks cut off.",
        },
        {
          category: "not_translated",
          region: null,
          note: "A label is in English only.",
        },
      ]),
      relatesTo: "cart.delivery-fee",
    },
  ];
}

function disclosureFixture(overrides: Partial<DisclosureInput> = {}): DisclosureInput {
  return {
    settings: {
      interface: "chat",
      model: "llava:13b",
      where: "local",
      baseUrl: "http://127.0.0.1:11434/v1",
    },
    layerVersion: "0.1.0",
    askedAt: "2026-12-07T06:02:11.000Z",
    sent: [
      { file: "evidence/screen-1.jpg", sha256: HASH_A, bytes: 1000 },
      { file: "evidence/screen-3.jpg", sha256: HASH_C, bytes: 2500 },
    ],
    notSent: [{ file: "evidence/screen-9.jpg", why: "too_large" }],
    capReached: null,
    answersUnusable: 1,
    instructionsSha256: HASH_B,
    ...overrides,
  };
}

function findingsFixture(): FindingsFile {
  return buildFindingsFile({
    settings: SETTINGS,
    readings: readingsFixture(),
    dismissed: [],
  });
}

function disclosureFile(): DisclosureFile {
  return buildDisclosure(disclosureFixture());
}

describe("the bilingual texts of the layer", () => {
  it("carries the label sentences of contracts/files.md section 3 exactly", () => {
    expect(AI_LABEL).toEqual({
      ar: "رأي من الذكاء الاصطناعي، للاستئناس فقط، وقد يخطئ وقد يختلف في المرة القادمة",
      en: "Advisory AI opinion: may be wrong and may differ next time",
    });
  });

  it("names each of the six categories in both languages", () => {
    expect(Object.keys(CATEGORY_NAMES).sort()).toEqual([
      "confusing_wording",
      "cut_off_or_overlap",
      "dead_end",
      "layout_breaks",
      "not_translated",
      "other",
    ]);
    for (const name of Object.values(CATEGORY_NAMES)) {
      expect(name.ar.length).toBeGreaterThan(0);
      expect(name.en.length).toBeGreaterThan(0);
    }
  });

  it("says the model reported nothing, and never that the picture passed", () => {
    expect(REPORTED_NOTHING.en).toBe(
      "The model reported nothing on this picture. That is not a check.",
    );
    expect(REPORTED_NOTHING.en.toLowerCase()).not.toMatch(/\bok\b|\bpass/u);
  });
});

describe("buildFindingsFile", () => {
  it("numbers the findings f1, f2 ... in reading order, then finding order", () => {
    const file = findingsFixture();
    expect(file.findings.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(file.findings.map((f) => f.picture)).toEqual([
      "evidence/screen-3.jpg",
      "evidence/screen-3.jpg",
    ]);
  });

  it("skips a reading whose answer is null: neither a finding nor reported nothing", () => {
    const file = findingsFixture();
    expect(file.reportedNothing).toEqual(["evidence/screen-1.jpg"]);
    expect(file.reportedNothing).not.toContain("evidence/screen-2.jpg");
    expect(file.findings.some((f) => f.picture === "evidence/screen-2.jpg")).toBe(false);
  });

  it("copies the picture hash, relatesTo, region and note, and fills the label and model", () => {
    const file = findingsFixture();
    expect(file.findings[0]).toEqual({
      id: "f1",
      picture: "evidence/screen-3.jpg",
      pictureSha256: HASH_C,
      category: "cut_off_or_overlap",
      region: { x: 0.1, y: 0.62, w: 0.7, h: 0.06 },
      note: "The delivery fee line looks cut off.",
      relatesTo: "cart.delivery-fee",
    });
    expect(file.findings[1]?.region).toBeNull();
    expect(file.label).toEqual(AI_LABEL);
    expect(file.model).toEqual({ interface: "chat", name: "llava:13b", where: "local" });
    expect(file.version).toBe("1.0");
    expect(file.dismissedLeftOut).toBe(0);
  });

  it("leaves out a dismissed (picture, category) pair, counts it, and leaves no gap in the ids", () => {
    const file = buildFindingsFile({
      settings: SETTINGS,
      readings: readingsFixture(),
      dismissed: [{ pictureSha256: HASH_C, category: "cut_off_or_overlap" }],
    });
    expect(file.dismissedLeftOut).toBe(1);
    expect(file.findings.map((f) => f.id)).toEqual(["f1"]);
    expect(file.findings[0]?.category).toBe("not_translated");
  });

  it("does not leave out a finding of the same picture in another category", () => {
    const file = buildFindingsFile({
      settings: SETTINGS,
      readings: readingsFixture(),
      dismissed: [{ pictureSha256: HASH_C, category: "dead_end" }],
    });
    expect(file.dismissedLeftOut).toBe(0);
    expect(file.findings).toHaveLength(2);
  });

  it("produces a file that the schema reader accepts", () => {
    const text = JSON.stringify(findingsFixture());
    expect(parseFindingsFile(text)).not.toBeNull();
  });
});

describe("hostOf", () => {
  it("is the vendor's own address when there is no base address", () => {
    expect(hostOf(null)).toBe("api.anthropic.com");
  });

  it("keeps host and port, and drops the scheme, the path, the query and any user name", () => {
    expect(hostOf("http://127.0.0.1:11434/v1/chat?token=abc")).toBe("127.0.0.1:11434");
    expect(hostOf("https://user:pw@models.example.com/path")).toBe("models.example.com");
  });
});

describe("buildDisclosure", () => {
  it("writes the contract's fields, with the sum of bytes and the names and hashes sent", () => {
    const file = buildDisclosure(disclosureFixture());
    expect(file).toEqual({
      version: "1.0",
      layerVersion: "0.1.0",
      askedAt: "2026-12-07T06:02:11.000Z",
      model: { interface: "chat", name: "llava:13b", where: "local", host: "127.0.0.1:11434" },
      sent: {
        count: 2,
        bytes: 3500,
        files: [
          { file: "evidence/screen-1.jpg", sha256: HASH_A },
          { file: "evidence/screen-3.jpg", sha256: HASH_C },
        ],
      },
      notSent: [{ file: "evidence/screen-9.jpg", why: "too_large" }],
      capReached: null,
      answersUnusable: 1,
      instructionsSha256: HASH_B,
    });
    expect(parseDisclosureFile(JSON.stringify(file))).not.toBeNull();
  });

  it("contains no key, however the settings were given", () => {
    const previous = process.env.MEYAR_TEST_KEY;
    process.env.MEYAR_TEST_KEY = KEY;
    try {
      const text = JSON.stringify(
        buildDisclosure(
          disclosureFixture({
            settings: {
              interface: "messages",
              model: "some-model",
              where: "hosted",
              baseUrl: null,
            },
          }),
        ),
      );
      expect(text).not.toContain(KEY);
      expect(text).not.toContain("MEYAR_TEST_KEY");
      expect(text).toContain("api.anthropic.com");
    } finally {
      if (previous === undefined) delete process.env.MEYAR_TEST_KEY;
      else process.env.MEYAR_TEST_KEY = previous;
    }
  });
});

describe("writing the layer's JSON files", () => {
  it("writes ai/disclosure.json atomically, two-space indented with one trailing newline", async () => {
    const file = buildDisclosure(disclosureFixture());
    await writeDisclosure(dir, file);
    const text = fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8");
    expect(text).toBe(`${JSON.stringify(file, null, 2)}\n`);
    expect(fs.readdirSync(path.join(dir, "ai")).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("writes ai/findings.json the same way", async () => {
    const file = findingsFixture();
    await writeFindings(dir, file);
    const text = fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8");
    expect(text).toBe(`${JSON.stringify(file, null, 2)}\n`);
  });
});

describe("renderAdvisoryInner", () => {
  it("returns one advisory section with the parts in the contract's order", () => {
    const inner = renderAdvisoryInner(findingsFixture(), disclosureFile());
    expect(inner.match(/<section id="advisory">/gu)).toHaveLength(1);
    expect(inner.match(/<\/section>/gu)).toHaveLength(1);
    const order = [
      "Advisory AI findings",
      "Advisory AI opinion: may be wrong and may differ next time",
      "127.0.0.1:11434",
      "Pictures sent to the model: 2",
      "Answers that could not be used: 1",
      "Pictures not sent: 1",
      "The delivery fee line looks cut off.",
      "The model reported nothing on this picture. That is not a check.",
      "The pictures are in the evidence folder beside this file.",
    ];
    let at = 0;
    for (const part of order) {
      const found = inner.indexOf(part, at);
      expect(found, part).toBeGreaterThanOrEqual(at);
      at = found + part.length;
    }
  });

  it("shows the picture of each finding once, embedded, with a marked region in percent, rounded to one decimal", () => {
    const uri = "data:image/jpeg;base64,/9j/AAAA";
    const inner = renderAdvisoryInner(
      findingsFixture(),
      disclosureFile(),
      new Map([["evidence/screen-3.jpg", uri]]),
    );
    expect(inner).toContain(`<img src="${uri}"`);
    expect(inner.match(/<img /gu)).toHaveLength(1);
    expect(inner).not.toContain('src="evidence/');
    expect(inner).toContain("border:2px solid");
    expect(inner).toContain("position:relative");
    expect(inner).toContain("position:absolute");
    expect(inner).toContain("left:10.0%");
    expect(inner).toContain("top:62.0%");
    expect(inner).toContain("width:70.0%");
    expect(inner).toContain("height:6.0%");
  });

  it("names a picture it has no image for, and shows none", () => {
    const inner = renderAdvisoryInner(findingsFixture(), disclosureFile());
    expect(inner).not.toContain("<img");
    expect(inner).toContain("evidence/screen-3.jpg");
  });

  it("takes only a png or jpeg data URI as an image, never another address", () => {
    for (const bad of [
      "javascript:alert(1)",
      "https://example.invalid/x.png",
      "evidence/screen-3.jpg",
      "data:image/svg+xml;base64,PHN2Zz4=",
      'data:image/jpeg;base64,AAAA" onerror="x',
    ]) {
      const inner = renderAdvisoryInner(
        findingsFixture(),
        disclosureFile(),
        new Map([["evidence/screen-3.jpg", bad]]),
      );
      expect(inner, bad).not.toContain("<img");
    }
  });

  it("shows one picture once when it has two findings, with both regions", () => {
    const two = buildFindingsFile({
      settings: SETTINGS,
      readings: [
        {
          file: "evidence/screen-4.jpg",
          sha256: HASH_A,
          answer: CLEAN_ANSWER([
            { category: "other", region: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, note: "One." },
            { category: "dead_end", region: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, note: "Two." },
          ]),
          relatesTo: null,
        },
      ],
      dismissed: [],
    });
    const inner = renderAdvisoryInner(
      two,
      disclosureFile(),
      new Map([["evidence/screen-4.jpg", "data:image/png;base64,iVBORw0KGgo="]]),
    );
    expect(inner.match(/<img /gu)).toHaveLength(1);
    expect(inner.match(/class="ai-region"/gu)).toHaveLength(2);
  });

  it("states a stopped reading and a layer that sent but got nothing usable", () => {
    const stopped = disclosureFile();
    const inner = renderAdvisoryInner(findingsFixture(), { ...stopped, capReached: "quota" });
    expect(inner).toContain("Reading stopped early: quota");
  });

  it("shows the reported-nothing picture with the wording for it, never OK or pass", () => {
    const inner = renderAdvisoryInner(findingsFixture(), disclosureFile());
    expect(inner).toContain("evidence/screen-1.jpg");
    expect(inner).toContain(REPORTED_NOTHING.en);
    expect(inner).not.toMatch(/\bOK\b|\bpass(ed)?\b/u);
  });

  it("says how many findings the team dismissed, only when there are some", () => {
    const without = renderAdvisoryInner(findingsFixture(), disclosureFile());
    expect(without).not.toContain("dismissed by the team");
    const dismissed = buildFindingsFile({
      settings: SETTINGS,
      readings: readingsFixture(),
      dismissed: [{ pictureSha256: HASH_C, category: "cut_off_or_overlap" }],
    });
    expect(renderAdvisoryInner(dismissed, disclosureFile())).toContain(
      "1 findings dismissed by the team",
    );
  });

  it("has no script, no inline event handler and no external address", () => {
    const inner = renderAdvisoryInner(findingsFixture(), disclosureFile());
    expect(inner).not.toMatch(/<script/iu);
    expect(inner).not.toMatch(/\son[a-z]+\s*=/iu);
    expect(inner).not.toMatch(/https?:\/\//iu);
  });

  it("writes a hostile note as text: escaped, with no markup and no handler that runs", () => {
    const rlo = "‮";
    const hostile = buildFindingsFile({
      settings: SETTINGS,
      readings: [
        {
          file: "evidence/screen-5.jpg",
          sha256: HASH_A,
          answer: CLEAN_ANSWER([
            {
              category: "other",
              region: null,
              note: `<script>alert(1)</script><img src=x onerror="steal()"> & ${rlo}"'`,
            },
          ]),
          relatesTo: null,
        },
      ],
      dismissed: [],
    });
    const inner = renderAdvisoryInner(hostile, disclosureFile());
    expect(inner).not.toContain("<script>");
    expect(inner).not.toContain("<img src=x");
    expect(inner).not.toMatch(/<[a-z]+[^>]*\sonerror=/iu);
    expect(inner).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(inner).toContain("&lt;img src=x onerror=&quot;steal()&quot;&gt;");
    expect(inner).toContain("&amp;");
    expect(inner).toContain("&#39;");
    expect(inner).toContain(rlo);
  });

  it("does not put an image in when the picture name is not a plain evidence name", () => {
    const odd = buildFindingsFile({
      settings: SETTINGS,
      readings: [
        {
          file: "evidence/../secret.jpg",
          sha256: HASH_A,
          answer: CLEAN_ANSWER([{ category: "other", region: null, note: "A note." }]),
          relatesTo: null,
        },
      ],
      dismissed: [],
    });
    expect(renderAdvisoryInner(odd, disclosureFile())).not.toContain("<img");
  });
});

describe("publishAdvisory", () => {
  const REPORT_BEFORE = `<!doctype html>\n<html><body>\n<h1>Report</h1>\n<section class="group">results</section>\n${advisoryNotUsedBlock()}\n<footer>end</footer>\n</body></html>\n`;

  function writeReport(text: string): void {
    fs.writeFileSync(path.join(dir, "report.html"), text, "utf8");
  }

  it("replaces only the text between the markers and keeps every other byte", async () => {
    writeReport(REPORT_BEFORE);
    const result = await publishAdvisory(dir, findingsFixture(), disclosureFile());
    expect(result).toEqual({ where: "report.html" });
    const after = fs.readFileSync(path.join(dir, "report.html"), "utf8");
    const start = REPORT_BEFORE.indexOf(ADVISORY_START);
    const end = REPORT_BEFORE.indexOf(ADVISORY_END) + ADVISORY_END.length;
    expect(after.slice(0, after.indexOf(ADVISORY_START))).toBe(REPORT_BEFORE.slice(0, start));
    expect(after.slice(after.indexOf(ADVISORY_END) + ADVISORY_END.length)).toBe(
      REPORT_BEFORE.slice(end),
    );
    expect(after).toContain("The delivery fee line looks cut off.");
    expect(after).not.toContain("The AI layer was not used for this report.");
  });

  it("writes ai/findings.html when the report has no markers, and leaves report.html alone", async () => {
    const plain = "<html><body><p>old report</p></body></html>\n";
    writeReport(plain);
    const result = await publishAdvisory(dir, findingsFixture(), disclosureFile());
    expect(result).toEqual({ where: "findings.html" });
    expect(fs.readFileSync(path.join(dir, "report.html"), "utf8")).toBe(plain);
    const page = fs.readFileSync(path.join(dir, "ai", "findings.html"), "utf8");
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page).toContain('<meta charset="utf-8">');
    expect(page).toContain("<title>");
    expect(page).toContain('<section id="advisory">');
  });

  it("writes ai/findings.html when there is no report.html at all", async () => {
    const result = await publishAdvisory(dir, findingsFixture(), disclosureFile());
    expect(result).toEqual({ where: "findings.html" });
    expect(fs.existsSync(path.join(dir, "report.html"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "ai", "findings.html"))).toBe(true);
  });

  it("never creates or changes report.json or report.junit.xml", async () => {
    writeReport(REPORT_BEFORE);
    fs.writeFileSync(path.join(dir, "report.json"), '{"keep":true}\n', "utf8");
    fs.writeFileSync(path.join(dir, "report.junit.xml"), "<testsuites/>\n", "utf8");
    await publishAdvisory(dir, findingsFixture(), disclosureFile());
    expect(fs.readFileSync(path.join(dir, "report.json"), "utf8")).toBe('{"keep":true}\n');
    expect(fs.readFileSync(path.join(dir, "report.junit.xml"), "utf8")).toBe("<testsuites/>\n");

    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "ai-findings-fresh-"));
    try {
      await publishAdvisory(fresh, findingsFixture(), disclosureFile());
      expect(fs.existsSync(path.join(fresh, "report.json"))).toBe(false);
      expect(fs.existsSync(path.join(fresh, "report.junit.xml"))).toBe(false);
    } finally {
      fs.rmSync(fresh, { recursive: true, force: true });
    }
  });
});

describe("dismissals", () => {
  const VALID = `version: 1
dismissed:
  - picture: sha256:${HASH_A}
    category: cut_off_or_overlap
    on: 2026-12-07
`;

  it("parses the contract's shape into picture hashes and categories", () => {
    expect(parseDismissed(VALID)).toEqual([
      { pictureSha256: HASH_A, category: "cut_off_or_overlap" },
    ]);
  });

  it("accepts an empty list", () => {
    expect(parseDismissed("version: 1\ndismissed: []\n")).toEqual([]);
  });

  it("throws the fixed message, with none of the content, for an invalid shape", () => {
    const secret = "sk-very-secret-looking-text";
    const bad = [
      `version: 2\ndismissed: []\n`,
      `version: 1\ndismissed:\n  - picture: ${secret}\n    category: other\n    on: 2026-12-07\n`,
      `version: 1\ndismissed:\n  - picture: sha256:${HASH_A}\n    category: pays\n    on: 2026-12-07\n`,
      `not: [valid yaml`,
      `- just\n- a list\n`,
    ];
    for (const text of bad) {
      let message = "";
      try {
        parseDismissed(text);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toBe("the dismissals file is not valid");
      expect(message).not.toContain(secret);
    }
  });

  it("reads [] for a missing file and throws for an invalid one", async () => {
    expect(await readDismissedFile(path.join(dir, "meyar.dismissed.yaml"))).toEqual([]);
    const file = path.join(dir, "meyar.dismissed.yaml");
    fs.writeFileSync(file, "version: 9\n", "utf8");
    await expect(readDismissedFile(file)).rejects.toThrow("the dismissals file is not valid");
  });

  it("adds an entry once, keeps the others, and writes version 1 with the given day", async () => {
    const file = path.join(dir, "meyar.dismissed.yaml");
    fs.writeFileSync(file, VALID, "utf8");
    const first = await addDismissal(
      file,
      { pictureSha256: HASH_B, category: "dead_end" },
      "2026-12-08",
    );
    expect(first).toEqual({ added: true });
    const again = await addDismissal(
      file,
      { pictureSha256: HASH_B, category: "dead_end" },
      "2026-12-09",
    );
    expect(again).toEqual({ added: false });

    const text = fs.readFileSync(file, "utf8");
    expect(text).toMatch(/^version: 1$/mu);
    expect(text).toContain(`picture: sha256:${HASH_A}`);
    expect(text).toContain(`picture: sha256:${HASH_B}`);
    expect(text.match(/picture: sha256:/gu)).toHaveLength(2);
    expect(text).toContain("on: 2026-12-08");
    expect(text).not.toContain("on: 2026-12-09");
    expect(parseDismissed(text)).toEqual([
      { pictureSha256: HASH_A, category: "cut_off_or_overlap" },
      { pictureSha256: HASH_B, category: "dead_end" },
    ]);
  });

  it("creates the dismissals file when it does not exist", async () => {
    const file = path.join(dir, "meyar.dismissed.yaml");
    await addDismissal(file, { pictureSha256: HASH_C, category: "other" }, "2026-12-07");
    expect(parseDismissed(fs.readFileSync(file, "utf8"))).toEqual([
      { pictureSha256: HASH_C, category: "other" },
    ]);
  });

  it("dismisses the picture and category of a finding by its id", async () => {
    fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
    await writeFindings(dir, findingsFixture());
    const file = path.join(dir, "meyar.dismissed.yaml");
    const result = await dismissFinding(dir, "f2", file, "2026-12-07");
    expect(result).toEqual({ ok: true, added: true });
    expect(parseDismissed(fs.readFileSync(file, "utf8"))).toEqual([
      { pictureSha256: HASH_C, category: "not_translated" },
    ]);
  });

  it("reports no_findings when there is no findings file, and no_such_finding for an unknown id", async () => {
    const file = path.join(dir, "meyar.dismissed.yaml");
    expect(await dismissFinding(dir, "f1", file, "2026-12-07")).toEqual({
      ok: false,
      reason: "no_findings",
    });
    await writeFindings(dir, findingsFixture());
    expect(await dismissFinding(dir, "f99", file, "2026-12-07")).toEqual({
      ok: false,
      reason: "no_such_finding",
    });
    expect(fs.existsSync(file)).toBe(false);
  });
});
