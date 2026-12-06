import type { BudgetPort } from "../llm/budget.js";
import type { ReasonCode } from "../report/model.js";
import type { MissionId } from "../scan/events.js";
import type { ToolRequest } from "./tools.js";

export interface MissionBrief {
  mission: MissionId;
  /** Written by code for the mission; never taken from a page. */
  goal: string;
  turnCap: number;
}

export interface ScreenshotImage {
  mediaType: "image/jpeg";
  bytes: Uint8Array;
}

/**
 * What a navigator is shown after each action: a fresh redacted snapshot, or a refusal with its
 * reason code. The screenshot is present only when the navigator asked for one.
 */
export type Observation =
  | { kind: "snapshot"; text: string; screenshot: ScreenshotImage | null }
  | { kind: "refusal"; reason: ReasonCode; screenshot: ScreenshotImage | null };

export type NavigatorAnswer =
  | { kind: "tools"; requests: readonly ToolRequest[] }
  | { kind: "stopped"; reason: ReasonCode };

/**
 * Chooses the next actions of one mission. A navigator receives the goal, the budget port and the
 * observations. It never receives the page, the browser, the phase controller or any way to pay.
 * It reports its usage through the budget port: reserve before each model request, then settle
 * the reservation with the response's usage. A refusal from the port ends the answer as stopped.
 */
export interface Navigator {
  start(brief: MissionBrief, budget: BudgetPort): void;
  next(observation: Observation): Promise<NavigatorAnswer>;
}
