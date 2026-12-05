import type { CheckStatus, DecidedBy, ReasonCode } from "../report/model.js";

export const MISSIONS = [
  "recon",
  "trust",
  "search",
  "catalogue",
  "product",
  "checkout",
  "payment-test",
] as const;
export type MissionId = (typeof MISSIONS)[number];

export type MissionEventState = "started" | "done" | "blocked" | "exhausted";

/**
 * Progress events. Every field is a rule id, a mission id, a fixed code or a
 * number: no store text and no model text (FR-055).
 */
export type ScanEvent =
  | {
      type: "mission";
      mission: MissionId;
      state: MissionEventState;
      reason?: ReasonCode;
    }
  | {
      type: "check";
      ruleId: string;
      status: CheckStatus;
      decidedBy?: DecidedBy;
      reason?: ReasonCode;
    }
  | {
      type: "usage";
      requests: number;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
    }
  | { type: "warning"; code: string; ruleId?: string };
