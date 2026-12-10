import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { renderAdvisoryInner } from "../src/ai/findings.js";
import { importAnswers } from "../src/ai/import.js";
import type { AiSettings } from "../src/ai/types.js";
import { planWorklist, writeWorklist } from "../src/ai/worklist.js";
import { parseDisclosureFile, parseFindingsFile } from "../src/report/ai-files.js";
import { CASES_DIR, pictureOrder, readCases } from "./support/ai-cases.js";

/*
 * SC-014: the disclosure of every agent-route run says that Meyar sent nothing and cannot check what was read, and never
 * says "sent to". Over every recorded case: worklist, the case's answers, import; then the disclosure and the advisory HTML.
 */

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

/** The sentence of contracts/agent-route.md section 6, in English and in Arabic. */
const SENT_NOTHING_EN = "Meyar sent nothing and cannot check which model read which picture.";
const SENT_NOTHING_AR = "لم يرسل معيار شيئًا ولا يستطيع التحقق من النموذج الذي قرأ كل صورة.";
/** The words the agent route must never use, in any letter case. */
const FORBIDDEN = ["sent to", "pictures sent", "the model saw"];

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function copyCase(id: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-agent-disclosure-"));
  scratch.push(root);
  const dir = path.join(root, "run");
  fs.cpSync(path.join(CASES_DIR, id), dir, { recursive: true });
  return dir;
}

describe("the agent route's disclosure says Meyar sent nothing (SC-014)", () => {
  for (const item of readCases()) {
    it(`${item.id}: the disclosure and the advisory say so, and never say sent to`, async () => {
      const dir = copyCase(item.id);
      const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
      expect(plan.kind).toBe("planned");
      if (plan.kind !== "planned") return;
      await writeWorklist(dir, plan.worklist);

      const pictures = pictureOrder(dir);
      const answers = pictures.map((file) => ({
        file,
        answer:
          item.authored !== null && file === item.authored.looked_at
            ? item.authored.answer
            : { nothing_wrong: true, findings: [] },
      }));
      fs.writeFileSync(
        path.join(dir, "ai", "answers.json"),
        `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
      );

      const outcome = await importAnswers({
        reportDir: dir,
        settings: AGENT,
        layerVersion: "0.1.0",
        dismissed: [],
      });
      expect(outcome.kind).toBe("done");

      const disclosureText = fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8");
      const disclosure = parseDisclosureFile(disclosureText);
      const findings = parseFindingsFile(
        fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"),
      );
      expect(disclosure).not.toBeNull();
      expect(findings).not.toBeNull();
      if (disclosure === null || findings === null) return;

      const html = renderAdvisoryInner(findings, disclosure);
      for (const text of [disclosureText, html]) {
        const lower = text.toLowerCase();
        for (const word of FORBIDDEN) expect(lower, word).not.toContain(word);
      }

      // The advisory names the sentence in both languages; the disclosure says it in its structured fields.
      expect(html).toContain(SENT_NOTHING_EN);
      expect(html).toContain(SENT_NOTHING_AR);
      expect(disclosure.agent?.meyarSentNothing).toBe(true);
      expect(disclosure.agent?.readCheckedByMeyar).toBe(false);
    });
  }
});
