// The dashboard page. It runs in the developer's browser, never in Node: tsconfig.ui.json compiles it with the DOM
// library to dist/dashboard/ui/app.js, and no Node code imports it. It only reads what the local server answers.
//
// Rules this file keeps (contracts/dashboard.md section 3):
//  - Text that came from a report, a map or a finding is put on the page as text nodes only, never parsed as markup:
//    no call in this file turns a string into elements or into code (a test searches the file for every such call).
//  - A picture is shown only from /file/<run>/evidence/<plain name>.
//  - It makes requests to the same origin only, and sends nothing but GET.

type Lang = "ar" | "en";
interface Bi {
  ar: string;
  en: string;
}
type Status = "pass" | "fail" | "not_applicable" | "could_not_test" | "map_stale";

interface Counts {
  pass: number;
  fail: number;
  notApplicable: number;
  couldNotTest: number;
  mapStale: number;
}
interface Persona {
  id: string;
  text: string;
}
// The browser build has its own source root and cannot import profile.ts, so the platform list is written out here too.
interface RunSummary {
  id: number;
  folder: string;
  generatedAt: string;
  platform: "web" | "android" | "ios";
  persona: Persona | null;
  counts: Counts;
  // "partial: …" when the run checked part of the pack; null when it checked everything.
  partial: Bi | null;
}
interface Result {
  ruleId: string;
  title: Bi;
  severity: "blocker" | "advice";
  status: Status;
  reason: string | null;
  measured: { element: string; value: number | null; as: string } | null;
  expected: { comparison: string; value: number; tolerance: number } | null;
  elements: string[];
  scenario: string | null;
}
interface Screen {
  id: string;
  scenario: string;
  page: string;
  picture: string | null;
  size: { width: number; height: number } | null;
  contactTyped: boolean;
}
interface Finding {
  id: string;
  picture: string;
  category: string;
  region: { x: number; y: number; w: number; h: number } | null;
  note: string;
  relatesTo: string | null;
}
interface Findings {
  model: { interface: string; name: string; where: "local" | "hosted" };
  label: Bi;
  findings: Finding[];
  reportedNothing: string[];
  dismissedLeftOut: number;
}
interface Disclosure {
  layerVersion: string;
  askedAt: string;
  model: { interface: string; name: string; where: "local" | "hosted"; host: string };
  sent: { count: number; bytes: number; files: { file: string; sha256: string }[] };
  notSent: { file: string; why: string }[];
  capReached: string | null;
  answersUnusable: number;
  agent?: {
    meyarSentNothing: true;
    readCheckedByMeyar: false;
    listed: number;
    answered: number;
    answersNotOnList: number;
    answersForLeftOutPictures: number;
    answersDuplicate: number;
    answersChangedPicture: number;
  };
}
interface RunDetail {
  id: number;
  folder: string;
  header: {
    generatedAt: string;
    store: string;
    platform: "web" | "android" | "ios";
    persona: Persona | null;
    toolVersion: string;
    packId: string;
    packVersion: string;
    score: number | null;
    timedOut: boolean;
    // The level of a run against a production backend; null on a test run.
    production: "read_only" | "full" | null;
    partial: Bi | null;
  };
  results: Result[];
  path: { screens: Screen[] } | null;
  findings: Findings | null;
  disclosure: Disclosure | null;
  evidence: string[];
  evidenceRecords: { element: string; page: string; file: string }[];
  missing: string[];
  // The run's signals.json, or null when the folder has none. Store text: shown as text only, labelled.
  signals: StoreSignals | null;
  // Rules that apply to the profile and were not chosen: ids, shown as text.
  notChosen: string[];
  notChosenWords: { heading: Bi; sentence: Bi } | null;
}
// signals.json, as runs.ts shapes it for the page. Every string in it is text the store sent (or a count).
interface StoreLabels {
  frame: Bi;
  frameNote: Bi;
  step: Bi;
  callsTitle: Bi;
  noCalls: Bi;
  status: Bi;
  answerTime: Bi;
  shapeFailed: Bi;
  outcome: Record<string, Bi>;
  block: Bi;
  present: Bi;
  identifying: Bi;
  otherNames: Bi;
  params: Bi;
  none: Bi;
  consent: Bi;
  consentValue: Record<string, Bi>;
  delivered: Bi;
  blocked: Bi;
}
interface StoreCall {
  method: string;
  pattern: string;
  status: number | null;
  outcome: string;
  answer_ms: number | null;
  shape_paths?: string[];
}
interface StoreEvent {
  platform: string;
  endpoint: string;
  name: string;
  params: Record<string, string | number | { [key: string]: string | number }[]>;
  identifying: string[];
  otherNames: string[];
  consent: string | null;
  delivered: boolean;
}
interface StoreStep {
  scenario: string;
  step: number;
  consoleErrors: number | null;
  calls: StoreCall[];
  tracking: StoreEvent[];
  unreadable: { endpoint: string; count: number }[];
}
interface StoreSignals {
  steps: StoreStep[];
  labels: StoreLabels;
}
interface Card {
  key: string;
  page: string;
  scenarios: string[];
  pictures: string[];
  size: { width: number; height: number } | null;
  contactTyped: boolean;
}
interface RunLine {
  run: number;
  cards: number[];
}
interface Heat {
  points: { x: number; y: number; weight: number }[];
  unlocated: number;
  refused: number;
  failed: number;
}
interface Layout {
  cards: Card[];
  lines: RunLine[];
  heat: Heat[];
  colours: string[];
}
interface Diff {
  a: number;
  b: number;
  // "Not compared: N" when either run is a part and a rule only one run has is counted; else null.
  notCompared: Bi | null;
  rows: {
    ruleId: string;
    scenario: string | null;
    a: Status | null;
    b: Status | null;
    differs: boolean;
  }[];
}

// ---------------------------------------------------------------------------------------------- words

const STATUSES: readonly Status[] = [
  "pass",
  "fail",
  "not_applicable",
  "could_not_test",
  "map_stale",
];
const STATUS_WORD: Record<Status, Bi> = {
  pass: { ar: "ناجح", en: "Passed" },
  fail: { ar: "فاشل", en: "Failed" },
  not_applicable: { ar: "لا ينطبق", en: "Not applicable" },
  could_not_test: { ar: "تعذّر الاختبار", en: "Could not test" },
  map_stale: { ar: "الخريطة قديمة", en: "Map stale" },
};
// A shape for each result as well as a colour, so the five are told apart without seeing colour.
const STATUS_GLYPH: Record<Status, string> = {
  pass: "✓",
  fail: "✕",
  not_applicable: "–",
  could_not_test: "?",
  map_stale: "↻",
};
const CATEGORY_WORD: Record<string, Bi> = {
  cut_off_or_overlap: { ar: "قطع أو تداخل في النص", en: "Cut off or overlapping" },
  not_translated: { ar: "نص غير مترجم", en: "Not translated" },
  layout_breaks: { ar: "خلل في التخطيط", en: "Layout breaks" },
  confusing_wording: { ar: "صياغة مربكة", en: "Confusing wording" },
  dead_end: { ar: "طريق مسدود", en: "Dead end" },
  other: { ar: "أخرى", en: "Other" },
};
const NOT_SENT_WORD: Record<string, Bi> = {
  contact_typed: { ar: "كُتب رقم تواصل قبل هذه الصورة", en: "A contact detail had been typed" },
  too_large: { ar: "الصورة أكبر من الحد", en: "Larger than the size limit" },
  cap: { ar: "بلغ الحد الأقصى", en: "A cap was reached" },
  dismissed: { ar: "استبعدها الفريق", en: "Dismissed by the team" },
  unreadable: { ar: "تعذّرت قراءتها", en: "Could not be read" },
};
const WORDS = {
  title: { ar: "لوحة ميّار", en: "Meyar dashboard" },
  subtitle: { ar: "للقراءة فقط، على جهازك فقط", en: "Read only, on this machine only" },
  language: { ar: "English", en: "العربية" },
  heatOn: { ar: "إظهار خريطة الضغطات", en: "Show press heat" },
  heatOff: { ar: "إخفاء خريطة الضغطات", en: "Hide press heat" },
  runs: { ar: "التشغيلات", en: "Runs" },
  runsHelp: {
    ar: "اختر تشغيلًا واحدًا، أو اثنين للمقارنة بينهما جنبًا إلى جنب.",
    en: "Choose one run, or two to see them side by side.",
  },
  noRuns: { ar: "لا توجد تشغيلات.", en: "No runs were found." },
  map: { ar: "خريطة الشاشات", en: "Map of screens" },
  mapHelp: {
    ar: "كل بطاقة صفحة وصل إليها التشغيل. الخط يُظهر مسار كل تشغيل.",
    en: "Each card is a page the run reached. A line shows the path of each run.",
  },
  noPath: {
    ar: "هذا التشغيل بلا سجل مسار، فلا توجد خريطة ولا خريطة ضغطات.",
    en: "This run has no path record, so there is no map or heat.",
  },
  noPicture: { ar: "لا توجد صورة", en: "no picture" },
  pickRun: { ar: "اختر تشغيلًا.", en: "Choose a run." },
  loading: { ar: "جارٍ التحميل…", en: "Loading…" },
  failedToLoad: {
    ar: "تعذّر تحميل البيانات من الخادم المحلي.",
    en: "The local server could not be read.",
  },
  card: { ar: "الشاشة", en: "Screen" },
  pickCard: {
    ar: "اختر بطاقة لرؤية فحوصاتها وصورتها.",
    en: "Choose a card to see its checks and picture.",
  },
  scenarios: { ar: "الرحلات", en: "Journeys" },
  pictureN: { ar: "الصورة", en: "Picture" },
  contactNote: {
    ar: "كان رقم تواصل قد كُتب عندما التُقطت هذه الصورة؛ لا تُرسل إلى أي نموذج.",
    en: "A contact detail had been typed when this picture was taken; it is never sent to a model.",
  },
  presses: { ar: "الضغطات على هذه الشاشة", en: "Presses on this screen" },
  located: { ar: "بموضع", en: "located" },
  unlocated: { ar: "بلا موضع", en: "no position" },
  refused: { ar: "مرفوضة", en: "refused" },
  failedPress: { ar: "فاشلة", en: "failed" },
  heatNone: {
    ar: "لا توجد ضغطات بموضع على هذه الصورة.",
    en: "No located presses on this picture.",
  },
  heatNoSize: {
    ar: "لا يُعرف حجم الصورة، فلا تُرسم الخريطة.",
    en: "The picture size is unknown, so no heat is drawn.",
  },
  codeHeading: {
    ar: "فحوصات الشيفرة (يقررها الكود من قيم مقيسة)",
    en: "Code checks (decided by code from measured values)",
  },
  codeNone: {
    ar: "لا فحص مرتبط بهذه الشاشة بصورة محفوظة. كل الفحوص في القائمة الكاملة أدناه.",
    en: "No check is tied to this screen by a kept photo. Every check is in the full list below.",
  },
  advisory: {
    ar: "رأي الذكاء الاصطناعي (استشاري، ليس نتيجة)",
    en: "AI opinion (advisory, not a result)",
  },
  advisoryNone: {
    ar: "لم يُشغَّل الذكاء الاصطناعي على هذا التشغيل.",
    en: "The AI layer was not run on this run.",
  },
  advisoryNothing: {
    ar: "لم يذكر النموذج شيئًا عن هذه الصورة. هذا ليس فحصًا.",
    en: "The model reported nothing on this picture. That is not a check.",
  },
  advisoryNoFinding: {
    ar: "لا ملاحظات للنموذج على هذه الصورة.",
    en: "The model has no findings on this picture.",
  },
  relatesTo: { ar: "يتعلق بالقاعدة", en: "Relates to rule" },
  allChecks: { ar: "كل الفحوص", en: "All checks" },
  expected: { ar: "المتوقع", en: "expected" },
  measured: { ar: "المقيس", en: "measured" },
  severity: { ar: "الأهمية", en: "Severity" },
  blocker: { ar: "مانع", en: "Blocker" },
  advice: { ar: "نصيحة", en: "Advice" },
  differs: { ar: "قواعد اختلفت نتيجتها", en: "Rules whose result differs" },
  noDiff: { ar: "لا فرق في النتائج بين التشغيلين.", en: "The two runs have the same results." },
  notMerged: {
    ar: "لا تُدمج نتائج الشخصيات المختلفة في رقم واحد.",
    en: "Results of different personas are never merged into one number.",
  },
  disclosure: { ar: "ما أُرسل إلى نموذج", en: "What was sent to a model" },
  disclosureNone: {
    ar: "لم تُرسل أي صورة إلى نموذج لهذا التشغيل.",
    en: "No picture was sent to a model for this run.",
  },
  model: { ar: "النموذج", en: "Model" },
  where: { ar: "مكان التشغيل", en: "Runs" },
  local: { ar: "على هذا الجهاز", en: "on this machine" },
  hosted: { ar: "خدمة مستضافة", en: "hosted service" },
  sentCount: { ar: "الصور المرسلة", en: "Pictures sent" },
  sentCountAgent: { ar: "الصور التي قرأها الوكيل", en: "Pictures read by the agent" },
  notSent: { ar: "صور لم تُرسل", en: "Pictures not sent" },
  notSentAgent: { ar: "صور لم تُدرج", en: "Pictures not listed" },
  agentNothingSent: {
    ar: "لم يرسل معيار شيئًا ولا يستطيع التحقق من النموذج الذي قرأ كل صورة.",
    en: "Meyar sent nothing and cannot check which model read which picture.",
  },
  unusable: { ar: "إجابات تعذّر استخدامها", en: "Answers that could not be used" },
  stoppedEarly: { ar: "توقفت القراءة مبكرًا", en: "Reading stopped early" },
  asked: { ar: "وقت الطلب", en: "Asked at" },
  noStatusMatch: { ar: "لا فحوص بهذه النتيجة.", en: "No checks with this result." },
  personaLabel: { ar: "الشخصية", en: "Persona" },
  score: { ar: "الدرجة", en: "Score" },
  timedOut: { ar: "انتهى الوقت قبل اكتمال التشغيل", en: "Ran out of time before finishing" },
  bytes: { ar: "بايت", en: "bytes" },
  platform: { ar: "المنصة", en: "Platform" },
  consoleErrors: { ar: "أخطاء وحدة التحكم", en: "console errors" },
  unreadable: { ar: "طلبات تعذّرت قراءتها", en: "requests that could not be read" },
  productionReadOnly: { ar: "إنتاج · للقراءة فقط", en: "Production · read-only" },
  productionFull: { ar: "إنتاج · كامل", en: "Production · full" },
} satisfies Record<string, Bi>;
type WordKey = keyof typeof WORDS;

// ---------------------------------------------------------------------------------------------- state

interface State {
  lang: Lang;
  runs: RunSummary[] | null;
  selected: number[];
  details: Map<number, RunDetail>;
  layout: Layout | null;
  diff: Diff | null;
  card: number | null;
  pictureIndex: number;
  heat: boolean;
  statusFilter: Set<Status>;
  error: boolean;
  loading: boolean;
}

const state: State = {
  lang: startLanguage(),
  runs: null,
  selected: [],
  details: new Map(),
  layout: null,
  diff: null,
  card: null,
  pictureIndex: 0,
  heat: true,
  statusFilter: new Set(),
  error: false,
  loading: false,
};

const EVIDENCE_NAME = /^evidence\/[A-Za-z0-9._-]+$/u;

function startLanguage(): Lang {
  try {
    const saved = window.localStorage.getItem("meyar-lang");
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // A browser that refuses storage still works; the language is chosen again next time.
  }
  return navigator.language.toLowerCase().startsWith("ar") ? "ar" : "en";
}

function word(key: WordKey): string {
  return WORDS[key][state.lang];
}
function bi(text: Bi): string {
  return text[state.lang];
}

// ---------------------------------------------------------------------------------------------- building nodes

type Child = Node | string | null | undefined | false;

/** An element with attributes and children. Strings become text nodes; nothing is ever parsed as markup. */
function h(
  tag: string,
  attributes: Record<string, string> = {},
  ...children: Child[]
): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  append(element, children);
  return element;
}

function svg(
  tag: string,
  attributes: Record<string, string> = {},
  ...children: Child[]
): SVGElement {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  append(element, children);
  return element;
}

function append(parent: Element, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

/** Text that may be in any direction: its own direction, isolated from the words around it. */
function isolated(text: string): HTMLElement {
  return h("bdi", { dir: "auto" }, text);
}

/** The words that say a run checked part of the pack, in the page's language; nothing for a run that checked everything. */
function partialNote(partial: Bi | null): HTMLElement | null {
  return partial === null ? null : h("span", { class: "partial" }, isolated(bi(partial)));
}

function statusBadge(status: Status): HTMLElement {
  return h(
    "span",
    { class: `status status-${status}` },
    h("span", { class: "glyph", "aria-hidden": "true" }, STATUS_GLYPH[status]),
    " ",
    bi(STATUS_WORD[status]),
  );
}

function evidenceUrl(runId: number, name: string): string | null {
  return EVIDENCE_NAME.test(name) ? `/file/${runId}/${name}` : null;
}

// ---------------------------------------------------------------------------------------------- data

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { method: "GET", headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

async function loadRuns(): Promise<void> {
  try {
    state.runs = await getJson<RunSummary[]>("/api/runs");
    const first = state.runs[0];
    if (first !== undefined) await choose([first.id]);
  } catch {
    state.error = true;
  }
  render();
}

/** Sets the chosen runs (one or two) and loads what the page needs for them. */
async function choose(ids: number[]): Promise<void> {
  state.selected = ids.slice(0, 2);
  state.loading = true;
  state.error = false;
  render();
  try {
    for (const id of state.selected) {
      if (!state.details.has(id)) state.details.set(id, await getJson<RunDetail>(`/api/run/${id}`));
    }
    state.layout = await getJson<Layout>(`/api/layout?runs=${state.selected.join(",")}`);
    state.diff =
      state.selected.length === 2
        ? await getJson<Diff>(`/api/diff?a=${state.selected[0]}&b=${state.selected[1]}`)
        : null;
    state.card = state.layout.cards.length > 0 ? 0 : null;
    state.pictureIndex = 0;
  } catch {
    state.error = true;
  }
  state.loading = false;
  render();
}

// ---------------------------------------------------------------------------------------------- rendering

const root = document.getElementById("app");

function render(): void {
  if (root === null) return;
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = word("title");
  root.replaceChildren(
    topBar(),
    h(
      "main",
      { id: "main" },
      state.error ? h("p", { class: "problem", role: "alert" }, word("failedToLoad")) : null,
      runsSection(),
      state.loading ? h("p", { class: "quiet" }, word("loading")) : null,
      state.selected.length > 0 && !state.loading ? mapSection() : null,
      state.selected.length > 0 && !state.loading ? detailSection() : null,
      state.selected.length > 0 && !state.loading ? storeSection() : null,
      state.selected.length > 0 && !state.loading ? resultsSection() : null,
      state.selected.length > 0 && !state.loading ? disclosureSection() : null,
    ),
  );
  drawLines();
}

function topBar(): HTMLElement {
  const language = h("button", { type: "button", class: "plain" }, word("language"));
  language.addEventListener("click", () => {
    state.lang = state.lang === "ar" ? "en" : "ar";
    try {
      window.localStorage.setItem("meyar-lang", state.lang);
    } catch {
      // See startLanguage.
    }
    render();
  });
  const heat = h(
    "button",
    { type: "button", class: "plain", "aria-pressed": String(state.heat) },
    state.heat ? word("heatOff") : word("heatOn"),
  );
  heat.addEventListener("click", () => {
    state.heat = !state.heat;
    render();
  });
  return h(
    "header",
    { class: "top" },
    h("div", { class: "brand" }, h("h1", {}, word("title")), h("p", {}, word("subtitle"))),
    h("div", { class: "controls" }, heat, language),
  );
}

function runsSection(): HTMLElement {
  const section = h("section", { class: "runs", "aria-labelledby": "runs-h" });
  section.append(
    h("h2", { id: "runs-h" }, word("runs")),
    h("p", { class: "quiet" }, word("runsHelp")),
  );
  const runs = state.runs;
  if (runs === null) return section;
  if (runs.length === 0) {
    section.append(h("p", {}, word("noRuns")));
    return section;
  }
  const list = h("ul", { class: "run-list" });
  runs.forEach((run) => {
    const order = state.selected.indexOf(run.id);
    const colour = order >= 0 ? colourOf(order) : null;
    const button = h(
      "button",
      { type: "button", class: "run", "aria-pressed": String(order >= 0) },
      colour === null ? null : swatch(colour),
      h("span", { class: "run-name" }, isolated(run.folder)),
      h("span", { class: "run-meta" }, isolated(run.generatedAt), " · ", isolated(run.platform)),
      run.persona === null
        ? null
        : h("span", { class: "run-meta" }, word("personaLabel"), ": ", isolated(run.persona.text)),
      partialNote(run.partial),
      countsLine(run.counts),
    );
    button.addEventListener("click", () => {
      const next =
        order >= 0 ? state.selected.filter((id) => id !== run.id) : [...state.selected, run.id];
      // A third choice replaces the older of the two, so two runs are always the latest two chosen.
      const kept = next.length > 2 ? next.slice(next.length - 2) : next;
      void choose(kept.length === 0 ? [run.id] : kept);
    });
    list.append(h("li", {}, button));
  });
  section.append(list);
  return section;
}

function countsLine(counts: Counts): HTMLElement {
  const values: Record<Status, number> = {
    pass: counts.pass,
    fail: counts.fail,
    not_applicable: counts.notApplicable,
    could_not_test: counts.couldNotTest,
    map_stale: counts.mapStale,
  };
  const line = h("span", { class: "counts" });
  for (const status of STATUSES) {
    line.append(
      h(
        "span",
        { class: `count status-${status}`, title: bi(STATUS_WORD[status]) },
        h("span", { class: "glyph", "aria-hidden": "true" }, STATUS_GLYPH[status]),
        h("span", { class: "visually-hidden" }, bi(STATUS_WORD[status])),
        ` ${values[status]}`,
      ),
    );
  }
  return line;
}

function colourOf(order: number): string {
  const colours = state.layout?.colours ?? [];
  return colours[order % Math.max(1, colours.length)] ?? "#0072B2";
}

function swatch(colour: string): HTMLElement {
  const dot = h("span", { class: "swatch", "aria-hidden": "true" });
  dot.style.background = colour;
  return dot;
}

// ---- the map

function mapSection(): HTMLElement {
  const section = h("section", { class: "map-section", "aria-labelledby": "map-h" });
  section.append(h("h2", { id: "map-h" }, word("map")));
  const layout = state.layout;
  const details = state.selected.map((id) => state.details.get(id));
  if (layout === null || layout.cards.length === 0) {
    section.append(h("p", { class: "quiet" }, word("noPath")));
    return section;
  }
  section.append(h("p", { class: "quiet" }, word("mapHelp")));
  if (details.some((detail) => detail !== undefined && detail.path === null)) {
    section.append(h("p", { class: "notice" }, word("noPath")));
  }
  section.append(legend(details));
  const map = h("div", { class: "map", id: "map" });
  const grid = h("div", { class: "cards" });
  for (const [index, card] of layout.cards.entries()) grid.append(cardNode(card, index));
  map.append(grid, svg("svg", { class: "lines", id: "lines", "aria-hidden": "true" }));
  section.append(map);
  return section;
}

function legend(details: readonly (RunDetail | undefined)[]): HTMLElement {
  const list = h("ul", { class: "legend" });
  state.selected.forEach((id, order) => {
    const detail = details[order];
    const persona = detail?.header.persona;
    list.append(
      h(
        "li",
        {},
        swatch(colourOf(order)),
        isolated(detail?.folder ?? String(id)),
        persona === null || persona === undefined
          ? null
          : [" · ", word("personaLabel"), ": "].join(""),
        persona === null || persona === undefined ? null : isolated(persona.text),
      ),
    );
  });
  return list;
}

function cardNode(card: Card, index: number): HTMLElement {
  const picture = card.pictures[0];
  const url = picture === undefined ? null : evidenceUrl(state.selected[0] ?? 0, picture);
  const findingCount = findingsFor(card).length;
  const staleCount = state.selected.reduce(
    (total, id) => total + staleOn(card, state.details.get(id)),
    0,
  );
  const button = h(
    "button",
    {
      type: "button",
      class: "card",
      "aria-pressed": String(state.card === index),
      "data-card": String(index),
    },
    h(
      "span",
      { class: "thumb" },
      url === null
        ? h("span", { class: "no-picture" }, word("noPicture"))
        : h("img", { src: url, alt: "", loading: "lazy", decoding: "async" }),
    ),
    h("span", { class: "card-name" }, isolated(card.page)),
    h(
      "span",
      { class: "card-badges" },
      ...resultBadges(card),
      findingCount > 0
        ? h("span", { class: "ai-badge", title: word("advisory") }, `AI ${findingCount}`)
        : null,
      staleCount > 0
        ? h("span", { class: "status status-map_stale" }, `${STATUS_GLYPH.map_stale} ${staleCount}`)
        : null,
    ),
  );
  button.addEventListener("click", () => {
    state.card = index;
    state.pictureIndex = 0;
    render();
  });
  return button;
}

/** The results that rest on a photo of this page, in the run's own words, as small badges with a shape and a number. */
function resultBadges(card: Card): HTMLElement[] {
  const totals = new Map<Status, number>();
  for (const id of state.selected) {
    for (const result of resultsOnCard(card, state.details.get(id))) {
      totals.set(result.status, (totals.get(result.status) ?? 0) + 1);
    }
  }
  return STATUSES.filter((status) => (totals.get(status) ?? 0) > 0).map((status) =>
    h(
      "span",
      { class: `status status-${status}`, title: bi(STATUS_WORD[status]) },
      `${STATUS_GLYPH[status]} ${totals.get(status)}`,
    ),
  );
}

function staleOn(card: Card, detail: RunDetail | undefined): number {
  return resultsOnCard(card, detail).filter((result) => result.status === "map_stale").length;
}

/** The results of a run tied to this page by a kept photo of an element they read. */
function resultsOnCard(card: Card, detail: RunDetail | undefined): Result[] {
  if (detail === undefined) return [];
  const elements = new Set(
    detail.evidenceRecords
      .filter((record) => record.page === card.page)
      .map((record) => record.element),
  );
  if (elements.size === 0) return [];
  return detail.results.filter(
    (result) =>
      (result.measured !== null && elements.has(result.measured.element)) ||
      result.elements.some((element) => elements.has(element)),
  );
}

function findingsFor(card: Card): Finding[] {
  const found: Finding[] = [];
  for (const id of state.selected) {
    const findings = state.details.get(id)?.findings;
    if (findings === null || findings === undefined) continue;
    for (const finding of findings.findings)
      if (card.pictures.includes(finding.picture)) found.push(finding);
  }
  return found;
}

/** Draws a line for each chosen run between the cards it passed through, from the cards' places on the page. */
function drawLines(): void {
  const layer = document.getElementById("lines");
  const map = document.getElementById("map");
  const layout = state.layout;
  if (layer === null || map === null || layout === null) return;
  const box = map.getBoundingClientRect();
  layer.setAttribute("viewBox", `0 0 ${Math.max(1, box.width)} ${Math.max(1, box.height)}`);
  const centres = new Map<number, { x: number; y: number }>();
  map.querySelectorAll<HTMLElement>("[data-card]").forEach((node) => {
    const rect = node.getBoundingClientRect();
    // The line runs in the gap under the cards, so it crosses neither a picture nor a name.
    centres.set(Number(node.dataset.card), {
      x: rect.left - box.left + rect.width / 2,
      y: rect.bottom - box.top + 12,
    });
  });
  const children: SVGElement[] = [];
  layout.lines.forEach((line, order) => {
    const colour = colourOf(order);
    // Each run is drawn a few pixels away from the one before, so two runs over the same cards stay apart.
    const shift = order * 6;
    const points = line.cards
      .map((index) => centres.get(index))
      .filter((point): point is { x: number; y: number } => point !== undefined)
      .map((point) => `${point.x + shift},${point.y + shift}`);
    if (points.length < 2) return;
    children.push(
      svg("polyline", {
        points: points.join(" "),
        fill: "none",
        stroke: colour,
        "stroke-width": "3",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
        "stroke-opacity": "0.85",
        "stroke-dasharray": order === 0 ? "" : "8 5",
      }),
    );
    points.forEach((point, step) => {
      const [x, y] = point.split(",");
      children.push(
        svg("circle", { cx: x ?? "0", cy: y ?? "0", r: step === 0 ? "6" : "4", fill: colour }),
      );
    });
  });
  layer.replaceChildren(...children);
}

// ---- the card detail

function detailSection(): HTMLElement {
  const section = h("section", { class: "detail", "aria-labelledby": "detail-h" });
  section.append(h("h2", { id: "detail-h" }, word("card")));
  const layout = state.layout;
  const card = layout !== null && state.card !== null ? layout.cards[state.card] : undefined;
  if (layout === null || state.card === null || card === undefined) {
    section.append(h("p", { class: "quiet" }, word("pickCard")));
    return section;
  }
  const heat = layout.heat[state.card];
  section.append(
    h("h3", { class: "page-name" }, isolated(card.page)),
    h(
      "p",
      { class: "quiet" },
      word("scenarios"),
      ": ",
      ...card.scenarios.flatMap((name, i) => (i === 0 ? [isolated(name)] : [", ", isolated(name)])),
    ),
  );
  if (card.contactTyped) section.append(h("p", { class: "notice" }, word("contactNote")));
  const pictureName = card.pictures[state.pictureIndex];
  const wrap = h("div", { class: "detail-grid" });
  const left = h("div", { class: "shot-column" });
  if (card.pictures.length > 1) left.append(pictureTabs(card));
  left.append(pictureView(card, pictureName, heat));
  if (heat !== undefined) left.append(heatNote(heat));
  const right = h("div", { class: "checks-column" }, codeBlock(card), aiBlock(pictureName));
  wrap.append(left, right);
  section.append(wrap);
  return section;
}

function pictureTabs(card: Card): HTMLElement {
  const tabs = h("div", { class: "tabs", role: "group" });
  card.pictures.forEach((_picture, index) => {
    const button = h(
      "button",
      { type: "button", class: "plain", "aria-pressed": String(index === state.pictureIndex) },
      `${word("pictureN")} ${index + 1}`,
    );
    button.addEventListener("click", () => {
      state.pictureIndex = index;
      render();
    });
    tabs.append(button);
  });
  return tabs;
}

function pictureView(card: Card, name: string | undefined, heat: Heat | undefined): HTMLElement {
  if (name === undefined) return h("p", { class: "quiet" }, word("noPicture"));
  const url = evidenceUrl(state.selected[0] ?? 0, name);
  if (url === null) return h("p", { class: "quiet" }, word("noPicture"));
  const size = card.size;
  const view = h("div", { class: "shot" });
  view.append(
    h("img", {
      src: url,
      alt: `${word("card")}: ${card.page}`,
      loading: "lazy",
      decoding: "async",
    }),
  );
  if (size !== null && size.width > 0 && size.height > 0) {
    const overlay = svg("svg", {
      class: "overlay",
      viewBox: `0 0 ${size.width} ${size.height}`,
      preserveAspectRatio: "none",
      "aria-hidden": "true",
    });
    const defs = svg(
      "defs",
      {},
      svg(
        "radialGradient",
        { id: "heat-g" },
        svg("stop", { offset: "0%", "stop-color": "#d62728", "stop-opacity": "0.75" }),
        svg("stop", { offset: "100%", "stop-color": "#d62728", "stop-opacity": "0" }),
      ),
    );
    overlay.append(defs);
    if (state.heat && heat !== undefined) {
      const radius = Math.max(10, size.width * 0.06);
      for (const point of heat.points) {
        overlay.append(
          svg("circle", {
            cx: String(point.x * size.width),
            cy: String(point.y * size.height),
            r: String(radius * Math.min(2, 1 + (point.weight - 1) * 0.25)),
            fill: "url(#heat-g)",
            class: "heat",
            "fill-opacity": String(Math.min(1, 0.45 + point.weight * 0.2)),
          }),
          svg("circle", {
            cx: String(point.x * size.width),
            cy: String(point.y * size.height),
            r: String(Math.max(4, size.width * 0.012)),
            fill: "#d62728",
            stroke: "#ffffff",
            "stroke-width": String(Math.max(1.5, size.width * 0.003)),
            class: "heat-dot",
          }),
        );
      }
    }
    for (const finding of findingsFor(card)) {
      if (finding.picture !== name || finding.region === null) continue;
      const r = finding.region;
      overlay.append(
        svg("rect", {
          x: String(r.x * size.width),
          y: String(r.y * size.height),
          width: String(r.w * size.width),
          height: String(r.h * size.height),
          fill: "none",
          stroke: "#3b4cca",
          "stroke-width": String(Math.max(3, size.width * 0.006)),
          "stroke-dasharray": "14 8",
        }),
      );
    }
    view.append(overlay);
  }
  return view;
}

function heatNote(heat: Heat): HTMLElement {
  return h(
    "p",
    { class: "quiet" },
    `${word("presses")}: ${heat.points.reduce((sum, point) => sum + point.weight, 0)} ${word("located")}, ${heat.unlocated} ${word("unlocated")}, ${heat.refused} ${word("refused")}, ${heat.failed} ${word("failedPress")}`,
    heat.points.length === 0 ? h("br") : null,
    heat.points.length === 0 ? word("heatNone") : null,
  );
}

function codeBlock(card: Card): HTMLElement {
  const block = h("div", { class: "code-block" }, h("h4", {}, word("codeHeading")));
  let any = false;
  state.selected.forEach((id, order) => {
    const detail = state.details.get(id);
    const results = resultsOnCard(card, detail);
    if (detail === undefined || results.length === 0) return;
    any = true;
    block.append(
      h("p", { class: "run-label" }, swatch(colourOf(order)), isolated(detail.folder)),
      resultsTable(results, false),
    );
  });
  if (!any) block.append(h("p", { class: "quiet" }, word("codeNone")));
  return block;
}

function aiBlock(pictureName: string | undefined): HTMLElement {
  const block = h("div", { class: "ai-block" }, h("h4", {}, word("advisory")));
  let any = false;
  state.selected.forEach((id, order) => {
    const findings = state.details.get(id)?.findings;
    if (findings === null || findings === undefined) return;
    any = true;
    // The label is the sentence the layer wrote into the findings file, shown as it is.
    block.append(
      h("p", { class: "ai-label" }, swatch(colourOf(order)), bi(findings.label)),
      h("p", { class: "quiet" }, word("model"), ": ", isolated(findings.model.name)),
    );
    const here = findings.findings.filter((finding) => finding.picture === pictureName);
    if (here.length === 0) {
      block.append(
        h(
          "p",
          { class: "quiet" },
          pictureName !== undefined && findings.reportedNothing.includes(pictureName)
            ? word("advisoryNothing")
            : word("advisoryNoFinding"),
        ),
      );
    }
    for (const finding of here) {
      block.append(
        h(
          "article",
          { class: "finding" },
          h(
            "h5",
            {},
            bi(CATEGORY_WORD[finding.category] ?? CATEGORY_WORD.other ?? { ar: "", en: "" }),
            " ",
            h("code", {}, finding.id),
          ),
          h("p", { dir: "auto" }, finding.note),
          finding.relatesTo === null
            ? null
            : h("p", { class: "quiet" }, `${word("relatesTo")} `, isolated(finding.relatesTo)),
        ),
      );
    }
  });
  if (!any) block.append(h("p", { class: "quiet" }, word("advisoryNone")));
  return block;
}

// ---- the store's own text, one card per step

/** One card per step of each chosen run that has a signals.json: its calls, console errors and tracking events. Nothing here is markup. */
function storeSection(): HTMLElement | null {
  const withSignals = state.selected.flatMap((id, order) => {
    const signals = state.details.get(id)?.signals;
    return signals === null || signals === undefined ? [] : [{ id, order, signals }];
  });
  if (withSignals.length === 0) return null;
  const labels = withSignals[0]?.signals.labels;
  if (labels === undefined) return null;
  const section = h("section", { class: "store-text", "aria-labelledby": "store-h" });
  section.append(
    h("h2", { id: "store-h" }, bi(labels.frame)),
    h("p", { class: "notice" }, bi(labels.frameNote)),
  );
  for (const { id, order, signals } of withSignals) {
    section.append(
      h(
        "p",
        { class: "run-label" },
        swatch(colourOf(order)),
        isolated(state.details.get(id)?.folder ?? String(id)),
      ),
    );
    for (const step of signals.steps) section.append(stepCard(step, signals.labels));
  }
  return section;
}

/** The text of a label the page knows, or the raw value when the file names one it does not. */
function labelOf(map: Record<string, Bi>, key: string): Bi {
  return map[key] ?? { ar: key, en: key };
}

function stepCard(step: StoreStep, labels: StoreLabels): HTMLElement {
  const calls =
    step.calls.length === 0
      ? h("p", { class: "quiet" }, bi(labels.noCalls))
      : h("ul", { class: "calls" }, ...step.calls.map((call) => callItem(call, labels)));
  const events =
    step.tracking.length === 0
      ? null
      : h(
          "div",
          {},
          h("p", { class: "quiet" }, bi(labels.block)),
          h("ul", { class: "calls" }, ...step.tracking.map((event) => eventItem(event, labels))),
        );
  const unreadable =
    step.unreadable.length === 0
      ? null
      : h(
          "p",
          { class: "quiet" },
          `${word("unreadable")}: `,
          ...step.unreadable.flatMap((item, index) => [
            index === 0 ? null : " · ",
            isolated(item.endpoint),
            ` ${item.count}`,
          ]),
        );
  return h(
    "article",
    { class: "step-card" },
    h("h3", {}, bi(labels.step), " ", isolated(`${step.scenario} · ${step.step + 1}`)),
    h("p", { class: "quiet" }, bi(labels.callsTitle)),
    calls,
    h(
      "p",
      { class: "quiet" },
      `${word("consoleErrors")}: `,
      h("bdi", { dir: "ltr" }, step.consoleErrors === null ? "—" : String(step.consoleErrors)),
    ),
    events,
    unreadable,
  );
}

/** One call: its method and path pattern, its status, its outcome and its answer time. */
function callItem(call: StoreCall, labels: StoreLabels): HTMLElement {
  const time = call.answer_ms === null ? "—" : `${call.answer_ms} ms`;
  const shape =
    Array.isArray(call.shape_paths) && call.shape_paths.length > 0
      ? h(
          "span",
          {},
          " · ",
          bi(labels.shapeFailed),
          ": ",
          isolated(call.shape_paths.map(String).join(", ")),
        )
      : null;
  return h(
    "li",
    {},
    h("code", { dir: "ltr" }, call.method),
    " ",
    isolated(call.pattern),
    ` · ${bi(labels.status)} `,
    h("bdi", { dir: "ltr" }, call.status === null ? "—" : String(call.status)),
    ` · ${bi(labelOf(labels.outcome, call.outcome))} · ${bi(labels.answerTime)} `,
    h("bdi", { dir: "ltr" }, time),
    shape,
  );
}

/** One tracking event: platform and name, whether it was let through, its consent, and its parameters. */
function eventItem(event: StoreEvent, labels: StoreLabels): HTMLElement {
  const consent =
    event.consent === null
      ? labelOf(labels.consentValue, "not_stated")
      : labelOf(labels.consentValue, event.consent);
  const params = Object.entries(event.params);
  return h(
    "li",
    {},
    isolated(event.platform),
    " · ",
    isolated(event.name),
    ` · ${bi(event.delivered ? labels.delivered : labels.blocked)} · ${bi(labels.consent)}: ${bi(consent)}`,
    h(
      "p",
      { class: "quiet" },
      `${bi(labels.params)}: `,
      ...(params.length === 0
        ? [bi(labels.none)]
        : params.flatMap(([name, value], index) => [
            index === 0 ? null : " · ",
            isolated(name),
            " = ",
            isolated(Array.isArray(value) ? JSON.stringify(value) : String(value)),
          ])),
    ),
    event.identifying.length === 0
      ? null
      : h(
          "p",
          { class: "quiet" },
          `${bi(labels.identifying)}: `,
          ...event.identifying.flatMap((name, index) => [
            index === 0 ? null : " · ",
            isolated(name),
            ` ${bi(labels.present)}`,
          ]),
        ),
    event.otherNames.length === 0
      ? null
      : h(
          "p",
          { class: "quiet" },
          `${bi(labels.otherNames)}: `,
          ...event.otherNames.flatMap((name, index) => [
            index === 0 ? null : " · ",
            isolated(name),
          ]),
        ),
  );
}

// ---- results

function resultsSection(): HTMLElement {
  const section = h("section", { class: "results", "aria-labelledby": "results-h" });
  section.append(h("h2", { id: "results-h" }, word("allChecks")));
  if (state.selected.length === 2) {
    const [a, b] = state.selected.map((id) => state.details.get(id));
    const different = a?.header.persona?.id !== b?.header.persona?.id;
    if (different) section.append(h("p", { class: "notice" }, word("notMerged")));
  }
  const columns = h("div", { class: state.selected.length === 2 ? "two-columns" : "one-column" });
  state.selected.forEach((id, order) => {
    const detail = state.details.get(id);
    if (detail === undefined) return;
    columns.append(runResults(detail, order));
  });
  section.append(columns);
  if (state.diff !== null) section.append(diffBlock(state.diff));
  return section;
}

function runResults(detail: RunDetail, order: number): HTMLElement {
  const column = h("div", { class: "run-results" });
  const counts: Record<Status, number> = {
    pass: 0,
    fail: 0,
    not_applicable: 0,
    could_not_test: 0,
    map_stale: 0,
  };
  for (const result of detail.results) counts[result.status] += 1;
  const filters = h("div", { class: "filters", role: "group" });
  for (const status of STATUSES) {
    const button = h(
      "button",
      {
        type: "button",
        class: `plain status-${status}`,
        "aria-pressed": String(state.statusFilter.has(status)),
      },
      h("span", { class: "glyph", "aria-hidden": "true" }, STATUS_GLYPH[status]),
      ` ${bi(STATUS_WORD[status])} ${counts[status]}`,
    );
    button.addEventListener("click", () => {
      if (state.statusFilter.has(status)) state.statusFilter.delete(status);
      else state.statusFilter.add(status);
      render();
    });
    filters.append(button);
  }
  const shown = detail.results.filter(
    (result) => state.statusFilter.size === 0 || state.statusFilter.has(result.status),
  );
  column.append(
    h(
      "h3",
      { class: "run-label" },
      swatch(colourOf(order)),
      isolated(detail.folder),
      detail.header.production === null
        ? null
        : [
            " · ",
            detail.header.production === "read_only"
              ? word("productionReadOnly")
              : word("productionFull"),
          ].join(""),
      detail.header.persona === null ? null : [" · ", word("personaLabel"), ": "].join(""),
      detail.header.persona === null ? null : isolated(detail.header.persona.text),
    ),
    h(
      "p",
      { class: "quiet" },
      isolated(detail.header.store),
      " · ",
      word("score"),
      ": ",
      detail.header.score === null ? "–" : String(detail.header.score),
      detail.header.partial === null ? null : " · ",
      partialNote(detail.header.partial),
      detail.header.timedOut ? ` · ${word("timedOut")}` : null,
    ),
    filters,
    shown.length === 0
      ? h("p", { class: "quiet" }, word("noStatusMatch"))
      : resultsTable(shown, true),
  );
  const notChosen = notChosenSection(detail);
  if (notChosen !== null) column.append(notChosen);
  return column;
}

/** The rules a run did not choose: closed, with the heading and sentence the server sent. Not a result, in no count. */
function notChosenSection(detail: RunDetail): HTMLElement | null {
  const words = detail.notChosenWords;
  if (words === null) return null;
  return h(
    "details",
    { class: "not-chosen" },
    h("summary", {}, bi(words.heading)),
    h("p", { class: "quiet" }, bi(words.sentence)),
    h("ul", {}, ...detail.notChosen.map((id) => h("li", {}, h("code", { dir: "ltr" }, id)))),
  );
}

function resultsTable(results: readonly Result[], withScenario: boolean): HTMLElement {
  const body = h("tbody");
  for (const result of results) {
    const details: Child[] = [result.severity === "blocker" ? word("blocker") : word("advice")];
    const values = valuesLine(result);
    if (values !== null) details.push(" · ", values);
    if (withScenario && result.scenario !== null) {
      details.push(" · ", word("scenarios"), ": ", isolated(result.scenario));
    }
    body.append(
      h(
        "tr",
        {},
        h("td", { class: "result-cell" }, statusBadge(result.status)),
        h(
          "td",
          {},
          h("span", { dir: "auto" }, bi(result.title)),
          h("br"),
          h("code", {}, result.ruleId),
          h("div", { class: "result-details" }, ...details),
        ),
      ),
    );
  }
  return h("div", { class: "table-wrap" }, h("table", {}, body));
}

/** A number as the page shows it: at most four decimals, so a float's tail does not hide the value. */
function shown(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** What the rule expected and what was measured, with each number kept in its own left-to-right run. */
function valuesLine(result: Result): HTMLElement | null {
  const parts: Child[] = [];
  if (result.expected !== null) {
    const symbol =
      { equals: "=", not_equals: "≠", at_least: "≥", at_most: "≤" }[result.expected.comparison] ??
      result.expected.comparison;
    const tolerance = result.expected.tolerance > 0 ? ` ±${shown(result.expected.tolerance)}` : "";
    parts.push(
      `${word("expected")} `,
      h("bdi", { dir: "ltr" }, `${symbol} ${shown(result.expected.value)}${tolerance}`),
    );
  }
  if (result.measured !== null) {
    if (parts.length > 0) parts.push(" · ");
    parts.push(
      `${word("measured")} `,
      h("bdi", { dir: "ltr" }, result.measured.value === null ? "–" : shown(result.measured.value)),
    );
  }
  return parts.length === 0 ? null : h("span", { class: "values" }, ...parts);
}

function diffBlock(diff: Diff): HTMLElement {
  const block = h("div", { class: "diff" }, h("h3", {}, word("differs")));
  const different = diff.rows.filter((row) => row.differs);
  if (different.length === 0) block.append(h("p", { class: "quiet" }, word("noDiff")));
  if (diff.notCompared !== null)
    block.append(h("p", { class: "quiet" }, isolated(bi(diff.notCompared))));
  if (different.length === 0) return block;
  const list = h("ul", {});
  for (const row of different) {
    list.append(
      h(
        "li",
        {},
        h("code", {}, row.ruleId),
        ...(row.scenario === null ? [] : [" (", isolated(row.scenario), ")"]),
        ": ",
        row.a === null ? "–" : statusBadge(row.a),
        " → ",
        row.b === null ? "–" : statusBadge(row.b),
      ),
    );
  }
  block.append(list);
  return block;
}

// ---- what was sent

function disclosureSection(): HTMLElement {
  const section = h("section", { class: "disclosure", "aria-labelledby": "disclosure-h" });
  section.append(h("h2", { id: "disclosure-h" }, word("disclosure")));
  state.selected.forEach((id, order) => {
    const detail = state.details.get(id);
    const disclosure = detail?.disclosure;
    section.append(
      h(
        "p",
        { class: "run-label" },
        swatch(colourOf(order)),
        isolated(detail?.folder ?? String(id)),
      ),
    );
    if (disclosure === null || disclosure === undefined) {
      section.append(h("p", { class: "quiet" }, word("disclosureNone")));
      return;
    }
    const list = h("dl", {});
    const row = (key: Bi | WordKey, value: Child[]): void => {
      const label = typeof key === "string" ? word(key) : bi(key);
      list.append(h("dt", {}, label), h("dd", {}, ...value));
    };
    const agent = disclosure.model.interface === "agent";
    row("model", [
      isolated(disclosure.model.name),
      ` (`,
      isolated(disclosure.model.interface),
      `)`,
    ]);
    row("where", [word(disclosure.model.where), " · ", isolated(disclosure.model.host)]);
    row(agent ? "sentCountAgent" : "sentCount", [
      `${disclosure.sent.count} · ${disclosure.sent.bytes} ${word("bytes")}`,
    ]);
    row("unusable", [String(disclosure.answersUnusable)]);
    if (disclosure.capReached !== null) row("stoppedEarly", [isolated(disclosure.capReached)]);
    row("asked", [isolated(disclosure.askedAt)]);
    section.append(list);
    if (disclosure.sent.files.length > 0) {
      section.append(
        h(
          "ul",
          { class: "files" },
          ...disclosure.sent.files.map((item) => h("li", {}, h("code", {}, item.file))),
        ),
      );
    }
    if (disclosure.notSent.length > 0) {
      section.append(
        h("p", { class: "quiet" }, word(agent ? "notSentAgent" : "notSent")),
        h(
          "ul",
          { class: "files" },
          ...disclosure.notSent.map((item) =>
            h(
              "li",
              {},
              h("code", {}, item.file),
              " · ",
              bi(NOT_SENT_WORD[item.why] ?? { ar: item.why, en: item.why }),
            ),
          ),
        ),
      );
    }
    if (agent) section.append(h("p", { class: "quiet" }, word("agentNothingSent")));
  });
  return section;
}

// ---------------------------------------------------------------------------------------------- start

window.addEventListener("resize", () => drawLines());
void loadRuns();
