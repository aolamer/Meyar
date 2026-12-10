import fs from "node:fs";
import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isEvidencePath } from "../report/files.js";
import { cardOrder, heatFor, RUN_COLOURS, runLines } from "./layout.js";
import { APP_CSS, INDEX_HTML } from "./page.js";
import { diffRuns, evidenceFile, type Run, runDetail, runSummaries } from "./runs.js";

/** The scheme of this machine's own addresses, kept apart so the page's text names no other address. */
const SCHEME = "http";
const MAX_TARGET_LENGTH = 2000;
const RUN_ID = /^(0|[1-9][0-9]{0,8})$/u;
const MS_PER_MINUTE = 60_000;
// Node would answer a request with no Host header itself, without the defences; the Host rule answers it instead.
const SERVER_OPTIONS = { requireHostHeader: false };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};
const JSON_TYPE = "application/json; charset=utf-8";
const TEXT_TYPE = "text/plain; charset=utf-8";
const TEXT_REASON: Readonly<Record<number, string>> = {
  400: "Bad request.",
  403: "Forbidden.",
  404: "Not found.",
  415: "Unsupported media type.",
};
/** Shown when the compiled page script is missing; the page still starts, and the API works. */
const SCRIPT_NOT_BUILT =
  'document.getElementById("app").textContent = "The page script is not built. Run npm run build.";\n';

export interface DashboardOptions {
  readonly runs: readonly Run[];
  /** 1 to 65535; 0 (any free port) is allowed only here, for tests. */
  readonly port: number;
  /** Stop after this many minutes; null or absent: until close(). */
  readonly forMinutes?: number | null;
  readonly assets?: { indexHtml: string; appJs: string; appCss: string };
  /** Replaces setTimeout for tests; returns a function that cancels the timer. */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
}

export interface RunningDashboard {
  readonly port: number;
  /** "http://127.0.0.1:<port>/" */
  readonly address: string;
  /** Resolves once the server has closed, by close() or by the time limit. */
  readonly stopped: Promise<void>;
  close(): Promise<void>;
}

/** The port is taken or not allowed on loopback. The message names the port and nothing else. */
export class DashboardPortError extends Error {}

interface Assets {
  readonly indexHtml: string;
  readonly appJs: string;
  readonly appCss: string;
}

interface Context {
  readonly runs: readonly Run[];
  readonly assets: Assets;
  readonly hosts: ReadonlySet<string>;
  readonly origins: ReadonlySet<string>;
}

/** Starts the dashboard on loopback and returns once it is listening. */
export async function startDashboard(options: DashboardOptions): Promise<RunningDashboard> {
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new RangeError("The port is a whole number from 0 to 65535.");
  }
  const forMinutes = options.forMinutes ?? null;
  if (forMinutes !== null && !(forMinutes > 0)) {
    throw new RangeError("The time limit is a number of minutes above 0.");
  }
  const assets = options.assets ?? {
    indexHtml: INDEX_HTML,
    appJs: readPageScript(),
    appCss: APP_CSS,
  };
  const v4 = http.createServer(SERVER_OPTIONS);
  try {
    await listen(v4, "127.0.0.1", options.port);
  } catch (error) {
    if (isCode(error, "EADDRINUSE") || isCode(error, "EACCES")) {
      throw new DashboardPortError(portMessage(options.port));
    }
    throw error;
  }
  const port = listeningPort(v4);
  const ctx = contextFor(options.runs, assets, port);
  // The first server takes requests before the second is started, so its handlers go on now.
  attach(v4, ctx);
  const servers: Server[] = [v4];
  // IPv6 loopback is optional: where it is unavailable the dashboard carries on with IPv4 alone.
  const v6 = http.createServer(SERVER_OPTIONS);
  try {
    await listen(v6, "::1", port);
    attach(v6, ctx);
    servers.push(v6);
  } catch (error) {
    if (isCode(error, "EADDRINUSE") || isCode(error, "EACCES")) {
      await closeServer(v4);
      throw new DashboardPortError(portMessage(port));
    }
  }

  let closing: Promise<void> | null = null;
  let cancelTimer: (() => void) | null = null;
  let resolveStopped: () => void = () => {};
  const stopped = new Promise<void>((resolve) => {
    resolveStopped = resolve;
  });
  const close = (): Promise<void> => {
    closing ??= (async () => {
      cancelTimer?.();
      await Promise.all(servers.map(closeServer));
      resolveStopped();
    })();
    return closing;
  };
  if (forMinutes !== null) {
    const schedule = options.schedule ?? defaultSchedule;
    cancelTimer = schedule(() => {
      void close();
    }, forMinutes * MS_PER_MINUTE);
  }
  return { port, address: `${SCHEME}://127.0.0.1:${port}/`, stopped, close };
}

/** The page script the build compiled, read once; a stand-in line when it has not been built. */
function readPageScript(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, "ui", "app.js"),
    path.resolve(here, "..", "..", "dist", "dashboard", "ui", "app.js"),
  ];
  for (const file of candidates) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      // Not in this place; the next one is where a run from src/ finds it.
    }
  }
  return SCRIPT_NOT_BUILT;
}

/** Connects a server's request handling and its malformed-request answer to the dashboard. */
function attach(server: Server, ctx: Context): void {
  server.on("request", (req, res) => handle(ctx, req, res));
  server.on("clientError", (_error, socket) => {
    if (socket.writable) {
      socket.end(
        `HTTP/1.1 400 Bad Request\r\n${securityLines()}Content-Length: 0\r\nConnection: close\r\n\r\n`,
      );
    } else {
      socket.destroy();
    }
  });
}

function contextFor(runs: readonly Run[], assets: Assets, port: number): Context {
  const localhost = ["127.0.0.1", "localhost", "[::1]"];
  return {
    runs,
    assets,
    hosts: new Set(localhost.map((name) => `${name}:${port}`.toLowerCase())),
    origins: new Set(localhost.map((name) => new URL(`${SCHEME}://${name}:${port}/`).origin)),
  };
}

function portMessage(port: number): string {
  return `Port ${port} is already in use or is not allowed. Choose another with --port.`;
}

function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      resolve();
    });
  });
}

function listeningPort(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The dashboard is not listening on a port.");
  }
  return address.port;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

function defaultSchedule(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
}

function securityLines(): string {
  return Object.entries(SECURITY_HEADERS)
    .map(([name, value]) => `${name}: ${value}\r\n`)
    .join("");
}

/** The Host header must name this machine with the dashboard's own port; anything else is refused. */
function hostAllowed(req: IncomingMessage, ctx: Context): boolean {
  const host = req.headers.host;
  return typeof host === "string" && ctx.hosts.has(host.toLowerCase());
}

/** An Origin or Referer from another site is refused; a request with neither is allowed. */
function originAllowed(req: IncomingMessage, ctx: Context): boolean {
  for (const name of ["origin", "referer"] as const) {
    const value = req.headers[name];
    if (value === undefined) continue;
    if (typeof value !== "string") return false;
    const origin = originOf(value);
    if (origin === null || !ctx.origins.has(origin)) return false;
  }
  return true;
}

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** Sends a response with the security headers; a HEAD request gets the headers of the GET and no body. */
function write(
  res: ServerResponse,
  head: boolean,
  status: number,
  headers: Record<string, string>,
  body: Buffer,
): void {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers, "Content-Length": String(body.length) });
  if (head) res.end();
  else res.end(body);
}

function refuse(res: ServerResponse, head: boolean, status: number): void {
  write(
    res,
    head,
    status,
    { "Content-Type": TEXT_TYPE },
    Buffer.from(TEXT_REASON[status] ?? "", "utf8"),
  );
}

function json(res: ServerResponse, head: boolean, value: unknown): void {
  write(res, head, 200, { "Content-Type": JSON_TYPE }, Buffer.from(JSON.stringify(value), "utf8"));
}

function handle(ctx: Context, req: IncomingMessage, res: ServerResponse): void {
  const head = req.method === "HEAD";
  if (!hostAllowed(req, ctx) || !originAllowed(req, ctx)) {
    refuse(res, head, 403);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    write(res, false, 405, { Allow: "GET, HEAD" }, Buffer.alloc(0));
    return;
  }
  answer(ctx, req.url ?? "", res, head).catch(() => {
    if (res.headersSent) res.destroy();
    else refuse(res, head, 404);
  });
}

/** The run with this index, or undefined when the text is not a plain index or names no run. */
function runAt(ctx: Context, text: string | undefined): Run | undefined {
  if (text === undefined || !RUN_ID.test(text)) return undefined;
  return ctx.runs[Number(text)];
}

async function answer(
  ctx: Context,
  target: string,
  res: ServerResponse,
  head: boolean,
): Promise<void> {
  if (target.length > MAX_TARGET_LENGTH) return refuse(res, head, 400);
  // An encoded slash or backslash could hide a folder change; a dot-dot or NUL is refused in any encoding.
  if (/%2f|%5c|\\/iu.test(target)) return refuse(res, head, 400);
  let decoded: string;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    return refuse(res, head, 400);
  }
  if (decoded.includes("..") || decoded.includes("\\") || decoded.includes("\0")) {
    return refuse(res, head, 400);
  }

  const cut = target.indexOf("?");
  const route = cut === -1 ? target : target.slice(0, cut);
  const query = new URLSearchParams(cut === -1 ? "" : target.slice(cut + 1));
  const parts = route.split("/");

  if (route === "/") {
    return write(
      res,
      head,
      200,
      { "Content-Type": "text/html; charset=utf-8" },
      Buffer.from(ctx.assets.indexHtml, "utf8"),
    );
  }
  if (route === "/app.js") {
    return write(
      res,
      head,
      200,
      { "Content-Type": "text/javascript; charset=utf-8" },
      Buffer.from(ctx.assets.appJs, "utf8"),
    );
  }
  if (route === "/app.css") {
    return write(
      res,
      head,
      200,
      { "Content-Type": "text/css; charset=utf-8" },
      Buffer.from(ctx.assets.appCss, "utf8"),
    );
  }
  if (route === "/api/runs") return json(res, head, runSummaries(ctx.runs));
  if (route === "/api/diff") {
    const a = runAt(ctx, query.get("a") ?? undefined);
    const b = runAt(ctx, query.get("b") ?? undefined);
    if (a === undefined || b === undefined) {
      return refuse(res, head, isPlainId(query.get("a")) && isPlainId(query.get("b")) ? 404 : 400);
    }
    return json(res, head, diffRuns(a, b));
  }
  if (route === "/api/layout") return layout(ctx, query.get("runs") ?? "", res, head);
  if (parts.length === 4 && parts[1] === "api" && parts[2] === "run") {
    const run = runAt(ctx, parts[3]);
    return run === undefined ? refuse(res, head, 404) : json(res, head, runDetail(run));
  }
  if (parts[1] === "file" && parts[3] === "evidence" && parts.length >= 5) {
    return evidence(runAt(ctx, parts[2]), parts.slice(4).join("/"), res, head);
  }
  return refuse(res, head, 404);
}

function isPlainId(text: string | null): boolean {
  return text !== null && RUN_ID.test(text);
}

/** The map of one or two runs: the cards, the line of each run, the heat of each card, and the palette. */
function layout(ctx: Context, list: string, res: ServerResponse, head: boolean): void {
  const texts = list.split(",");
  if (!texts.every((text) => RUN_ID.test(text))) {
    refuse(res, head, 400);
    return;
  }
  const chosen: Run[] = [];
  for (const text of texts) {
    const run = runAt(ctx, text);
    if (run === undefined || texts.length > 2) {
      refuse(res, head, 404);
      return;
    }
    chosen.push(run);
  }
  const records = chosen.map((run) => run.folder.path);
  const cards = cardOrder(records);
  json(res, head, {
    cards,
    lines: runLines(records, cards),
    heat: cards.map((card) => heatFor(card, records)),
    colours: [...RUN_COLOURS],
  });
}

/** One evidence picture, streamed; only a PNG or a JPEG is sent, whatever the file is called. */
async function evidence(
  run: Run | undefined,
  name: string,
  res: ServerResponse,
  head: boolean,
): Promise<void> {
  if (run === undefined) return refuse(res, head, 404);
  let file: string;
  try {
    file = `evidence/${decodeURIComponent(name)}`;
  } catch {
    return refuse(res, head, 400);
  }
  if (!isEvidencePath(file)) return refuse(res, head, 400);
  const absolute = evidenceFile(run, file);
  if (absolute === null) return refuse(res, head, 404);
  const stat = await fs.promises.stat(absolute);
  if (!stat.isFile()) return refuse(res, head, 404);
  const type = await pictureType(absolute);
  if (type === null) return refuse(res, head, 415);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    "Content-Type": type,
    "Content-Length": String(stat.size),
  });
  if (head) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(absolute);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

/** The picture type from the first bytes of the file, or null when it is neither a PNG nor a JPEG. */
async function pictureType(file: string): Promise<string | null> {
  const handle = await fs.promises.open(file, "r");
  try {
    const buffer = Buffer.alloc(8);
    const { bytesRead } = await handle.read(buffer, 0, 8, 0);
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "image/png";
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    return null;
  } finally {
    await handle.close();
  }
}
