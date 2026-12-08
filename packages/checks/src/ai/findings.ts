import fs from "node:fs";
import path from "node:path";
import { replaceAdvisoryBlock } from "../report/advisory.js";
import type { DisclosureFile, FindingCategory, FindingsFile } from "../report/ai-files.js";
import { readEvidence, writeFileAtomic } from "../report/files.js";
import { ADVISORY_HEADING, type Bilingual } from "../report/text.js";
import {
  AGENT_DROPPED,
  AGENT_LABEL_SUFFIX,
  AGENT_MODEL_LINE,
  AI_LABEL,
  ANSWERS_UNUSABLE,
  CATEGORY_NAMES,
  DISMISSED_LINE,
  MODEL_LINE,
  NOT_LISTED,
  NOT_SENT,
  PICTURES_BESIDE,
  PICTURES_READ,
  PICTURES_SENT,
  REPORTED_NOTHING,
  STOPPED_EARLY,
} from "./text.js";
import type { AiSettings, CleanedAnswer } from "./types.js";

export interface Dismissal {
  readonly pictureSha256: string;
  readonly category: FindingCategory;
}

export interface PictureReading {
  /** "evidence/screen-3.jpg" */
  readonly file: string;
  readonly sha256: string;
  /** Null when the answer was unusable or the picture was not read. */
  readonly answer: CleanedAnswer | null;
  /** The rule id of a code result this picture's page relates to, or null. Computed by the caller. */
  readonly relatesTo: string | null;
}

const PICTURE = /^evidence\/[A-Za-z0-9._-]+$/u;
/* The report page allows images only as data URIs (its content policy says img-src data:), so a picture is embedded. */
const IMAGE_URI = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/u;
/** The largest picture embedded in a page; a larger one is named but not shown. */
const MAX_EMBED_BYTES = 5 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A data URI for a PNG or JPEG, from its bytes; null for anything else or a picture over the embedding limit. */
export function imageDataUri(bytes: Uint8Array): string | null {
  if (bytes.length === 0 || bytes.length > MAX_EMBED_BYTES) return null;
  const png = PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!png && !jpeg) return null;
  return `data:image/${png ? "png" : "jpeg"};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** The findings file for one run: numbered in reading order, with the dismissed ones left out. */
export function buildFindingsFile(input: {
  settings: Pick<AiSettings, "interface" | "model" | "where">;
  readings: readonly PictureReading[];
  dismissed: readonly Dismissal[];
}): FindingsFile {
  const gone = new Set(input.dismissed.map((d) => dismissKey(d.pictureSha256, d.category)));
  const reportedNothing: string[] = [];
  const findings: FindingsFile["findings"][number][] = [];
  let dismissedLeftOut = 0;
  for (const reading of input.readings) {
    if (reading.answer === null) continue;
    if (reading.answer.reportedNothing) reportedNothing.push(reading.file);
    for (const found of reading.answer.findings) {
      if (gone.has(dismissKey(reading.sha256, found.category))) {
        dismissedLeftOut += 1;
        continue;
      }
      findings.push({
        id: `f${findings.length + 1}`,
        picture: reading.file,
        pictureSha256: reading.sha256,
        category: found.category,
        region: found.region,
        note: found.note,
        relatesTo: reading.relatesTo,
      });
    }
  }
  return {
    version: input.settings.interface === "agent" ? "1.1" : "1.0",
    model: {
      interface: input.settings.interface,
      name: input.settings.model,
      where: input.settings.where,
    },
    label:
      input.settings.interface === "agent"
        ? {
            ar: `${AI_LABEL.ar} ${AGENT_LABEL_SUFFIX.ar}`,
            en: `${AI_LABEL.en} ${AGENT_LABEL_SUFFIX.en}`,
          }
        : AI_LABEL,
    findings,
    reportedNothing,
    dismissedLeftOut,
  };
}

function dismissKey(sha256: string, category: FindingCategory): string {
  return `${sha256}\u0000${category}`;
}

/** Writes `<dir>/ai/findings.json` atomically. */
export async function writeFindings(dir: string, file: FindingsFile): Promise<void> {
  await writeFileAtomic(
    path.join(dir, "ai", "findings.json"),
    `${JSON.stringify(file, null, 2)}\n`,
  );
}

/** Escapes text for HTML, in a text node or a quoted attribute. */
function esc(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

/* The texts are fixed; this mirrors html.ts's bilingual spans without importing html.ts. */
function bi(text: Bilingual): string {
  return `<span data-l="ar" lang="ar">${esc(text.ar)}</span><span data-l="en" lang="en">${esc(text.en)}</span>`;
}

function percent(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

function findingHtml(finding: FindingsFile["findings"][number]): string {
  return `<article class="ai-finding" data-category="${esc(finding.category)}" id="${esc(finding.id)}">
<h3>${bi(CATEGORY_NAMES[finding.category])} <small><code dir="ltr">${esc(finding.id)}</code></small></h3>
<p dir="auto">${esc(finding.note)}</p>
</article>`;
}

/** One picture, shown once, with the region of each of its findings marked and named by the finding's id. */
function shotHtml(
  file: string,
  list: readonly FindingsFile["findings"][number][],
  images: ReadonlyMap<string, string>,
): string {
  const uri = images.get(file);
  if (!PICTURE.test(file) || uri === undefined || !IMAGE_URI.test(uri)) {
    return `<p><code dir="ltr">${esc(file)}</code></p>`;
  }
  const boxes = list
    .filter((finding) => finding.region !== null)
    .map((finding) => {
      const r = finding.region;
      if (r === null) return "";
      return `<span class="ai-region" title="${esc(finding.id)}" style="position:absolute;left:${percent(r.x)};top:${percent(r.y)};width:${percent(r.w)};height:${percent(r.h)};border:2px solid #c00;box-sizing:border-box"></span>`;
    })
    .join("");
  return `<figure class="ai-shot"><div style="position:relative;display:inline-block;max-width:100%"><img src="${uri}" alt="" style="display:block;max-width:100%;height:auto">${boxes}</div></figure>`;
}

/* The agent route's model line: the plain words of AGENT_MODEL_LINE, with the declared name wrapped, escaped. */
function agentModelLineHtml(findings: FindingsFile): string {
  const { name, where } = findings.model;
  const bdi = `<bdi dir="ltr">${esc(name)}</bdi>`;
  const withName = (line: string): string => {
    /* A control character cannot occur in a declared model name, so the placeholder marks the name's place. */
    const [head, tail] = line.split("\u0000");
    return `${esc(head ?? "")}${bdi}${esc(tail ?? "")}`;
  };
  const line = AGENT_MODEL_LINE("\u0000", where);
  return `<p><span data-l="ar" lang="ar">${withName(line.ar)}</span><span data-l="en" lang="en">${withName(line.en)}</span></p>`;
}

function modelLineHtml(findings: FindingsFile, disclosure: DisclosureFile): string {
  if (findings.model.interface === "agent") return agentModelLineHtml(findings);
  const { name, interface: via } = findings.model;
  const where = MODEL_LINE(findings.model.where);
  const en = `Read by <bdi dir="ltr">${esc(name)}</bdi> (<code dir="ltr">${esc(via)}</code> interface), ${esc(where.en)}, at <bdi dir="ltr">${esc(disclosure.model.host)}</bdi>.`;
  const ar = `قرأ الصور <bdi dir="ltr">${esc(name)}</bdi> (واجهة <code dir="ltr">${esc(via)}</code>)، ${esc(where.ar)}، على <bdi dir="ltr">${esc(disclosure.model.host)}</bdi>.`;
  return `<p><span data-l="ar" lang="ar">${ar}</span><span data-l="en" lang="en">${en}</span></p>`;
}

/**
 * The inner HTML (between the two markers) for a findings file and its disclosure. Every piece of text is escaped.
 * `images` maps a picture name to its data URI; a picture without one is named, not shown.
 */
export function renderAdvisoryInner(
  findings: FindingsFile,
  disclosure: DisclosureFile,
  images: ReadonlyMap<string, string> = new Map(),
): string {
  const byPicture = new Map<string, FindingsFile["findings"][number][]>();
  for (const finding of findings.findings) {
    const list = byPicture.get(finding.picture) ?? [];
    list.push(finding);
    byPicture.set(finding.picture, list);
  }
  const agent = findings.model.interface === "agent";
  const parts: string[] = [
    `<h2>${bi(ADVISORY_HEADING)}</h2>`,
    agent
      ? `<p class="ai-label">${bi(AI_LABEL)} ${bi(AGENT_LABEL_SUFFIX)}</p>`
      : `<p class="ai-label">${bi(AI_LABEL)}</p>`,
    modelLineHtml(findings, disclosure),
    agent
      ? `<p>${bi(PICTURES_READ(disclosure.sent.count))}</p>`
      : `<p>${bi(PICTURES_SENT(disclosure.sent.count))}</p>`,
  ];
  if (disclosure.answersUnusable > 0) {
    parts.push(`<p>${bi(ANSWERS_UNUSABLE(disclosure.answersUnusable))}</p>`);
  }
  if (disclosure.notSent.length > 0)
    parts.push(
      `<p>${bi(agent ? NOT_LISTED(disclosure.notSent.length) : NOT_SENT(disclosure.notSent.length))}</p>`,
    );
  if (agent && disclosure.agent) {
    const counts = disclosure.agent;
    const dropped =
      counts.answersNotOnList +
      counts.answersForLeftOutPictures +
      counts.answersDuplicate +
      counts.answersChangedPicture;
    if (dropped > 0) parts.push(`<p>${bi(AGENT_DROPPED(dropped))}</p>`);
  }
  if (disclosure.capReached !== null) {
    parts.push(`<p>${bi(STOPPED_EARLY(disclosure.capReached))}</p>`);
  }
  for (const [file, list] of byPicture) {
    parts.push(shotHtml(file, list, images), ...list.map(findingHtml));
  }
  if (findings.reportedNothing.length > 0) {
    const items = findings.reportedNothing
      .map((file) => `<li><code dir="ltr">${esc(file)}</code> ${bi(REPORTED_NOTHING)}</li>`)
      .join("");
    parts.push(`<ul class="ai-nothing">${items}</ul>`);
  }
  if (findings.dismissedLeftOut > 0) {
    parts.push(`<p>${bi(DISMISSED_LINE(findings.dismissedLeftOut))}</p>`);
  }
  parts.push(`<p>${bi(PICTURES_BESIDE)}</p>`);
  return `<section id="advisory">\n${parts.join("\n")}\n</section>`;
}

/**
 * Puts the advisory block into `<dir>/report.html`, changing only the text between the markers. When the report
 * has no markers (or does not exist) writes `<dir>/ai/findings.html` instead. Never touches report.json or the junit file.
 */
export async function publishAdvisory(
  dir: string,
  findings: FindingsFile,
  disclosure: DisclosureFile,
): Promise<{ where: "report.html" | "findings.html" }> {
  const inner = renderAdvisoryInner(findings, disclosure, await embeddedImages(dir, findings));
  const reportPath = path.join(dir, "report.html");
  const raw = await readIfExists(reportPath);
  if (raw !== null) {
    const text = raw.toString("utf8");
    // A file that is not valid UTF-8 would change bytes on a round trip, so it is not edited.
    const replaced = Buffer.from(text, "utf8").equals(raw)
      ? replaceAdvisoryBlock(text, inner)
      : null;
    if (replaced !== null) {
      await writeFileAtomic(reportPath, replaced);
      return { where: "report.html" };
    }
  }
  await writeFileAtomic(path.join(dir, "ai", "findings.html"), standalonePage(inner));
  return { where: "findings.html" };
}

/** The data URI of each picture a finding is about, read from the evidence folder; a picture that cannot be read is left out. */
async function embeddedImages(
  dir: string,
  findings: FindingsFile,
): Promise<ReadonlyMap<string, string>> {
  const images = new Map<string, string>();
  for (const file of new Set(findings.findings.map((finding) => finding.picture))) {
    if (!PICTURE.test(file)) continue;
    const bytes = await readEvidence(dir, file);
    const uri = bytes === null ? null : imageDataUri(bytes);
    if (uri !== null) images.set(file, uri);
  }
  return images;
}

async function readIfExists(file: string): Promise<Buffer | null> {
  try {
    return await fs.promises.readFile(file);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function standalonePage(inner: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(ADVISORY_HEADING.en)}</title>
</head>
<body>
${inner}
</body>
</html>
`;
}
