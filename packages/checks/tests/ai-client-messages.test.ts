import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AskRequest } from "../src/ai/client/client.js";
import { MAX_ANSWER_BYTES } from "../src/ai/client/http.js";
import {
  ANTHROPIC_BASE,
  ANTHROPIC_VERSION,
  createMessagesClient,
} from "../src/ai/client/messages.js";

const KEY = "sk-test-SECRET-123";
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["a"],
  properties: { a: { type: "string" } },
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 255]);
const OK_TEXT = '{"a":"hello"}';

interface Seen {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingMessage["headers"];
  raw: string;
}

interface Canned {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  /** Never answers: the client has to give up at its own timeout. */
  hang?: boolean;
}

interface Fake {
  readonly baseUrl: string;
  readonly seen: Seen[];
  close(): Promise<void>;
}

interface SentBody {
  model: string;
  max_tokens: number;
  system: string;
  messages: Array<{ role: string; content: Array<Record<string, unknown>> }>;
  output_config: { format: { type: string; schema: unknown } };
  [key: string]: unknown;
}

const open: Fake[] = [];

afterEach(async () => {
  for (const fake of open.splice(0)) await fake.close();
  vi.restoreAllMocks();
});

/** A local HTTP server on a free port; `respond` gets the zero-based index of each request. */
async function fakeServer(respond: (index: number) => Canned): Promise<Fake> {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        raw: Buffer.concat(chunks).toString("utf8"),
      });
      const reply = respond(seen.length - 1);
      if (reply.hang === true) return;
      res.writeHead(reply.status ?? 200, reply.headers ?? { "content-type": "application/json" });
      res.end(reply.body ?? "");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  const fake: Fake = {
    baseUrl: `http://127.0.0.1:${(address as AddressInfo).port}`,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  open.push(fake);
  return fake;
}

function message(text: string, stop = "end_turn"): string {
  return JSON.stringify({
    id: "msg_test",
    type: "message",
    role: "assistant",
    content: [{ type: "text", text }],
    stop_reason: stop,
  });
}

function errorBody(type: string, message = "a sentence the layer must never return"): string {
  return JSON.stringify({ type: "error", error: { type, message } });
}

function request(overrides: Partial<AskRequest> = {}): AskRequest {
  return {
    system: "SYSTEM TEXT",
    text: "USER TEXT",
    schema: SCHEMA,
    maxOutputTokens: 512,
    timeoutMs: 5000,
    ...overrides,
  };
}

function sentBody(fake: Fake, index = 0): SentBody {
  const seen = fake.seen[index];
  if (seen === undefined) throw new Error("no request was recorded");
  return JSON.parse(seen.raw) as SentBody;
}

/** A client whose waits are recorded instead of taken. */
function clientFor(
  baseUrl: string | null,
  sleeps: number[] = [],
  readKey: () => string | null = () => KEY,
) {
  return createMessagesClient({
    baseUrl,
    model: "test-model",
    readKey,
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
  });
}

describe("the messages adapter: the request", () => {
  it("posts to /v1/messages with the bearer key and the version, and no x-api-key", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(fake.baseUrl).ask(request());
    const seen = fake.seen[0];
    expect(seen?.method).toBe("POST");
    expect(seen?.url).toBe("/v1/messages");
    expect(seen?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(seen?.headers["anthropic-version"]).toBe(ANTHROPIC_VERSION);
    expect(seen?.headers["content-type"]).toBe("application/json");
    expect(seen?.headers["x-api-key"]).toBeUndefined();
  });

  it("trims trailing slashes from the base address", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(`${fake.baseUrl}///`).ask(request());
    expect(fake.seen[0]?.url).toBe("/v1/messages");
  });

  it("sends the body fields and no sampling or tool fields", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(fake.baseUrl).ask(request());
    const body = sentBody(fake);
    expect(body.model).toBe("test-model");
    expect(body.max_tokens).toBe(512);
    expect(body.system).toBe("SYSTEM TEXT");
    expect(body.output_config).toEqual({ format: { type: "json_schema", schema: SCHEMA } });
    for (const absent of ["temperature", "top_p", "top_k", "tool_choice", "tools"]) {
      expect(body).not.toHaveProperty(absent);
    }
  });

  it("sends a PNG as an image block before the text block, with the bytes intact", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(fake.baseUrl).ask(request({ picture: { bytes: PNG, mime: "image/png" } }));
    const content = sentBody(fake).messages[0]?.content ?? [];
    expect(content).toHaveLength(2);
    const image = content[0] as {
      type: string;
      source: { type: string; media_type: string; data: string };
    };
    expect(image.type).toBe("image");
    expect(image.source.type).toBe("base64");
    expect(image.source.media_type).toBe("image/png");
    expect(Buffer.from(image.source.data, "base64")).toEqual(Buffer.from(PNG));
    expect(content[1]).toEqual({ type: "text", text: "USER TEXT" });
  });

  it("names a JPEG by its own media type", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(fake.baseUrl).ask(request({ picture: { bytes: PNG, mime: "image/jpeg" } }));
    const image = sentBody(fake).messages[0]?.content[0] as { source: { media_type: string } };
    expect(image.source.media_type).toBe("image/jpeg");
  });

  it("sends no image block when there is no picture", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(fake.baseUrl).ask(request());
    const content = sentBody(fake).messages[0]?.content ?? [];
    expect(content).toEqual([{ type: "text", text: "USER TEXT" }]);
  });

  it("keeps the key out of the body: it travels in the header only", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await clientFor(fake.baseUrl).ask(request());
    expect(fake.seen[0]?.raw).not.toContain(KEY);
  });

  it("reads the key again for each request, at the moment of the call", async () => {
    const keys = ["sk-test-FIRST", "sk-test-SECOND"];
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    const client = clientFor(fake.baseUrl, [], () => keys.shift() ?? null);
    await client.ask(request());
    await client.ask(request());
    expect(fake.seen[0]?.headers.authorization).toBe("Bearer sk-test-FIRST");
    expect(fake.seen[1]?.headers.authorization).toBe("Bearer sk-test-SECOND");
  });

  it("uses the Anthropic address and the pinned version as constants", () => {
    expect(ANTHROPIC_BASE).toBe("https://api.anthropic.com");
    expect(ANTHROPIC_VERSION).toBe("2026-10-21");
  });

  it("refuses an address that is not http or https without sending anything", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const result = await clientFor("ftp://127.0.0.1/x").ask(request());
    expect(result).toEqual({ ok: false, why: "bad_request" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuses an address that does not parse without sending anything", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const result = await clientFor("not a url").ask(request());
    expect(result).toEqual({ ok: false, why: "bad_request" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("returns auth and sends nothing when no key is available", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    const spy = vi.spyOn(globalThis, "fetch");
    const result = await clientFor(fake.baseUrl, [], () => null).ask(request());
    expect(result).toEqual({ ok: false, why: "auth" });
    expect(fake.seen).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("the messages adapter: the answer", () => {
  it("reads the parsed JSON from the text block", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: true, json: { a: "hello" }, stop: "end" });
  });

  it("removes one surrounding code fence", async () => {
    const fake = await fakeServer(() => ({ body: message('```json\n{"a":"fenced"}\n```') }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: true, json: { a: "fenced" }, stop: "end" });
  });

  it("joins the text of every text block and ignores other blocks", async () => {
    const body = JSON.stringify({
      content: [
        { type: "text", text: '{"a":' },
        { type: "tool_use", id: "t", name: "x", input: {} },
        { type: "text", text: '"joined"}' },
      ],
      stop_reason: "end_turn",
    });
    const fake = await fakeServer(() => ({ body }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: true, json: { a: "joined" }, stop: "end" });
  });

  it("refuses an answer with a duplicate key as unreadable", async () => {
    const fake = await fakeServer(() => ({ body: message('{"a":"x","a":"y"}') }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "unreadable" });
  });

  it("refuses an answer that is not JSON as unreadable", async () => {
    const fake = await fakeServer(() => ({ body: message("here is your answer") }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "unreadable" });
  });

  it("refuses a reply with no text block as unreadable", async () => {
    const body = JSON.stringify({
      content: [{ type: "tool_use", id: "t", name: "x", input: {} }],
      stop_reason: "end_turn",
    });
    const fake = await fakeServer(() => ({ body }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "unreadable" });
  });

  it("refuses a 200 reply that is not an envelope as unreadable", async () => {
    const fake = await fakeServer(() => ({ body: "<html>not a message</html>" }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "unreadable" });
  });

  it("refuses a 200 reply longer than the cap as unreadable", async () => {
    const fake = await fakeServer(() => ({ body: "x".repeat(MAX_ANSWER_BYTES + 1) }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "unreadable" });
  });

  it.each([
    ["end_turn", "end"],
    ["stop_sequence", "end"],
    ["pause_turn", "other"],
    ["something_new", "other"],
  ])("maps stop reason %s to %s and still reads the answer", async (reason, stop) => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT, reason) }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: true, json: { a: "hello" }, stop });
  });

  it("maps max_tokens to length and does not use the answer", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT, "max_tokens") }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: true, json: null, stop: "length" });
  });

  it("maps refusal to refusal and does not need a text block", async () => {
    const fake = await fakeServer(() => ({
      body: JSON.stringify({ content: [], stop_reason: "refusal" }),
    }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: true, json: null, stop: "refusal" });
  });
});

describe("the messages adapter: failures by status", () => {
  it.each([
    [400, "bad_request"],
    [404, "bad_request"],
    [422, "bad_request"],
    [301, "bad_request"],
    [401, "auth"],
    [403, "auth"],
    [413, "too_large"],
    [500, "overloaded"],
    [504, "overloaded"],
    [529, "overloaded"],
  ])("status %i gives %s, once, with the vendor type", async (status, why) => {
    const fake = await fakeServer(() => ({
      status,
      headers: { "content-type": "application/json", location: "http://127.0.0.1:9/elsewhere" },
      body: errorBody("api_error"),
    }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({ ok: false, why, status, vendorType: "api_error" });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("does not follow a redirect", async () => {
    const fake = await fakeServer(() => ({
      status: 302,
      headers: { location: "http://127.0.0.1:9/" },
    }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "bad_request", status: 302 });
    expect(fake.seen).toHaveLength(1);
  });

  it("gives no vendor type when the vendor's type does not look like an identifier", async () => {
    const fake = await fakeServer(() => ({
      status: 400,
      body: errorBody("a type with spaces and a sentence"),
    }));
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "bad_request", status: 400 });
  });

  it("returns a 429 without retry-after as quota, once", async () => {
    const fake = await fakeServer(() => ({ status: 429, body: errorBody("rate_limit_error") }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({
      ok: false,
      why: "quota",
      status: 429,
      vendorType: "rate_limit_error",
    });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("treats a retry-after that is not a number of seconds as absent", async () => {
    const fake = await fakeServer(() => ({
      status: 429,
      headers: { "retry-after": "soon" },
      body: errorBody("rate_limit_error"),
    }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({
      ok: false,
      why: "quota",
      status: 429,
      vendorType: "rate_limit_error",
    });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("does not retry a 429 whose retry-after is over 30 seconds; it is a rate limit", async () => {
    const fake = await fakeServer(() => ({
      status: 429,
      headers: { "retry-after": "31" },
      body: errorBody("rate_limit_error"),
    }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({
      ok: false,
      why: "rate_limit",
      status: 429,
      vendorType: "rate_limit_error",
    });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("retries a 429 with retry-after 1 at most twice, waiting 1000 ms each time", async () => {
    const fake = await fakeServer(() => ({
      status: 429,
      headers: { "retry-after": "1" },
      body: errorBody("rate_limit_error"),
    }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({
      ok: false,
      why: "rate_limit",
      status: 429,
      vendorType: "rate_limit_error",
    });
    expect(fake.seen).toHaveLength(3);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it("succeeds on the retry after a 429", async () => {
    const fake = await fakeServer((index) =>
      index === 0
        ? { status: 429, headers: { "retry-after": "1" }, body: errorBody("rate_limit_error") }
        : { body: message(OK_TEXT) },
    );
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({ ok: true, json: { a: "hello" }, stop: "end" });
    expect(fake.seen).toHaveLength(2);
    expect(sleeps).toEqual([1000]);
  });

  it("retries a 529 with retry-after 2, waiting 2000 ms", async () => {
    const fake = await fakeServer((index) =>
      index === 0
        ? { status: 529, headers: { "retry-after": "2" }, body: errorBody("overloaded_error") }
        : { body: message(OK_TEXT) },
    );
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({ ok: true, json: { a: "hello" }, stop: "end" });
    expect(sleeps).toEqual([2000]);
  });

  it("does not retry a 529 without retry-after", async () => {
    const fake = await fakeServer(() => ({ status: 529, body: errorBody("overloaded_error") }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request());
    expect(result).toEqual({
      ok: false,
      why: "overloaded",
      status: 529,
      vendorType: "overloaded_error",
    });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("never retries 401, 403, 400 or 413, even with retry-after", async () => {
    for (const status of [400, 401, 403, 413]) {
      const fake = await fakeServer(() => ({
        status,
        headers: { "retry-after": "1" },
        body: errorBody("api_error"),
      }));
      const sleeps: number[] = [];
      await clientFor(fake.baseUrl, sleeps).ask(request());
      expect(fake.seen).toHaveLength(1);
      expect(sleeps).toEqual([]);
    }
  });
});

describe("the messages adapter: transport failures", () => {
  it("gives timeout when the server never answers, and does not retry it", async () => {
    const fake = await fakeServer(() => ({ hang: true }));
    const sleeps: number[] = [];
    const result = await clientFor(fake.baseUrl, sleeps).ask(request({ timeoutMs: 200 }));
    expect(result).toEqual({ ok: false, why: "timeout" });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("gives unreachable when nothing listens at the address", async () => {
    const fake = await fakeServer(() => ({ body: message(OK_TEXT) }));
    await fake.close();
    open.splice(open.indexOf(fake), 1);
    const result = await clientFor(fake.baseUrl).ask(request());
    expect(result).toEqual({ ok: false, why: "unreachable" });
  });
});

describe("the messages adapter: the key and the text never leave", () => {
  it("keeps the key, the error body and the answer text out of every result and console line", async () => {
    const consoleCalls: unknown[][] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        consoleCalls.push(args);
      });
    }
    const SENTINEL_ERROR = "SENTINEL-ERROR-BODY-TEXT";
    const SENTINEL_ANSWER = "SENTINEL-ANSWER-TEXT";
    const fakeAuth = await fakeServer(() => ({
      status: 401,
      body: JSON.stringify({
        type: "error",
        error: { type: "authentication_error", message: `bad key ${KEY} ${SENTINEL_ERROR}` },
      }),
    }));
    const fakeAnswer = await fakeServer(() => ({ body: message(`not json ${SENTINEL_ANSWER}`) }));
    const fakeOk = await fakeServer(() => ({ body: message(OK_TEXT) }));
    const fakeSlow = await fakeServer(() => ({ hang: true }));
    const results = [
      await clientFor(fakeAuth.baseUrl).ask(
        request({ picture: { bytes: PNG, mime: "image/png" } }),
      ),
      await clientFor(fakeAnswer.baseUrl).ask(request()),
      await clientFor(fakeOk.baseUrl).ask(request()),
      await clientFor(fakeSlow.baseUrl).ask(request({ timeoutMs: 200 })),
      await clientFor(null, [], () => null).ask(request()),
    ];
    const everything = JSON.stringify(results) + JSON.stringify(consoleCalls);
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain(SENTINEL_ERROR);
    expect(everything).not.toContain(SENTINEL_ANSWER);
    expect(results[0]).toEqual({
      ok: false,
      why: "auth",
      status: 401,
      vendorType: "authentication_error",
    });
  });

  it("never throws, whatever the server does", async () => {
    const fake = await fakeServer(() => ({ status: 500, body: "{{{ not json" }));
    await expect(clientFor(fake.baseUrl).ask(request())).resolves.toEqual({
      ok: false,
      why: "overloaded",
      status: 500,
    });
  });
});
