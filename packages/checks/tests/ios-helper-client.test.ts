import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer as createNetServer } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createHelperClient,
  HELPER_ROUTES,
  type HelperClient,
  HelperError,
  keysTimeoutMs,
  resolveRoute,
} from "../src/ios/helper-client.js";

const TOKEN = "a".repeat(32);
const SCREEN = { width: 390, height: 844 };
const EXPECT = { type: "button", identifier: "checkout", label: "Checkout" };

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly token: string | undefined;
  readonly body: string;
}

type Responder = (seen: Seen, res: ServerResponse) => void;

/** The answers the helper gives when it is asked nicely; a test overrides one route at a time. */
const ANSWERS: Readonly<Record<string, unknown>> = {
  "GET /health": { ok: true, version: "1.0.0", app: "dev.meyar.demo.store" },
  "GET /state": {
    app: "foreground",
    modal: "none",
    keyboardUp: false,
    screen: { width: 390, height: 844, scale: 3 },
  },
  "GET /snapshot": { elements: [], truncated: false },
};

let server: Server;
let port: number;
let seen: Seen[];
let responder: Responder;
let inFlight = 0;
let maxInFlight = 0;

function answer(res: ServerResponse, status: number, body: unknown): void {
  if (res.destroyed) return;
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function defaultResponder(request: Seen, res: ServerResponse): void {
  const key = `${request.method} ${request.url}`;
  if (request.token !== TOKEN) {
    answer(res, 401, { ok: false });
    return;
  }
  answer(res, 200, key in ANSWERS ? ANSWERS[key] : { ok: true });
}

function handle(req: IncomingMessage, res: ServerResponse): void {
  inFlight += 1;
  maxInFlight = Math.max(maxInFlight, inFlight);
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const record: Seen = {
      method: req.method ?? "",
      url: req.url ?? "",
      token: req.headers["x-meyar-token"] as string | undefined,
      body: Buffer.concat(chunks).toString("utf8"),
    };
    seen.push(record);
    res.on("close", () => {
      inFlight -= 1;
    });
    responder(record, res);
  });
  res.on("error", () => undefined);
}

beforeEach(async () => {
  seen = [];
  responder = defaultResponder;
  inFlight = 0;
  maxInFlight = 0;
  server = createServer(handle);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function client(
  overrides: { readonly timeoutMs?: number; readonly token?: string } = {},
): HelperClient {
  return createHelperClient({
    port,
    token: overrides.token ?? TOKEN,
    timeoutMs: overrides.timeoutMs,
  });
}

describe("the route table", () => {
  it("lists the eleven routes of the final helper, each with its method, path and timeout", () => {
    expect(
      Object.values(HELPER_ROUTES)
        .map((route) => `${route.method} ${route.path}`)
        .sort(),
    ).toEqual(
      [
        "GET /health",
        "GET /snapshot",
        "GET /state",
        "POST /activate",
        "POST /clear",
        "POST /leave-field",
        "POST /open",
        "POST /shutdown",
        "POST /swipe",
        "POST /tap",
        "POST /type",
      ].sort(),
    );
    expect(HELPER_ROUTES.snapshot.timeoutMs).toBe(20_000);
    expect(HELPER_ROUTES.health.timeoutMs).toBe(5_000);
  });

  it("throws for any other method or path, including a query string", () => {
    expect(() => resolveRoute("GET", "/shell")).toThrow(HelperError);
    expect(() => resolveRoute("POST", "/state")).toThrow(HelperError);
    expect(() => resolveRoute("GET", "/state?x=1")).toThrow(HelperError);
    expect(() => resolveRoute("GET", "/")).toThrow(HelperError);
    expect(resolveRoute("POST", "/tap")).toBe(HELPER_ROUTES.tap);
  });
});

describe("each route", () => {
  it("GET /health sends the token and reads the version and the app", async () => {
    await expect(client().health()).resolves.toEqual({
      version: "1.0.0",
      app: "dev.meyar.demo.store",
    });
    expect(seen).toEqual([{ method: "GET", url: "/health", token: TOKEN, body: "" }]);
  });

  it("GET /state reads the app, the modal, the keyboard and the screen", async () => {
    await expect(client().state()).resolves.toEqual({
      app: "foreground",
      modal: "none",
      keyboardUp: false,
      screen: { width: 390, height: 844, scale: 3 },
    });
    expect(seen[0]?.url).toBe("/state");
  });

  it("GET /snapshot reads the elements and the truncated flag", async () => {
    responder = (_request, res) =>
      answer(res, 200, { elements: [{ order: 0, depth: 0 }], truncated: true });
    const snapshot = await client().snapshot();
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.elements).toHaveLength(1);
    expect(seen[0]?.url).toBe("/snapshot");
  });

  it("POST /tap sends the point and the cleaned element it names", async () => {
    await client().tap(SCREEN, 100, 200, {
      type: "button‎",
      identifier: "checkout",
      label: "  Check\tout \u0007 ",
    });
    expect(seen[0]?.method).toBe("POST");
    expect(seen[0]?.url).toBe("/tap");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({
      x: 100,
      y: 200,
      expect: { type: "button", identifier: "checkout", label: "Check out" },
    });
  });

  it("POST /type sends the digits", async () => {
    await client().typeDigits("+966501234567");
    expect(seen[0]?.url).toBe("/type");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ text: "+966501234567" });
  });

  it("POST /clear sends the length", async () => {
    await client().clearField(12);
    expect(seen[0]?.url).toBe("/clear");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ length: 12 });
  });

  it("POST /swipe sends both points and the duration", async () => {
    await client().swipe(SCREEN, 10, 20, 30, 40, 300);
    expect(seen[0]?.url).toBe("/swipe");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ x1: 10, y1: 20, x2: 30, y2: 40, ms: 300 });
  });

  it("POST /leave-field names the element to press, as a tap does, and answers left when the helper says ok", async () => {
    await expect(client().leaveField(SCREEN, 10, 20, EXPECT)).resolves.toBe("left");
    expect(seen[0]?.url).toBe("/leave-field");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ x: 10, y: 20, expect: EXPECT });
  });

  it("POST /leave-field answers unavailable when the helper refuses with that reason", async () => {
    responder = (_request, res) => answer(res, 200, { ok: false, reason: "unavailable" });
    await expect(client().leaveField(SCREEN, 10, 20, EXPECT)).resolves.toBe("unavailable");
  });

  it("POST /leave-field refuses a point outside the screen and an unnamed element before it sends anything", async () => {
    await expect(client().leaveField(SCREEN, 9999, 20, EXPECT)).rejects.toThrow();
    await expect(
      client().leaveField(SCREEN, 10, 20, undefined as unknown as typeof EXPECT),
    ).rejects.toThrow();
    expect(seen).toEqual([]);
  });

  it("POST /leave-field passes on a refusal of the element as a refusal, not as unavailable", async () => {
    responder = (_request, res) => answer(res, 200, { ok: false, reason: "element_changed" });
    await expect(client().leaveField(SCREEN, 10, 20, EXPECT)).rejects.toMatchObject({
      code: "refused",
      reason: "element_changed",
    });
  });

  it("POST /open sends the link and nothing else, and passes the helper's refusal on with its reason", async () => {
    await client().openLink("meyardemo://checkout_phone");
    expect(seen[0]?.url).toBe("/open");
    expect(seen[0]?.token).toBe(TOKEN);
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ url: "meyardemo://checkout_phone" });
    responder = (_request, res) => answer(res, 200, { ok: false, reason: "modal" });
    await expect(client().openLink("meyardemo://cart")).rejects.toMatchObject({
      code: "refused",
      reason: "modal",
    });
  });

  it("POST /open refuses a link that is not a scheme and a short address before it sends anything", async () => {
    for (const link of [
      "",
      "cart",
      "tel:123",
      "meyardemo://a b",
      "meyardemo://a\nb",
      `meyardemo://${"a".repeat(281)}`,
    ]) {
      await expect(client().openLink(link)).rejects.toMatchObject({ code: "bad_argument" });
    }
    expect(seen).toEqual([]);
  });

  it("POST /activate and POST /shutdown send the token and nothing else", async () => {
    await client().activate();
    await client().shutdown();
    expect(seen.map((request) => request.url)).toEqual(["/activate", "/shutdown"]);
    expect(seen.every((request) => request.token === TOKEN && request.body === "")).toBe(true);
  });
});

describe("the token", () => {
  it("refuses an empty token before any request", () => {
    expect(() => createHelperClient({ port, token: "" })).toThrow(HelperError);
    expect(seen).toHaveLength(0);
  });

  it("is refused as unauthorized when it is wrong", async () => {
    await expect(client({ token: "b".repeat(32) }).state()).rejects.toMatchObject({
      code: "unauthorized",
    });
    expect(seen[0]?.token).toBe("b".repeat(32));
  });
});

describe("answers", () => {
  it("an answer over 4 MB is refused, never used", async () => {
    responder = (_request, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write(
        '{"app":"foreground","modal":"none","keyboardUp":false,"screen":{"width":1,"height":1,"scale":1},"pad":"',
      );
      res.write("x".repeat(5 * 1024 * 1024));
      res.end('"}');
    };
    await expect(client().state()).rejects.toMatchObject({ code: "oversize_answer" });
  });

  it("a snapshot over 5 000 elements is refused", async () => {
    const elements = Array.from({ length: 5_001 }, (_, order) => ({ order }));
    responder = (_request, res) => answer(res, 200, { elements, truncated: false });
    await expect(client().snapshot()).rejects.toMatchObject({ code: "oversize_answer" });
  });

  it("a snapshot of exactly 5 000 elements is accepted", async () => {
    const elements = Array.from({ length: 5_000 }, (_, order) => ({ order }));
    responder = (_request, res) => answer(res, 200, { elements, truncated: false });
    await expect(client().snapshot()).resolves.toMatchObject({ truncated: false });
  });

  it("a refusal from the helper carries its reason", async () => {
    responder = (_request, res) => answer(res, 200, { ok: false, reason: "element_changed" });
    await expect(client().tap(SCREEN, 1, 1, EXPECT)).rejects.toMatchObject({
      code: "refused",
      reason: "element_changed",
    });
  });

  it("a snapshot refused while a modal shows is a refusal with no reason", async () => {
    responder = (_request, res) =>
      answer(res, 409, { ok: false, app: "foreground", modal: "alert" });
    await expect(client().snapshot()).rejects.toMatchObject({ code: "refused", reason: undefined });
  });

  it("a reason that is not a short lower-case word is dropped, never echoed", async () => {
    responder = (_request, res) => answer(res, 200, { ok: false, reason: "Ahmed 0501234567" });
    await expect(client().typeDigits("12")).rejects.toMatchObject({
      code: "refused",
      reason: undefined,
    });
  });

  it("an answer that is not JSON is refused", async () => {
    responder = (_request, res) => {
      res.writeHead(200);
      res.end("<html>not json</html>");
    };
    await expect(client().state()).rejects.toMatchObject({ code: "bad_answer" });
  });

  it("a state answer with an unknown app value is refused", async () => {
    responder = (_request, res) =>
      answer(res, 200, {
        app: "launched",
        modal: "none",
        keyboardUp: false,
        screen: { width: 1, height: 1, scale: 1 },
      });
    await expect(client().state()).rejects.toMatchObject({ code: "bad_answer" });
  });

  it("an unknown route on the helper side is not_found", async () => {
    responder = (_request, res) => answer(res, 404, { ok: false, error: "not_found" });
    await expect(client().health()).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("the time typing and clearing are given", () => {
  it("grows with the number of keys, from 18 s for one key to the cap of three minutes", () => {
    expect(keysTimeoutMs(1)).toBe(23_000);
    expect(keysTimeoutMs(12)).toBe(56_000);
    // Twenty digits and a field of 200 characters to clear.
    expect(keysTimeoutMs(20)).toBe(80_000);
    expect(keysTimeoutMs(202)).toBe(180_000);
  });
});

describe("timeouts and closed ports", () => {
  it("a slow answer is a timeout, and the call ends", async () => {
    responder = (_request, res) => setTimeout(() => answer(res, 200, { ok: true }), 2_000);
    const started = Date.now();
    await expect(client({ timeoutMs: 100 }).activate()).rejects.toMatchObject({ code: "timeout" });
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it("a closed port is not_listening", async () => {
    const probe = createNetServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const closedPort = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const closed = createHelperClient({ port: closedPort, token: TOKEN });
    await expect(closed.health()).rejects.toMatchObject({ code: "not_listening" });
  });
});

describe("one request at a time", () => {
  it("three calls at once reach the helper one after another", async () => {
    responder = (_request, res) => setTimeout(() => answer(res, 200, { ok: true }), 20);
    const helper = client();
    await Promise.all([helper.activate(), helper.shutdown(), helper.activate()]);
    expect(seen).toHaveLength(3);
    expect(maxInFlight).toBe(1);
  });
});

describe("arguments are refused before any request", () => {
  const bad: ReadonlyArray<readonly [string, (helper: HelperClient) => Promise<unknown>]> = [
    ["a point left of the frame", (helper) => helper.tap(SCREEN, -1, 10, EXPECT)],
    ["a point at the right edge", (helper) => helper.tap(SCREEN, 390, 10, EXPECT)],
    ["a point below the frame", (helper) => helper.tap(SCREEN, 10, 844, EXPECT)],
    ["a NaN point", (helper) => helper.tap(SCREEN, Number.NaN, 10, EXPECT)],
    ["a tap with no element named", (helper) => helper.tap(SCREEN, 10, 10, undefined as never)],
    [
      "a tap naming a 201-character label",
      (helper) => helper.tap(SCREEN, 10, 10, { ...EXPECT, label: "x".repeat(201) }),
    ],
    ["digits with a letter", (helper) => helper.typeDigits("12a")],
    ["no digits", (helper) => helper.typeDigits("")],
    ["21 digits", (helper) => helper.typeDigits("1".repeat(21))],
    ["a clear of 201", (helper) => helper.clearField(201)],
    ["a clear of -1", (helper) => helper.clearField(-1)],
    ["a clear of 1.5", (helper) => helper.clearField(1.5)],
    ["a swipe of 99 ms", (helper) => helper.swipe(SCREEN, 1, 1, 2, 2, 99)],
    ["a swipe of 1001 ms", (helper) => helper.swipe(SCREEN, 1, 1, 2, 2, 1001)],
    ["a swipe ending outside the frame", (helper) => helper.swipe(SCREEN, 1, 1, 400, 2, 300)],
    ["a screen of zero size", (helper) => helper.tap({ width: 0, height: 0 }, 0, 0, EXPECT)],
  ];

  for (const [name, call] of bad) {
    it(`refuses ${name}`, async () => {
      await expect(call(client())).rejects.toMatchObject({ code: "bad_argument" });
      expect(seen).toHaveLength(0);
    });
  }

  it("a 200-character label is accepted", async () => {
    await client().tap(SCREEN, 10, 10, { ...EXPECT, label: "x".repeat(200) });
    expect(seen).toHaveLength(1);
  });
});
