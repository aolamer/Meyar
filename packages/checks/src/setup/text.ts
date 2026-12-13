import type { Find } from "../map/schema.js";
import type { Bilingual } from "../report/text.js";
import {
  type EntryLine,
  isAcceptable,
  type LineCode,
  type LineState,
  type SetupLine,
  storeText,
} from "./proposal.js";

/*
 * The words of the setup list, in the terminal and on the page (spec 010, FR-019). Every code, state and origin
 * has an English and an Arabic sentence. The Arabic is a draft: the owner reviews it before release.
 */

export type LineOrigin = SetupLine["origin"];
type StepAction = EntryLine["step"]["do"][number];

export const LINE_CODE_TEXT: Record<LineCode, Bilingual> = {
  not_one_match: {
    en: "The find does not match exactly one element",
    ar: "البحث لا يطابق عنصرًا واحدًا بالضبط",
  },
  nothing_matches: {
    en: "The find matches nothing on the live store",
    ar: "البحث لا يطابق شيئًا في المتجر الحي",
  },
  wrong_kind: {
    en: "What is there is not of the kind the check needs",
    ar: "ما وُجد هناك ليس من النوع الذي يحتاجه الفحص",
  },
  look_alike: {
    en: "It carries a word of a look-alike, such as an old price or a total without VAT",
    ar: "يحمل كلمة تدل على شبيه، مثل سعر قديم أو مجموع بلا ضريبة",
  },
  no_expected_word: {
    en: "It carries none of the words the rules expect there",
    ar: "لا يحمل أي كلمة تتوقعها القواعد هناك",
  },
  explorer_disagrees: {
    en: "The explorer chose another element",
    ar: "المستكشف اختار عنصرًا آخر",
  },
  several_candidates: {
    en: "More than one element could be it",
    ar: "أكثر من عنصر يمكن أن يكون هو",
  },
  counts_zero: {
    en: "It counted zero items",
    ar: "عدّ صفرًا من العناصر",
  },
  page_not_known: {
    en: "No address is known for this page",
    ar: "لا يُعرف عنوان لهذه الصفحة",
  },
  page_not_opened: {
    en: "The page did not open",
    ar: "لم تُفتح الصفحة",
  },
  page_needs_journey: {
    en: "The page is reached only by walking a journey, so it was not checked",
    ar: "لا يمكن الوصول إلى الصفحة إلا برحلة، فلم تُفحص",
  },
  page_covered: {
    en: "Something covered the page, so it could not be read",
    ar: "كان شيء يغطي الصفحة، فلم تُقرأ",
  },
  kind_not_sure: {
    en: "Meyar is not sure what kind of page this is",
    ar: "معيار غير متأكد من نوع هذه الصفحة",
  },
  not_checked_live: {
    en: "It was not checked on the live store in this pass",
    ar: "لم يُفحص على المتجر في هذه المرة",
  },
  entry_step: {
    en: "An entry step presses something, so it always needs your eyes",
    ar: "خطوة الدخول تضغط على شيء، فتحتاج دائمًا إلى نظرك",
  },
  later_action_not_seen: {
    en: "A later action of the step was not seen, because nothing was pressed",
    ar: "لم يُرَ إجراء لاحق في الخطوة، لأن شيئًا لم يُضغط",
  },
  nothing_covers: {
    en: "Nothing covered the page when it was opened",
    ar: "لم يكن شيء يغطي الصفحة عند فتحها",
  },
  marked_absent: {
    en: "Your map says the store does not have it",
    ar: "تقول خريطتك إن المتجر لا يحتويه",
  },
  map_stale: {
    en: "What the map says no longer works on the store",
    ar: "ما تقوله الخريطة لم يعد يعمل على المتجر",
  },
  unknown_element: {
    en: "The rules know no element by this name",
    ar: "لا تعرف القواعد عنصرًا بهذا الاسم",
  },
  outside_cover: {
    en: "The control is not part of what covers the page",
    ar: "الزر ليس جزءًا مما يغطي الصفحة",
  },
  words: {
    en: "The control's words look like buying, signing in or subscribing",
    ar: "كلمات الزر تشبه الشراء أو تسجيل الدخول أو الاشتراك",
  },
  consent: {
    en: "The control would accept or refuse consent",
    ar: "الزر يقبل موافقة الخصوصية أو يرفضها",
  },
  form: {
    en: "The control belongs to a form, which an entry step does not press",
    ar: "الزر جزء من نموذج، وخطوة الدخول لا تضغط النماذج",
  },
  off_site: {
    en: "The control would leave the store's site",
    ar: "الزر سيغادر موقع المتجر",
  },
  phase: {
    en: "Meyar takes no entry step from the checkout on",
    ar: "لا ينفّذ معيار أي خطوة دخول من صفحة الدفع فصاعدًا",
  },
  kind: {
    en: "The control is not a press or a choice that this step may use",
    ar: "الزر ليس ضغطة ولا اختيارًا تستخدمه هذه الخطوة",
  },
  nameless: {
    en: "The control has no name, so it cannot be checked",
    ar: "الزر بلا اسم، فلا يمكن فحصه",
  },
  gate: {
    en: "The safety gate refused the control",
    ar: "بوابة السلامة رفضت الزر",
  },
};

export const LINE_STATE_TEXT: Record<LineState, Bilingual> = {
  new: { en: "New: not in the project's files yet", ar: "جديد: ليس في ملفات المشروع بعد" },
  differs: {
    en: "Differs: the project's files say something else",
    ar: "مختلف: ملفات المشروع تقول شيئًا آخر",
  },
  same: {
    en: "Same: already the same as the project's files",
    ar: "مطابق: هو نفسه في ملفات المشروع",
  },
  not_found: {
    en: "Not found: it could not be found on the live store",
    ar: "غير موجود: لم يُعثر عليه في المتجر الحي",
  },
  refused: {
    en: "Refused: Meyar will not propose it",
    ar: "مرفوض: لن يقترحه معيار",
  },
};

export const ORIGIN_TEXT: Record<LineOrigin, Bilingual> = {
  developer: {
    en: "From the developer's own list",
    ar: "من قائمة المطوّر نفسه",
  },
  explorer: {
    en: "Found by the explorer",
    ar: "وجده المستكشف",
  },
  agent: {
    en: "Proposed by the agent",
    ar: "اقترحه الوكيل",
  },
};

export const PAGE_TEXT = {
  title: { en: "Meyar setup list", ar: "قائمة إعداد معيار" },
  store: { en: "Store", ar: "المتجر" },
  made: { en: "Made", ar: "أُعدّت في" },
  yesCovers: {
    en: "Your yes takes the lines marked new. A line that differs from your files is taken only when you name its key. The lines that need your eyes come first.",
    ar: "موافقتك تأخذ السطور المعلّمة «جديد». السطر الذي يختلف عن ملفاتك لا يؤخذ إلا إذا ذكرت مفتاحه. السطور التي تحتاج إلى نظرك تأتي أولًا.",
  },
  find: { en: "The find", ar: "طريقة البحث" },
  others: { en: "Other candidates", ar: "مرشحون آخرون" },
  agentSays: { en: "The agent says", ar: "يقول الوكيل" },
  storeText: { en: "The store's text", ar: "نص المتجر" },
  storeNotice: {
    en: "This text comes from the store's page. It is shown as text only.",
    ar: "هذا النص من صفحة المتجر. يُعرض كنص فقط.",
  },
  key: { en: "Key", ar: "المفتاح" },
  photoAlt: { en: "Screenshot of the line", ar: "لقطة شاشة للسطر" },
  noPhoto: { en: "No photo", ar: "لا توجد صورة" },
  cannotAccept: {
    en: "This line cannot be accepted.",
    ar: "لا يمكن قبول هذا السطر.",
  },
  sameNothing: {
    en: "It is already the same as the project's files, so there is nothing to accept.",
    ar: "هو مطابق لملفات المشروع أصلًا، فلا شيء يُقبل.",
  },
  canAccept: {
    en: "Your yes covers this line.",
    ar: "موافقتك تشمل هذا السطر.",
  },
  nameToAccept: {
    en: "It replaces what your files say, so it is taken only when you name its key.",
    ar: "يستبدل ما في ملفاتك، فلا يؤخذ إلا إذا ذكرت مفتاحه.",
  },
  fingerprint: { en: "Fingerprint", ar: "البصمة" },
  acceptCommand: {
    en: "To accept this list in the terminal, run:",
    ar: "لقبول هذه القائمة من الطرفية، شغّل:",
  },
  chatNote: {
    en: "The agent may record a yes given in the chat with this fingerprint.",
    ar: "يجوز للوكيل أن يسجّل موافقة أُعطيت في المحادثة بهذه البصمة.",
  },
  entryNote: {
    en: "Meyar will press this control when the sheet is there. It never buys, signs in, subscribes, accepts consent or types.",
    ar: "سيضغط معيار على هذا الزر حين تظهر النافذة. لا يشتري أبدًا، ولا يسجّل الدخول، ولا يشترك، ولا يقبل الموافقة، ولا يكتب.",
  },
} as const satisfies Record<string, Bilingual>;

/** The five groups the list is counted in, in the order the list shows them. */
export const GROUP_TEXT = {
  differs: { en: "Differs", ar: "مختلف" },
  uncertain: { en: "New, not certain", ar: "جديد وغير مؤكد" },
  blocked: { en: "Not found or refused", ar: "غير موجود أو مرفوض" },
  certain: { en: "New and certain", ar: "جديد ومؤكد" },
  same: { en: "Same", ar: "مطابق" },
} as const satisfies Record<string, Bilingual>;

/** A find as one short line a developer can read: role=button name="Close". */
export function findCode(find: Find): string {
  const parts: string[] = [];
  if (find.css !== undefined) parts.push(`css=${find.css}`);
  if (find.role !== undefined) parts.push(`role=${find.role}`);
  if (find.name !== undefined) parts.push(`name="${find.name}"`);
  if (find.after !== undefined) parts.push(`after="${find.after}"`);
  return parts.join(" ");
}

function findLabel(find: Find): string {
  return storeText(find.name ?? find.css ?? find.role ?? "");
}

function actionText(action: StepAction): Bilingual {
  if ("press" in action) {
    const label = findLabel(action.press);
    return { en: `pressing "${label}"`, ar: `بالضغط على "${label}"` };
  }
  const label = findLabel(action.choose.find);
  const option = storeText(action.choose.option);
  return { en: `choosing "${option}" in "${label}"`, ar: `باختيار "${option}" من "${label}"` };
}

/** What an entry step does, in plain words: the press or the choice, and the value it is for. */
export function entryStepText(step: EntryLine["step"]): Bilingual {
  const actions = step.do.map(actionText);
  const en = actions.map((action) => action.en).join(" and then ");
  const ar = actions.map((action) => action.ar).join(" ثم ");
  const value = storeText(step.value ?? "");
  switch (step.kind) {
    case "close":
      return { en: `Closes the sheet by ${en}.`, ar: `يغلق النافذة ${ar}.` };
    case "country":
      return {
        en: `Chooses the country "${value}" by ${en}.`,
        ar: `يختار الدولة "${value}" ${ar}.`,
      };
    case "language":
      return {
        en: `Chooses the language "${value}" by ${en}.`,
        ar: `يختار اللغة "${value}" ${ar}.`,
      };
    case "store":
      return { en: `Chooses the store "${value}" by ${en}.`, ar: `يختار المتجر "${value}" ${ar}.` };
  }
}

function pagesText(line: EntryLine): Bilingual {
  const { pages } = line.step;
  if (pages === "any") return { en: "on any page", ar: "في أي صفحة" };
  const list = pages.join(", ");
  return { en: `on the ${list} page`, ar: `في صفحة ${list}` };
}

/** One line in words: what it is, its id, where, its origin, and why it is not certain. */
export function lineText(line: SetupLine): Bilingual {
  const origin = ORIGIN_TEXT[line.origin];
  const head = (() => {
    switch (line.kind) {
      case "element":
        return {
          en: `Element "${line.id}" on the "${line.page}" page.`,
          ar: `العنصر "${line.id}" في صفحة "${line.page}".`,
        };
      case "page":
        return {
          en: `Page "${line.id}", at the store path "${line.path}".`,
          ar: `الصفحة "${line.id}"، على المسار "${line.path}".`,
        };
      case "word":
        return {
          en: `Word "${line.word}", for "${line.id}": the journeys type it.`,
          ar: `الكلمة "${line.word}" لـ "${line.id}": تكتبها الرحلات.`,
        };
      case "entry": {
        const pages = pagesText(line);
        const step = entryStepText(line.step);
        return {
          en: `Entry step "${line.id}", ${pages.en}. ${step.en}`,
          ar: `خطوة دخول "${line.id}"، ${pages.ar}. ${step.ar}`,
        };
      }
    }
  })();
  const codes = line.codes.map((code) => LINE_CODE_TEXT[code]);
  const why = codes.length === 0 ? "" : ` Not certain: ${codes.map((code) => code.en).join("; ")}.`;
  const whyAr = codes.length === 0 ? "" : ` غير مؤكد: ${codes.map((code) => code.ar).join("؛ ")}.`;
  return {
    en: `${head.en} ${origin.en}.${why}`,
    ar: `${head.ar} ${origin.ar}.${whyAr}`,
  };
}

/** Whether the line can be accepted, and if not, why in words. */
export function acceptText(line: SetupLine): Bilingual {
  if (line.state === "differs") return PAGE_TEXT.nameToAccept;
  if (isAcceptable(line)) return PAGE_TEXT.canAccept;
  if (line.state === "same") return PAGE_TEXT.sameNothing;
  const codes = line.codes.map((code) => LINE_CODE_TEXT[code]);
  const en = codes.map((code) => code.en).join("; ");
  const ar = codes.map((code) => code.ar).join("؛ ");
  return {
    en: `${PAGE_TEXT.cannotAccept.en} ${LINE_STATE_TEXT[line.state].en}.${en === "" ? "" : ` ${en}.`}`,
    ar: `${PAGE_TEXT.cannotAccept.ar} ${LINE_STATE_TEXT[line.state].ar}.${ar === "" ? "" : ` ${ar}.`}`,
  };
}
