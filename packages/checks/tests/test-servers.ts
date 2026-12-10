import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export type Hit = {
  method: string;
  path: string;
  search: string;
  cookie: string | undefined;
  body: string;
};

export type Site = {
  origin: string;
  hits: Hit[];
  close(): Promise<void>;
};

export type SiteWithWebSocket = Site & {
  wsUpgrades: number;
  wsMessages: string[];
  wsSocketClosed: Promise<boolean>;
};

export type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;

const HTML_HEADERS = { "content-type": "text/html; charset=utf-8" };

export function send(
  res: ServerResponse,
  status: number,
  headers: Record<string, string>,
  body: string,
): void {
  res.writeHead(status, headers);
  res.end(body);
}

export function html(res: ServerResponse, body: string): void {
  send(res, 200, HTML_HEADERS, `<!doctype html><html dir="rtl"><body>${body}</body></html>`);
}

export function redirect(res: ServerResponse, location: string): void {
  send(res, 302, { location }, "");
}

function decodeClientFrames(buf: Buffer): { opcode: number; text: string }[] {
  const frames: { opcode: number; text: string }[] = [];
  let offset = 0;
  while (buf.length - offset >= 6) {
    const opcode = buf.readUInt8(offset) & 0x0f;
    const length = buf.readUInt8(offset + 1) & 0x7f;
    const end = offset + 6 + length;
    if (buf.length < end) break;
    const mask = buf.subarray(offset + 2, offset + 6);
    const payload = buf.subarray(offset + 6, end);
    let text = "";
    if (opcode === 1 || opcode === 2) {
      const out = Buffer.alloc(length);
      for (let i = 0; i < length; i++) out[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
      text = out.toString("utf8");
    }
    frames.push({ opcode, text });
    offset = end;
  }
  return frames;
}

type WsState = {
  upgrades: number;
  messages: string[];
  resolveClosed: (() => void) | undefined;
};

function upgradeHandler(
  sockets: Set<Duplex>,
  state: WsState,
): (req: IncomingMessage, socket: Duplex) => void {
  return (_req, socket) => {
    const key = _req.headers["sec-websocket-key"];
    const accept = createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    state.upgrades += 1;
    sockets.add(socket);
    socket.on("data", (buf: Buffer) => {
      const frames = decodeClientFrames(buf);
      for (const frame of frames) {
        if (frame.text) state.messages.push(frame.text);
      }
      if (frames.some((f) => f.opcode === 8)) {
        socket.write(Buffer.from([0x88, 0x00]));
        socket.end();
      }
    });
    socket.on("close", () => {
      sockets.delete(socket);
      state.resolveClosed?.();
    });
    socket.on("error", () => socket.destroy());
  };
}

function listen(server: Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function closeServer(server: Server, sockets?: Set<Duplex>): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (sockets) for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

export async function startSite(handler: Handler): Promise<Site> {
  const hits: Hit[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      hits.push({
        method: req.method ?? "GET",
        path: url.pathname,
        search: url.search,
        cookie: req.headers.cookie,
        body,
      });
      handler(req, res, body);
    });
    req.on("error", () => res.destroy());
  });
  await listen(server);
  const port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    hits,
    close: () => closeServer(server),
  };
}

export async function startSiteWithWebSocket(handler: Handler): Promise<SiteWithWebSocket> {
  const hits: Hit[] = [];
  const sockets = new Set<Duplex>();
  const state: WsState = { upgrades: 0, messages: [], resolveClosed: undefined };
  const wsSocketClosed = new Promise<boolean>((resolve) => {
    state.resolveClosed = () => resolve(true);
  });
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      hits.push({
        method: req.method ?? "GET",
        path: url.pathname,
        search: url.search,
        cookie: req.headers.cookie,
        body,
      });
      handler(req, res, body);
    });
    req.on("error", () => res.destroy());
  });
  server.on("upgrade", upgradeHandler(sockets, state));
  await listen(server);
  const port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    hits,
    get wsUpgrades() {
      return state.upgrades;
    },
    get wsMessages() {
      return state.messages;
    },
    wsSocketClosed,
    close: () => closeServer(server, sockets),
  };
}

export async function startWsSite(): Promise<{
  origin: string;
  wsOrigin: string;
  wsUrl: string;
  upgrades: number;
  messages: string[];
  socketClosed: Promise<boolean>;
  close(): Promise<void>;
}> {
  const sockets = new Set<Duplex>();
  const state: WsState = { upgrades: 0, messages: [], resolveClosed: undefined };
  const socketClosed = new Promise<boolean>((resolve) => {
    state.resolveClosed = () => resolve(true);
  });
  const server: Server = createServer((_req, res) => {
    send(res, 426, {}, "upgrade required");
  });
  server.on("upgrade", upgradeHandler(sockets, state));
  await listen(server);
  const port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    wsOrigin: `ws://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
    get upgrades() {
      return state.upgrades;
    },
    get messages() {
      return state.messages;
    },
    socketClosed,
    close: () => closeServer(server, sockets),
  };
}
