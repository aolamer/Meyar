/**
 * The one internal call the AI layer makes to a model (contracts/model-interface.md section 1). Two adapters implement it;
 * everything above them depends on this interface only. Nothing here decides a result.
 */

/** A plain JSON schema: objects, strings, numbers, booleans, enums, arrays; `additionalProperties` false. */
export type JsonSchema = { readonly [key: string]: unknown };

export type PictureMime = "image/png" | "image/jpeg";

export interface AskRequest {
  /** The fixed instructions (instructions.ts); their sha256 goes into the disclosure. */
  readonly system: string;
  /** What the user part says, built by code from allowed items only. */
  readonly text: string;
  /** Zero or one picture, never more: a reading is bound to the one picture it was asked about. */
  readonly picture?: { readonly bytes: Uint8Array; readonly mime: PictureMime };
  readonly schema: JsonSchema;
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
}

export type AskFailure =
  | "unreachable"
  | "auth"
  | "rate_limit"
  | "quota"
  | "overloaded"
  | "too_large"
  | "bad_request"
  | "timeout"
  | "unreadable";

export type AskResult =
  | {
      readonly ok: true;
      readonly json: unknown;
      readonly stop: "end" | "length" | "refusal" | "other";
    }
  | {
      readonly ok: false;
      readonly why: AskFailure;
      /** The HTTP status, when there was one. Never the request, never the answer. */
      readonly status?: number;
      /** The vendor's own error type (`rate_limit_error`), when the answer named one. */
      readonly vendorType?: string;
    };

export interface ModelClient {
  readonly interface: "messages" | "chat";
  /** One call. Never retries a refusal, a quota or a spend-limit answer. Aborts at `timeoutMs`. */
  ask(request: AskRequest): Promise<AskResult>;
}

export const DEFAULT_TIMEOUT_MS = 60_000;
