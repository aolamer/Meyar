import { z } from "zod";

/**
 * Why a check could not be tested. Fixed codes only: reports, summaries and
 * console output never quote store or model text (FR-055).
 */
export const REASON_CODES = [
  "blocked_by_store",
  "login_required",
  "otp_required",
  "needs_contact_details",
  "off_site",
  "not_found",
  "no_products",
  "not_observable",
  "unsafe_to_continue",
  "limit_reached",
  "ai_unavailable",
  "ai_declined",
  "payment_declined",
  "verification_required",
  "outcome_unclear",
  "interrupted",
] as const;
export const ReasonCodeSchema = z.enum(REASON_CODES);
export type ReasonCode = (typeof REASON_CODES)[number];

export const GROUPS = [
  "arabic",
  "search",
  "catalogue",
  "checkout",
  "payments",
  "trust",
  "testmode",
] as const;
export const GroupSchema = z.enum(GROUPS);
export type RuleGroup = (typeof GROUPS)[number];

export const SeveritySchema = z.enum(["blocker", "advice"]);
export type Severity = z.output<typeof SeveritySchema>;

export const StatusSchema = z.enum(["pass", "fail", "could_not_test"]);
export type CheckStatus = z.output<typeof StatusSchema>;

export const DecidedBySchema = z.enum(["code", "model"]);
export type DecidedBy = z.output<typeof DecidedBySchema>;

export const VerdictSchema = z.enum(["ready", "not_ready", "incomplete"]);
export type Verdict = z.output<typeof VerdictSchema>;

const ISO_DATE_TIME = z.iso.datetime({ offset: true });

export const BilingualSchema = z.strictObject({
  ar: z.string().min(1),
  en: z.string().min(1),
});
export type BilingualText = z.output<typeof BilingualSchema>;

export const EvidenceSchema = z
  .strictObject({
    type: z.enum(["screenshot", "value", "location"]),
    pageUrl: z.string(),
    label: BilingualSchema,
    file: z.string().min(1).optional(),
    value: z.string().optional(),
  })
  .refine((evidence) => evidence.file !== undefined || evidence.value !== undefined, {
    message: "Evidence must carry a file or a value",
  });
export type Evidence = z.output<typeof EvidenceSchema>;

const checkResultShape = z.strictObject({
  ruleId: z.string().min(1),
  group: GroupSchema,
  severity: SeveritySchema,
  status: StatusSchema,
  reason: ReasonCodeSchema.optional(),
  decidedBy: DecidedBySchema.optional(),
  title: BilingualSchema,
  summary: BilingualSchema,
  fix: BilingualSchema,
  evidence: z.array(EvidenceSchema),
  facts: z.record(z.string(), z.unknown()).optional(),
});

export const CheckResultSchema = checkResultShape.superRefine((result, ctx) => {
  if (result.status === "could_not_test") {
    if (result.reason === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A could_not_test result needs a reason code",
      });
    }
    if (result.decidedBy !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["decidedBy"],
        message: "A could_not_test result has no decidedBy",
      });
    }
    return;
  }
  if (result.decidedBy === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["decidedBy"],
      message: "A pass or fail must record what decided it",
    });
  }
  if (result.reason !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["reason"],
      message: "A pass or fail has no reason code",
    });
  }
  if (result.evidence.length < 1) {
    ctx.addIssue({
      code: "custom",
      path: ["evidence"],
      message: "A pass or fail needs at least one piece of evidence",
    });
  }
});
export type CheckResult = z.output<typeof CheckResultSchema>;

export const UsageSchema = z.strictObject({
  model: z.string().min(1),
  requests: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  cacheWriteTokens: z.number().int().min(0),
  cacheReadTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  limitReached: z.enum(["cost", "tokens", "time"]).nullable(),
});
export type Usage = z.output<typeof UsageSchema>;

export const PAYMENT_OUTCOMES = [
  "succeeded",
  "declined",
  "verification_required",
  "broken",
  "unclear",
  "interrupted",
] as const;
export const PaymentOutcomeSchema = z.enum(PAYMENT_OUTCOMES);
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

export const PaymentAttemptSchema = z.strictObject({
  recordedAt: ISO_DATE_TIME,
  submittedAt: ISO_DATE_TIME.optional(),
  outcome: PaymentOutcomeSchema,
  orderReference: z.string().min(1).optional(),
  pageUrl: z.string(),
});
export type PaymentAttempt = z.output<typeof PaymentAttemptSchema>;

export const ScanReportSchema = z.strictObject({
  formatVersion: z.literal("1.0"),
  complete: z.boolean(),
  product: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }),
  store: z.strictObject({
    url: z.string().min(1),
    blockedNavigations: z.array(z.string()),
  }),
  pack: z.strictObject({ id: z.string().min(1), version: z.string().min(1) }),
  startedAt: ISO_DATE_TIME,
  durationSeconds: z.number().min(0),
  verdict: VerdictSchema,
  usage: UsageSchema,
  results: z.array(CheckResultSchema),
  paymentAttempt: PaymentAttemptSchema.optional(),
  notLegalAdvice: BilingualSchema,
});
export type ScanReport = z.output<typeof ScanReportSchema>;
