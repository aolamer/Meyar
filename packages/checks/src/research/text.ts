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
  "egress_unavailable",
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

/*
 * The words of the stories step (--stories). Every one of them says what was or was not sent, because
 * the step's whole promise is that only pictures ever leave, and only to a model the developer named.
 */

/** --stories with the layer off, or no model named in it: the step prints this and sends nothing. */
export function storiesNoModel(configFile: string | null): Bilingual {
  return configFile === null
    ? {
        ar: "لا يوجد نموذج مسمّى: لا ملف مشروع فيه طبقة الذكاء الاصطناعي. لم يُرسَل شيء، والزيارة وتقريرها كاملان.",
        en: "No model is named: there is no project config with the AI layer on. Nothing was sent, and the visit and its report are complete.",
      }
    : {
        ar: `لا يوجد نموذج مسمّى: طبقة الذكاء الاصطناعي موقفة في ${configFile}. لم يُرسَل شيء، والزيارة وتقريرها كاملان. لتشغيلها: ai.enabled: true واسم نموذج في الملف.`,
        en: `No model is named: the AI layer is off in ${configFile}. Nothing was sent, and the visit and its report are complete. To turn it on: ai.enabled: true and a model named in the file.`,
      };
}

/** --stories with a model named but its key variable empty or unset: nothing is sent. */
export function storiesNoKey(env: string): Bilingual {
  return {
    ar: `المتغير ${env} الذي يسمّيه key_env غير موجود أو فارغ. لم يُرسَل شيء، والزيارة وتقريرها كاملان.`,
    en: `The variable ${env} named by key_env is not set or is empty. Nothing was sent, and the visit and its report are complete.`,
  };
}

/** --stories on a visit that saved no picture at all: nothing is sent. */
export const STORIES_NEED_PICTURES: Bilingual = {
  ar: "تحتاج القصص إلى زيارة حفظت صورًا؛ هذه الزيارة لم تحفظ أي صورة، فلم يُرسَل شيء.",
  en: "Stories need a visit that saved pictures; this visit saved none, so nothing was sent.",
};

/** The line printed before anything is sent: which model, where, how many pictures, pictures only. */
export function storiesSendingLine(model: string, host: string, pictures: number): Bilingual {
  return {
    ar: `النموذج ${model} على ${host}: تُرسَل ${pictures} صورة من هذه الزيارة، صورًا فقط بلا نصّ الصفحات.`,
    en: `Model ${model} at ${host}: sending ${pictures} pictures of this visit, pictures only, no page text.`,
  };
}

/** Every answer was unusable: no stories file is written, and the visit is otherwise untouched. */
export const STORIES_NONE_USABLE: Bilingual = {
  ar: "لم يصل جواب يمكن استخدامه من النموذج، فلم يُكتب ملف قصص، ولم يتغير شيء آخر.",
  en: "No answer of the model could be used, so no stories file was written and nothing else changed.",
};

/** The step itself failed: one line, and the record keeps `stories` null. */
export const STORIES_NOT_MADE: Bilingual = {
  ar: "لم تُكتب القصص؛ لم يُرسَل شيء آخر ولم يتغير شيء في الزيارة.",
  en: "The stories were not made; nothing else was sent and nothing of the visit changed.",
};

/** The stories file was written; the line repeats the label so the terminal says it too. */
export function storiesWrittenLine(file: string, items: number): Bilingual {
  return {
    ar: `كُتبت القصص في ${file}: ${items} بند. رأي نموذج، وليس نتيجة.`,
    en: `Stories written to ${file}: ${items} items. A model's opinion, not a result.`,
  };
}

/** The agent route without --keep-pictures: an agent reads after the visit, so this route cannot run. */
export const STORIES_AGENT_NEEDS_KEPT: Bilingual = {
  ar: "على مسار الوكيل يقرأ الوكيل الصور بعد الزيارة، فلا تعمل القصص إلا مع --keep-pictures. لم يُرسَل شيء، وتُحذف الصور كالعادة.",
  en: "On the agent route the agent reads the pictures after the visit, so stories work only with --keep-pictures. Nothing was sent, and the pictures are deleted as always.",
};

/** The agent route's worklist was written: Meyar sent nothing, and the agent must read the pictures. */
export function storiesWorklistLine(file: string): Bilingual {
  return {
    ar: `لم يُرسَل شيء من معيار. يسرد ${file} الصور التي يجب أن يقرأها وكيلك، وما يكتبه الوكيل يبقى على حكمك أنت.`,
    en: `Meyar sent nothing. ${file} lists the pictures your agent must read; what the agent writes is yours to judge.`,
  };
}

/** In the report, in place of a stories section on the agent route (FR-018). */
export const AGENT_ROUTE_NOTE: Bilingual = {
  ar: "مسار وكيل: لم يُرسل معيار شيئًا، ولا يمكنه التحقق مما قرأه الوكيل ولا أيّ نموذج قرأه.",
  en: "An agent route: Meyar sent nothing and cannot check what the agent read or which model read it.",
};

/*
 * The two refusals a tool call gets instead of the stories step (constitution, Principle IV: the
 * layer starts only from the developer's own command). Both speak before anything runs, so both
 * say that no page was opened and nothing was sent.
 */

/** A tool call for stories whose layer settings would send the pictures to a model over HTTP. */
export const STORIES_NEED_TERMINAL: Bilingual = {
  ar: "طبقة الذكاء الاصطناعي كانت سترسل صور هذه الزيارة إلى النموذج المسمّى في meyar.config.yaml. لا تبدأ الطبقة إلا بأمر المطوّر نفسه، لا بنداء أداة: شغّلها في طرفيتك: meyar research <address> --stories. لم تُفتح أي صفحة ولم يُرسَل شيء.",
  en: "The AI layer would send this visit's pictures to the model named in meyar.config.yaml. The layer starts only from the developer's own command, never from a tool call: run it in your terminal: meyar research <address> --stories. No page was opened and nothing was sent.",
};

/** A tool call for stories on the agent route without kept pictures: the agent reads after the visit. */
export const STORIES_TOOL_NEEDS_KEPT: Bilingual = {
  ar: "على مسار الوكيل يسرد ملف القصص الصور ليقرأها الوكيل بعد الزيارة، فتحتاج stories أيضًا إلى keep_pictures: true. لم تُفتح أي صفحة ولم يُرسَل شيء.",
  en: "With interface: agent the worklist lists the pictures for an agent to read after the visit, so stories also need keep_pictures: true. No page was opened and nothing was sent.",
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
  /** Read `POST`s one page may send; 0 when the visit refuses them all. */
  readonly readsPerPage: number;
}

export function firstMessage(m: FirstMessage): Bilingual {
  return {
    ar: [
      `زيارة بحثية إلى ${m.host} (موقع ليس لك).`,
      `صفحات عامة فقط؛ لا تضغط على شيء؛ تتبع ملف robots؛ حتى ${m.pages} صفحة أو ${m.minutes} دقائق، صفحة كل ${m.pauseSeconds} ثانية.`,
      m.readsPerPage > 0
        ? `طلبات القراءة (POST) التي ترسلها الصفحة لعرض منتجاتها: مسموحة، حتى ${m.readsPerPage} لكل صفحة.`
        : "طلبات القراءة (POST) التي ترسلها الصفحة لعرض منتجاتها: مرفوضة (--no-read-posts).",
      `أنت المسؤول عن شروط الموقع، وملف robots ليس إذنًا. تأكيدك بتاريخ ${m.confirmedOn} ويسري حتى ${m.validUntil}.`,
      m.keepPictures
        ? `ستُحفظ الصور. المجلد: ${m.folder} (يتجاهله git). لا تُودِعه ولا تنشره.`
        : `ستُحذف الصور عند انتهاء الزيارة. المجلد: ${m.folder} (يتجاهله git). لا تُودِعه ولا تنشره.`,
    ].join("\n"),
    en: [
      `Research visit to ${m.host} (a site that is not yours).`,
      `Public pages only; presses nothing; obeys robots.txt; up to ${m.pages} pages or ${m.minutes} minutes, one every ${m.pauseSeconds} seconds.`,
      m.readsPerPage > 0
        ? `Read requests (POST) a page makes to show its products: allowed, up to ${m.readsPerPage} per page.`
        : "Read requests (POST) a page makes to show its products: refused (--no-read-posts).",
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
    ar: "القيمة أعلى من الحد الأقصى المسموح، فتُرفض ولا تُخفَّض تلقائيًا.",
    en: "The value is above the ceiling; it is refused, not lowered for you.",
  },
  not_a_terminal: {
    ar: "لا يعطي الإقرار إلا شخص، في طرفية.",
    en: "A confirmation can only be given by a person, in a terminal.",
  },
  robots_closes_start: {
    ar: "لم يُعطِ الموقع ملف robots يمكن قراءته (قد يكون ردّ بفحص ضد البرامج الآلية)، فلم تُفتح أي صفحة.",
    en: "The site gave no robots file that can be read (it may have answered with a bot check), so no page was opened.",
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
  egress_unavailable: {
    ar: "تعذّر تشغيل منفذ الخروج الذي يفحص العناوين، فلم تُرسَل أي طلبات.",
    en: "The egress point that checks addresses could not start, so no request was made.",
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

/* Read requests and the egress point (spec 011). */

export const READS_TITLE: Bilingual = { ar: "طلبات القراءة (POST)", en: "Read requests (POST)" };
export const READS_SENT: Bilingual = { ar: "طلبات القراءة المرسلة", en: "Read requests sent" };
export const NO_READ_SENT: Bilingual = {
  ar: "لم يُرسَل أي طلب قراءة (POST).",
  en: "No read POST was sent.",
};
export const EGRESS_CHECKED: Bilingual = {
  ar: "فُحص كل اتصال في منفذ الخروج وقت إجرائه.",
  en: "Every connection was checked by the egress point when it was made.",
};
export const andMore = (count: number): Bilingual => ({
  ar: `و${count} غيرها`,
  en: `and ${count} more`,
});

export const REFUSED_REASONS = [
  "not_get",
  "not_public",
  "off_scope",
  "read_cap",
  "body_unreadable",
  "bypassed",
] as const;
export type RefusedReason = (typeof REFUSED_REASONS)[number];

export const REFUSED_REASON_LABEL: Record<RefusedReason, Bilingual> = {
  not_get: { ar: "طلب يمكن أن يغيّر الموقع", en: "a request that could change the site" },
  not_public: { ar: "عنوان ليس عامًا", en: "an address that is not public" },
  off_scope: { ar: "موقع آخر", en: "another site" },
  read_cap: { ar: "بلغت طلبات القراءة حدّها", en: "a cap on read requests was reached" },
  body_unreadable: {
    ar: "محتوى طلب تعذّرت قراءته",
    en: "a request body that could not be read",
  },
  bypassed: {
    ar: "طلب لم يمرّ بمنفذ الخروج",
    en: "a request that did not pass the egress point",
  },
};
