import fs from "node:fs";
import path from "node:path";
import type { RegressTarget } from "../ai/regress.js";
import { parseFindingsFile } from "../report/ai-files.js";
import { PATH_FILE, parsePathRecord } from "../run/path.js";
import type { AiRegressArgs } from "./args.js";

export type TargetResult = { ok: true; target: RegressTarget } | { ok: false; message: string };

/**
 * The bug `meyar ai regress` names: a finding of the report, or the developer's note. Its messages are fixed sentences
 * and the developer's own argument; no text from a report's files is ever printed or sent from here.
 */
export async function regressTarget(input: {
  args: AiRegressArgs;
  cwd: string;
}): Promise<TargetResult> {
  const { args, cwd } = input;
  const reportAbs = path.resolve(args.reportDir);
  const report = reportLabel(reportAbs, cwd);

  let from: string;
  let category: string;
  let note: string | null;
  let picture: string | null;
  if (args.findingId !== null) {
    const findings = await readText(path.join(reportAbs, "ai", "findings.json"));
    const file = findings === null ? null : parseFindingsFile(findings);
    if (file === null) {
      return {
        ok: false,
        message: `No findings in ${args.reportDir}. Run meyar ai review ${args.reportDir} first.`,
      };
    }
    const found = file.findings.find((item) => item.id === args.findingId);
    if (found === undefined) {
      return { ok: false, message: `No finding ${args.findingId} in ${args.reportDir}.` };
    }
    from = `finding ${found.id}`;
    category = found.category;
    // The finding's own note is the model's text: it is never sent back to it.
    note = null;
    picture = found.picture;
  } else {
    from = "note";
    category = "other";
    note = args.note;
    picture = args.picture === null ? null : `evidence/${args.picture}`;
  }

  const page = picture === null ? null : await pageOf(reportAbs, picture);
  // A picture the developer named must be a screen of the report; a finding's picture may have no screen.
  if (args.findingId === null && args.picture !== null && page === null) {
    return {
      ok: false,
      message: `No screen with picture ${args.picture} in ${args.reportDir}/${PATH_FILE}.`,
    };
  }
  return {
    ok: true,
    target: { from, category, page, note, report, picture },
  };
}

/** The report folder relative to the project folder when it is inside it; otherwise only its base name. */
function reportLabel(reportAbs: string, cwd: string): string {
  const relative = path.relative(cwd, reportAbs);
  const inside = relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  return inside ? relative : path.basename(reportAbs);
}

/** The page of the screen the picture was taken on, or null when path.json (if any) has no screen with that picture. */
async function pageOf(reportAbs: string, picture: string): Promise<string | null> {
  const text = await readText(path.join(reportAbs, PATH_FILE));
  const record = text === null ? null : parsePathRecord(text);
  const screen = record?.screens.find((item) => item.picture === picture);
  return screen === undefined ? null : screen.page;
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.promises.readFile(file, "utf8");
  } catch {
    return null;
  }
}
