import type { Severity as RuleSeverity } from "../profile.js";
import type {
  BilingualText,
  CheckStatus,
  DecidedBy,
  PaymentOutcome,
  ReasonCode,
  Usage,
  Verdict,
} from "./model.js";

/** Plain wording for shop owners and developers, in Arabic and English. Fixed text only: no store text. */

export const STATUS_WORDS: Record<CheckStatus, BilingualText> = {
  pass: { ar: "نجح", en: "Passed" },
  fail: { ar: "فشل", en: "Failed" },
  could_not_test: { ar: "تعذّر الفحص", en: "Could not test" },
};

export const SEVERITY_WORDS: Record<RuleSeverity, BilingualText> = {
  blocker: { ar: "بند إلزامي للبيع", en: "Must-have to sell" },
  advice: { ar: "نصيحة", en: "Advice" },
};

export const VERDICT_WORDS: Record<Verdict, BilingualText> = {
  ready: { ar: "جاهز للبيع", en: "Ready to sell" },
  not_ready: { ar: "غير جاهز للبيع", en: "Not ready to sell" },
  incomplete: { ar: "غير مكتمل", en: "Incomplete" },
};

export const VERDICT_MEANINGS: Record<Verdict, BilingualText> = {
  ready: {
    ar: "لم يفشل أي بند إلزامي، ولم يتعذر فحص أي بند إلزامي.",
    en: "No must-have check failed, and none could not be tested.",
  },
  not_ready: {
    ar: "فشل بند إلزامي واحد على الأقل. أصلحه قبل البيع.",
    en: "At least one must-have check failed. Fix it before you sell.",
  },
  incomplete: {
    ar: "لم يفشل أي بند إلزامي، لكن تعذّر فحص بند إلزامي واحد على الأقل.",
    en: "No must-have check failed, but at least one could not be tested.",
  },
};

export const DECIDED_BY_WORDS: Record<DecidedBy, BilingualText> = {
  code: { ar: "قرّره الكود", en: "Decided by code" },
  model: { ar: "حكم عليه الذكاء الاصطناعي", en: "Judged by AI" },
};

export const DECIDED_BY_MEANINGS: Record<DecidedBy, BilingualText> = {
  code: {
    ar: "قاس الفاحص الأمر بنفسه، والنتيجة نفسها في كل مرة.",
    en: "The scanner measured this itself, and the result is the same every run.",
  },
  model: {
    ar: "قرأ نموذج الذكاء الاصطناعي الصفحة وأصدر حكماً. قد يخطئ، فراجع الدليل.",
    en: "The AI model read the page and made this judgment. It can be wrong, so check the evidence.",
  },
};

export interface ReasonWording {
  /** What happened, in plain words. */
  meaning: BilingualText;
  /** What the developer can do about it. */
  action: BilingualText;
}

export const REASON_WORDS: Record<ReasonCode, ReasonWording> = {
  blocked_by_store: {
    meaning: {
      ar: "منع المتجر الفاحص من الوصول، مثل حاجز التحقق من الروبوت.",
      en: "The store blocked the scanner, for example with a robot check.",
    },
    action: {
      ar: "اسأل المتجر أو مزود الاستضافة إن كانا يمنعان الزيارات الآلية، ثم أعد الفحص. الفاحص لا يتجاوز هذه الحواجز.",
      en: "Ask the store or its host whether they block automated visits, then scan again. The scanner never gets past these blocks.",
    },
  },
  login_required: {
    meaning: {
      ar: "هذا الجزء من المتجر يطلب تسجيل الدخول.",
      en: "This part of the store asks for a login.",
    },
    action: {
      ar: "افحص هذا الجزء يدوياً، أو اجعل الصفحة متاحة دون تسجيل دخول. الفاحص لا يسجل الدخول.",
      en: "Check this part by hand, or make the page open without a login. The scanner does not log in.",
    },
  },
  otp_required: {
    meaning: {
      ar: "طلب المتجر رمز تحقق لمرة واحدة.",
      en: "The store asked for a one-time code.",
    },
    action: {
      ar: "افحص هذه الخطوة يدوياً. الفاحص لا يدخل رموز التحقق.",
      en: "Check this step by hand. The scanner does not enter one-time codes.",
    },
  },
  needs_contact_details: {
    meaning: {
      ar: "الخطوة تحتاج رقم جوال وبريداً إلكترونياً لم تُعطَ للفاحص.",
      en: "The step needs a phone number and an email address that were not given to the scanner.",
    },
    action: {
      ar: "أعطِ الفاحص رقم جوال وبريداً إلكترونياً تملكهما، ثم أعد الفحص.",
      en: "Give the scanner a phone number and an email address that you own, then scan again.",
    },
  },
  off_site: {
    meaning: {
      ar: "كانت الخطوة التالية في موقع آخر، فبقي الفاحص في المتجر.",
      en: "The next step was on another website, so the scanner stayed on the store.",
    },
    action: {
      ar: "إن كان الدفع في موقع مزود خدمة، فأضف هذا الموقع استثناءً واحداً. وإلا فافحص الخطوة يدوياً.",
      en: "If checkout is on a payment provider's site, allow that one extra site. Otherwise check this step by hand.",
    },
  },
  not_found: {
    meaning: {
      ar: "لم يجد الفاحص هذا الجزء من المتجر.",
      en: "The scanner could not find this part of the store.",
    },
    action: {
      ar: "تأكد أن الصفحة موجودة وأن لها رابطاً ظاهراً في المتجر، ثم أعد الفحص.",
      en: "Make sure the page exists and has a visible link in the store, then scan again.",
    },
  },
  no_products: {
    meaning: {
      ar: "لم يجد الفاحص أي منتج يمكن تجربته.",
      en: "The scanner found no product it could try.",
    },
    action: {
      ar: "تأكد أن منتجاً واحداً على الأقل ظاهر ويمكن إضافته إلى السلة، ثم أعد الفحص.",
      en: "Make sure at least one product is visible and can be added to the cart, then scan again.",
    },
  },
  not_observable: {
    meaning: {
      ar: "لم تعرض الصفحة ما يكفي للحكم.",
      en: "The page did not show enough to judge.",
    },
    action: {
      ar: "افحص هذه النقطة يدوياً. وإن كانت المعلومة موجودة في الصفحة، فقد يكون تصميمها غير معتاد.",
      en: "Check this point by hand. If the information is on the page, its layout may be unusual.",
    },
  },
  unsafe_to_continue: {
    meaning: {
      ar: "توقف الفاحص، لأن المتابعة قد تضع طلباً حقيقياً.",
      en: "The scanner stopped, because going on could place a real order.",
    },
    action: {
      ar: "لم يُرسل أي طلب. افحص الدفع يدوياً، أو استخدم وضع الاختبار ببطاقة اختبار منشورة.",
      en: "No order was placed. Check payment by hand, or use test mode with a published test card.",
    },
  },
  limit_reached: {
    meaning: {
      ar: "وصل الفحص إلى حد التكلفة أو الوقت المحدد له.",
      en: "The scan reached its cost or time limit.",
    },
    action: {
      ar: "أعد الفحص بحد أعلى للتكلفة أو الوقت، أو افحص هذه النقطة يدوياً.",
      en: "Scan again with a higher cost or time limit, or check this point by hand.",
    },
  },
  ai_unavailable: {
    meaning: {
      ar: "لم تستجب خدمة الذكاء الاصطناعي، أو فشلت.",
      en: "The AI service did not respond, or it failed.",
    },
    action: {
      ar: "تحقق من الاتصال بالإنترنت ومن مفتاح الخدمة، ثم أعد الفحص.",
      en: "Check your internet connection and your service key, then scan again.",
    },
  },
  ai_declined: {
    meaning: {
      ar: "رفضت خدمة الذكاء الاصطناعي الإجابة عن هذه الصفحة.",
      en: "The AI service refused to answer about this page.",
    },
    action: {
      ar: "افحص هذه النقطة يدوياً، أو جرّب نموذجاً آخر.",
      en: "Check this point by hand, or try another model.",
    },
  },
  payment_declined: {
    meaning: {
      ar: "رفض مزود الدفع البطاقة التجريبية.",
      en: "The payment provider declined the test card.",
    },
    action: {
      ar: "جرّب بطاقة اختبار أخرى من القائمة المنشورة لمزود الدفع، ثم أعد وضع الاختبار.",
      en: "Try another card from the provider's published test list, then run test mode again.",
    },
  },
  verification_required: {
    meaning: {
      ar: "طلب الدفع تحققاً إضافياً في موقع آخر، فلم يكتمل.",
      en: "The payment asked for extra verification on another site, so it was not completed.",
    },
    action: {
      ar: "لا تكتمل بطاقات الاختبار التي تطلب تحققاً. افحص الدفع يدوياً.",
      en: "Test cards that ask for extra verification cannot be completed. Check payment by hand.",
    },
  },
  outcome_unclear: {
    meaning: {
      ar: "لم يتمكن الفاحص من معرفة هل نجح الدفع.",
      en: "The scanner could not tell whether the payment went through.",
    },
    action: {
      ar: "تحقق من الطلبات في لوحة المتجر ولدى مزود الدفع قبل أي تشغيل آخر.",
      en: "Check the orders in your store admin and with the payment provider before you run again.",
    },
  },
  interrupted: {
    meaning: {
      ar: "أُوقف الفحص قبل أن يكتمل هذا البند.",
      en: "The scan stopped before this check finished.",
    },
    action: {
      ar: "أعد الفحص لإكمال هذا البند.",
      en: "Run the scan again to finish this check.",
    },
  },
};

export const PAYMENT_OUTCOME_WORDS: Record<PaymentOutcome, BilingualText> = {
  succeeded: { ar: "نجحت محاولة الدفع التجريبية", en: "The test payment succeeded" },
  declined: { ar: "رفض مزود الدفع البطاقة", en: "The payment provider declined the card" },
  verification_required: { ar: "طُلب تحقق إضافي", en: "Extra verification was asked for" },
  broken: { ar: "تعطلت خطوة الدفع", en: "The payment step was broken" },
  unclear: { ar: "لم تتضح نتيجة الدفع", en: "The outcome of the payment is unclear" },
  interrupted: { ar: "قُطع الفحص أثناء الدفع", en: "The scan was interrupted during payment" },
};

export const LIMIT_WORDS: Record<NonNullable<Usage["limitReached"]>, BilingualText> = {
  cost: { ar: "حد التكلفة", en: "Cost limit" },
  tokens: { ar: "حد الرموز", en: "Token limit" },
  time: { ar: "حد الوقت", en: "Time limit" },
};

export const NO_LIMIT_WORD: BilingualText = { ar: "لم يُبلغ أي حد", en: "No limit reached" };

export const NOT_LEGAL_ADVICE: BilingualText = {
  ar: "هذا التقرير ليس استشارة قانونية. البنود المبنية على نص قانوني تذكر مصدرها، ولا تغني عن مختص.",
  en: "This report is not legal advice. Checks based on law cite their source. They do not replace a qualified adviser.",
};

export const UI_LABELS = {
  title: { ar: "تقرير جاهزية المتجر للبيع", en: "Store readiness report" },
  incomplete: {
    ar: "هذا التقرير غير مكتمل، لأن الفحص توقف قبل نهايته.",
    en: "This report is incomplete, because the scan stopped before the end.",
  },
  store: { ar: "المتجر", en: "Store" },
  pack: { ar: "حزمة القواعد", en: "Rule pack" },
  tool: { ar: "الأداة", en: "Tool" },
  startedAt: { ar: "بدأ الفحص", en: "Started" },
  duration: { ar: "المدة", en: "Duration" },
  results: { ar: "النتائج", en: "Results" },
  blockedNavigations: {
    ar: "عناوين لم يزرها الفاحص لأنها خارج المتجر",
    en: "Addresses the scanner did not visit because they are outside the store",
  },
  none: { ar: "لا شيء", en: "None" },
  reason: { ar: "السبب", en: "Why" },
  whatYouCanDo: { ar: "ما يمكنك فعله", en: "What you can do" },
  fix: { ar: "الإصلاح المقترح", en: "Suggested fix" },
  evidence: { ar: "الدليل", en: "Evidence" },
  imageMissing: { ar: "الصورة غير متاحة في هذا التقرير", en: "Image not available in this report" },
  details: { ar: "التفاصيل", en: "Details" },
  testPayment: { ar: "محاولة الدفع التجريبي", en: "Test payment attempt" },
  recordedAt: { ar: "سُجلت في", en: "Recorded at" },
  submittedAt: { ar: "أُرسلت في", en: "Sent at" },
  orderReference: { ar: "رقم الطلب", en: "Order reference" },
  address: { ar: "العنوان", en: "Address" },
  usage: { ar: "استخدام الذكاء الاصطناعي", en: "AI usage" },
  model: { ar: "النموذج", en: "Model" },
  requests: { ar: "عدد الطلبات", en: "Requests" },
  inputTokens: { ar: "رموز الإدخال", en: "Input tokens" },
  cacheWriteTokens: { ar: "رموز التخزين المؤقت المكتوبة", en: "Cache writes" },
  cacheReadTokens: { ar: "رموز التخزين المؤقت المقروءة", en: "Cache reads" },
  outputTokens: { ar: "رموز الإخراج", en: "Output tokens" },
  cost: { ar: "التكلفة التقديرية", en: "Estimated cost" },
  limitReached: { ar: "الحد الذي وصل إليه الفحص", en: "Limit reached" },
  createdBy: { ar: "أُنشئ بواسطة", en: "Created by" },
  noResults: { ar: "لا توجد نتائج", en: "No results" },
} as const;

export function formatDuration(seconds: number): BilingualText {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return {
    ar: `${minutes} دقيقة و${rest} ثانية`,
    en: `${minutes} min ${rest} s`,
  };
}

export function formatCost(usd: number): BilingualText {
  const small = usd > 0 && usd < 0.01;
  const amount = usd.toFixed(2);
  return {
    ar: `${small ? "أقل من 0.01" : amount} دولار أمريكي (تقدير، وليست فاتورة)`,
    en: small ? "under US$0.01 (estimate, not a bill)" : `US$${amount} (estimate, not a bill)`,
  };
}
