import type { PersonaRecord } from "../browser/persona.js";
import type { ProductionScope } from "../cli/backend.js";
import type { UnconfirmedField } from "../config/schema.js";
import type { EntryOutcome } from "../entry/act.js";
import type { EntryRefusal } from "../entry/safety.js";
import type { EntryKind } from "../entry/schema.js";
import { MEASURE_LABEL } from "../measure.js";
import type { Profile } from "../profile.js";
import type { Choice } from "../run/choice.js";
import type {
  AppLogRefusal,
  ApprovalFacts,
  ChainLine,
  OrderFieldsDiff,
  Reason,
  ReportOrder,
  ResultStatus,
  RuleResult,
  StepRecord,
  StoppedStep,
  TrackingVerdict,
} from "../run/types.js";
import type { UnconfirmedFact } from "../run/unconfirmed.js";
import type { CallOutcome } from "../signals/recorder.js";

export type Lang = "ar" | "en";
export interface Bilingual {
  readonly ar: string;
  readonly en: string;
}

/**
 * Every sentence a report says about a result, in Arabic and English. The words come from this file,
 * from the rule's own title and from numbers Meyar parsed; nothing a store's page said is ever here.
 */
export const STATUS_LABEL: Record<ResultStatus, Bilingual> = {
  pass: { ar: "ناجح", en: "Passed" },
  fail: { ar: "فاشل", en: "Failed" },
  not_applicable: { ar: "لا ينطبق", en: "Not applicable" },
  could_not_test: { ar: "تعذّر الاختبار", en: "Could not test" },
  map_stale: { ar: "الخريطة قديمة", en: "Map stale" },
};

export const SEVERITY_LABEL: Record<"blocker" | "advice", Bilingual> = {
  blocker: { ar: "مانع", en: "Blocker" },
  advice: { ar: "نصيحة", en: "Advice" },
};

export const REASON_TEXT: Record<Reason, Bilingual> = {
  not_on_platform: {
    ar: "لا ينطبق هذا الفحص على هذه المنصة",
    en: "This check does not apply to this platform",
  },
  out_of_scope: {
    ar: "القاعدة خارج النطاق الذي اختاره المشروع",
    en: "the rule is outside the scope the project chose",
  },
  not_in_profile: {
    ar: "القاعدة لا تنطبق على ملف هذا المشروع",
    en: "the rule does not apply to this project's profile",
  },
  not_mapped: { ar: "العنصر غير موجود في الخريطة", en: "the element is not in the map" },
  page_not_reached: { ar: "لم يتم الوصول إلى الصفحة", en: "the page was never reached" },
  blocked_by_safety: {
    ar: "أوقف حدّ أمان التشغيل قبل الوصول إلى الصفحة",
    en: "a safety limit stopped the run before the page",
  },
  blocked_by_wall: {
    ar: "هناك تسجيل دخول أو رمز لمرة واحدة أو فحص روبوت يمنع المتابعة، ولا يحاول معيار تجاوزه",
    en: "a login, one-time code or bot check stands in the way; Meyar does not try to pass it",
  },
  time_cap: {
    ar: "انتهى الوقت المسموح قبل الوصول إلى الصفحة",
    en: "the time cap ended the run before the page",
  },
  element_not_found: {
    ar: "العنصر المحدد في الخريطة غير موجود في الصفحة",
    en: "the mapped element is not on the page",
  },
  element_ambiguous: {
    ar: "العنصر المحدد في الخريطة يطابق أكثر من مكان",
    en: "the mapped element matches more than one place",
  },
  guard_failed: {
    ar: "العنصر المحدد في الخريطة لا يشبه ما تتوقعه الحزمة",
    en: "the mapped element does not look like what the pack expects",
  },
  unreadable_value: {
    ar: "العنصر المحدد في الخريطة لا يحتوي على قيمة يمكن قراءتها",
    en: "the mapped element holds no readable value",
  },
  confirmed_absent: {
    ar: "أكّد المطوّر أن العنصر غير موجود",
    en: "the developer confirmed the element is absent",
  },
  zero_value: {
    ar: "قيمة العنصر صفر، ولا تستطيع هذه القاعدة الحكم عليها",
    en: "the element reads zero, which this rule cannot judge",
  },
  not_supplied: {
    ar: "لم يقدّم المشروع القيمة التي تحتاجها هذه الخطوة في meyar.config.yaml",
    en: "the project did not supply, in meyar.config.yaml, the value this step needs",
  },
  not_found_unconfirmed: {
    ar: "لم يُعثر عليه في الصفحة التي يقدّمها العنوان؛ إن لم يكن موجودًا فعلًا فأكّد غيابه في meyar.map.json",
    en: "not found on the page the address serves; if it is really not there, confirm its absence in meyar.map.json",
  },
  empty_shell: {
    ar: "الصفحة التي يقدّمها العنوان هيكل فارغ تملؤه السكربتات، فلا يستطيع الفحص الساكن قراءتها",
    en: "the page the address serves is an empty shell that scripts fill in, so the static layer cannot read it",
  },
  evaluation_error: {
    ar: "تعذّر حساب القيمة المتوقعة",
    en: "the expected value could not be computed",
  },
  step_failed: { ar: "فشلت خطوة في السيناريو", en: "a scenario step failed" },
  covered: {
    ar: "كان شيء يغطي الصفحة، ولم تُغلقه خطوة دخول معتمدة",
    en: "Something covered the page, and no approved entry step closed it",
  },
  not_settled: {
    ar: "لم تستقر الشاشة في الوقت المحدد، فلم تُقَس القيمة",
    en: "The screen did not settle in time, so the value was not measured",
  },
  partial_list: {
    ar: "القائمة أطول من الشاشة، فلم تُقرأ كل بنودها",
    en: "The list is longer than the screen, so not every line was read",
  },
  not_on_page: {
    ar: "لم يثبت أن الشاشة هي الصفحة التي تبلغها الخطوة، إذ لم يظهر عليها عنصر آخر من عناصرها في الخريطة، فلم تُقَس القيمة",
    en: "The screen was not shown to be the page the step reaches (no other element of that page in the map was on it), so the value was not measured",
  },
  not_reachable_order: {
    ar: "تعذّر الوصول إلى صفحة الطلب، فلم تُرسل الخطوة الحدث المخطط له",
    en: "the order page could not be reached, so the planned event was never sent",
  },
  not_reachable_form: {
    ar: "تعذّر الوصول إلى النموذج، فلم تُرسل الخطوة الحدث المخطط له",
    en: "the form could not be reached, so the planned event was never sent",
  },
  not_reachable_sign_in: {
    ar: "تعذّر الوصول إلى صفحة تسجيل الدخول، فلم تُرسل الخطوة الحدث المخطط له",
    en: "the sign-in page could not be reached, so the planned event was never sent",
  },
  server_side: {
    ar: "يُرسل هذا الحدث من خادم المتجر، ولا يراه الفحص من المتصفح",
    en: "this event is sent from the store's server, which the browser check cannot see",
  },
  no_occurrence: {
    ar: "لم تبلغ أي رحلة معتمدة الخطوة أو الصفحة المخطط لها هذا الحدث",
    en: "no approved journey reached the step or page this event is planned on",
  },
  step_not_reached: {
    ar: "توقفت الرحلة قبل أن تكتمل الخطوة المخطط لها هذا الحدث، فلا يُعرف هل يرسله المتجر",
    en: "the journey stopped before this event's step was done, so whether the store sends it is not known",
  },
  consent_not_given: {
    ar: "لم تُعطَ الموافقة على التتبع، فلم يُرسل المتجر الحدث",
    en: "consent to tracking was not given, so the store did not send the event",
  },
  network_latched: {
    ar: "توقفت الشبكة عن الاستجابة أثناء الزيارة، فلم تُسجَّل الطلبات التي تلتها",
    en: "the network stopped answering during the visit, so the later requests were not recorded",
  },
  endpoint_unreadable: {
    ar: "وصل طلب تتبع إلى عنوانه المعروف، لكن تعذّر قراءته",
    en: "a tracking request reached its known endpoint, but could not be read",
  },
  platform_not_on_surface: {
    ar: "لا ترسل هذه المنصة أحداثها من هذا النوع من الواجهات",
    en: "this platform does not send its events from this kind of surface",
  },
  signals_capped: {
    ar: "بلغ المسجِّل حدّه الأقصى، فسقطت بعض الإشارات وأُحصيت فقط",
    en: "the recorder reached its cap, so some signals were dropped and only counted",
  },
  chain_not_started: {
    ar: "لم يظهر الحدث الأول للسلسلة في هذه الرحلة، أو لم يحمل منتجًا أو حمل أكثر من منتج، أو تنقصه معلومة تحملها السلسلة",
    en: "the chain's first event was not seen in this journey, or it held no product or several, or it lacks a detail the chain carries",
  },
  order_not_confirmed: {
    ar: "لم يؤكد أحد أن المتجر قبل الطلب، فلا يمكن الحكم على حدث الطلب",
    en: "nobody confirmed that the store took the order, so its event cannot be judged",
  },
};

/**
 * What a failed link of a chain says (T080): the verdict's sentence. Only the three chain verdicts have one; the detail's
 * name is added after it, and no value is ever written.
 */
export const CHAIN_VERDICT_TEXT: Partial<Record<TrackingVerdict, Bilingual>> = {
  chain_missing_product: {
    ar: "أُرسل الحدث بعد الحدث الأول دون المنتج الذي تتبعه السلسلة",
    en: "the event was sent after the first one without the product the chain follows",
  },
  chain_missing: {
    ar: "المعلومة غائبة من هذا الحدث",
    en: "the detail is missing from this event",
  },
  chain_changed: {
    ar: "المعلومة في هذا الحدث تختلف عن معلومة الحدث الأول",
    en: "the detail differs from the first event's",
  },
  fail_sent_without_order: {
    ar: "أُرسل الحدث رغم رفض الدفع",
    en: "the event was sent although the payment was declined",
  },
  // Said only where no count stands beside it: an order's event, or a chain's. The Arabic waits for a native reader.
  fail_times: {
    ar: "أُرسل الحدث نفسه أكثر من مرة",
    en: "the same event was sent more than once",
  },
};

/** The words a chain line uses for a link's status: lower case, as the line reads. */
const CHAIN_WORD: Readonly<Record<ResultStatus, Bilingual>> = {
  pass: { ar: "نجح", en: "pass" },
  fail: { ar: "فشل", en: "fail" },
  could_not_test: { ar: "تعذّر الاختبار", en: "could not test" },
  not_applicable: { ar: "لا ينطبق", en: "not applicable" },
  map_stale: { ar: "الخريطة قديمة", en: "map stale" },
};

/** Chain wording (T080): the report's chains section, and a link whose event a run never reaches. */
export const CHAIN_TEXT = {
  title: { ar: "سلاسل التتبع", en: "Tracking chains" },
  reachOrder: {
    ar: "لا يصل التشغيل إلى صفحة الطلب أبدًا، فلا يُفحص هذا الحدث",
    en: "A run never reaches the order page, so this event is not checked by a run",
  },
} as const;

/**
 * The sentence that names the way to check an order's event (T102 writes it, once a watched journey exists). Null until
 * then, so that no writer names a command that does not exist yet.
 */
export const ORDER_CHECK_WAY: Bilingual | null = null;

/** One link of a chain as a phrase: its event, its status and, on a fail, the detail's name and the verdict's sentence. */
function chainLinkPhrase(name: string, result: RuleResult): Bilingual {
  const detail = result.tracking?.param ?? null;
  const verdict = result.tracking?.verdict ?? null;
  const sentence =
    result.status === "fail" && verdict !== null ? CHAIN_VERDICT_TEXT[verdict] : undefined;
  const after = (lang: Lang): string => {
    const named = detail === null ? "" : ` (${detail})`;
    return sentence === undefined ? named : `${named}: ${sentence[lang]}`;
  };
  return {
    ar: `${name} ${CHAIN_WORD[result.status].ar}${after("ar")}`,
    en: `${name} ${CHAIN_WORD[result.status].en}${after("en")}`,
  };
}

/**
 * A chain as one line of links (T080): its first event, then each link that has a result, in the plan's order. Event
 * names, words and detail names only, never a value. Null when none of its links has a result.
 */
export function chainLineText(chain: ChainLine, results: readonly RuleResult[]): Bilingual | null {
  const phrases = chain.links.flatMap((name) => {
    const result = results.find((item) => item.ruleId === `tracking.${chain.id}.${name}`);
    return result === undefined ? [] : [chainLinkPhrase(name, result)];
  });
  if (phrases.length === 0) return null;
  return {
    ar: [chain.first, ...phrases.map((phrase) => phrase.ar)].join(" → "),
    en: [chain.first, ...phrases.map((phrase) => phrase.en)].join(" → "),
  };
}

/** The rule groups the first packs use; any other group shows under its own id. */
export const GROUP_TITLE: Readonly<Record<string, Bilingual>> = {
  checkout: { ar: "إتمام الشراء", en: "Checkout" },
  payments: { ar: "طرق الدفع", en: "Payments" },
  trust: { ar: "الثقة والسياسات", en: "Trust and policies" },
  search: { ar: "البحث", en: "Search" },
  catalogue: { ar: "الكتالوج", en: "Catalogue" },
  arabic: { ar: "العربية والاتجاه", en: "Arabic and layout" },
};

export function groupTitle(group: string): Bilingual {
  return GROUP_TITLE[group] ?? { ar: group, en: group };
}

const ARABIC_CURRENCY: Readonly<Record<string, string>> = { SAR: "ر.س", AED: "د.إ" };

export function profileText(profile: Profile): string {
  return [
    profile.mode,
    profile.countries.join(", "),
    profile.stage,
    profile.customerType,
    profile.languages.join(" "),
    ...profile.flags,
  ]
    .filter((part) => part !== null && part !== "")
    .join(" · ");
}

export function amountText(value: number | null, currency: string, lang: Lang): string {
  if (value === null) return lang === "ar" ? "لا شيء" : "nothing";
  const unit = lang === "ar" ? (ARABIC_CURRENCY[currency] ?? currency) : currency;
  return `${value.toFixed(2)} ${unit}`;
}

/** A number that is not money: whole numbers as they are, others to two decimals. */
export function numberText(value: number | null, lang: Lang): string {
  if (value === null) return lang === "ar" ? "لا شيء" : "nothing";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** How a reading is written: an amount of money for a value, a plain number for any other kind. */
export function readingValueText(
  as: NonNullable<RuleResult["measured"]>["as"],
  value: number | null,
  currency: string,
  lang: Lang,
): string {
  return as === "value" ? amountText(value, currency, lang) : numberText(value, lang);
}

function comparisonText(
  expected: NonNullable<RuleResult["expected"]>,
  as: NonNullable<RuleResult["measured"]>["as"],
  currency: string,
  lang: Lang,
): string {
  const value = readingValueText(as, expected.value, currency, lang);
  const tolerance =
    expected.tolerance > 0
      ? lang === "ar"
        ? ` (بفارق لا يزيد عن ${expected.tolerance.toFixed(2)})`
        : ` (within ${expected.tolerance.toFixed(2)})`
      : "";
  if (lang === "ar") {
    switch (expected.comparison) {
      case "equals":
        return `المتوقع ${value}${tolerance}`;
      case "not_equals":
        return `المتوقع أي قيمة غير ${value}${tolerance}`;
      case "at_least":
        return `المتوقع ${value} على الأقل`;
      case "at_most":
        return `المتوقع ${value} على الأكثر`;
    }
  }
  switch (expected.comparison) {
    case "equals":
      return `expected ${value}${tolerance}`;
    case "not_equals":
      return `expected anything but ${value}${tolerance}`;
    case "at_least":
      return `expected at least ${value}`;
    case "at_most":
      return `expected at most ${value}`;
  }
}

/** Which step stopped a journey, counted from 1 as people do, and why: ids and fixed words, never the store's own. */
export function stoppedStepText(stopped: StoppedStep): Bilingual {
  const why = (lang: Lang): string =>
    stopped.reason === null ? "" : `: ${REASON_TEXT[stopped.reason][lang]}`;
  return {
    ar: `توقفت الرحلة ${stopped.scenario} عند الخطوة ${stopped.step + 1} (${stopped.verb})${why("ar")}`,
    en: `the journey ${stopped.scenario} stopped at step ${stopped.step + 1} (${stopped.verb})${why("en")}`,
  };
}

/** Where each journey of a run stopped before its end, in the order walked: the first step that did not end as done. */
export function stoppedJourneys(steps: readonly StepRecord[]): StoppedStep[] {
  const stopped = new Map<string, StoppedStep>();
  for (const { scenario, index, verb, element, reason, outcome } of steps) {
    if (outcome === "done" || stopped.has(scenario)) continue;
    stopped.set(scenario, { scenario, step: index, verb, element, reason });
  }
  return [...stopped.values()];
}

/**
 * The journeys that did not reach their end (the walk of T133): said beside the score, since another journey may have read
 * all that the rules needed, and the counts alone would then look as if every journey was walked.
 */
export const STOPPED_TEXT = {
  heading: (count: number): Bilingual => ({
    en: `Journeys not walked to the end: ${count}. What comes after the step was not checked there.`,
    ar: `رحلات لم تصل إلى نهايتها: ${count}. ما بعد الخطوة لم يُفحص فيها.`,
  }),
  line: (stopped: StoppedStep): Bilingual => {
    const text = stoppedStepText(stopped);
    const element = stopped.element === null ? "" : ` (${stopped.element})`;
    return { en: `${text.en}${element}`, ar: `${text.ar}${element}` };
  },
};

/** What was found, what was expected and why a result could not be decided, one line each. */
export function describeResult(result: RuleResult, currency: string, lang: Lang): string[] {
  const lines: string[] = [];
  if (result.measured !== null && result.expected !== null) {
    if (result.measured.as === "present" && result.tracking !== undefined) {
      // An event is sent or not; it is never "on the page" as an element is.
      lines.push(TRACKING_TEXT.sentOrNot(result.measured.value === 1)[lang]);
    } else if (result.measured.as === "present") {
      const shown = (value: number | null): string =>
        lang === "ar"
          ? value === 1
            ? "موجود في الصفحة"
            : "غير موجود في الصفحة"
          : value === 1
            ? "on the page"
            : "not on the page";
      lines.push(
        lang === "ar"
          ? `${result.measured.element} ${shown(result.measured.value)}، والمتوقع: ${shown(result.expected.value)}`
          : `${result.measured.element} is ${shown(result.measured.value)}, expected ${shown(result.expected.value)}`,
      );
    } else {
      const { as } = result.measured;
      const label = as === "value" ? MEASURE_LABEL.value[lang] : `${MEASURE_LABEL[as][lang]}:`;
      lines.push(
        `${label} ${readingValueText(as, result.measured.value, currency, lang)}${lang === "ar" ? "،" : ","} ${comparisonText(result.expected, as, currency, lang)}`,
      );
    }
  }
  if (result.reason !== null) {
    const element = result.elements.length > 0 ? ` (${result.elements.join(", ")})` : "";
    // A chain's link whose event is the order's: a run never reaches it, and the way to check it comes after (T080).
    const orderLink =
      result.reason === "not_reachable_order" && result.tracking?.chain !== undefined;
    lines.push(
      `${(orderLink ? CHAIN_TEXT.reachOrder : REASON_TEXT[result.reason])[lang]}${element}`,
    );
    if (orderLink && ORDER_CHECK_WAY !== null) lines.push(ORDER_CHECK_WAY[lang]);
  }
  // A failed link of a chain: the verdict's sentence, then the detail's name, never a value (T080).
  const verdict = result.tracking?.verdict ?? null;
  const chainSentence =
    result.status === "fail" && verdict !== null && result.measured === null
      ? CHAIN_VERDICT_TEXT[verdict]
      : undefined;
  if (chainSentence !== undefined) {
    const detail = result.tracking?.param ?? null;
    lines.push(`${chainSentence[lang]}${detail === null ? "" : ` (${detail})`}`);
  }
  const accounts = result.tracking?.accounts;
  if (accounts !== undefined) lines.push(TRACKING_TEXT.accounts(accounts)[lang]);
  const stoppedAt = result.tracking?.stoppedAt;
  if (stoppedAt !== undefined) lines.push(stoppedStepText(stoppedAt)[lang]);
  return lines;
}

/**
 * The developer's regression note on a result. The Arabic is a draft for the owner's review.
 */
export const REGRESSION_TEXT: { readonly from: Bilingual; readonly doesNotCatch: Bilingual } = {
  from: { ar: "كُتبت لخلل وُجد في:", en: "Written for a bug found in:" },
  doesNotCatch: {
    ar: "نجح هذا الفحص بينما الخلل مُعلَّم بأنه لا يزال موجودًا: فهو لا يكشف الخلل الذي كُتب من أجله.",
    en: "This check passed while the bug is marked as still present: it does not catch the bug it was written for.",
  },
};

export const NOT_LEGAL_ADVICE: Bilingual = {
  ar: "هذا التقرير ليس استشارة قانونية. القواعد المبنية على التزام قانوني تذكر مصدرها في الحزمة.",
  en: "Not legal advice. Rules that rest on a legal duty cite their source in the pack.",
};

/** The advisory block's heading; the block itself is written by advisory.ts. */
export const ADVISORY_HEADING: Bilingual = {
  ar: "ملاحظات الذكاء الاصطناعي (استشارية)",
  en: "Advisory AI findings",
};

/** Shown when the optional AI layer did not run on this report. */
export const ADVISORY_NOT_USED: Bilingual = {
  ar: "لم تُستخدم طبقة الذكاء الاصطناعي في هذا التقرير. لم تُرسل أي صورة إلى أي نموذج.",
  en: "The AI layer was not used for this report. No picture was sent to any model.",
};

export const PERSONA_LABEL: Bilingual = { ar: "الشخصية", en: "Persona" };

/** The fields of a persona record that its sentence states; a record from a report file has these too. */
export type PersonaFacts = Omit<PersonaRecord, "applied" | "verified">;

/* The Arabic persona words are a draft for the owner's review, like the other Arabic tables here. */
const TEXT_SIZE_AR: Readonly<Record<string, string>> = {
  small: "صغير",
  normal: "عادي",
  large: "كبير",
  largest: "الأكبر",
};

/**
 * One sentence that states a persona the report was made for: its id, the screen, the language, the
 * text size with the browser's default in pixels when it was read, and dark mode when it is on.
 */
export function personaText(persona: PersonaFacts): Bilingual {
  const screen = `${persona.screen.width}x${persona.screen.height} at ${persona.screen.scale}x`;
  const pixelsEn =
    persona.textSizePixels === null
      ? ""
      : ` (the browser's default text is ${persona.textSizePixels} px; text with a fixed pixel size does not follow it)`;
  const pixelsAr =
    persona.textSizePixels === null
      ? ""
      : ` (الخط الافتراضي للمتصفح ${persona.textSizePixels} px؛ النص ذو الحجم الثابت بالبكسل لا يتبع هذا الحجم)`;
  const en = [
    `${persona.id}: screen ${screen}`,
    persona.language === "ar" ? "Arabic" : "English",
    `text size ${persona.textSize}${pixelsEn}`,
    ...(persona.darkMode ? ["dark mode"] : []),
  ].join(", ");
  const ar = [
    `${persona.id}: الشاشة ${screen}`,
    persona.language === "ar" ? "العربية" : "الإنجليزية",
    `حجم النص ${TEXT_SIZE_AR[persona.textSize] ?? persona.textSize}${pixelsAr}`,
    ...(persona.darkMode ? ["الوضع الداكن"] : []),
  ].join("، ");
  return { ar, en };
}

/*
 * ANDROID REPORT TEXTS. Every sentence an Android report adds, in one place. The Arabic ones are
 * drafts that the owner reviews before release; change a word here, not in the writers.
 * Source: specs/003-android-app-testing/contracts/report-android.md, sections 3 and 6.
 */
export const ANDROID_TEXT = {
  platform: { ar: "المنصة", en: "Platform" },
  platformValue: { ar: "أندرويد", en: "Android" },
  app: { ar: "التطبيق", en: "App" },
  emulator: { ar: "المحاكي", en: "Emulator" },
  androidVersion: { ar: "إصدار أندرويد", en: "Android version" },
  screen: { ar: "الشاشة", en: "Screen" },
  language: { ar: "اللغة", en: "Language" },
  textSize: { ar: "حجم الخط", en: "Text size" },
  backend: { ar: "الخادم التجريبي", en: "Backend" },
  /** `url` is the declared backend address, shown as plain text. */
  backendStatement: (url: string): Bilingual => ({
    en: `The app was tested against the test backend you declared (${url}). Meyar does not observe or limit the app's network traffic: keeping the test build away from production is your responsibility.`,
    ar: `اختُبر التطبيق على الخادم التجريبي الذي أعلنتَه (${url}). لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها، وإبقاء نسخة الاختبار بعيدةً عن الإنتاج مسؤوليتك.`,
  }),
  /**
   * The production backend's row label and statement (specs/006-production-app-runs, contracts/
   * production-runs.md section 6). `url` is the declared backend address and `date` the day the
   * developer confirmed production, both shown as plain text.
   */
  backendLabelProduction: (scope: ProductionScope): Bilingual =>
    scope === "read_only"
      ? { en: "Backend (production, read-only)", ar: "الخادم (إنتاج، للقراءة فقط)" }
      : { en: "Backend (production, full)", ar: "الخادم (إنتاج، كامل)" },
  backendStatementProduction: (url: string, date: string, scope: ProductionScope): Bilingual =>
    scope === "read_only"
      ? {
          en: `The app was tested against its PRODUCTION backend (${url}), which you confirmed on ${date}, in read-only mode: Meyar opened and read screens and pressed nothing that adds, saves or sends. Meyar does not observe or limit the app's network traffic, so it cannot tell you what the app itself sent.`,
          ar: `اختُبر التطبيق على خادم الإنتاج الفعلي (${url})، الذي أكدتَ في ${date} أنه خادم إنتاج، بوضع القراءة فقط: فتح معيار الشاشات وقرأها ولم يضغط على أي شيء يضيف أو يحفظ أو يرسل. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها، لذلك لا يستطيع أن يخبرك بما أرسله التطبيق نفسه.`,
        }
      : {
          en: `The app was tested against its PRODUCTION backend (${url}), which you confirmed on ${date}, with the journeys you approved. Meyar never pays or orders and never submits a form, but it added items to the cart of the test account you prepared. Meyar does not observe or limit the app's network traffic: what your app sent to production is yours to check.`,
          ar: `اختُبر التطبيق على خادم الإنتاج الفعلي (${url})، الذي أكدتَ في ${date} أنه خادم إنتاج، بالرحلات التي وافقتَ عليها. لا يدفع معيار ولا يطلب أبدًا ولا يرسل أي نموذج، لكنه أضاف منتجات إلى سلة الحساب التجريبي الذي جهّزتَه. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها: ما أرسله تطبيقك إلى الإنتاج عليك أنت أن تتحقق منه.`,
        },
  signedIn: {
    en: "This run started with a sign-in you prepared. Meyar did not type credentials.",
    ar: "بدأ هذا الفحص بتسجيل دخول جهّزتَه أنت، ولم يكتب معيار أي بيانات دخول.",
  },
  leftAppTitle: { ar: "الخروج من التطبيق", en: "Left the app" },
  leftAppSentence: {
    en: "Meyar returned to the app and recorded this. The step was refused.",
    ar: "عاد معيار إلى التطبيق وسجّل ما حدث. رُفضت الخطوة.",
  },
  photoLine: {
    en: "Photos show the screen as it was. Use a test account that holds only test data.",
    ar: "الصور تعرض الشاشة كما كانت. استخدم حسابًا تجريبيًا لا يحوي إلا بيانات تجريبية.",
  },
  languageWarning: {
    en: "The emulator's language is not Arabic, so the direction result is read against it.",
    ar: "لغة المحاكي ليست العربية، لذا تُقرأ نتيجة اتجاه النص على هذا الأساس.",
  },
  /** `size` is the emulator's font scale as read, or "unknown". */
  textSizeWarning: (size: string): Bilingual => ({
    en: `The emulator's text size is not 1.0 (it is ${size}), so layout results are read against it.`,
    ar: `حجم الخط في المحاكي ليس 1.0 (هو ${size})، لذا تُقرأ نتائج التخطيط على هذا الأساس.`,
  }),
  notCompared: {
    en: "The previous run was another platform and was not compared.",
    ar: "كان الفحص السابق على منصة أخرى، ولم تُجرَ مقارنة.",
  },
} as const;

/*
 * IOS REPORT TEXTS. Every sentence an iOS report adds that an Android report does not have. The Arabic ones are drafts
 * that the owner reviews before release (T122); change a word here, not in the writers. The helper statement and the
 * sign-in and backend lines are the contract's text (specs/005-ios-app-testing/contracts/report-ios.md section 2).
 * Shared with Android and not repeated here: the app, screen, language, text size and the backend statement.
 */
export const IOS_TEXT = {
  platformValue: { ar: "iOS", en: "iOS" },
  device: { ar: "الجهاز", en: "Device" },
  simulator: { ar: "المحاكي", en: "Simulator" },
  iosVersion: { ar: "إصدار iOS", en: "iOS version" },
  appearance: { ar: "المظهر", en: "Appearance" },
  helper: { ar: "المساعد", en: "Helper" },
  xcode: { ar: "Xcode", en: "Xcode" },
  /** `helper` is the helper's name and version as read, for example "MeyarHelper 0.1.0". */
  helperStatement: (helper: string): Bilingual => ({
    en: `This run used Meyar's own helper inside the iOS Simulator (${helper}) to read the screen and press where Meyar's checks allowed. The helper decides nothing. Your app was not changed.`,
    ar: `استخدم هذا الفحص مساعدَ معيار الخاص داخل محاكي iOS (${helper}) لقراءة الشاشة والضغط حيث سمحت فحوص معيار. المساعد لا يقرر شيئًا، ولم يُغيَّر تطبيقك.`,
  }),
  languageWarning: {
    en: "The Simulator's language is not Arabic, so the direction result is read against it.",
    ar: "لغة المحاكي ليست العربية، لذا تُقرأ نتيجة اتجاه النص على هذا الأساس.",
  },
  /** `size` is the Simulator's text size as read, or "unknown". */
  textSizeWarning: (size: string): Bilingual => ({
    en: `The Simulator's text size is not large (it is ${size}), so layout results are read against it.`,
    ar: `حجم الخط في المحاكي ليس كبيرًا (هو ${size})، لذا تُقرأ نتائج التخطيط على هذا الأساس.`,
  }),
  appLanguageNotRead: {
    en: "The app's own language setting, if one was set, was not read. The direction result follows the Simulator's language only.",
    ar: "لم يُقرأ إعداد اللغة الخاص بالتطبيق إن وُجد. تعتمد نتيجة اتجاه النص على لغة المحاكي وحدها.",
  },
  /** `version` is the iOS version as read; it is not one the proof used. */
  unprovenVersionWarning: (version: string): Bilingual => ({
    en: `This iOS version (${version}) is not one the iOS proof ran on, so the result is not proven on it.`,
    ar: `إصدار iOS هذا (${version}) ليس من الإصدارات التي شغّل عليها الإثبات، لذا لم تُثبت النتيجة عليه.`,
  }),
  wallsTitle: { ar: "الحواجز", en: "Walls" },
  wallReason: {
    en: "a wall stopped the journey (a system window, a sign-in or a code screen)",
    ar: "أوقف حاجزٌ الرحلة (نافذة من النظام أو شاشة تسجيل دخول أو رمز)",
  },
  /** A run that stops before any press: the helper did not start in the Simulator. */
  helperUnavailable: {
    ar: "تعذّر تشغيل المساعد على المحاكي، فلم تُقرأ الشاشة",
    en: "The helper could not run in the Simulator, so the screen was not read",
  },
  /** A run that stops before any press: the Simulator's settings do not match the approved persona. */
  personaMismatch: {
    ar: "إعدادات المحاكي لا تطابق الشخصية المعتمدة",
    en: "The Simulator's settings do not match the approved persona",
  },
} as const;

/**
 * Spec 008 (contracts/report.md): the store-text frame of report.html and the summary line of the
 * terminal. Counts and fixed words only in the summary; the frame's own labels are fixed too, and the
 * store's text sits between them, escaped by html.ts.
 */
export const SIGNALS_TEXT = {
  frame: { ar: "مأخوذ من المتجر (بيانات غير موثوقة)", en: "Taken from the store (untrusted)" },
  frameNote: {
    ar: "نصوص أرسلتها طلبات المتجر نفسه. تُعرض كنص فقط، ولا تدخل في أي أمر منسوخ.",
    en: "Text the store's own requests sent. It is shown as text only, and never goes into a copied prompt.",
  },
  step: { ar: "الخطوة", en: "Step" },
  callsTitle: { ar: "الاستدعاءات إلى المتجر", en: "Calls to the store" },
  noCalls: { ar: "لم يُسجَّل أي استدعاء إلى المتجر.", en: "No call to the store was recorded." },
  status: { ar: "الحالة", en: "status" },
  answerTime: { ar: "زمن الرد", en: "answer time" },
  shapeFailed: {
    ar: "حقول لم تطابق الشكل المتوقع",
    en: "fields that did not match the expected shape",
  },
  /** One word per outcome of a call, as the recorder keeps it. */
  outcome: {
    answered: { ar: "أُجيب", en: "answered" },
    failed: { ar: "فشل", en: "failed" },
    cancelled: { ar: "أُلغي", en: "cancelled" },
    refused: { ar: "رُفض", en: "refused" },
  } satisfies Record<CallOutcome, Bilingual>,
  /** The terminal's line: counts only. */
  summary: (counts: {
    readonly calls: number;
    readonly failed: number;
    readonly consoleErrors: number;
  }): Bilingual => ({
    en: `Store calls: ${counts.calls} made, ${counts.failed} failed; console errors: ${counts.consoleErrors}.`,
    ar: `استدعاءات المتجر: ${counts.calls} أُرسلت، ${counts.failed} فشلت؛ أخطاء وحدة التحكم: ${counts.consoleErrors}.`,
  }),
} as const;

/** The Arabic count of accounts: the dual for 2, the plural for 3 to 10, the singular accusative from 11. */
function arabicAccounts(count: number): string {
  if (count === 2) return "حسابين";
  return count <= 10 ? `${count} حسابات` : `${count} حسابًا`;
}

/**
 * The app's tracking sentences (spec 008, T044), written after the backend statement of an app run with a plan. Meyar
 * cannot hold the app's events back, so the sentence says the app sent them, to the account the build is set up for,
 * with the backend's kind and level in spec 006's words. The two debug settings and a refused or failed log are said
 * as fixed sentences, never with a value.
 */
export const APP_TRACKING_TEXT = {
  /** The events were sent by the app, to the account the build is set up for; `backend` names its kind and level. */
  sent: (
    backend:
      | { readonly kind: "test" }
      | { readonly kind: "production"; readonly scope: ProductionScope },
  ): Bilingual => {
    const label =
      backend.kind === "test"
        ? { ar: "الخادم التجريبي", en: "test backend" }
        : backend.scope === "read_only"
          ? { ar: "إنتاج، للقراءة فقط", en: "production, read-only" }
          : { ar: "إنتاج، كامل", en: "production, full" };
    return {
      en: `The app sent its tracking events itself, to the account this build is set up for (${label.en}).`,
      ar: `أرسل التطبيق أحداث التتبع بنفسه، إلى الحساب الذي أُعدّ له هذا الإصدار (${label.ar}).`,
    };
  },
  /** The iOS fallback: two debug settings were written to the app for the run and deleted after it (M4). */
  fallback: {
    en: "The app's debug log needed two debug settings, which Meyar wrote to the app for this run and deleted after it.",
    ar: "احتاج سجلّ التتبع في التطبيق إلى إعدادين تصحيحيين، كتبهما Meyar في التطبيق لهذا التشغيل وحذفهما بعده.",
  },
  /** A switch-on that was refused, by its fixed code: the app's events were not read, and nothing was left set. */
  refused: (code: AppLogRefusal): Bilingual => {
    const reason = {
      not_emulator: {
        en: "this device is not an emulator",
        ar: "الجهاز ليس محاكيًا",
      },
      property_unreadable: {
        en: "a debug setting of the app could not be read",
        ar: "تعذّرت قراءة إعداد تصحيح في التطبيق",
      },
      property_not_set: {
        en: "a debug setting of the app could not be set",
        ar: "تعذّر ضبط إعداد تصحيح في التطبيق",
      },
      unavailable: {
        en: "the app's log could not be started on the Simulator",
        ar: "تعذّر تشغيل سجلّ التطبيق على المحاكي",
      },
    }[code];
    return {
      en: `The app's debug log was not switched on, so the app's events were not read: ${reason.en}.`,
      ar: `لم يُشغَّل سجلّ التتبع في التطبيق، فلم تُقرأ أحداثه: ${reason.ar}.`,
    };
  },
  /** A debug setting that could not be put back: the device may still hold it. Names of settings only. */
  restoreFailed: (names: readonly string[]): Bilingual => ({
    en: `The app's debug settings could not be put back as they were: ${names.join(", ")}.`,
    ar: `تعذّرت إعادة إعدادات التصحيح في التطبيق كما كانت: ${names.join("، ")}.`,
  }),
} as const;

/**
 * Tracking wording (spec 008, T030): the store's events in signals.json and report.html, and the
 * terminal's tracking line. Names and words only; the values come from the store and are escaped.
 */
export const TRACKING_TEXT = {
  block: { ar: "أحداث التتبع", en: "Tracking events" },
  /** The heading over the tracking events in the comparison with the previous run (FR-028). */
  changed: { ar: "التتبع", en: "Tracking" },
  present: { ar: "موجود", en: "present" },
  identifying: { ar: "أسماء التعريف (القيم لا تُعرض)", en: "identifying names (values not shown)" },
  otherNames: { ar: "أسماء أخرى", en: "other names" },
  params: { ar: "المعاملات", en: "parameters" },
  none: { ar: "لا شيء", en: "none" },
  consent: { ar: "الموافقة", en: "consent" },
  /** The consent the request declared, as the recorder keeps it. */
  consentValue: {
    granted: { ar: "ممنوحة", en: "granted" },
    denied: { ar: "مرفوضة", en: "denied" },
    unknown: { ar: "غير معروفة", en: "unknown" },
    not_stated: { ar: "غير مذكورة", en: "not stated" },
  } satisfies Record<string, Bilingual>,
  delivered: { ar: "أُرسل إلى المنصة", en: "delivered" },
  blocked: { ar: "محجوب", en: "blocked" },
  valuesTitle: { ar: "القيم التي أرسلها المتجر", en: "Values the store sent" },
  parameter: { ar: "المعامل", en: "parameter" },
  sent: { ar: "المُرسل", en: "sent" },
  expected: { ar: "المتوقع", en: "expected" },
  decidedBy: { ar: "حكم عليه", en: "Decided by" },
  /** A planned event, or a planned value of it: sent or not. The Arabic waits for a native reader. */
  sentOrNot: (sent: boolean): Bilingual =>
    sent
      ? { ar: "أُرسل كما خُطط له", en: "sent, as planned" }
      : { ar: "لم يُرسل ما خُطط له", en: "what was planned was not sent" },
  /**
   * How many accounts received the deciding occurrence's event (FR-041): the number only, never which. The Arabic
   * plural is the dual for 2, the plural for 3 to 10, and the accusative singular from 11 on.
   */
  accounts: (count: number): Bilingual => ({
    en: `Sent to ${count} accounts; each is counted on its own`,
    ar: `أُرسل إلى ${arabicAccounts(count)}؛ يُحسب كل حساب وحده`,
  }),
  paramOf: { ar: "المعامل", en: "Parameter" },
  /** The sentence that says where the requests went, per the report's `tracking.delivery`. */
  delivery: {
    blocked: {
      word: { ar: "محجوبة", en: "blocked" },
      sentence: {
        ar: "حُجبت طلبات التتبع، ولم يصل أي منها إلى المنصات.",
        en: "The requests were blocked, and none reached the platforms.",
      },
    },
    sent: {
      word: { ar: "أُرسلت", en: "sent" },
      sentence: {
        ar: "أُرسلت طلبات التتبع إلى المنصات.",
        en: "The requests were sent to the platforms.",
      },
    },
    app_sent: {
      word: { ar: "أرسلها التطبيق", en: "sent by the app" },
      sentence: {
        ar: "أرسل التطبيق أحداث التتبع بنفسه.",
        en: "The app sent its tracking events itself.",
      },
    },
  } satisfies Record<"blocked" | "sent" | "app_sent", { word: Bilingual; sentence: Bilingual }>,
  /** The summary line: counts and the delivery word. Ids and numbers only. */
  summary: (counts: {
    readonly planned: number;
    readonly pass: number;
    readonly fail: number;
    readonly notTested: number;
    readonly recorded: number;
    readonly delivery: "blocked" | "sent" | "app_sent";
  }): Bilingual => {
    const word = TRACKING_TEXT.delivery[counts.delivery].word;
    return {
      en: `Tracking: ${counts.planned} events planned, ${counts.pass} pass, ${counts.fail} fail, ${counts.notTested} could not test; ${counts.recorded} events recorded, their requests ${word.en}.`,
      ar: `التتبع: ${counts.planned} حدثًا مخططًا، ${counts.pass} ناجحًا، ${counts.fail} فاشلًا، ${counts.notTested} تعذّر اختبارها؛ ${counts.recorded} حدثًا مسجّلًا، وطلباتها ${word.ar}.`,
    };
  },
} as const;

/** The longest list of names a report writes out; the rest are counted (spec 010, report.md). */
const CHOICE_SHOWN = 5;

/**
 * "partial: checkout, trust.returns" for a run that checked part of the pack (FR-015). Areas come
 * first, then journeys and rules, each by its id: a report does not carry the areas' titles.
 * Null for
 * a run that checked everything, which must not change a byte of any report.
 */
export function partialText(choice: Choice | undefined): Bilingual | null {
  if (choice === undefined || choice.kind !== "part") return null;
  const names = [...choice.areas, ...choice.scenarios, ...choice.rules];
  const shown = names.slice(0, CHOICE_SHOWN);
  const more = names.length - shown.length;
  const en = shown.join(", ");
  const ar = shown.join("، ");
  return {
    en: `partial${en === "" ? "" : `: ${en}`}${more > 0 ? ` and ${more} more` : ""}`,
    ar: `جزئي${ar === "" ? "" : `: ${ar}`}${more > 0 ? ` و${more} أخرى` : ""}`,
  };
}

/** The checks a run did not choose: listed apart, with no result, in no count or score (FR-015). */
export const NOT_CHOSEN_TEXT = {
  heading: (count: number): Bilingual => ({
    en: `Not chosen: ${count}`,
    ar: `لم تُختر: ${count}`,
  }),
  sentence: {
    en: "These checks were not checked in this run. They have no result, and no count or score.",
    ar: "لم تُفحص هذه الفحوص في هذا التشغيل. ليس لها نتيجة، ولا تدخل في أي عدد أو في النتيجة.",
  },
  line: (count: number): Bilingual => ({
    en: `Not chosen: ${count} (not checked in this run; no result, in no count or score)`,
    ar: `لم تُختر: ${count} (لم تُفحص في هذا التشغيل؛ ليس لها نتيجة ولا تدخل في عدد أو نتيجة)`,
  }),
};

/**
 * A journey walked with nothing to judge it (spec 010, US7): the sentence beside the journey, its step's place and page,
 * and the terminal line. The terminal line is English only, as the other terminal lines are. The ids are the developer's.
 */
export const NOTHING_CHECKED_TEXT = {
  sentence: {
    en: "Nothing was checked in this journey.",
    ar: "لم يُفحص شيء في هذه الرحلة.",
  },
  place: (place: number, list: string): Bilingual => ({
    en: `place ${place} of ${list}`,
    ar: `المكان ${place} من ${list}`,
  }),
  page: { en: "page", ar: "الصفحة" },
  terminal: (journey: string): string =>
    `journey ${journey}: nothing was checked. Add a rule, an event or a chain that judges it.`,
};

/** The comparison's count of checks decided in one run only: said once, never as fixed or new. */
export const NOT_COMPARED_TEXT = (count: number): Bilingual => ({
  en: `Not compared: ${count}. A check decided in one of the two runs only is not compared.`,
  ar: `لم تُقارن: ${count}. لا يُقارن فحص حُسم في أحد التشغيلين فقط.`,
});

/**
 * The facts the profile took by default (FR-005): the plain name of each, the words that say what a
 * default kept out, and how to confirm one. The values come from the report's profile, never from text.
 */
export const UNCONFIRMED_TEXT = {
  heading: {
    en: "Not confirmed: facts taken by default",
    ar: "غير مؤكد: معلومات أُخذت بقيمتها الافتراضية",
  },
  facts: {
    mode: { en: "the mode", ar: "وضع المشروع" },
    url: { en: "the address you test", ar: "عنوان الموقع الذي تختبره" },
    countries: { en: "the countries you sell to", ar: "الدول التي تبيع إليها" },
    customer_type: { en: "the customers you sell to", ar: "العملاء الذين تبيع إليهم" },
    languages: { en: "the languages of your store", ar: "لغات متجرك" },
    payment_methods: { en: "the payment methods you offer", ar: "طرق الدفع التي تقدمها" },
    stage: { en: "the stage of your project", ar: "مرحلة مشروعك" },
    vat_registered: {
      en: "whether you are registered for VAT",
      ar: "هل أنت مسجل في ضريبة القيمة المضافة",
    },
  },
  keptOut: { en: "Checks this kept out:", ar: "الفحوص التي استبعدها:" },
  nothingKept: { en: "It kept no check out.", ar: "لم يستبعد أي فحص." },
  none: { en: "none", ar: "لا شيء" },
  notSet: { en: "not set", ar: "غير محدد" },
  vatRegistered: { en: "registered for VAT", ar: "مسجل في ضريبة القيمة المضافة" },
  vatNotRegistered: { en: "not registered for VAT", ar: "غير مسجل في ضريبة القيمة المضافة" },
  way: {
    en: "Answer it in `meyar init --force`, or delete its name from `unconfirmed` in the profile.",
    ar: "أجبْ عنه في `meyar init --force`، أو احذف اسمه من `unconfirmed` في الملف الشخصي.",
  },
  notRecorded: {
    en: "This profile does not record which facts were confirmed.",
    ar: "هذا الملف الشخصي لا يسجل المعلومات التي تم تأكيدها.",
  },
};

function listText(values: readonly string[]): Bilingual {
  if (values.length === 0) return UNCONFIRMED_TEXT.none;
  return { en: values.join(", "), ar: values.join("، ") };
}

function scalarText(value: string | null): Bilingual {
  return value === null ? UNCONFIRMED_TEXT.notSet : { en: value, ar: value };
}

/** The value a fact took in this profile, or null for a fact with no value to show (url). */
function valueText(fact: UnconfirmedField, profile: Profile): Bilingual | null {
  switch (fact) {
    case "url":
      return null;
    case "vat_registered":
      return profile.flags.includes("vat_registered")
        ? UNCONFIRMED_TEXT.vatRegistered
        : UNCONFIRMED_TEXT.vatNotRegistered;
    case "countries":
      return listText(profile.countries);
    case "languages":
      return listText(profile.languages);
    case "payment_methods":
      return listText(profile.paymentMethods);
    case "mode":
      return scalarText(profile.mode);
    case "stage":
      return scalarText(profile.stage);
    case "customer_type":
      return scalarText(profile.customerType);
  }
}

/**
 * One fact in words: "<name>: <value used>. Checks this kept out: <ids>", or "... It kept no check out."
 * A fact with no value (url) reads "<name>. It kept no check out.".
 */
export function unconfirmedLine(fact: UnconfirmedFact, profile: Profile): Bilingual {
  const name = UNCONFIRMED_TEXT.facts[fact.fact];
  const value = valueText(fact.fact, profile);
  const head: Bilingual =
    value === null ? name : { en: `${name.en}: ${value.en}`, ar: `${name.ar}: ${value.ar}` };
  const ids = fact.rulesKeptOut.join(", ");
  const tail: Bilingual =
    fact.rulesKeptOut.length === 0
      ? UNCONFIRMED_TEXT.nothingKept
      : {
          en: `${UNCONFIRMED_TEXT.keptOut.en} ${ids}`,
          ar: `${UNCONFIRMED_TEXT.keptOut.ar} ${ids}`,
        };
  return { en: `${head.en}. ${tail.en}`, ar: `${head.ar}. ${tail.ar}` };
}

/**
 * Words for approvals (spec 010, FR-027). A chat approval is always stated with the sentence that Meyar cannot check
 * who gave it. The Arabic is plain; the owner reviews it.
 */
export const APPROVAL_TEXT = {
  chatMap: {
    en: "The map was approved in an agent's chat.",
    ar: "تمت الموافقة على الخريطة في محادثة مع وكيل.",
  },
  chatMapAndSteps: (steps: number): Bilingual => ({
    en: `The map and ${entrySteps(steps).en} were approved in an agent's chat.`,
    ar: `تمت الموافقة على الخريطة و${entrySteps(steps).ar} في محادثة مع وكيل.`,
  }),
  chatSteps: (steps: number): Bilingual => ({
    en: `${entrySteps(steps).en} ${steps === 1 ? "was" : "were"} approved in an agent's chat.`,
    ar: `تمت الموافقة على ${entrySteps(steps).ar} في محادثة مع وكيل.`,
  }),
  cannotCheck: {
    en: "Meyar cannot check who gave that approval.",
    ar: "ولا يستطيع معيار التحقق من الشخص الذي أعطى هذه الموافقة.",
  },
  changed: {
    en: "The map was changed by hand since it was accepted, so the run used the map as it is now.",
    ar: "عُدِّلت الخريطة يدويًا بعد الموافقة عليها، لذلك استخدم التشغيل الخريطة كما هي الآن.",
  },
} as const;

/** "1 entry step" and so on, in both languages, with the case Arabic needs after "on". */
function entrySteps(count: number): Bilingual {
  const en = count === 1 ? "1 entry step" : `${count} entry steps`;
  if (count === 1) return { en, ar: "خطوة دخول واحدة" };
  if (count === 2) return { en, ar: "خطوتين من خطوات الدخول" };
  if (count <= 10) return { en, ar: `${count} خطوات دخول` };
  return { en, ar: `${count} خطوة دخول` };
}

/**
 * The sentences a report states about its approvals, each as one line: the chat approvals (the map, the steps, or both,
 * with the sentence that Meyar cannot check them) and a map changed since it was accepted. Nothing for an absent field.
 */
export function approvalSentences(approvals: ApprovalFacts | undefined): Bilingual[] {
  if (approvals === undefined) return [];
  // A later edit by hand does not take back where the approval came from, so a changed map still names the chat.
  const map = approvals.map !== null && approvals.mapHow === "chat";
  const steps = approvals.entry.chat;
  const sentences: Bilingual[] = [];
  if (map || steps > 0) {
    const head = map
      ? steps > 0
        ? APPROVAL_TEXT.chatMapAndSteps(steps)
        : APPROVAL_TEXT.chatMap
      : APPROVAL_TEXT.chatSteps(steps);
    sentences.push({
      en: `${head.en} ${APPROVAL_TEXT.cannotCheck.en}`,
      ar: `${head.ar} ${APPROVAL_TEXT.cannotCheck.ar}`,
    });
  }
  if (approvals.map === "changed") sentences.push(APPROVAL_TEXT.changed);
  return sentences;
}

/** Words for the entry steps and covers (spec 010, FR-033, FR-035). Each record kind has both languages, checked by its type. */
export const ENTRY_TEXT = {
  heading: { en: "Before the pages were read", ar: "قبل قراءة الصفحات" },
  closed: { en: "Closed the sheet", ar: "أُغلقت النافذة" },
  byPressing: { en: "by pressing", ar: "بالضغط على" },
  chose: { en: "Chose the", ar: "اختيرت" },
  on: { en: "on the control", ar: "عند العنصر" },
  times: (count: number): Bilingual => ({ en: `${count} times`, ar: `${count} مرات` }),
  chosenHead: { en: "Chosen on entry", ar: "اختيرت عند الدخول" },
  mayDepend: {
    en: "prices, tax and stock may depend on it",
    ar: "قد تعتمد الأسعار والضريبة والمخزون عليه",
  },
  didNotWork: { en: "What did not work", ar: "ما لم ينجح" },
  coversTitle: { en: "Covers nothing closed", ar: "نوافذ غطّت الصفحة ولم يغلقها شيء" },
  coverFrame: {
    en: "Another site's frame covers this page. Meyar cannot close it.",
    ar: "إطار من موقع آخر يغطي هذه الصفحة، ولا يستطيع معيار إغلاقه.",
  },
  returned: {
    en: "The cover came back after it was closed.",
    ar: "عادت النافذة بعد إغلاقها.",
  },
  inspect: {
    en: "To see only what covers the page, run:",
    ar: "لترى ما يغطي الصفحة وحده، نفّذ:",
  },
  noPhoto: { en: "no photo", ar: "لا توجد صورة" },
  page: { en: "page", ar: "الصفحة" },
  journey: { en: "journey", ar: "الرحلة" },
  /** How many covers no entry step closed, and the command that shows one; nothing for none. For a terminal. */
  coverLines: (stayed: number, store: string): readonly string[] =>
    stayed === 0
      ? []
      : [
          ENTRY_TEXT.coversStayed(stayed).en,
          `${ENTRY_TEXT.inspect.en} meyar inspect ${store} --cover`,
        ],
  coversStayed: (count: number): Bilingual => ({
    en: `Covers that stayed: ${count}.`,
    ar: `نوافذ بقيت تغطي الصفحة: ${count}.`,
  }),
  promptsShowed: (count: number): Bilingual => ({
    en: `showed ${count} ${count === 1 ? "message box" : "message boxes"}`,
    ar: `أظهر ${count} ${count === 1 ? "مربع رسالة" : "مربعات رسائل"}`,
  }),
  promptsLocation: (count: number): Bilingual => ({
    en: count === 1 ? "asked for the location once" : `asked for the location ${count} times`,
    ar: `طلب الموقع ${count} ${count === 1 ? "مرة" : "مرات"}`,
  }),
  promptsNotifications: (count: number): Bilingual => ({
    en:
      count === 1
        ? "asked to show notifications once"
        : `asked to show notifications ${count} times`,
    ar: `طلب الإشعارات ${count} ${count === 1 ? "مرة" : "مرات"}`,
  }),
  promptsDismissed: {
    en: "Meyar dismissed the boxes and refused the requests.",
    ar: "أغلق معيار الرسائل ورفض الطلبات.",
  },
  promptsRefused: { en: "Meyar refused them.", ar: "رفضها معيار." },
  promptsDismissedOnly: { en: "Meyar dismissed them.", ar: "أغلقها معيار." },
};

/** The kinds of entry step, as words in a sentence. */
export const ENTRY_KIND_TEXT: Record<EntryKind, Bilingual> = {
  close: { en: "sheet", ar: "النافذة" },
  country: { en: "country", ar: "الدولة" },
  language: { en: "language", ar: "اللغة" },
  store: { en: "store", ar: "المتجر" },
};

/** Each outcome of an entry record, in words. `done` is a step taken; the others are what did not work. */
export const ENTRY_OUTCOME_TEXT: Record<EntryOutcome, Bilingual> = {
  done: { en: "Done", ar: "تمّت" },
  not_shown: { en: "Not shown", ar: "لم تظهر" },
  stale: { en: "Stale", ar: "قديمة" },
  refused: { en: "Refused", ar: "رُفضت" },
  not_approved: { en: "Not approved", ar: "غير معتمدة" },
  failed: { en: "Failed", ar: "فشلت" },
};

/** What a step that did not work means, and what to do. A refusal has its own words, in ENTRY_REFUSAL_TEXT. */
export const ENTRY_WHAT_TEXT: Record<Exclude<EntryOutcome, "done" | "refused">, Bilingual> = {
  not_shown: {
    en: "The sheet did not open on this visit. That is not a fault.",
    ar: "لم تُفتح النافذة في هذه الزيارة. هذا ليس عطلًا.",
  },
  stale: {
    en: "The control on the page is not the one the step expects, so nothing was pressed. Propose the step again: `meyar setup propose <address>`.",
    ar: "العنصر في الصفحة ليس العنصر الذي تتوقعه الخطوة، فلم يُضغط شيء. اقترح الخطوة من جديد: `meyar setup propose <address>`.",
  },
  not_approved: {
    en: "The step is not approved, so Meyar did not press it. Approve it with `meyar setup accept`.",
    ar: "الخطوة غير معتمدة، فلم يضغط عليها معيار. اعتمدها بالأمر `meyar setup accept`.",
  },
  failed: {
    en: "The sheet was still there after the press. Look at it with `meyar inspect <address> --cover`, then correct the step.",
    ar: "بقيت النافذة بعد الضغط. انظر إليها بالأمر `meyar inspect <address> --cover`، ثم صحّح الخطوة.",
  },
};

/** Why Meyar refused a press of an entry step, in words, with what to do. */
export const ENTRY_REFUSAL_TEXT: Record<EntryRefusal, Bilingual> = {
  outside_cover: {
    en: "The control is not inside what covers the page, so Meyar did not press it. Point the step at a control of the sheet itself.",
    ar: "الزر ليس داخل النافذة التي تغطي الصفحة، فلم يضغطه معيار. وجّه الخطوة إلى زر من النافذة نفسها.",
  },
  words: {
    en: "The control's words look like buying, signing in or subscribing, which no entry step does. Point the step at the control that only closes the sheet.",
    ar: "كلمات الزر تشبه الشراء أو تسجيل الدخول أو الاشتراك، ولا تفعل ذلك أي خطوة دخول. وجّه الخطوة إلى الزر الذي يغلق النافذة فقط.",
  },
  consent: {
    en: "The control answers a privacy or cookie banner, which no entry step does. Remove the step; the `consent` step of a journey answers the banner.",
    ar: "الزر يجيب عن لافتة الخصوصية أو ملفات الارتباط، ولا تفعل ذلك أي خطوة دخول. احذف الخطوة؛ فخطوة `consent` في الرحلة هي التي تجيب عنها.",
  },
  form: {
    en: "The control sends a form that has a field to type in, so Meyar did not press it. Point the step at a control that sends nothing.",
    ar: "الزر يرسل نموذجًا فيه حقل للكتابة، فلم يضغطه معيار. وجّه الخطوة إلى زر لا يرسل شيئًا.",
  },
  off_site: {
    en: "The control leads to another site, so Meyar did not press it. Point the step at a control that stays on the store.",
    ar: "الزر يقود إلى موقع آخر، فلم يضغطه معيار. وجّه الخطوة إلى زر يبقى في المتجر.",
  },
  phase: {
    en: "From the checkout on, no entry step acts. Nothing is wrong with the step.",
    ar: "من صفحة الدفع فصاعدًا لا تعمل أي خطوة دخول. الخطوة نفسها سليمة.",
  },
  kind: {
    en: "The control is not one this step may use. A step presses a button or a link, or chooses from a list.",
    ar: "هذا العنصر ليس مما تستخدمه هذه الخطوة. الخطوة تضغط زرًا أو رابطًا، أو تختار من قائمة.",
  },
  nameless: {
    en: "The control has no name and no words, so Meyar cannot tell what it does. Point the step at a control that has a name.",
    ar: "الزر بلا اسم ولا كلمات، فلا يعرف معيار ما يفعله. وجّه الخطوة إلى زر له اسم.",
  },
  gate: {
    en: "The safety gate refused the control. Point the step at another control of the sheet.",
    ar: "بوابة السلامة رفضت الزر. وجّه الخطوة إلى زر آخر من النافذة.",
  },
};

/** What Meyar cannot hold back on a live store (contracts/orders.md; FR-083). One copy, read by the report and by the permission. */
export const CANNOT_HOLD_BACK: Bilingual = {
  ar: "لا يستطيع معيار منع: الفاتورة التي يصدرها المتجر، والمخزون، ونقاط الولاء، والرسائل إلى العميل، والأحداث التي يرسلها خادم المتجر إلى منصات التحليل أو الإعلان.",
  en: "Meyar cannot hold back: the invoice the store issues, stock, loyalty points, messages to the customer, and the events the store's server sends to an analytics or advertising platform.",
};

/*
 * ORDERS TEXTS. The order test's section and its comparison words (spec 010, contracts/report.md "Order tests"). The
 * Arabic is a draft for the owner's review; change a word here. Store text (a number, a journey's id) is never in these.
 */
/** The words that say why two runs were not compared at all (FR-052, FR-085). Platform keeps its own words. */
export function notComparedText(why: "platform" | "orders" | "person" | undefined): Bilingual {
  if (why === "orders") return ORDER_TEXT.notCompared.side;
  if (why === "person") return ORDER_TEXT.notCompared.person;
  return { ar: ANDROID_TEXT.notCompared.ar, en: ANDROID_TEXT.notCompared.en };
}

export const ORDER_TEXT = {
  heading: { ar: "الطلبات", en: "Orders" },
  sandbox: { ar: "المتجر التجريبي", en: "sandbox" },
  live: { ar: "المتجر الحي", en: "live store" },
  byMeyar: { ar: "عبر معيار", en: "by Meyar" },
  byPerson: { ar: "أتمّها شخص، بحسب قوله", en: "placed by the person's word" },
  number: { ar: "رقم الطلب", en: "Order number" },
  total: { ar: "الإجمالي", en: "Total" },
  method: { ar: "الطريقة", en: "Method" },
  totalUnread: { ar: "تعذّرت قراءته", en: "could not be read" },
  state: {
    placed: { ar: "مُودع", en: "placed" },
    declined: { ar: "رفضه الدفع", en: "declined by the payment" },
    unknown: { ar: "غير معروف", en: "unknown" },
    not_placed: { ar: "لم يُودع", en: "not placed" },
  } satisfies Record<"placed" | "declined" | "unknown" | "not_placed", Bilingual>,
  unknownNote: {
    ar: "قد يكون الطلب موجودًا: ابحث عنه في لوحة إدارة المتجر، ثم شغّل: meyar orders settle",
    en: "The order may exist: look for it in the store's admin, then run: meyar orders settle",
  },
  why: { ar: "السبب", en: "Why" },
  fieldsNote: {
    ar: "هذه معلومة وليست فشلًا. الأسماء فقط، لا القيم.",
    en: "This is information, not a failure. Names only, never values.",
  },
  notCompared: {
    side: {
      ar: "لم تُقارن: كان التشغيل السابق على المتجر الآخر (تجريبي أو حي)، أو لم تكن فيه طلبات، أو كانت فيه طلبات وليس في هذا التشغيل طلبات.",
      en: "Not compared: the earlier run was on another store (sandbox or live), or had no orders, or had orders and this one has none.",
    },
    person: {
      ar: "لم تُقارن ولم تُعطَ نتيجة: أتمّ شخص طلبًا، وقوله ليس نتيجة فحص.",
      en: "Not compared and no score: a person placed an order, and their word is not a check's result.",
    },
  },
} as const;

/** The amount of a total in halalas as the money of the other reports writes it. */
function orderTotal(order: ReportOrder, currency: string, lang: Lang): string {
  if (order.total === null) return ORDER_TEXT.totalUnread[lang];
  return amountText(order.total / 100, currency, lang);
}

/**
 * The lines an order makes in the Orders section, in both languages (spec 010, FR-085). `live` adds what Meyar cannot hold
 * back (FR-083); a person's order is marked as the person's word; `not_placed` and `unknown` say what to do next.
 */
export function orderLines(order: ReportOrder, currency: string): Bilingual[] {
  const where = order.where === "live" ? ORDER_TEXT.live : ORDER_TEXT.sandbox;
  const by = order.by === "person" ? ORDER_TEXT.byPerson : ORDER_TEXT.byMeyar;
  const lines: Bilingual[] = [
    {
      ar: `${order.journey}: ${where.ar}، ${by.ar}، ${ORDER_TEXT.method.ar} ${order.method}، ${ORDER_TEXT.total.ar} ${orderTotal(order, currency, "ar")}`,
      en: `${order.journey}: ${where.en}, ${by.en}, ${ORDER_TEXT.method.en} ${order.method}, ${ORDER_TEXT.total.en} ${orderTotal(order, currency, "en")}`,
    },
  ];
  if (order.orderNumber !== null) {
    lines.push({
      ar: `${ORDER_TEXT.number.ar}: ${order.orderNumber}`,
      en: `${ORDER_TEXT.number.en}: ${order.orderNumber}`,
    });
  }
  const state = ORDER_TEXT.state[order.state];
  lines.push({ ar: state.ar, en: state.en });
  if (order.state === "not_placed" && order.why !== null) {
    lines.push({
      ar: `${ORDER_TEXT.why.ar}: ${order.why}`,
      en: `${ORDER_TEXT.why.en}: ${order.why}`,
    });
  }
  if (order.message !== null) lines.push({ ar: order.message, en: order.message });
  if (order.state === "unknown") lines.push(ORDER_TEXT.unknownNote);
  if (order.where === "live" && order.state !== "not_placed") lines.push(CANNOT_HOLD_BACK);
  return lines;
}

/** One sentence per side that has fields the other lacks: "`purchase` with `card` has `coupon`, and with `cash_on_delivery` it has not". */
export function orderFieldsLines(diff: OrderFieldsDiff): Bilingual[] {
  const [first, second] = diff.methods;
  const lines: Bilingual[] = [];
  const side = (names: readonly string[], has: string, lacks: string): void => {
    if (names.length === 0) return;
    lines.push({
      en: `${diff.event} with ${has} has ${names.join(", ")}, and with ${lacks} it has not`,
      ar: `الحدث ${diff.event} مع ${has} فيه ${names.join("، ")}، ومع ${lacks} لا يوجد فيه ذلك`,
    });
  };
  side(diff.onlyFirst, first, second);
  side(diff.onlySecond, second, first);
  if (lines.length > 0) lines.push(ORDER_TEXT.fieldsNote);
  return lines;
}

/**
 * The Orders section, in both languages: its heading, one block of lines for each order, then the fields that the journeys
 * differing only in method have apart. Empty for a run with no orders, so such a report is unchanged.
 */
export function ordersSection(
  orders: readonly ReportOrder[] | undefined,
  currency: string,
  diffs: readonly OrderFieldsDiff[] = [],
): Bilingual[] {
  if (orders === undefined || orders.length === 0) return [];
  return [
    ORDER_TEXT.heading,
    ...orders.flatMap((order) => orderLines(order, currency)),
    ...diffs.flatMap((diff) => orderFieldsLines(diff)),
  ];
}
