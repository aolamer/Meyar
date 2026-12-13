import path from "node:path";
import { readEvidence, writeFileAtomic } from "../report/files.js";
import { bi, esc, STYLE } from "../report/html.js";
import { lineKey, type SetupLine, type SetupProposal } from "./proposal.js";
import {
  acceptText,
  findCode,
  GROUP_TEXT,
  LINE_STATE_TEXT,
  lineText,
  ORIGIN_TEXT,
  PAGE_TEXT,
} from "./text.js";

/*
 * The setup list as one offline page (spec 010, FR-019): the store's address, one sentence, the counts, every line
 * with its photo and words, and the fingerprint with the two ways to accept. Store text is data: escaped, isolated,
 * and never an attribute, a link or a script. The same language switch as the other reports.
 */

export const SETUP_PAGE_FILE = "setup.html";

export interface SetupPageOptions {
  /** Photos by their proposal path, such as evidence/screenshot-1.jpg. A missing one gives a line without a picture. */
  readonly photos: ReadonlyMap<string, Uint8Array>;
}

export type GroupKey = keyof typeof GROUP_TEXT;
const GROUP_KEYS: readonly GroupKey[] = ["differs", "uncertain", "blocked", "certain", "same"];

/** The group a line is counted in: the same order the proposal shows, with its own words. */
export function groupOf(line: SetupLine): GroupKey {
  if (line.state === "differs") return "differs";
  if (line.state === "new" && !line.certain) return "uncertain";
  if (line.state === "not_found" || line.state === "refused") return "blocked";
  if (line.state === "new") return "certain";
  return "same";
}

/* The only script: the language switch, the same one the other reports use. */
const LANGUAGE_SWITCH = `(function(){var root=document.documentElement;document.querySelectorAll("[data-set-lang]").forEach(function(b){b.addEventListener("click",function(){var l=b.getAttribute("data-set-lang");root.lang=l;root.dir=l==="ar"?"rtl":"ltr";});});})();`;

const CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";

const SETUP_STYLE = `
.line{border:1px solid var(--line);border-radius:6px;padding:12px 16px;margin:12px 0;background:var(--card)}
.line figure{margin:8px 0}.line img{max-width:100%;height:auto;border:1px solid var(--line)}
.line h2{font-size:1.05rem;margin:0 0 6px}
.counts{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:12px}
code{word-break:break-all}
`;

function photoHtml(line: SetupLine, photos: ReadonlyMap<string, Uint8Array>): string {
  const bytes = line.photo === null ? undefined : photos.get(line.photo);
  if (line.photo === null || bytes === undefined) {
    return `<p class="meta">${bi(PAGE_TEXT.noPhoto)}</p>`;
  }
  const mime = line.photo.endsWith(".png") ? "image/png" : "image/jpeg";
  const alt = `${PAGE_TEXT.photoAlt.ar} / ${PAGE_TEXT.photoAlt.en}`;
  const data = Buffer.from(bytes).toString("base64");
  return `<figure><img alt="${esc(alt)}" src="data:${mime};base64,${data}"></figure>`;
}

function lineHtml(line: SetupLine, photos: ReadonlyMap<string, Uint8Array>): string {
  const find =
    line.kind === "element"
      ? `<p>${bi(PAGE_TEXT.find)}: <code dir="ltr">${esc(findCode(line.find))}</code></p>`
      : "";
  const others =
    line.kind === "element" && line.others.length > 0
      ? `<p>${bi(PAGE_TEXT.others)}</p><ul>${line.others
          .map(
            (other) =>
              `<li><code dir="ltr">${esc(findCode(other.find))}</code> <bdi dir="auto">${esc(other.text)}</bdi></li>`,
          )
          .join("")}</ul>`
      : "";
  const reason =
    line.reason === null
      ? ""
      : `<p>${bi(PAGE_TEXT.agentSays)}: <bdi dir="auto">${esc(line.reason)}</bdi></p>`;
  const entry = line.kind === "entry" ? `<p>${bi(PAGE_TEXT.entryNote)}</p>` : "";
  return `<article class="line" data-state="${line.state}" data-kind="${line.kind}">
${photoHtml(line, photos)}
<p><bdi dir="auto">${bi(lineText(line))}</bdi></p>
<p class="meta">${bi(LINE_STATE_TEXT[line.state])} · ${bi(ORIGIN_TEXT[line.origin])}</p>
<p>${bi(acceptText(line))}</p>
<p class="meta">${bi(PAGE_TEXT.key)}: <code dir="ltr">${esc(lineKey(line))}</code></p>
${entry}${find}${others}${reason}
<p>${bi(PAGE_TEXT.storeText)}: <bdi dir="auto">${esc(line.text)}</bdi></p>
<p class="meta">${bi(PAGE_TEXT.storeNotice)}</p>
</article>`;
}

/** The page's HTML: offline, in both languages, every store text escaped and isolated. */
export function setupPageHtml(proposal: SetupProposal, options: SetupPageOptions): string {
  const counts = new Map<GroupKey, number>(GROUP_KEYS.map((key) => [key, 0]));
  for (const line of proposal.lines) {
    const key = groupOf(line);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const countItems = GROUP_KEYS.map(
    (key) => `<li>${bi(GROUP_TEXT[key])}: <bdi>${counts.get(key) ?? 0}</bdi></li>`,
  ).join("");
  const lines = proposal.lines.map((line) => lineHtml(line, options.photos)).join("\n");
  const title = `${PAGE_TEXT.title.en} · ${PAGE_TEXT.title.ar}`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<title>${esc(title)}</title>
<style>${STYLE}${SETUP_STYLE}</style>
</head>
<body>
<main>
<div class="top">
  <div>
    <h1>${bi(PAGE_TEXT.title)}</h1>
    <p class="meta">${bi(PAGE_TEXT.store)}: <bdi dir="ltr">${esc(proposal.store)}</bdi></p>
    <p class="meta">${bi(PAGE_TEXT.made)}: <bdi dir="ltr">${esc(proposal.made)}</bdi></p>
  </div>
  <div class="lang"><button type="button" data-set-lang="ar" lang="ar">العربية</button><button type="button" data-set-lang="en" lang="en">English</button></div>
</div>
<p>${bi(PAGE_TEXT.yesCovers)}</p>
<ul class="counts">${countItems}</ul>
${lines}
<footer>
<p class="meta">${bi(PAGE_TEXT.fingerprint)}: <code dir="ltr">${esc(proposal.fingerprint)}</code></p>
<p>${bi(PAGE_TEXT.acceptCommand)} <code dir="ltr">meyar setup accept</code></p>
<p>${bi(PAGE_TEXT.chatNote)}</p>
</footer>
</main>
<script>${LANGUAGE_SWITCH}</script>
</body>
</html>
`;
}

/** Writes setup.html into the folder, reading each line's photo from its evidence folder. A missing photo is no error. */
export async function writeSetupPage(proposal: SetupProposal, outDir: string): Promise<string> {
  const photos = new Map<string, Uint8Array>();
  for (const line of proposal.lines) {
    if (line.photo === null || photos.has(line.photo)) continue;
    const bytes = await readEvidence(outDir, line.photo);
    if (bytes !== null) photos.set(line.photo, bytes);
  }
  const file = path.join(outDir, SETUP_PAGE_FILE);
  await writeFileAtomic(file, setupPageHtml(proposal, { photos }));
  return file;
}
