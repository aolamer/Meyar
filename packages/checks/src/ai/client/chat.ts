/**
 * The `chat` adapter: one call to a server that speaks the chat-completions shape, hosted or local. It walks down the
 * fields a server may refuse (the response format, the picture form, the output limit) one step per 400, and retries
 * a busy server a little. Nothing it reads is trusted: an answer goes through the strict reader and the key stays in
 * one header.
 */
import type { AskFailure, AskRequest, AskResult, ModelClient } from "./client.js";
import { type HttpReply, postJson, trimBase } from "./http.js";
import { parseModelJson } from "./json.js";

export interface ChatClientOptions {
  /** The address up to but not including `/chat/completions`, normally ending in `/v1`. */
  readonly baseUrl: string;
  readonly model: string;
  readonly where: "local" | "hosted";
  /** Called once per request. Null means no key: then NO Authorization header is sent and the request still goes. */
  readonly readKey: () => string | null;
  /** For tests: replaces the real wait between retries. Receives milliseconds. */
  readonly sleep?: (ms: number) => Promise<void>;
}

const SCHEMA_NOTE = "\n\nReturn only JSON that follows this JSON schema:\n";
const MAX_RETRY_AFTER_SECONDS = 30;
const MAX_RETRIES = 2;
const SAFE_VENDOR_TYPE = /^[A-Za-z0-9_.-]{1,60}$/u;
// The words a 400 may name, lower case. The first group a body names decides which field is stepped down.
const FORMAT_WORDS = ["response_format", "json_schema", "json_object"];
const PICTURE_WORDS = ["image_url", "image", "content"];
const LIMIT_WORDS = ["max_tokens", "max_completion_tokens"];

/** The response format sent: 1 is json_schema, 2 is json_object, 3 sends none. */
type FormatStep = 1 | 2 | 3;
type PictureForm = "object" | "bare";
type Picture = NonNullable<AskRequest["picture"]>;

/** The fields a server may refuse. A call starts with all of them and only moves on after a 400 (see `stepDown`). */
interface Shape {
  readonly format: FormatStep;
  readonly picture: PictureForm;
  readonly limit: boolean;
}

const FIRST_SHAPE: Shape = { format: 1, picture: "object", limit: true };
const NEXT_FORMAT: Record<FormatStep, FormatStep | undefined> = { 1: 2, 2: 3, 3: undefined };

export function createChatClient(options: ChatClientOptions): ModelClient {
  const sleep = options.sleep ?? realSleep;
  return {
    interface: "chat",
    ask: (request) => ask(options, sleep, request),
  };
}

async function ask(
  options: ChatClientOptions,
  sleep: (ms: number) => Promise<void>,
  request: AskRequest,
): Promise<AskResult> {
  const base = trimBase(options.baseUrl);
  if (base === null) return { ok: false, why: "bad_request" };
  const url = `${base}/chat/completions`;
  let shape = FIRST_SHAPE;
  // The retry budget is per call, shared by every request the fallbacks make.
  let retries = 0;
  for (;;) {
    const reply = await postJson(
      url,
      authHeaders(options),
      buildBody(options, request, shape),
      request.timeoutMs,
    );
    if (typeof reply === "string") return { ok: false, why: reply };
    const delay = retryDelaySeconds(reply);
    if (delay !== null && retries < MAX_RETRIES) {
      retries += 1;
      await sleep(delay * 1000);
      continue;
    }
    if (reply.status === 400 && !reply.tooLarge) {
      const next = stepDown(reply.body, shape, request.picture !== undefined);
      if (next !== null) {
        shape = next;
        continue;
      }
    }
    return finish(reply);
  }
}

function authHeaders(options: ChatClientOptions): Readonly<Record<string, string>> {
  const key = options.readKey();
  return key === null ? {} : { Authorization: `Bearer ${key}` };
}

function buildBody(
  options: ChatClientOptions,
  request: AskRequest,
  shape: Shape,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: options.model,
    messages: [
      {
        role: "system",
        content: `${request.system}${SCHEMA_NOTE}${JSON.stringify(request.schema)}`,
      },
      { role: "user", content: userContent(request, shape.picture) },
    ],
  };
  const format = responseFormat(shape.format, request.schema);
  if (format !== undefined) body.response_format = format;
  if (shape.limit) {
    body[options.where === "hosted" ? "max_completion_tokens" : "max_tokens"] =
      request.maxOutputTokens;
  }
  return body;
}

function responseFormat(
  step: FormatStep,
  schema: AskRequest["schema"],
): Record<string, unknown> | undefined {
  if (step === 1)
    return { type: "json_schema", json_schema: { name: "meyar", strict: true, schema } };
  if (step === 2) return { type: "json_object" };
  return undefined;
}

function userContent(request: AskRequest, form: PictureForm): unknown[] {
  const parts: unknown[] = [];
  if (request.picture !== undefined) parts.push(imagePart(request.picture, form));
  parts.push({ type: "text", text: request.text });
  return parts;
}

function imagePart(picture: Picture, form: PictureForm): Record<string, unknown> {
  const url = `data:${picture.mime};base64,${Buffer.from(picture.bytes).toString("base64")}`;
  return { type: "image_url", image_url: form === "object" ? { url } : url };
}

/** Seconds to wait before a retry, or null when this reply is not retried. A quota answer is never retried. */
function retryDelaySeconds(reply: HttpReply): number | null {
  const wait = reply.retryAfterSeconds;
  if (wait === null || wait > MAX_RETRY_AFTER_SECONDS) return null;
  if (reply.status === 503) return wait;
  if (reply.status === 429 && !isQuotaText(reply.body)) return wait;
  return null;
}

/** The next shape after a 400, or null when the body names no field the adapter can still change. */
function stepDown(body: string, shape: Shape, hasPicture: boolean): Shape | null {
  const text = body.toLowerCase();
  if (mentionsAny(text, FORMAT_WORDS)) {
    const format = NEXT_FORMAT[shape.format];
    return format === undefined ? null : { ...shape, format };
  }
  if (mentionsAny(text, PICTURE_WORDS)) {
    return hasPicture && shape.picture === "object" ? { ...shape, picture: "bare" } : null;
  }
  if (mentionsAny(text, LIMIT_WORDS)) {
    return shape.limit ? { ...shape, limit: false } : null;
  }
  return null;
}

function mentionsAny(text: string, words: readonly string[]): boolean {
  return words.some((word) => text.includes(word));
}

function isQuotaText(body: string): boolean {
  const text = body.toLowerCase();
  return text.includes("insufficient_quota") || text.includes("billing");
}

/** The result for a reply that is not retried and not a fallback: the status decides it, the body is read for two things only. */
function finish(reply: HttpReply): AskResult {
  const status = reply.status;
  if (reply.tooLarge && status !== 413) return failure("unreadable", reply);
  if (status === 200) return readAnswer(reply.body);
  if (status === 401 || status === 403) return failure("auth", reply);
  if (status === 413) return failure("too_large", reply);
  if (status === 429) {
    const quota = isQuotaText(reply.body) || reply.retryAfterSeconds === null;
    return failure(quota ? "quota" : "rate_limit", reply);
  }
  if (status >= 500 && status <= 599) return failure("overloaded", reply);
  if (status >= 300 && status <= 499) return failure("bad_request", reply);
  return failure("unreadable", reply);
}

/** A failure that names the status and, when the body says so with an identifier, the vendor's type. */
function failure(why: AskFailure, reply: HttpReply): AskResult {
  const vendorType = vendorTypeOf(reply.body);
  return vendorType === undefined
    ? { ok: false, why, status: reply.status }
    : { ok: false, why, status: reply.status, vendorType };
}

function vendorTypeOf(body: string): string | undefined {
  const error = record(record(parseJson(body))?.error);
  if (error === undefined) return undefined;
  for (const key of ["type", "code"] as const) {
    const value = error[key];
    if (typeof value === "string" && SAFE_VENDOR_TYPE.test(value)) return value;
  }
  return undefined;
}

const UNREADABLE: AskResult = { ok: false, why: "unreadable" };

function readAnswer(body: string): AskResult {
  const choices = record(parseJson(body))?.choices;
  const choice = Array.isArray(choices) ? record(choices[0]) : undefined;
  const message = record(choice?.message);
  if (choice === undefined || message === undefined) return UNREADABLE;
  if (typeof message.refusal === "string" && message.refusal !== "") {
    return { ok: true, json: null, stop: "refusal" };
  }
  if (choice.finish_reason === "length") return { ok: true, json: null, stop: "length" };
  const text = contentText(message.content);
  if (text === undefined) return UNREADABLE;
  const parsed = parseModelJson(text);
  if (!parsed.ok) return UNREADABLE;
  return { ok: true, json: parsed.json, stop: choice.finish_reason === "stop" ? "end" : "other" };
}

/** The answer text: a string, or text parts joined in order. Any other part makes the answer unreadable. */
function contentText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  let text = "";
  for (const part of content) {
    const piece = record(part);
    if (piece?.type !== "text" || typeof piece.text !== "string") return undefined;
    text += piece.text;
  }
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
