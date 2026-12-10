import type { IncomingMessage, ServerResponse } from "node:http";

import type { DemoStoreState } from "../state.js";
import type { Switches } from "../switches.js";

/** A request body larger than this is refused with 413. */
export const MAX_API_BODY_BYTES = 4096;

export interface ApiContext {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly method: string;
  readonly path: string;
  readonly url: URL;
  readonly state: DemoStoreState;
  readonly switches: Switches;
}

/** An answer that is an error: sent as `{ "error": code }` with the status. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly allow: string | undefined;

  constructor(status: number, code: string, allow?: string) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.allow = allow;
  }
}

/**
 * Reads a JSON body of at most MAX_API_BODY_BYTES. An empty body reads as undefined. The rest of an
 * oversized body is still drained, so the 413 answer reaches the client.
 */
export async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size <= MAX_API_BODY_BYTES) {
      chunks.push(buffer);
    }
  }
  if (size > MAX_API_BODY_BYTES) {
    throw new ApiError(413, "too_large");
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (text === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "bad_request");
  }
}

/** A body that must be a JSON object. */
export function requireObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiError(400, "bad_request");
  }
  return value as Record<string, unknown>;
}

/** A body that must be a JSON object when it is sent at all; an empty body is allowed. */
export function optionalObject(value: unknown): void {
  if (value !== undefined) {
    requireObject(value);
  }
}

export function requireString(value: unknown): string {
  if (typeof value !== "string") {
    throw new ApiError(400, "bad_request");
  }
  return value;
}

export function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  allow?: string,
): void {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (allow !== undefined) {
    headers.Allow = allow;
  }
  response.writeHead(status, headers);
  response.end(JSON.stringify(body));
}
