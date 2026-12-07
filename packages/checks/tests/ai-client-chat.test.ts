import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ChatClientOptions, createChatClient } from "../src/ai/client/chat.js";
import type { AskRequest } from "../src/ai/client/client.js";

const KEY = "sk-test-SECRET-123";
const SYSTEM = "Read the picture.";
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ok"],
  properties: { ok: { type: "boolean" } },
};
const SCHEMA_TEXT = `${SYSTEM}\n\nReturn only JSON that follows this JSON schema:\n${JSON.stringify(SCHEMA)}`;
const PNG = new Uint8Array([137, 80, 78, 71]);
const PNG_URL = `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`;

interface Reply {
  readonly status: number;
  readonly body?: string;
  readonly headers?: Record<string, string>;
  /** Reads the request and never answers, so the client's own timeout must end the call. */
  readonly hang?: boolean;
}

interface Seen {
  readonly headers: IncomingHttpHeaders;
  readonly path: string;
  readonly method: string;
  readonly body: Record<string, unknown>;
}

interface Fake {
  readonly baseUrl: string;
  readonly seen: Seen[];
}

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  vi.restoreAllMocks();
});

/** A local server that answers the scripted replies in order and records every request it reads. */
async function startFake(replies: Reply[]): Promise<Fake> {
  const queue = [...replies];
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      raw += chunk;
    });
    req.on("end", () => {
      seen.push({
        headers: req.headers,
        path: req.url ?? "",
        method: req.method ?? "",
        body: JSON.parse(raw) as Record<string, unknown>,
      });
      const reply = queue.shift() ?? { status: 500, body: "no scripted reply" };
      if (reply.hang === true) return;
      res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
      res.end(reply.body ?? "");
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}/v1`, seen };
}

function ok(content: string, finish = "stop"): Reply {
  return {
    status: 200,
    body: JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }),
  };
}

function fail(status: number, body = "", headers?: Record<string, string>): Reply {
  return { status, body, headers };
}

function clientFor(baseUrl: string, extra: Partial<ChatClientOptions> = {}) {
  const sleeps: number[] = [];
  const options: ChatClientOptions = {
    baseUrl,
    model: "test-model",
    where: "hosted",
    readKey: () => null,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...extra,
  };
  return { client: createChatClient(options), sleeps };
}

function request(extra: Partial<AskRequest> = {}): AskRequest {
  return {
    system: SYSTEM,
    text: "What is wrong?",
    schema: SCHEMA,
    maxOutputTokens: 300,
    timeoutMs: 5000,
    ...extra,
  };
}

const PICTURE = { bytes: PNG, mime: "image/png" } as const;

describe("the chat adapter: the request it sends", () => {
  it("sends the hosted request with the schema in the system text and no sampling or tool fields", async () => {
    const fake = await startFake([ok('{"ok":true}')]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({ ok: true, json: { ok: true }, stop: "end" });
    const seen = fake.seen[0];
    expect(seen?.method).toBe("POST");
    expect(seen?.path).toBe("/v1/chat/completions");
    expect(seen?.body).toEqual({
      model: "test-model",
      messages: [
        { role: "system", content: SCHEMA_TEXT },
        { role: "user", content: [{ type: "text", text: "What is wrong?" }] },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "meyar", strict: true, schema: SCHEMA },
      },
      max_completion_tokens: 300,
    });
  });

  it("uses max_tokens for a local runtime", async () => {
    const fake = await startFake([ok('{"ok":true}')]);
    const { client } = clientFor(fake.baseUrl, { where: "local" });
    await client.ask(request());
    expect(fake.seen[0]?.body).toHaveProperty("max_tokens", 300);
    expect(fake.seen[0]?.body).not.toHaveProperty("max_completion_tokens");
  });

  it("sends no credential header when there is no key, and the request still goes", async () => {
    const fake = await startFake([ok('{"ok":true}')]);
    const { client } = clientFor(fake.baseUrl, { readKey: () => null });
    expect((await client.ask(request())).ok).toBe(true);
    expect(fake.seen[0]?.headers.authorization).toBeUndefined();
    expect(fake.seen[0]?.headers["x-api-key"]).toBeUndefined();
  });

  it("sends the key only as a bearer header, reads it once per request, and no other credential header", async () => {
    const fake = await startFake([
      fail(400, "response_format is not supported"),
      ok('{"ok":true}'),
    ]);
    const readKey = vi.fn(() => KEY);
    const { client } = clientFor(fake.baseUrl, { readKey });
    expect((await client.ask(request())).ok).toBe(true);
    expect(readKey).toHaveBeenCalledTimes(2);
    for (const seen of fake.seen) {
      expect(seen.headers.authorization).toBe(`Bearer ${KEY}`);
      expect(seen.headers["x-api-key"]).toBeUndefined();
    }
  });

  it("trims a trailing slash from the base address", async () => {
    const fake = await startFake([ok('{"ok":true}')]);
    const { client } = clientFor(`${fake.baseUrl}/`);
    await client.ask(request());
    expect(fake.seen[0]?.path).toBe("/v1/chat/completions");
  });

  it("refuses an address that is not http or https without sending anything", async () => {
    for (const baseUrl of ["ftp://127.0.0.1/v1", "not a url"]) {
      const { client } = clientFor(baseUrl);
      expect(await client.ask(request())).toEqual({ ok: false, why: "bad_request" });
    }
  });

  it("sends the picture as an object with a data address, before the text part", async () => {
    const fake = await startFake([ok('{"ok":true}')]);
    const { client } = clientFor(fake.baseUrl);
    await client.ask(request({ picture: PICTURE }));
    expect(fake.seen[0]?.body.messages).toEqual([
      { role: "system", content: SCHEMA_TEXT },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: PNG_URL } },
          { type: "text", text: "What is wrong?" },
        ],
      },
    ]);
  });

  it("retries a 400 that names image_url once with the bare-string picture", async () => {
    const fake = await startFake([
      fail(400, '{"error":{"message":"image_url is not supported"}}'),
      ok('{"ok":true}'),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect((await client.ask(request({ picture: PICTURE }))).ok).toBe(true);
    expect(fake.seen).toHaveLength(2);
    expect(fake.seen[0]?.body.messages).toMatchObject([
      { role: "system", content: SCHEMA_TEXT },
      {
        role: "user",
        content: [{ type: "image_url", image_url: { url: PNG_URL } }, { type: "text" }],
      },
    ]);
    expect(fake.seen[1]?.body.messages).toMatchObject([
      { role: "system", content: SCHEMA_TEXT },
      { role: "user", content: [{ type: "image_url", image_url: PNG_URL }, { type: "text" }] },
    ]);
  });

  it("gives bad_request when a 400 names the picture again after the bare-string switch", async () => {
    const fake = await startFake([
      fail(400, "image_url is not supported"),
      fail(400, "image_url is not supported"),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request({ picture: PICTURE }))).toEqual({
      ok: false,
      why: "bad_request",
      status: 400,
    });
    expect(fake.seen).toHaveLength(2);
  });

  it("does not switch the picture form when there is no picture", async () => {
    const fake = await startFake([fail(400, "image_url is not supported")]);
    const { client } = clientFor(fake.baseUrl);
    expect((await client.ask(request())).ok).toBe(false);
    expect(fake.seen).toHaveLength(1);
  });
});

describe("the chat adapter: the fallbacks on a 400", () => {
  it("steps the response format json_schema, then json_object, then none, keeping the schema in the system text", async () => {
    const fake = await startFake([
      fail(400, "response_format is not supported"),
      fail(400, "json_object is not supported"),
      ok('{"ok":true}'),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect((await client.ask(request())).ok).toBe(true);
    expect(fake.seen).toHaveLength(3);
    expect(fake.seen[0]?.body.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "meyar", strict: true, schema: SCHEMA },
    });
    expect(fake.seen[1]?.body.response_format).toEqual({ type: "json_object" });
    expect(fake.seen[2]).toBeDefined();
    expect(fake.seen[2]?.body).not.toHaveProperty("response_format");
    for (const seen of fake.seen) {
      expect(seen.body.messages).toMatchObject([
        { role: "system", content: SCHEMA_TEXT },
        { role: "user" },
      ]);
    }
  });

  it("never repeats a step: three 400s that name the format end in bad_request after three requests", async () => {
    const fake = await startFake([
      fail(400, "response_format is not supported"),
      fail(400, "response_format is not supported"),
      fail(400, "response_format is not supported"),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({ ok: false, why: "bad_request", status: 400 });
    expect(fake.seen.map((seen) => seen.body.response_format)).toEqual([
      { type: "json_schema", json_schema: { name: "meyar", strict: true, schema: SCHEMA } },
      { type: "json_object" },
      undefined,
    ]);
  });

  it("drops the output limit once when a 400 names it, and then gives bad_request", async () => {
    const fake = await startFake([
      fail(400, "max_completion_tokens is too large"),
      ok('{"ok":true}'),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect((await client.ask(request())).ok).toBe(true);
    expect(fake.seen[1]?.body).not.toHaveProperty("max_completion_tokens");
    expect(fake.seen[1]?.body).not.toHaveProperty("max_tokens");

    const again = await startFake([fail(400, "max_tokens"), fail(400, "max_tokens")]);
    const second = clientFor(again.baseUrl, { where: "local" });
    expect(await second.client.ask(request())).toEqual({
      ok: false,
      why: "bad_request",
      status: 400,
    });
    expect(again.seen).toHaveLength(2);
  });

  it("makes at most five requests because of fallbacks", async () => {
    const fake = await startFake([
      fail(400, "response_format"),
      fail(400, "json_object"),
      fail(400, "image_url"),
      fail(400, "max_tokens"),
      fail(400, "max_tokens"),
      ok('{"ok":true}'),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request({ picture: PICTURE }))).toEqual({
      ok: false,
      why: "bad_request",
      status: 400,
    });
    expect(fake.seen).toHaveLength(5);
    expect(fake.seen[4]?.body).not.toHaveProperty("max_completion_tokens");
    expect(fake.seen[4]?.body.messages).toMatchObject([
      { role: "system" },
      { role: "user", content: [{ type: "image_url", image_url: PNG_URL }, { type: "text" }] },
    ]);
  });

  it("gives bad_request for a 400 that names nothing the adapter can change", async () => {
    const fake = await startFake([fail(400, "something else entirely")]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request({ picture: PICTURE }))).toEqual({
      ok: false,
      why: "bad_request",
      status: 400,
    });
    expect(fake.seen).toHaveLength(1);
  });
});

describe("the chat adapter: reading the answer", () => {
  it("reads the answer from a content string, fenced JSON included", async () => {
    const fake = await startFake([ok('```json\n{"ok":true}\n```')]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: true,
      json: { ok: true },
      stop: "end",
    });
  });

  it("reads the answer from a parts array by joining the text parts", async () => {
    const body = JSON.stringify({
      choices: [
        {
          message: {
            content: [
              { type: "text", text: '{"ok":' },
              { type: "text", text: "true}" },
            ],
          },
          finish_reason: "stop",
        },
      ],
    });
    const fake = await startFake([{ status: 200, body }]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: true,
      json: { ok: true },
      stop: "end",
    });
  });

  it("refuses an answer with a duplicated key", async () => {
    const fake = await startFake([ok('{"ok":true,"ok":false}')]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: false,
      why: "unreadable",
    });
  });

  it("refuses an answer that is not JSON, and a body that is not an envelope", async () => {
    const fake = await startFake([ok('Sure! {"ok":true}'), { status: 200, body: "<html>" }]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({ ok: false, why: "unreadable" });
    expect(await client.ask(request())).toEqual({ ok: false, why: "unreadable" });
  });

  it("returns a refusal as stop refusal and never as an answer", async () => {
    const body = JSON.stringify({
      choices: [
        { message: { content: null, refusal: "I cannot help with that." }, finish_reason: "stop" },
      ],
    });
    const fake = await startFake([{ status: 200, body }]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: true,
      json: null,
      stop: "refusal",
    });
  });

  it("returns finish_reason length as stop length", async () => {
    const fake = await startFake([ok('{"ok":', "length")]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: true,
      json: null,
      stop: "length",
    });
  });

  it("maps any other finish_reason to stop other", async () => {
    const fake = await startFake([ok('{"ok":true}', "content_filter")]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: true,
      json: { ok: true },
      stop: "other",
    });
  });

  it("refuses an answer longer than the cap as unreadable", async () => {
    const huge = "a".repeat(4 * 1024 * 1024 + 10);
    const fake = await startFake([{ status: 200, body: huge }]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({
      ok: false,
      why: "unreadable",
      status: 200,
    });
  });
});

describe("the chat adapter: statuses", () => {
  it.each([
    [401, "auth"],
    [403, "auth"],
    [413, "too_large"],
    [404, "bad_request"],
    [422, "bad_request"],
    [302, "bad_request"],
    [500, "overloaded"],
    [502, "overloaded"],
    [504, "overloaded"],
    [503, "overloaded"],
  ] as const)("maps HTTP %i to %s and sends it once", async (status, why) => {
    const fake = await startFake([
      fail(status, "", status === 302 ? { location: "https://example.invalid/" } : {}),
    ]);
    expect(await clientFor(fake.baseUrl).client.ask(request())).toEqual({ ok: false, why, status });
    expect(fake.seen).toHaveLength(1);
  });

  it("passes the vendor's error type through when it is an identifier", async () => {
    const fake = await startFake([
      fail(401, '{"type":"error","error":{"type":"authentication_error","message":"bad"}}'),
      fail(404, '{"error":{"code":"model_not_found"}}'),
      fail(422, '{"error":{"type":"bad type with spaces"}}'),
    ]);
    const { client } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({
      ok: false,
      why: "auth",
      status: 401,
      vendorType: "authentication_error",
    });
    expect(await client.ask(request())).toEqual({
      ok: false,
      why: "bad_request",
      status: 404,
      vendorType: "model_not_found",
    });
    const unsafe = await client.ask(request());
    expect(unsafe).toEqual({ ok: false, why: "bad_request", status: 422 });
    expect(unsafe).not.toHaveProperty("vendorType");
  });

  it("retries a 429 that has a short retry-after, waiting the seconds in milliseconds", async () => {
    const fake = await startFake([fail(429, "", { "retry-after": "2" }), ok('{"ok":true}')]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect((await client.ask(request())).ok).toBe(true);
    expect(fake.seen).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
  });

  it("does not retry a 429 whose retry-after is longer than 30 seconds", async () => {
    const fake = await startFake([fail(429, "", { "retry-after": "31" })]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({ ok: false, why: "rate_limit", status: 429 });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("makes at most two 429 retries, then gives rate_limit", async () => {
    const fake = await startFake([
      fail(429, "", { "retry-after": "1" }),
      fail(429, "", { "retry-after": "1" }),
      fail(429, "", { "retry-after": "1" }),
      ok('{"ok":true}'),
    ]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({ ok: false, why: "rate_limit", status: 429 });
    expect(fake.seen).toHaveLength(3);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it("gives quota, and never retries, for a 429 with no retry-after", async () => {
    const fake = await startFake([fail(429)]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({ ok: false, why: "quota", status: 429 });
    expect(fake.seen).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("gives quota, and never retries, for a 429 whose body names insufficient_quota or billing", async () => {
    const fake = await startFake([
      fail(429, '{"error":{"type":"insufficient_quota"}}', { "retry-after": "1" }),
      fail(429, "Billing hard limit reached", { "retry-after": "1" }),
    ]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect(await client.ask(request())).toEqual({
      ok: false,
      why: "quota",
      status: 429,
      vendorType: "insufficient_quota",
    });
    expect(await client.ask(request())).toEqual({ ok: false, why: "quota", status: 429 });
    expect(fake.seen).toHaveLength(2);
    expect(sleeps).toEqual([]);
  });

  it("retries a 503 with a short retry-after and never one without it", async () => {
    const fake = await startFake([fail(503, "", { "retry-after": "1" }), ok('{"ok":true}')]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect((await client.ask(request())).ok).toBe(true);
    expect(sleeps).toEqual([1000]);

    const long = await startFake([fail(503, "", { "retry-after": "40" })]);
    const other = clientFor(long.baseUrl);
    expect(await other.client.ask(request())).toEqual({
      ok: false,
      why: "overloaded",
      status: 503,
    });
    expect(long.seen).toHaveLength(1);
  });

  it("counts the 429 retries apart from the fallbacks and keeps both working", async () => {
    const fake = await startFake([
      fail(400, "response_format is not supported"),
      fail(429, "", { "retry-after": "1" }),
      ok('{"ok":true}'),
    ]);
    const { client, sleeps } = clientFor(fake.baseUrl);
    expect((await client.ask(request())).ok).toBe(true);
    expect(fake.seen).toHaveLength(3);
    expect(sleeps).toEqual([1000]);
  });

  it("gives timeout when the server does not answer in time", async () => {
    const fake = await startFake([{ status: 200, hang: true }]);
    expect(await clientFor(fake.baseUrl).client.ask(request({ timeoutMs: 100 }))).toEqual({
      ok: false,
      why: "timeout",
    });
  });

  it("gives unreachable when nothing listens at the address", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await clientFor(`http://127.0.0.1:${port}/v1`).client.ask(request())).toEqual({
      ok: false,
      why: "unreachable",
    });
  });
});

describe("the chat adapter: the key and the bodies never leave the request", () => {
  it("keeps the key and the response body text out of every result and every console line", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    const fake = await startFake([
      fail(400, '{"error":{"message":"response_format SECRET-BODY-TEXT"}}'),
      ok('{"ok":true}'),
      fail(401, '{"error":{"type":"authentication_error","message":"bad key SECRET-BODY-TEXT"}}'),
      fail(400, '{"error":{"message":"nope SECRET-BODY-TEXT"}}'),
      ok("not json SECRET-BODY-TEXT"),
    ]);
    const { client } = clientFor(fake.baseUrl, { readKey: () => KEY });
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await client.ask(request({ picture: PICTURE })));

    const everything = [
      JSON.stringify(results),
      JSON.stringify(fake.seen.map((seen) => seen.body)),
      ...spies.flatMap((spy) => spy.mock.calls.map((args) => JSON.stringify(args))),
    ].join("\n");
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain("SECRET-BODY-TEXT");
    expect(results.map((result) => result.ok)).toEqual([true, false, false, false]);
  });
});
