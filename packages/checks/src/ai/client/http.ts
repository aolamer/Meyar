/**
 * The only place in the AI layer that calls `fetch`. Both adapters send through `postJson`, so the rules about a key and
 * an answer live in one file: the key travels only in the headers handed in, no error ever carries them, a redirect is
 * never followed (a custom header such as `x-api-key` would travel with it), and an answer is read up to a fixed size.
 */

/** The most bytes of an answer that are read; a hostile or broken server cannot make the layer hold more. */
export const MAX_ANSWER_BYTES = 4 * 1024 * 1024;

export interface HttpReply {
  readonly status: number;
  /** The `retry-after` header as whole seconds, or null when it is absent or not a number of seconds. */
  readonly retryAfterSeconds: number | null;
  readonly body: string;
  /** True when the answer was longer than `MAX_ANSWER_BYTES`; `body` is then empty. */
  readonly tooLarge: boolean;
}

export type HttpFailure = "timeout" | "unreachable";

/** POSTs `body` as JSON. `headers` may hold a key; it is used for this one request and kept nowhere else. */
export async function postJson(
  url: string,
  headers: Readonly<Record<string, string>>,
  body: unknown,
  timeoutMs: number,
): Promise<HttpReply | HttpFailure> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: "manual",
    });
    const read = await readCapped(response, controller.signal);
    return {
      status: response.status,
      retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
      body: read === null ? "" : read,
      tooLarge: read === null,
    };
  } catch {
    // Nothing from the error is kept: its text can name the address or, in some runtimes, parts of the request.
    return controller.signal.aborted ? "timeout" : "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

/** The answer text, or null when it is longer than the cap. */
async function readCapped(response: Response, signal: AbortSignal): Promise<string | null> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new Error("aborted");
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_ANSWER_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null || !/^\d{1,6}$/u.test(value.trim())) return null;
  return Number.parseInt(value.trim(), 10);
}

/** The `base_url` with no trailing slash, or null when it is not an http or https address. */
export function trimBase(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return baseUrl.replace(/\/+$/u, "");
  } catch {
    return null;
  }
}
