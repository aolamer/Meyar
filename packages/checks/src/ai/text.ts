import type { FindingCategory } from "../report/ai-files.js";
import type { Bilingual } from "../report/text.js";

/*
 * Every sentence the AI layer adds to a report, in Arabic and English. The Arabic is a draft that the owner
 * reviews before release; change a word here, not in the writers.
 */

/** The label that stands in front of every finding. Its two sentences are fixed by contracts/files.md section 3. */
export const AI_LABEL: Bilingual = {
  ar: "رأي من الذكاء الاصطناعي، للاستئناس فقط، وقد يخطئ وقد يختلف في المرة القادمة",
  en: "Advisory AI opinion: may be wrong and may differ next time",
};

/** The short name of each category a finding may be about. */
export const CATEGORY_NAMES: Readonly<Record<FindingCategory, Bilingual>> = {
  cut_off_or_overlap: { ar: "قطع أو تداخل في النص", en: "Cut off or overlapping" },
  not_translated: { ar: "نص غير مترجم", en: "Not translated" },
  layout_breaks: { ar: "خلل في التخطيط", en: "Layout breaks" },
  confusing_wording: { ar: "صياغة مربكة", en: "Confusing wording" },
  dead_end: { ar: "طريق مسدود", en: "Dead end" },
  other: { ar: "أخرى", en: "Other" },
};

/** Said for a picture the model read and said nothing about. It is never worded as a pass. */
export const REPORTED_NOTHING: Bilingual = {
  ar: "لم يذكر النموذج شيئًا عن هذه الصورة. هذا ليس فحصًا.",
  en: "The model reported nothing on this picture. That is not a check.",
};

/** The part of the model line that says where the model ran; the rest of the line is built in findings.ts. */
export const MODEL_LINE = (where: "local" | "hosted"): Bilingual =>
  where === "local"
    ? { ar: "يعمل على هذا الجهاز", en: "ran on this machine" }
    : { ar: "خدمة مستضافة", en: "a hosted service" };

/** How many findings the team dismissed and so left out of the block. */
export const DISMISSED_LINE = (n: number): Bilingual => ({
  ar: `${n} ملاحظات استبعدها الفريق`,
  en: `${n} findings dismissed by the team`,
});

/** How many pictures the model read for this report. */
export const PICTURES_READ = (n: number): Bilingual => ({
  ar: `عدد الصور التي قرأها النموذج: ${n}`,
  en: `Pictures read: ${n}`,
});

/** Where the pictures this block refers to are kept. */
export const PICTURES_BESIDE: Bilingual = {
  ar: "الصور موجودة في مجلد الأدلة بجانب هذا الملف.",
  en: "The pictures are in the evidence folder beside this file.",
};
