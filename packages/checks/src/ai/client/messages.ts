/**
 * The adapter for Anthropic's Messages interface (contracts/model-interface.md section 2). It sends one picture and one
 * text in a fixed shape, reads only the parsed answer, and maps every failure to a fixed reason. The key is read at the
 * moment of each request and travels in one header.
 */
import type { AskFailure, AskRequest, AskResult, ModelClient } from "./client.js";
import { type HttpReply, postJson, trimBase } from "./http.js";
import { parseModelJson } from "./json.js";

export const ANTHROPIC_VERSION = "2026-10-21";
export const ANTHROPIC_BASE = "https://api.anthropic.com";

/** Retries are for a rate limit or an overload only, and only when the vendor says when to come back. */
const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_SECONDS = 30;
const SAFE_TYPE = /^[A-Za-z0-9_.-]{1,60}$/u;

export interface MessagesClientOptions {
  /** The address up to but not including `/v1/messages`; null means ANTHROPIC_BASE. */
  readonly baseUrl: string | null;
  readonly model: string;
  /** Called once per request, at the moment of the call. Null means no key is available. */
  readonly readKey: () => string | null;
  /** For tests: replaces the real wait between retries. Receives milliseconds. */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Builds the client for the Messages interface. Its `ask` never throws and never returns the key or the answer text. */
export function createMessagesClient(options: MessagesClientOptions): ModelClient {
  const sleep = options.sleep ?? realSleep;
  return {
    interface: "messages",
    async ask(request: AskRequest): Promise<AskResult> {
      const base = trimBase(options.baseUrl ?? ANTHROPIC_BASE);
      if (base === null) return { ok: false, why: "bad_request" };
      const url = `${base}/v1/messages`;
      const body = buildBody(options.model, request);
      let retries = 0;
      for (;;) {
        const key = options.readKey();
        if (key === null) return { ok: false, why: "auth" };
        const reply = await postJson(
          url,
          { authorization: `Bearer ${key}`, "anthropic-version": ANTHROPIC_VERSION },
          body,
          request.timeoutMs,
        );
        if (typeof reply === "string") return { ok: false, why: reply };
        const wait = reply.retryAfterSeconds;
        if (
          isRetryable(reply.status) &&
          retries < MAX_RETRIES &&
          wait !== null &&
          wait <= MAX_RETRY_AFTER_SECONDS
        ) {
          retries += 1;
          await sleep(wait * 1000);
          continue;
        }
        return interpret(reply);
      }
    },
  };
}

function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(status: number): boolean {
  return status === 429 || status === 529;
}

function buildBody(model: string, request: AskRequest) {
  const content: Array<Record<string, unknown>> = [];
  if (request.picture !== undefined) {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: request.picture.mime,
        data: Buffer.from(request.picture.bytes).toString("base64"),
      },
    });
  }
  content.push({ type: "text", text: request.text });
  return {
    model,
    max_tokens: request.maxOutputTokens,
    system: request.system,
    messages: [{ role: "user", content }],
    output_config: { format: { type: "json_schema", schema: request.schema } },
  };
}

/** Turns the last reply into a result. Only the parsed answer and the vendor's error type leave this function. */
function interpret(reply: HttpReply): AskResult {
  const { status } = reply;
  if (status >= 200 && status < 300) return readAnswer(reply);
  const vendorType = errorType(reply.body);
  return failure(statusReason(reply), status, vendorType);
}

function statusReason(reply: HttpReply): AskFailure {
  const { status } = reply;
  if (status === 401 || status === 403) return "auth";
  if (status === 413) return "too_large";
  if (status === 429) return reply.retryAfterSeconds === null ? "quota" : "rate_limit";
  if (status === 529) return "overloaded";
  if (status >= 500) return "overloaded";
  return "bad_request";
}

function failure(why: AskFailure, status: number, vendorType: string | undefined): AskResult {
  if (vendorType === undefined) return { ok: false, why, status };
  return { ok: false, why, status, vendorType };
}

/** The vendor's `error.type` when it looks like an identifier; the message is never read out. */
function errorType(body: string): string | undefined {
  const parsed = parseJson(body);
  if (!isRecord(parsed) || !isRecord(parsed.error)) return undefined;
  const type = parsed.error.type;
  return typeof type === "string" && SAFE_TYPE.test(type) ? type : undefined;
}

function readAnswer(reply: HttpReply): AskResult {
  const unreadable: AskResult = { ok: false, why: "unreadable" };
  if (reply.tooLarge) return unreadable;
  const envelope = parseJson(reply.body);
  if (!isRecord(envelope)) return unreadable;
  const stop = stopOf(envelope.stop_reason);
  if (stop === "length" || stop === "refusal") return { ok: true, json: null, stop };
  const text = joinedText(envelope.content);
  if (text === null) return unreadable;
  const parsed = parseModelJson(text);
  if (!parsed.ok) return unreadable;
  return { ok: true, json: parsed.json, stop };
}

function stopOf(reason: unknown): "end" | "length" | "refusal" | "other" {
  if (reason === "end_turn" || reason === "stop_sequence") return "end";
  if (reason === "max_tokens") return "length";
  if (reason === "refusal") return "refusal";
  return "other";
}

/** The text of every text block, joined; null when there is no text block at all. */
function joinedText(content: unknown): string | null {
  if (!Array.isArray(content)) return null;
  const texts: string[] = [];
  for (const block of content) {
    if (isRecord(block) && block.type === "text" && typeof block.text === "string")
      texts.push(block.text);
  }
  return texts.length === 0 ? null : texts.join("");
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
