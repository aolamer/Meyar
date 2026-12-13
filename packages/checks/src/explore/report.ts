import fs from "node:fs";
import path from "node:path";
import { UNTRUSTED_NOTICE } from "../map/inspect.js";
import type { AndroidFind, Find } from "../map/schema.js";
import {
  type Candidate,
  type ElementResult,
  EXPLORATION_FILE,
  type Exploration,
  type ExplorePreferences,
  type JourneyWalk,
  type PageFound,
  parseExplorationFile,
  REASON_CODES,
  SKIP_REASONS,
  type StoreFinding,
} from "../report/explore-file.js";
import { isEvidencePath, writeFileAtomic } from "../report/files.js";
import { bi, entrySectionHtml, esc, SCRIPT, STYLE } from "../report/html.js";
import { ANDROID_TEXT, REASON_TEXT } from "../report/text.js";
import { type PathRecord, writePath } from "../run/path.js";
import {
  ADDRESS_LABEL,
  CANDIDATE_TEXT_LABEL,
  CANDIDATE_WHY_LABEL,
  CART_VALUE,
  CHOSEN_LABEL,
  COMPARED_LABEL,
  COMPARED_VALUE,
  ELEMENT_STATUS_LABEL,
  ELEMENTS_TITLE,
  EXPLORATION_DOCUMENT_TITLE,
  EXPLORATION_NOTE,
  EXPLORATION_TITLE,
  FIND_LABEL,
  FINDING_KIND_LABEL,
  FINDINGS_NOTE,
  FINISHED_LABEL,
  HINTS_LABEL,
  JOURNEYS_TITLE,
  LANGUAGE_LABEL,
  LANGUAGE_NAME,
  LOOKED_FOR_LABEL,
  LOOKED_ON_LABEL,
  MODE_LABEL,
  MODE_VALUE,
  NO_CHOSEN,
  NO_PAGES,
  NO_PICTURE,
  NO_SKIPPED,
  NO_WALKS,
  NONE_LABEL,
  NOT_FOUND_NOTE,
  NOT_LOOKED_FOR_LABEL,
  NOT_LOOKED_FOR_WHY,
  NOT_PROPOSED_LABEL,
  NOT_REACHED_NOTE,
  ORDER_LABEL,
  ORDER_VALUE,
  OTHERS_LABEL,
  PACK_LABEL,
  PAGE_KIND_LABEL,
  PAGE_N,
  PAGE_TITLE_LABEL,
  PAGES_TITLE,
  PICTURE_LABEL,
  PLATFORM_LABEL,
  PLATFORM_VALUE,
  PREFERENCE_LABEL,
  PREFERENCE_SOURCE_LABEL,
  PREFERENCE_VALUE_LABEL,
  PREFERENCES_TITLE,
  PRESS_LABEL,
  PRESSES_TITLE,
  PROFILE_TITLE,
  PROPOSED_JOURNEYS_LABEL,
  SCREEN_LINK,
  SKIP_REASON_LABEL,
  SKIPPED_COUNTS_LABEL,
  SKIPPED_FIRST_LABEL,
  SKIPPED_TITLE,
  SLOTS_TITLE,
  SOURCE_LABEL,
  STAGE_LABEL,
  STAGE_VALUE,
  STARTED_LABEL,
  STEPS_COUNT,
  STOPPED_AT_STEP,
  STOPPED_BY,
  STOPPED_TITLE,
  STORE_FINDINGS_TITLE,
  STORE_LABEL,
  TIME_USED,
  TIME_USED_LABEL,
  UNTRUSTED_NOTICE_AR,
  USED_PROPOSED_LABEL,
  VERDICT_LABEL,
  VERSION_LABEL,
  WALK_WHY_LABEL,
  WALKED_NO,
  WALKED_YES,
  WALL_LABEL,
  WALL_VALUE,
  WHY_LABEL,
} from "./text.js";

/** The report's file name in the exploration folder. */
export const EXPLORATION_HTML = "explore.html";

/** The pictures the report shows, by their relative path (evidence/<name>), with their bytes: the page embeds them. */
type Pictures = ReadonlyMap<string, Uint8Array>;

/** The fields a finder may name, in the order the report shows them: a web find's, then an app find's. */
const FIND_FIELDS = ["css", "id", "text", "role", "name", "after"] as const;

/** The presses, in the order the report shows them. */
const PRESS_KEYS = [
  "open",
  "search",
  "sort",
  "add_to_cart",
  "checkout",
  "fill_contact",
] as const satisfies readonly (keyof Exploration["presses"])[];

/** Escaped text in a `<bdi>`, so store text keeps its direction and cannot become markup. */
function plain(value: string): string {
  return `<bdi>${esc(value)}</bdi>`;
}

/** Escaped text in a left-to-right `<bdi>`: an address, or a value that is a path. */
function ltr(value: string): string {
  return `<bdi dir="ltr">${esc(value)}</bdi>`;
}

/** Escaped text in a left-to-right `<code>`: an identifier of the map or the pack. */
function code(value: string): string {
  return `<code dir="ltr">${esc(value)}</code>`;
}

/** Identifiers as a comma list, or the word for none. */
function codeList(values: readonly string[]): string {
  return values.length === 0 ? bi(NONE_LABEL) : values.map((value) => code(value)).join(", ");
}

/** Store text (or config values) as a comma list, or the word for none. */
function listHtml(values: readonly string[]): string {
  return values.length === 0 ? bi(NONE_LABEL) : values.map((value) => plain(value)).join(", ");
}

/** The untrusted notice that starts every section which shows store text. */
function noticeHtml(): string {
  return `<p class="warn">${bi({ ar: UNTRUSTED_NOTICE_AR, en: UNTRUSTED_NOTICE })}</p>`;
}

/** A picture by its relative path; a path the folder does not hold shows as the words, never as a broken image. */
function pictureHtml(file: string | null, available: Pictures): string {
  const bytes = file === null ? undefined : available.get(file);
  if (file === null || bytes === undefined) return `<p class="meta">${bi(NO_PICTURE)}</p>`;
  const alt = `${PICTURE_LABEL.ar} / ${PICTURE_LABEL.en}`;
  const type = file.endsWith(".png") ? "image/png" : "image/jpeg";
  // Embedded, as the run's report does: a page opened from disk shows it, and the policy allows data: pictures only.
  return `<figure><img alt="${esc(alt)}" src="data:${type};base64,${Buffer.from(bytes).toString("base64")}"><figcaption>${bi(PICTURE_LABEL)} ${code(file)}</figcaption></figure>`;
}

/** The finder as plain words: each field it names, as "field: value". */
function findText(find: Find | AndroidFind): string {
  const values: Readonly<Record<string, string | undefined>> = find;
  return FIND_FIELDS.flatMap((field) => {
    const value = values[field];
    return value === undefined ? [] : [`${field}: ${value}`];
  }).join(" · ");
}

/** True for a code the run's own reasons list; a code from elsewhere is shown as it is. */
function isReasonCode(value: string): value is (typeof REASON_CODES)[number] {
  return (REASON_CODES as readonly string[]).includes(value);
}

/** The date and time of an ISO time, to the minute, in UTC. */
function clock(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

/** The page's language: Arabic first, as the run's report does (an empty list means Arabic first too). */
function arabicFirst(exploration: Exploration): boolean {
  const languages = exploration.preferences.languages.value;
  return languages.length === 0 || languages[0] === "ar";
}

function headHtml(exploration: Exploration): string {
  const seconds = Math.max(
    0,
    Math.round((Date.parse(exploration.finished) - Date.parse(exploration.started)) / 1000),
  );
  return `<div class="top">
  <div>
    <h1>${bi(EXPLORATION_TITLE)}</h1>
    <p class="meta">${bi(STORE_LABEL)}: ${ltr(exploration.store)}</p>
    <p class="meta">${bi(STARTED_LABEL)}: ${ltr(clock(exploration.started))} · ${bi(FINISHED_LABEL)}: ${ltr(clock(exploration.finished))} · ${bi(TIME_USED_LABEL)}: ${bi(TIME_USED(seconds))}</p>
    <p class="meta">${bi(VERSION_LABEL)}: Meyar ${plain(exploration.meyar.version)}</p>
  </div>
  <div class="lang"><button type="button" data-set-lang="ar" lang="ar">${LANGUAGE_NAME.ar}</button><button type="button" data-set-lang="en" lang="en">${LANGUAGE_NAME.en}</button></div>
</div>
<p class="meta">${bi(EXPLORATION_NOTE)}</p>`;
}

function prefRow(
  key: keyof ExplorePreferences,
  value: string,
  source: ExplorePreferences["cart"]["source"],
): string {
  return `<tr><td>${bi(PREFERENCE_LABEL[key])}</td><td>${value}</td><td>${bi(PREFERENCE_SOURCE_LABEL[source])}</td></tr>`;
}

function preferencesHtml(preferences: ExplorePreferences): string {
  const rows = [
    prefRow("interests", listHtml(preferences.interests.value), preferences.interests.source),
    prefRow("languages", listHtml(preferences.languages.value), preferences.languages.source),
    prefRow("cart", bi(CART_VALUE[preferences.cart.value]), preferences.cart.source),
    prefRow("pages", plain(String(preferences.pages.value)), preferences.pages.source),
    prefRow("per_kind", plain(String(preferences.per_kind.value)), preferences.per_kind.source),
    prefRow(
      "max_minutes",
      plain(String(preferences.max_minutes.value)),
      preferences.max_minutes.source,
    ),
    prefRow("first", listHtml(preferences.first.value), preferences.first.source),
    prefRow("never", listHtml(preferences.never.value), preferences.never.source),
  ].join("");
  return `<table><thead><tr><th></th><th>${bi(PREFERENCE_VALUE_LABEL)}</th><th>${bi(SOURCE_LABEL)}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * An app's backend, with the run report's own label: test, or production at its level (constitution, Principle II:
 * every report says which). A web exploration has none.
 */
function backendHtml(exploration: Exploration): string {
  const backend = exploration.backend;
  if (backend === undefined) return "";
  const label =
    backend.kind === "production" && backend.scope !== undefined
      ? ANDROID_TEXT.backendLabelProduction(backend.scope)
      : ANDROID_TEXT.backend;
  return `<p class="meta">${bi(label)}: ${code(backend.url)}</p>`;
}

function profileHtml(exploration: Exploration): string {
  const { mode, stage, platform, pack } = exploration;
  return `<section><h2>${bi(PROFILE_TITLE)}</h2>
  <ul class="counts"><li>${bi(MODE_LABEL)}: ${mode === null ? bi(NONE_LABEL) : bi(MODE_VALUE[mode])}</li><li>${bi(STAGE_LABEL)}: ${stage === null ? bi(NONE_LABEL) : bi(STAGE_VALUE[stage])}</li><li>${bi(PLATFORM_LABEL)}: ${bi(PLATFORM_VALUE[platform])}</li></ul>
  <p class="meta">${bi(PACK_LABEL)}: ${code(pack.id)} ${code(pack.version)}</p>
  ${backendHtml(exploration)}
  <h3>${bi(PREFERENCES_TITLE)}</h3>
  ${preferencesHtml(exploration.preferences)}
</section>`;
}

function pageHtml(page: PageFound, available: Pictures): string {
  const picture =
    page.screen !== null && available.has(page.screen)
      ? `<a href="${esc(page.screen)}">${bi(SCREEN_LINK)}</a>`
      : bi(NO_PICTURE);
  return `<article class="result" id="page-${page.n}">
  <header><h3>${bi(PAGE_N(page.n))} · ${bi(PAGE_KIND_LABEL[page.kind])}</h3></header>
  <p class="meta">${bi(ADDRESS_LABEL)}: ${ltr(page.address)}</p>
  <p class="meta">${bi(PAGE_TITLE_LABEL)}: ${plain(page.title)}</p>
  <p class="meta">${bi(HINTS_LABEL)}: ${listHtml(page.hints)}</p>
  <p class="meta">${bi(LANGUAGE_LABEL)}: ${code(page.language)}</p>
  <p class="meta">${bi(WALL_LABEL)}: ${page.wall === null ? bi(NONE_LABEL) : bi(WALL_VALUE[page.wall])}</p>
  <p class="meta">${picture}</p>
</article>`;
}

function pagesHtml(exploration: Exploration, available: Pictures): string {
  const pages =
    exploration.pages.length === 0
      ? `<p>${bi(NO_PAGES)}</p>`
      : exploration.pages.map((page) => pageHtml(page, available)).join("\n");
  return `<section><h2>${bi(PAGES_TITLE)}</h2>${noticeHtml()}${pages}</section>`;
}

function candidateHtml(candidate: Candidate, available: Pictures): string {
  const why =
    candidate.why === null
      ? ""
      : `<p class="meta">${bi(WHY_LABEL)}: ${bi(CANDIDATE_WHY_LABEL[candidate.why])}</p>`;
  return `<div class="candidate">
  <p><span class="sev">${bi(VERDICT_LABEL[candidate.verdict])}</span> ${code(candidate.id)} · ${bi(PAGE_N(candidate.page))} ${code(candidate.page_name)} · ${bi(ORDER_LABEL)}: ${bi(ORDER_VALUE[candidate.order])}</p>
  <p class="meta">${bi(FIND_LABEL)}: ${code(findText(candidate.find))}</p>
  <p>${bi(CANDIDATE_TEXT_LABEL)}: ${plain(candidate.text)}</p>
  <p class="meta">${bi(HINTS_LABEL)}: ${listHtml(candidate.hints)}</p>
  ${why}
  ${pictureHtml(candidate.photo, available)}
</div>`;
}

/** The part of an element that depends on its status: the chosen candidate, what was looked for, or why not. */
function statusHtml(result: ElementResult, available: Pictures): string {
  switch (result.status) {
    case "proposed":
    case "tie":
      return result.chosen === null
        ? `<p class="meta">${bi(NO_CHOSEN)}</p>`
        : `<p class="meta">${bi(CHOSEN_LABEL)}</p>${candidateHtml(result.chosen, available)}`;
    case "not_found":
      return `<p class="meta">${bi(LOOKED_FOR_LABEL)}: ${listHtml(result.looked_for)}</p><p class="meta">${bi(LOOKED_ON_LABEL)}: ${
        result.looked_on.length === 0
          ? bi(NONE_LABEL)
          : result.looked_on.map((n) => bi(PAGE_N(n))).join(", ")
      }</p><p class="meta">${bi(NOT_FOUND_NOTE)}</p>`;
    case "not_looked_for":
      return `<p class="meta">${bi(NOT_LOOKED_FOR_LABEL)}: ${bi(NOT_LOOKED_FOR_WHY[result.why])}</p>`;
    case "not_reached":
      return `<p class="meta">${bi(NOT_REACHED_NOTE)}</p>`;
  }
}

function elementHtml(result: ElementResult, index: number, available: Pictures): string {
  const compared =
    result.compared === undefined
      ? ""
      : `<p class="meta">${bi(COMPARED_LABEL)}: ${bi(COMPARED_VALUE[result.compared])}</p>`;
  const others =
    result.others.length === 0
      ? ""
      : `<p class="meta">${bi(OTHERS_LABEL)}</p>${result.others
          .map((candidate) => candidateHtml(candidate, available))
          .join("")}`;
  return `<article class="result" id="element-${index}">
  <header><span class="sev">${bi(ELEMENT_STATUS_LABEL[result.status])}</span><h3>${code(result.element)}</h3></header>
  ${compared}
  ${statusHtml(result, available)}
  ${others}
</article>`;
}

function elementsHtml(exploration: Exploration, available: Pictures): string {
  const elements =
    exploration.elements.length === 0
      ? `<p>${bi(NONE_LABEL)}</p>`
      : exploration.elements
          .map((result, index) => elementHtml(result, index, available))
          .join("\n");
  const slots = Object.entries(exploration.slots)
    .map(([name, value]) => `<li>${code(name)}: ${plain(value)}</li>`)
    .join("");
  return `<section><h2>${bi(ELEMENTS_TITLE)}</h2>${noticeHtml()}${elements}<h3>${bi(SLOTS_TITLE)}</h3>${
    slots === "" ? `<p>${bi(NONE_LABEL)}</p>` : `<ul>${slots}</ul>`
  }</section>`;
}

function findingHtml(finding: StoreFinding, available: Pictures): string {
  const photo = finding.photo === undefined ? "" : pictureHtml(finding.photo, available);
  return `<article class="result"><header><span class="sev">${bi(FINDING_KIND_LABEL[finding.kind])}</span> <span class="meta">${bi(PAGE_N(finding.page))}</span></header><p>${plain(finding.text)}</p>${photo}</article>`;
}

function findingsHtml(exploration: Exploration, available: Pictures): string {
  const items = exploration.findings.map((finding) => findingHtml(finding, available)).join("\n");
  return `<section><h2>${bi(STORE_FINDINGS_TITLE)}</h2>${noticeHtml()}<p class="meta">${bi(FINDINGS_NOTE)}</p>${
    items === "" ? `<p>${bi(NONE_LABEL)}</p>` : items
  }</section>`;
}

function skippedHtml(skipped: Exploration["skipped"]): string {
  const counts = SKIP_REASONS.flatMap((reason) => {
    const count = skipped.counts[reason];
    return count === undefined || count === 0
      ? []
      : [`<li>${bi(SKIP_REASON_LABEL[reason])}: <bdi>${count}</bdi></li>`];
  });
  const first = skipped.first.map(
    (item) => `<li>${ltr(item.address)} · ${bi(SKIP_REASON_LABEL[item.reason])}</li>`,
  );
  const countBlock =
    counts.length === 0
      ? `<p>${bi(NO_SKIPPED)}</p>`
      : `<p class="meta">${bi(SKIPPED_COUNTS_LABEL)}</p><ul class="counts">${counts.join("")}</ul>`;
  const firstBlock =
    first.length === 0
      ? ""
      : `<p class="meta">${bi(SKIPPED_FIRST_LABEL)}</p><ol>${first.join("")}</ol>`;
  return `<section><h2>${bi(SKIPPED_TITLE)}</h2>${noticeHtml()}${countBlock}${firstBlock}</section>`;
}

function pressesHtml(presses: Exploration["presses"]): string {
  const items = PRESS_KEYS.map(
    (key) => `<li>${bi(PRESS_LABEL[key])}: <bdi>${presses[key]}</bdi></li>`,
  ).join("");
  return `<section><h2>${bi(PRESSES_TITLE)}</h2><ul class="counts">${items}</ul></section>`;
}

function walkHtml(walk: JourneyWalk): string {
  const why =
    walk.why_not === null ? "" : ` · ${bi(WHY_LABEL)}: ${bi(WALK_WHY_LABEL[walk.why_not])}`;
  const stopped =
    walk.stopped_at === null
      ? ""
      : `<p class="meta">${bi(STOPPED_AT_STEP(walk.stopped_at.step + 1))}: ${bi(REASON_TEXT[walk.stopped_at.reason])}</p>`;
  return `<article class="result"><header><h3>${code(walk.journey)}</h3></header>
  <p class="meta">${bi(walk.walked ? WALKED_YES : WALKED_NO)}${why} · ${bi(STEPS_COUNT(walk.steps.length))}</p>
  ${stopped}
  <p class="meta">${bi(USED_PROPOSED_LABEL)}: ${codeList(walk.used_proposed)}</p>
</article>`;
}

function journeysHtml(exploration: Exploration): string {
  const walks =
    exploration.walks.length === 0
      ? `<p>${bi(NO_WALKS)}</p>`
      : exploration.walks.map((walk) => walkHtml(walk)).join("\n");
  const notProposed =
    exploration.journeys.not_proposed.length === 0
      ? bi(NONE_LABEL)
      : exploration.journeys.not_proposed
          .map(
            (item) =>
              `${code(item.id)} (${isReasonCode(item.why) ? bi(REASON_TEXT[item.why]) : code(item.why)})`,
          )
          .join(", ");
  return `<section><h2>${bi(JOURNEYS_TITLE)}</h2>${walks}<p class="meta">${bi(PROPOSED_JOURNEYS_LABEL)}: ${codeList(exploration.journeys.proposed)}</p><p class="meta">${bi(NOT_PROPOSED_LABEL)}: ${notProposed}</p></section>`;
}

function stoppedHtml(exploration: Exploration): string {
  return `<section><h2>${bi(STOPPED_TITLE)}</h2><p>${bi(STOPPED_BY[exploration.stopped_by])}</p></section>`;
}

/** Extra rules for the blocks this page adds to the report's own styles. */
const EXTRA_STYLE = `.candidate{border-top:1px solid var(--line);margin-top:.5rem;padding-top:.5rem}`;

/**
 * One offline HTML page for an exploration: no network, pictures by their relative path, Arabic and English
 * together with a toggle. Every piece of store text is escaped and starts its section under the untrusted notice.
 */
function renderExplorationHtml(exploration: Exploration, available: Pictures): string {
  const lang = arabicFirst(exploration) ? "ar" : "en";
  return `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${esc(EXPLORATION_DOCUMENT_TITLE)}</title>
<style>${STYLE}${EXTRA_STYLE}</style>
</head>
<body>
<main>
${headHtml(exploration)}
${profileHtml(exploration)}
${pagesHtml(exploration, available)}
${elementsHtml(exploration, available)}
${findingsHtml(exploration, available)}
${skippedHtml(exploration.skipped)}
${pressesHtml(exploration.presses)}
${journeysHtml(exploration)}
${entrySectionHtml(
  { store: exploration.store, entry: exploration.entry, covers: exploration.covers },
  (file) => pictureHtml(file, available),
)}
${stoppedHtml(exploration)}
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

/** Writes the exploration folder; throws when the exploration or a picture name is invalid, or a file cannot be written. */
/**
 * The photos the page embeds: those given, and those the exploration names that its savers already wrote into the
 * folder. Screens are linked, not embedded, so only their presence is needed; they are read the same way.
 */
async function withReferenced(
  folder: string,
  exploration: Exploration,
  given: ReadonlyMap<string, Uint8Array>,
): Promise<Pictures> {
  const pictures = new Map(given);
  const named = [
    ...exploration.pages.map((page) => page.screen),
    ...exploration.elements.flatMap((result) =>
      [result.chosen, ...result.others].map((candidate) => candidate?.photo ?? null),
    ),
    ...exploration.findings.map((finding) => finding.photo ?? null),
  ];
  for (const name of named) {
    if (name === null || pictures.has(name) || !isEvidencePath(name)) continue;
    try {
      pictures.set(name, await fs.promises.readFile(path.join(folder, ...name.split("/"))));
    } catch {
      // A picture that was not written shows as the words "no picture".
    }
  }
  return pictures;
}

export async function writeExploration(
  folder: string,
  exploration: Exploration,
  files: {
    screens: ReadonlyMap<string, Uint8Array>;
    photos: ReadonlyMap<string, Uint8Array>;
    path: PathRecord | null;
  },
): Promise<void> {
  const valid = parseExplorationFile(JSON.stringify(exploration));
  const pictures = new Map<string, Uint8Array>();
  for (const [name, bytes] of [...files.screens, ...files.photos]) {
    if (!isEvidencePath(name)) throw new Error(`A picture must be named evidence/<name>: ${name}`);
    if (pictures.has(name)) throw new Error(`A picture is given twice: ${name}`);
    pictures.set(name, bytes);
  }
  for (const [name, bytes] of pictures) {
    await writeFileAtomic(path.join(folder, ...name.split("/")), bytes);
  }
  await writeFileAtomic(path.join(folder, EXPLORATION_FILE), `${JSON.stringify(valid, null, 2)}\n`);
  await writeFileAtomic(
    path.join(folder, EXPLORATION_HTML),
    renderExplorationHtml(valid, await withReferenced(folder, valid, pictures)),
  );
  if (files.path !== null && !(await writePath(folder, files.path))) {
    throw new Error("The path record could not be written");
  }
}
