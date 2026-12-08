import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importAnswers } from "../src/ai/import.js";
import { reviewReport } from "../src/ai/review.js";
import type { AiSettings } from "../src/ai/types.js";
import { planWorklist, writeWorklist } from "../src/ai/worklist.js";
import {
  type DisclosureFile,
  type FindingsFile,
  parseDisclosureFile,
  parseFindingsFile,
} from "../src/report/ai-files.js";
import { authoredModel, type CaseFolder, readCases } from "./support/ai-cases.js";

/** The agent route's settings: no address and no key, so nothing in this file can reach the network. */
const AGENT: AiSettings = {
  enabled: true,
  interface: "agent",
  model: "claude-code",
  where: "hosted",
  baseUrl: null,
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};
/** The chat settings the stand-in comparison runs with: the same block over HTTP to a local stand-in. */
const CHAT: AiSettings = { ...AGENT, interface: "chat", baseUrl: "http://127.0.0.1:11434/v1" };

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ai-import-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A copy of a case folder under the test's temporary root. */
function copyCase(source: string): string {
  const dest = path.join(root, "run");
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

/** The findings the chat route wrote, read back from ai/findings.json before the import overwrites it. */
function readFindings(dir: string): FindingsFile {
  const parsed = parseFindingsFile(fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"));
  if (parsed === null) throw new Error("the findings file does not parse");
  return parsed;
}

/** The answers file the agent's stand-in would have written: the authored answer for its picture, nothing wrong for the rest. */
function writeAnswers(
  dir: string,
  worklistPictures: readonly { file: string }[],
  authored: CaseFolder["authored"],
): void {
  const answers = worklistPictures.map((picture) => ({
    file: picture.file,
    answer:
      authored !== null && picture.file === authored.looked_at
        ? authored.answer
        : { nothing_wrong: true, findings: [] },
  }));
  fs.writeFileSync(
    path.join(dir, "ai", "answers.json"),
    `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
  );
}

describe("the import loop over every recorded case", () => {
  for (const caseFolder of readCases()) {
    it(`gives the same findings as the chat route for ${caseFolder.id}`, async () => {
      const dir = copyCase(caseFolder.dir);

      // The chat route over the same folder with the authored stand-in: the comparison's other side.
      const chat = await reviewReport({
        reportDir: dir,
        settings: CHAT,
        client: authoredModel([caseFolder]),
        dismissed: [],
        dryRun: false,
        layerVersion: "0.1.0",
      });
      expect(chat.kind).toBe("done");
      const chatFindings = readFindings(dir);

      const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
      if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
      await writeWorklist(dir, plan.worklist);
      writeAnswers(dir, plan.worklist.pictures, caseFolder.authored);

      const outcome = await importAnswers({
        reportDir: dir,
        settings: AGENT,
        layerVersion: "0.1.0",
        dismissed: [],
      });
      if (outcome.kind !== "done") throw new Error(`expected a done import, got ${outcome.kind}`);

      expect(outcome.read).toBe(plan.worklist.pictures.length);
      expect(outcome.exit).toBe(0);
      const imported = readFindings(dir);
      expect(
        imported.findings.map((finding) => ({
          category: finding.category,
          region: finding.region,
          note: finding.note,
          picture: finding.picture,
        })),
      ).toEqual(
        chatFindings.findings.map((finding) => ({
          category: finding.category,
          region: finding.region,
          note: finding.note,
          picture: finding.picture,
        })),
      );

      const findings = parseFindingsFile(
        fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
      );
      expect(findings).not.toBeNull();
      expect(findings?.version).toBe("1.1");
      expect(findings?.model.interface).toBe("agent");
      const disclosure = parseDisclosureFile(
        fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8"),
      );
      expect(disclosure).not.toBeNull();
      expect(disclosure?.version).toBe("1.1");
      expect(disclosure?.model.interface).toBe("agent");
      expect(disclosure?.model.host).toBe("agent (declared)");
      expect(disclosure?.agent).toEqual(
        expect.objectContaining({
          meyarSentNothing: true,
          readCheckedByMeyar: false,
        }),
      );
    });
  }
});

describe("the agent block of the disclosure over a case with a planted problem", () => {
  it("counts the listed pictures as answered and the worklist's counts", async () => {
    const clipped = readCases().find((item) => item.id === "web-clipped-text");
    if (clipped === undefined) throw new Error("the web-clipped-text case is missing");
    const dir = copyCase(clipped.dir);
    const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
    if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
    await writeWorklist(dir, plan.worklist);
    writeAnswers(dir, plan.worklist.pictures, clipped.authored);

    const outcome = await importAnswers({
      reportDir: dir,
      settings: AGENT,
      layerVersion: "0.1.0",
      dismissed: [],
    });
    if (outcome.kind !== "done") throw new Error(`expected a done import, got ${outcome.kind}`);
    const disclosure: DisclosureFile | null = parseDisclosureFile(
      fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8"),
    );
    expect(disclosure?.agent).toEqual({
      meyarSentNothing: true,
      readCheckedByMeyar: false,
      listed: plan.worklist.pictures.length,
      answered: outcome.read,
      answersNotOnList: 0,
      answersForLeftOutPictures: 0,
      answersDuplicate: 0,
      answersChangedPicture: 0,
    });
    expect(disclosure?.sent.count).toBe(outcome.read);
    expect(disclosure?.notSent).toEqual(plan.worklist.notListed);
    expect(disclosure?.capReached).toBe(plan.worklist.capReached);
    expect(disclosure?.instructionsSha256).toBe(plan.worklist.instructions.sha256);
  });
});
