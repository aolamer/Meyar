import type { AskFailure } from "./client.js";

/**
 * What can be said about a failed call: its kind, the HTTP status and the vendor's error type. Never the request, the
 * key, the picture or the answer text, so an error can be printed, logged and thrown without leaking any of them.
 */
export class ModelError extends Error {
  readonly why: AskFailure;
  readonly status: number | undefined;
  readonly vendorType: string | undefined;

  constructor(why: AskFailure, status?: number, vendorType?: string) {
    super(describeFailure(why, status, vendorType));
    this.name = "ModelError";
    this.why = why;
    this.status = status;
    this.vendorType = vendorType;
  }
}

const SAFE_TYPE = /^[A-Za-z0-9_.-]{1,60}$/u;

/** A fixed sentence for a failure. The vendor's type is included only when it looks like an identifier. */
export function describeFailure(why: AskFailure, status?: number, vendorType?: string): string {
  const parts: string[] = [`the model call failed: ${why}`];
  if (status !== undefined) parts.push(`HTTP ${status}`);
  if (vendorType !== undefined && SAFE_TYPE.test(vendorType)) parts.push(vendorType);
  return parts.join(", ");
}
