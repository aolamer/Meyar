import type { Bilingual } from "../report/text.js";

/*
 * The words of a research visit (spec 009). The Arabic ones are drafts that the owner has a native reader review before the
 * feature is announced (gate G2, T056), and each is added to the Arabic review sheet; change a word here, not in the writers.
 * No text taken from a site is ever here.
 */

export const REFUSAL_CODES = [
  "not_public",
  "no_confirmation",
  "lapsed_confirmation",
  "confirmation_other_site",
  "over_ceiling",
  "not_a_terminal",
  "robots_closes_start",
  "site_refused",
  "start_is_wall",
  "start_timeout",
] as const;
export type RefusalCode = (typeof REFUSAL_CODES)[number];

/** The sentence that every statement of a research report sits under. */
export const RESEARCH_LABEL: Bilingual = {
  ar: "مُلاحَظ من صفحات عامة بزيارة آلية",
  en: "Observed from public pages by an automated visit",
};

export const RESEARCH_TITLE: Bilingual = { ar: "زيارة بحثية", en: "Research visit" };

export const NOT_YOUR_SITE: Bilingual = {
  ar: "موقع ليس لك",
  en: "a site that is not yours",
};

/** Under every list of text that was copied from the site. */
export const UNTRUSTED_TEXT_NOTE: Bilingual = {
  ar: "نص مأخوذ من الموقع، يُعرض كما هو ولا يُنفَّذ",
  en: "Text taken from the site, shown as it is and never acted on",
};

export const NOT_REACHED: Bilingual = {
  ar: "لم يُوصَل إليه بتتبّع الروابط",
  en: "not reached by following links",
};

export const NO_PICTURES_KEPT: Bilingual = {
  ar: "لم تُحفَظ أي صور",
  en: "no pictures were kept",
};

export const NOT_LEGAL_ADVICE: Bilingual = {
  ar: "هذا التقرير ليس استشارة قانونية. أنت وحدك المسؤول عن احترام شروط الموقع.",
  en: "This report is not legal advice. You alone are responsible for respecting the site's terms.",
};

export const DO_NOT_COMMIT_OR_PUBLISH: Bilingual = {
  ar: "لا تُضِف ما كتبته الزيارة إلى git ولا تنشره.",
  en: "Do not commit or publish what the visit writes.",
};

export const ROBOTS_NOT_PERMISSION: Bilingual = {
  ar: "ملف robots ليس إذنًا؛ هو عُرف يتّبعه الزائر المهذّب.",
  en: "A robots file is not permission; it is a convention a polite visitor follows.",
};

export const NO_VERDICT_NOT_YOURS: Bilingual = {
  ar: "لا يحتوي هذا التقرير على نجاح أو إخفاق أو درجة، لأن الموقع ليس موقعك.",
  en: "This report holds no pass, fail or score, because the site is not yours.",
};

export const NO_RULE_RUN: Bilingual = {
  ar: "لم تُطبَّق أي قاعدة من حزمة القواعد على هذا الموقع.",
  en: "No rule of a pack was run against this site.",
};

/** Said under each wall: what the visit could not read. */
export const WALL_NOTE: Bilingual = {
  ar: "لم تُقرأ الصفحات خلف هذا الحاجز؛ وقد لا يكون باقي الموقع عامًا.",
  en: "Pages behind this wall were not read; the rest of the site may not be public.",
};

export const OWN_SITE_HINT: Bilingual = {
  ar: "إن كان هذا الموقع موقعك فالفحص العادي (meyar run) يعطيك القواعد الكاملة.",
  en: "If this site is yours, an ordinary audit (meyar run) gives you the full rules.",
};

export const STORIES_LABEL: Bilingual = {
  ar: "رأي نموذج، وليس نتيجة",
  en: "A model's opinion, not a result",
};

export const PICTURES_DELETED_NOTE: Bilingual = {
  ar: "تُحذف الصور عند انتهاء الزيارة. استعمل --keep-pictures للاحتفاظ بها.",
  en: "Pictures are deleted when the visit ends. Use --keep-pictures to keep them.",
};

export function profileLine(profile: string | null): Bilingual {
  return profile === null
    ? {
        ar: "لم تُجرَ الزيارة داخل مشروع له ملف تعريف.",
        en: "The visit did not run inside a project with a profile.",
      }
    : { ar: `ملف المشروع: ${profile}`, en: `Project profile: ${profile}` };
}

/** What the user is shown, and asked to type, before the first visit to a site (and after a confirmation lapses). */
export function confirmationStatement(domain: string, lapseDays: number): Bilingual {
  return {
    ar: [
      `الموقع: ${domain} (وكل مضيف تحته)`,
      "تفتح الزيارة البحثية الصفحات العامة لهذا الموقع مرة واحدة، بتتبّع روابطه فقط.",
      "لا تضغط على شيء ولا تكتب شيئًا ولا تسجّل الدخول.",
      "أنت وحدك المسؤول عن احترام شروط استخدام الموقع، وملف robots ليس إذنًا.",
      "لا تُودِع ما تكتبه الزيارة في المستودع ولا تنشره.",
      `يسري هذا الإقرار ${lapseDays} يومًا لهذا الموقع.`,
    ].join("\n"),
    en: [
      `Site: ${domain} (and every host under it)`,
      "A research visit opens this site's public pages once, by following its own links.",
      "It presses nothing, types nothing and logs in nowhere.",
      "You alone are responsible for respecting the site's terms of use; a robots file is not permission.",
      "Do not commit or publish what the visit writes.",
      `This confirmation holds for ${lapseDays} days for this site.`,
    ].join("\n"),
  };
}

export function confirmationPrompt(domain: string): Bilingual {
  return {
    ar: `اكتب نطاق الموقع للتأكيد (${domain}): `,
    en: `Type the site's domain to confirm (${domain}): `,
  };
}

export function confirmationWritten(validUntil: string): Bilingual {
  return {
    ar: `تم الإقرار. يسري حتى ${validUntil}.`,
    en: `Confirmed. It holds until ${validUntil}.`,
  };
}

export interface FirstMessage {
  readonly host: string;
  readonly pages: number;
  readonly minutes: number;
  readonly pauseSeconds: number;
  readonly confirmedOn: string;
  readonly validUntil: string;
  readonly folder: string;
  readonly keepPictures: boolean;
}

export function firstMessage(m: FirstMessage): Bilingual {
  return {
    ar: [
      `زيارة بحثية إلى ${m.host} (موقع ليس لك).`,
      `صفحات عامة فقط؛ لا تضغط على شيء؛ تتبع ملف robots؛ حتى ${m.pages} صفحة أو ${m.minutes} دقائق، صفحة كل ${m.pauseSeconds} ثانية.`,
      `أنت المسؤول عن شروط الموقع، وملف robots ليس إذنًا. تأكيدك بتاريخ ${m.confirmedOn} ويسري حتى ${m.validUntil}.`,
      m.keepPictures
        ? `ستُحفظ الصور. المجلد: ${m.folder} (يتجاهله git). لا تُودِعه ولا تنشره.`
        : `ستُحذف الصور عند انتهاء الزيارة. المجلد: ${m.folder} (يتجاهله git). لا تُودِعه ولا تنشره.`,
    ].join("\n"),
    en: [
      `Research visit to ${m.host} (a site that is not yours).`,
      `Public pages only; presses nothing; obeys robots.txt; up to ${m.pages} pages or ${m.minutes} minutes, one every ${m.pauseSeconds} seconds.`,
      `You are responsible for the site's terms; a robots file is not permission. Confirmed ${m.confirmedOn}, valid until ${m.validUntil}.`,
      m.keepPictures
        ? `Pictures will be kept. Folder: ${m.folder} (ignored by git). Do not commit or publish it.`
        : `Pictures are deleted when the visit ends. Folder: ${m.folder} (ignored by git). Do not commit or publish it.`,
    ].join("\n"),
  };
}

/** Said instead of a run when the project's profile mode is research (FR-001): the visit of a public site is its own command. */
export const RUN_RESEARCH_INSTEAD: Bilingual = {
  ar: "وضع المشروع هو البحث، فلا قواعد ليقيّمها meyar run. لرسم خريطة موقع عام، استعمل: meyar research <address>",
  en: "This project's mode is research, so meyar run has no rules to run. To map a public site, use: meyar research <address>",
};

export const REFUSAL: Record<RefusalCode, Bilingual> = {
  not_public: {
    ar: "هذا العنوان ليس عامًا، فلم تُرسَل أي طلبات.",
    en: "This address is not public, so no request was made.",
  },
  no_confirmation: {
    ar: "لا يوجد إقرار لهذا الموقع. اكتب في طرفيتك: meyar research confirm <العنوان>",
    en: "There is no confirmation for this site. In your terminal, run: meyar research confirm <address>",
  },
  lapsed_confirmation: {
    ar: "انتهت مدة الإقرار لهذا الموقع. أعِده في طرفيتك: meyar research confirm <العنوان>",
    en: "The confirmation for this site has lapsed. Renew it in your terminal: meyar research confirm <address>",
  },
  confirmation_other_site: {
    ar: "الإقرار المحفوظ لموقع آخر.",
    en: "The saved confirmation is for another site.",
  },
  over_ceiling: {
    ar: "القيمة أعلى من الحد الأقصى المسموح، وهي ترفض ولا تُخفَّض تلقائيًا.",
    en: "The value is above the ceiling; it is refused, not lowered for you.",
  },
  not_a_terminal: {
    ar: "لا يعطي الإقرار إلا شخص، في طرفية.",
    en: "A confirmation can only be given by a person, in a terminal.",
  },
  robots_closes_start: {
    ar: "ملف robots يغلق صفحة البداية، فلم تُفتح أي صفحة.",
    en: "The robots file closes the start page, so no page was opened.",
  },
  site_refused: {
    ar: "رفض الموقع الزيارة.",
    en: "The site refused the visit.",
  },
  start_is_wall: {
    ar: "صفحة البداية حاجز (تسجيل دخول أو تحقق)، فانتهت الزيارة.",
    en: "The start page is a wall (a login or a check), so the visit ended.",
  },
  start_timeout: {
    ar: "لم تُجب صفحة البداية في الوقت المحدد.",
    en: "The start page did not answer in time.",
  },
};

export const ENDED_BECAUSE = [
  "done",
  "budget_pages",
  "budget_time",
  "wall",
  "robots_unreadable",
  "nothing_opened",
  "interrupted",
  "site_refused",
] as const;
export type EndedBecause = (typeof ENDED_BECAUSE)[number];

export const ENDED_BECAUSE_LABEL: Record<EndedBecause, Bilingual> = {
  done: { ar: "انتهت الصفحات التي يمكن الوصول إليها", en: "No more pages could be reached" },
  budget_pages: { ar: "بلغت الزيارة حدّ الصفحات", en: "The page budget was reached" },
  budget_time: { ar: "بلغت الزيارة حدّ الوقت", en: "The time budget was reached" },
  wall: { ar: "أوقفها حاجز", en: "A wall stopped it" },
  robots_unreadable: { ar: "تعذّرت قراءة ملف robots", en: "The robots file could not be read" },
  nothing_opened: { ar: "لم تُفتح أي صفحة", en: "No page was opened" },
  interrupted: { ar: "قُطعت الزيارة", en: "The visit was interrupted" },
  site_refused: { ar: "رفض الموقع الزيارة", en: "The site refused the visit" },
};

export const WALL_KINDS = [
  "login",
  "otp",
  "bot",
  "system",
  "timeout",
  "site_refused",
  "private_address",
  "robots_unreadable",
] as const;
export type WallKind = (typeof WALL_KINDS)[number];

export const WALL_LABEL: Record<WallKind, Bilingual> = {
  login: { ar: "تسجيل الدخول", en: "Login" },
  otp: { ar: "رمز تحقق", en: "One-time code" },
  bot: { ar: "حماية من الروبوتات", en: "Bot protection" },
  system: { ar: "صفحة خطأ من النظام", en: "A system error page" },
  timeout: { ar: "لم تُجب الصفحة في الوقت المحدد", en: "The page did not answer in time" },
  site_refused: { ar: "رفض الموقع الطلب", en: "The site refused the request" },
  private_address: { ar: "عنوان غير عام", en: "A non-public address" },
  robots_unreadable: { ar: "تعذّرت قراءة ملف robots", en: "The robots file could not be read" },
};

export const RESEARCH_PAGE_KINDS = [
  "home",
  "category",
  "product",
  "search",
  "cart",
  "checkout",
  "content",
  "unknown",
] as const;
export type ResearchPageKind = (typeof RESEARCH_PAGE_KINDS)[number];

export const RESEARCH_KIND_LABEL: Record<ResearchPageKind, Bilingual> = {
  home: { ar: "الصفحة الرئيسية", en: "Home" },
  category: { ar: "صفحة الفئة", en: "Category" },
  product: { ar: "صفحة المنتج", en: "Product" },
  search: { ar: "البحث", en: "Search" },
  cart: { ar: "السلة", en: "Cart" },
  checkout: { ar: "إتمام الشراء", en: "Checkout" },
  content: { ar: "صفحة محتوى", en: "Content" },
  unknown: { ar: "نوع غير معروف", en: "Kind unknown" },
};
