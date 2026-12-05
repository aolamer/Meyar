export const RUN_ERROR_CODES = [
  "invalid_options",
  "prerequisite_missing",
  "invalid_pack",
  "store_unreachable",
] as const;
export type RunErrorCode = (typeof RUN_ERROR_CODES)[number];

/**
 * A run error means no meaningful report exists: invalid options, a failed
 * prerequisite, an invalid pack or an unreachable store. Messages carry fixed
 * codes, rule ids and numbers only, never page or model text (FR-055).
 */
export class RunError extends Error {
  readonly code: RunErrorCode;

  constructor(code: RunErrorCode, message: string) {
    super(message);
    this.name = "RunError";
    this.code = code;
  }
}
