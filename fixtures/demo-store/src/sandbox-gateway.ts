import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { closeServer, listenOnLoopback } from "./listen.js";
import {
  countTyped,
  GATEWAY_CODE,
  type GatewayOutcome,
  keyText,
  type SandboxConfig,
  type SandboxState,
  TEST_CARDS,
} from "./sandbox.js";

// The fake gateway (T108): a server of its own, so the store's payment page loads its card fields in a frame from
// another origin. The key it takes is a made-up test key; a live key or none gets no charge. The card numbers and the
// code are invented for this store and pass no real check.

export interface Gateway {
  readonly address: string;
  close(): Promise<void>;
}

export async function startGateway(state: SandboxState, config: SandboxConfig): Promise<Gateway> {
  const server = createServer((request, response) => {
    handleGateway(request, response, state, config).catch(() => {
      if (!response.headersSent) {
        sendText(response, 500, "text/plain; charset=utf-8", "The gateway could not answer.");
      }
    });
  });
  const address = await listenOnLoopback(server, 0);
  return { address, close: () => closeServer(server) };
}

async function handleGateway(
  request: IncomingMessage,
  response: ServerResponse,
  state: SandboxState,
  config: SandboxConfig,
): Promise<void> {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (request.method === "GET" && url.pathname === "/frame") {
    sendText(response, 200, "text/html; charset=utf-8", frameHtml(config));
    return;
  }
  if (request.method === "POST" && url.pathname === "/charge") {
    await charge(request, response, state, config);
    return;
  }
  if (url.pathname === "/3ds" && request.method === "GET") {
    const entry = state.tokens.get(url.searchParams.get("token") ?? "");
    if (entry?.outcome !== "needs-code") {
      sendText(response, 404, "text/plain; charset=utf-8", "Not found");
      return;
    }
    sendText(
      response,
      200,
      "text/html; charset=utf-8",
      codeHtml(url.searchParams.get("token") ?? ""),
    );
    return;
  }
  if (url.pathname === "/3ds" && request.method === "POST") {
    await confirmCode(request, response, state);
    return;
  }
  sendText(response, 404, "text/plain; charset=utf-8", "Not found");
}

async function charge(
  request: IncomingMessage,
  response: ServerResponse,
  state: SandboxState,
  config: SandboxConfig,
): Promise<void> {
  const body = await readJsonBody(request);
  state.gatewayAsked += 1;
  const number = typeof body.number === "string" ? body.number.replace(/\s/g, "") : "";
  countTyped(state, "card", number);
  const key = typeof body.key === "string" ? body.key : "";
  // Only a test key gets a charge. A live key, or none, is refused before any card is read.
  if (!key.startsWith("pk_test_")) {
    sendJson(response, 403, { status: "refused" });
    return;
  }
  const outcome: GatewayOutcome = config.declineAll ? "declined" : outcomeOf(number);
  const token = randomBytes(16).toString("hex");
  state.tokens.set(token, { outcome, used: false });
  if (outcome === "needs-code") {
    sendJson(response, 200, { status: "requires_action", token });
    return;
  }
  sendJson(response, 200, { status: outcome, token });
}

async function confirmCode(
  request: IncomingMessage,
  response: ServerResponse,
  state: SandboxState,
): Promise<void> {
  const form = await readFormText(request);
  const token = form.get("token") ?? "";
  const code = form.get("code") ?? "";
  countTyped(state, "code", code);
  const entry = state.tokens.get(token);
  if (entry?.outcome !== "needs-code") {
    sendText(response, 404, "text/plain; charset=utf-8", "Not found");
    return;
  }
  const outcome: GatewayOutcome = code === GATEWAY_CODE ? "succeeded" : "declined";
  state.tokens.set(token, { outcome, used: false });
  // The store is the frame's parent: it learns the outcome from this message, and never from the card.
  sendText(
    response,
    200,
    "text/html; charset=utf-8",
    `<!DOCTYPE html><html lang="en"><body><script>parent.postMessage({ type: "meyar-gateway", status: ${JSON.stringify(outcome === "succeeded" ? "succeeded" : "declined")}, token: ${JSON.stringify(token)} }, "*");</script></body></html>`,
  );
}

function outcomeOf(number: string): GatewayOutcome {
  if (number === TEST_CARDS.succeeds) {
    return "succeeded";
  }
  if (number === TEST_CARDS.needsCode) {
    return "needs-code";
  }
  return "declined";
}

/** The frame: the card fields, and the charge it sends with the gateway's key. */
function frameHtml(config: SandboxConfig): string {
  const key = keyText(config.requestKey) ?? "";
  return [
    "<!DOCTYPE html>",
    '<html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Card</title></head><body>',
    '<form id="card-form">',
    '<input id="number" name="number" autocomplete="cc-number" inputmode="numeric" placeholder="Card number">',
    '<input id="expiry" name="expiry" autocomplete="cc-exp" placeholder="MM/YY">',
    '<input id="cvc" name="cvc" autocomplete="cc-csc" placeholder="CVC">',
    '<button type="submit">Pay</button>',
    "</form>",
    "<script>",
    `const KEY = ${JSON.stringify(key)};`,
    "async function charge() {",
    '  const body = JSON.stringify({ key: KEY, number: document.getElementById("number").value, expiry: document.getElementById("expiry").value, cvc: document.getElementById("cvc").value });',
    '  const response = await fetch("/charge", { method: "POST", headers: { "content-type": "application/json" }, body });',
    '  return response.json().catch(() => ({ status: "refused" }));',
    "}",
    // The frame's own button: a person pays here, and a code page is opened when the gateway asks for one.
    'document.getElementById("card-form").addEventListener("submit", async (event) => {',
    "  event.preventDefault();",
    "  const data = await charge();",
    '  if (data.status === "requires_action") { location.href = "/3ds?token=" + encodeURIComponent(data.token); return; }',
    '  parent.postMessage({ type: "meyar-gateway", status: data.status, token: data.token || "" }, "*");',
    "});",
    // The store asks for a charge of what is typed, before it sends its form. Nothing typed: an error, and no charge.
    // A code page is not opened from here: the answer says so with no token, and the store sends nothing.
    'window.addEventListener("message", async (event) => {',
    '  if (event.source !== parent || !event.data || event.data.type !== "meyar-charge") return;',
    '  const answer = (status, token) => parent.postMessage({ type: "meyar-gateway", status, token }, "*");',
    '  if (document.getElementById("number").value === "") { answer("error", ""); return; }',
    "  const data = await charge();",
    '  if (data.status === "requires_action") { answer("requires_action", ""); return; }',
    '  answer(data.status, data.token || "");',
    "});",
    "</script></body></html>",
  ].join("\n");
}

function codeHtml(token: string): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="en" dir="ltr"><head><meta charset="utf-8"><title>3-D Secure</title></head><body>',
    "<h1>Confirm the payment</h1>",
    '<form method="post" action="/3ds">',
    `<input type="hidden" name="token" value="${token}">`,
    '<input name="code" autocomplete="one-time-code" inputmode="numeric" placeholder="Code">',
    '<button type="submit">Confirm</button>',
    "</form></body></html>",
  ].join("");
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await readText(request);
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function readFormText(request: IncomingMessage): Promise<URLSearchParams> {
  return new URLSearchParams(await readText(request));
}

async function readText(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  sendText(response, status, "application/json; charset=utf-8", JSON.stringify(value));
}

function sendText(response: ServerResponse, status: number, type: string, text: string): void {
  response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  response.end(text);
}
