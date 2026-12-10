import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { pathToFileURL } from "node:url";
import {
  type BrowserContext,
  type CDPSession,
  chromium,
  type Page,
  type WebSocketRoute,
} from "playwright";
import { describe, expect, it } from "vitest";

const TEST_TIMEOUT = 30_000;
const SETTLE_MS = 700;

type Hit = {
  method: string;
  path: string;
  search: string;
  cookie: string | undefined;
  body: string;
};

type Site = {
  origin: string;
  hits: Hit[];
  close(): Promise<void>;
};

type WsSite = {
  origin: string;
  wsOrigin: string;
  wsUrl: string;
  upgrades: number;
  messages: string[];
  socketClosed: Promise<boolean>;
  close(): Promise<void>;
};

type Sites = { site: Site; other: Site; ws: WsSite };

type RouteHandler = (req: IncomingMessage, res: ServerResponse, body: string, sites: Sites) => void;

const HTML_HEADERS = { "content-type": "text/html; charset=utf-8" };

function send(
  res: ServerResponse,
  status: number,
  headers: Record<string, string>,
  body: string,
): void {
  res.writeHead(status, headers);
  res.end(body);
}

function html(res: ServerResponse, body: string): void {
  send(res, 200, HTML_HEADERS, `<!doctype html><html dir="rtl"><body>${body}</body></html>`);
}

function redirect(
  res: ServerResponse,
  location: string,
  extraHeaders: Record<string, string> = {},
): void {
  send(res, 302, { location, ...extraHeaders }, "");
}

async function startSite(
  handler: RouteHandler,
  sitesRef: { sites: Sites | undefined },
): Promise<Site> {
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
      if (sitesRef.sites) handler(req, res, body, sitesRef.sites);
      else send(res, 500, {}, "servers not ready");
    });
    req.on("error", () => res.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    hits,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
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

async function startWsSite(): Promise<WsSite> {
  const state = {
    upgrades: 0,
    messages: [] as string[],
    resolveClosed: undefined as undefined | (() => void),
  };
  const sockets = new Set<Duplex>();
  const socketClosed = new Promise<boolean>((resolve) => {
    state.resolveClosed = () => resolve(true);
  });
  const server: Server = createServer((_req, res) => {
    send(res, 426, {}, "upgrade required");
  });
  server.on("upgrade", (_req, socket) => {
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
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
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
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function run(
  handlers: { site: RouteHandler; other?: RouteHandler },
  fn: (tools: { page: Page; context: BrowserContext; sites: Sites }) => Promise<void>,
): Promise<void> {
  const sitesRef: { sites: Sites | undefined } = { sites: undefined };
  const site = await startSite(handlers.site, sitesRef);
  const other = await startSite(
    handlers.other ?? ((_req, res) => html(res, "<p>other site home</p>")),
    sitesRef,
  );
  const ws = await startWsSite();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    sitesRef.sites = { site, other, ws };
    await fn({ page, context, sites: sitesRef.sites });
  } finally {
    await browser.close();
    await site.close();
    await other.close();
    await ws.close();
  }
}

type RouteLog = { seen: string[]; refused: string[] };

async function onlySameOrigin(context: BrowserContext, site: Site): Promise<RouteLog> {
  const log: RouteLog = { seen: [], refused: [] };
  await context.route("**/*", (route) => {
    const url = route.request().url();
    log.seen.push(url);
    if (new URL(url).origin === site.origin) {
      void route.continue();
      return;
    }
    log.refused.push(url);
    void route.abort();
  });
  return log;
}

async function installRedirectGuard(
  context: BrowserContext,
  page: Page,
  site: Site,
): Promise<CDPSession> {
  const inSite = (href: string) => new URL(href).origin === site.origin;
  const cdp = await context.newCDPSession(page);
  cdp.on("Fetch.requestPaused", async (e) => {
    const code = e.responseStatusCode;
    const h = (e.responseHeaders || []).find((x) => x.name.toLowerCase() === "location");
    if (
      code !== undefined &&
      code >= 300 &&
      code < 400 &&
      h &&
      !inSite(new URL(h.value, e.request.url).href)
    )
      return cdp.send("Fetch.failRequest", {
        requestId: e.requestId,
        errorReason: "BlockedByClient",
      });
    return cdp.send("Fetch.continueRequest", { requestId: e.requestId });
  });
  await cdp.send("Fetch.enable", {
    patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Response" }],
  });
  return cdp;
}

async function settle(ms = SETTLE_MS): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

type SnapshotRef = { role: string; name: string; ref: string };

function collectRefs(snapshot: string): SnapshotRef[] {
  const refs: SnapshotRef[] = [];
  for (const line of snapshot.split("\n")) {
    const ref = /\[ref=([^\]]+)\]/.exec(line);
    if (!ref) continue;
    const name = /"([^"]*)"/.exec(line);
    const role = /^\s*-\s+([A-Za-z_]+)/.exec(line);
    refs.push({ ref: ref[1] ?? "", name: name?.[1] ?? "", role: role?.[1] ?? "" });
  }
  return refs;
}

async function readBrowserFacts(): Promise<{ version: string; revision: string }> {
  const browser = await chromium.launch();
  try {
    const version = browser.version();
    const require = createRequire(import.meta.url);
    const packagePath = require.resolve("playwright-core/package.json");
    const browsersJson = JSON.parse(
      await readFile(new URL("browsers.json", pathToFileURL(packagePath)), "utf8"),
    ) as { browsers: { name: string; revision: string }[] };
    const shell = browsersJson.browsers.find((b) => b.name === "chromium-headless-shell");
    return { version, revision: shell?.revision ?? "unknown" };
  } finally {
    await browser.close();
  }
}

describe("browser assumption proofs", () => {
  it("records the browser version and Chromium revision these proofs ran on", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const facts = await readBrowserFacts();
    expect(facts.version).toMatch(/^\d+\./);
    console.info(
      `browser-assumptions proofs ran on Chromium ${facts.version}, headless shell revision ${facts.revision}`,
    );
  });

  it("E1: the other site is reached although context.route only continues same-origin requests", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/") return html(res, `<a href="/redirect">اذهب</a>`);
          if (path === "/redirect") return redirect(res, `${sites.other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
        other: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.other.origin).pathname;
          if (path === "/hit") return html(res, "<p>other site hit page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        const log = await onlySameOrigin(context, sites.site);
        await page.goto(`${sites.site.origin}/`);
        await page.click("a");
        await page.waitForURL(`${sites.other.origin}/hit`);
        expect(sites.other.hits.map((h) => `${h.method} ${h.path}`)).toEqual(["GET /hit"]);
        expect(log.refused).toEqual([]);
        expect(log.seen.some((url) => new URL(url).origin === sites.other.origin)).toBe(false);
      },
    );
  });

  it("E2a: with the CDP guard the other site receives nothing after a single off-site redirect", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/redirect") return redirect(res, `${sites.other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        const log = await onlySameOrigin(context, sites.site);
        await installRedirectGuard(context, page, sites.site);
        const error = await page.goto(`${sites.site.origin}/redirect`).then(
          () => undefined,
          (e: unknown) => e,
        );
        await settle();
        expect(sites.other.hits).toEqual([]);
        expect(sites.site.hits.map((h) => h.path)).toEqual(["/redirect"]);
        expect(error).toBeTruthy();
        expect(log.refused.some((url) => new URL(url).origin === sites.other.origin)).toBe(false);
      },
    );
  });

  it("E2b: with the CDP guard the other site receives nothing after a two-hop redirect chain", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/hop1") return redirect(res, `${sites.site.origin}/hop2`);
          if (path === "/hop2") return redirect(res, `${sites.other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        const log = await onlySameOrigin(context, sites.site);
        await installRedirectGuard(context, page, sites.site);
        const error = await page.goto(`${sites.site.origin}/hop1`).then(
          () => undefined,
          (e: unknown) => e,
        );
        await settle();
        expect(sites.other.hits).toEqual([]);
        expect(sites.site.hits.map((h) => h.path)).toEqual(["/hop1", "/hop2"]);
        expect(error).toBeTruthy();
        expect(log.refused.some((url) => new URL(url).origin === sites.other.origin)).toBe(false);
      },
    );
  });

  it("E2c: with the CDP guard the other site receives nothing when a 307 answers a form POST", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/form") {
            return html(
              res,
              `<form method="post" action="/post307"><input name="item" value="cart-item"><button type="submit">إرسال</button></form>`,
            );
          }
          if (path === "/post307") {
            expect(body).toContain("cart-item");
            return send(res, 307, { location: `${sites.other.origin}/hit` }, "");
          }
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        const log = await onlySameOrigin(context, sites.site);
        await installRedirectGuard(context, page, sites.site);
        await page.goto(`${sites.site.origin}/form`);
        await page.click("button[type=submit]").catch(() => undefined);
        await settle();
        expect(sites.other.hits).toEqual([]);
        expect(
          sites.site.hits.some(
            (h) => h.method === "POST" && h.path === "/post307" && h.body.includes("cart-item"),
          ),
        ).toBe(true);
        expect(log.refused.some((url) => new URL(url).origin === sites.other.origin)).toBe(false);
      },
    );
  });

  it("E3: in-site redirects keep the URL and cookies while the guard is on", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/start")
            return redirect(res, `${sites.site.origin}/final`, { "set-cookie": "shop=1; Path=/" });
          if (path === "/final") return html(res, "<p>final page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        await installRedirectGuard(context, page, sites.site);
        await page.goto(`${sites.site.origin}/start`);
        expect(page.url()).toBe(`${sites.site.origin}/final`);
        expect(await page.getByText("final page").isVisible()).toBe(true);
        const finalHit = sites.site.hits.find((h) => h.path === "/final");
        expect(finalHit?.cookie).toContain("shop=1");
        expect(await page.evaluate(() => document.cookie)).toContain("shop=1");
      },
    );
  });

  it("E3: an in-site 307 keeps the POST method and body while the guard is on", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/form") {
            return html(
              res,
              `<form method="post" action="/submit307"><input name="item" value="cart-item"><button type="submit">إرسال</button></form>`,
            );
          }
          if (path === "/submit307") return send(res, 307, { location: "/resubmit" }, "");
          if (path === "/resubmit") return html(res, "<p>resubmit page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        await installRedirectGuard(context, page, sites.site);
        await page.goto(`${sites.site.origin}/form`);
        await page.click("button[type=submit]");
        await page.waitForURL(`${sites.site.origin}/resubmit`);
        expect(await page.getByText("resubmit page").isVisible()).toBe(true);
        expect(
          sites.site.hits.some(
            (h) => h.method === "POST" && h.path === "/resubmit" && h.body.includes("cart-item"),
          ),
        ).toBe(true);
      },
    );
  });

  it("E4: ariaSnapshot mode ai gives refs and getByRef fills fields, including in a cross-origin iframe", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/") {
            return html(
              res,
              `<label>حقل البحث <input id="q" type="text"></label><iframe title="إطار الدفع" src="${sites.other.origin}/frame"></iframe>`,
            );
          }
          return send(res, 404, {}, "not found");
        },
        other: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.other.origin).pathname;
          if (path === "/frame") {
            return html(
              res,
              `<form method="get" action="/frame-echo"><label>اسم حامل البطاقة <input name="name" type="text"></label><button type="submit">أرسل</button></form>`,
            );
          }
          if (path === "/frame-echo") return html(res, "<p>echo page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, sites }) => {
        await page.goto(`${sites.site.origin}/`);
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const refs = collectRefs(snapshot);
        expect(refs.length).toBeGreaterThanOrEqual(3);
        const searchField = refs.find((r) => r.name === "حقل البحث");
        const frameField = refs.find((r) => r.name === "اسم حامل البطاقة");
        const frameButton = refs.find((r) => r.name === "أرسل");
        expect(searchField?.ref).toMatch(/^e\d/);
        expect(frameField?.ref).toMatch(/^f\d/);
        expect(frameButton?.ref).toMatch(/^f\d/);
        await page.getByRef(searchField?.ref ?? "").fill("قيمة البحث");
        await page.getByRef(frameField?.ref ?? "").fill("frame-value");
        const echoResponse = page.waitForResponse((r) =>
          r.url().startsWith(`${sites.other.origin}/frame-echo`),
        );
        await page.getByRef(frameButton?.ref ?? "").click();
        await echoResponse;
        expect(await page.getByRef(searchField?.ref ?? "").inputValue()).toBe("قيمة البحث");
        const echo = sites.other.hits.find((h) => h.path === "/frame-echo");
        expect(echo?.search).toContain("frame-value");
      },
    );
  });

  it("E5: a route filter refusing non-GET stops a form POST, keepalive fetch and sendBeacon", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/") {
            return html(
              res,
              `<form id="post-form" method="post" action="/form-post"><button type="submit">أرسل النموذج</button></form>
                 <button id="keepalive" onclick="fetch('/keepalive', {method:'POST', body:'ka', keepalive:true}).catch(() => {})">fetch</button>
                 <button id="beacon" onclick="navigator.sendBeacon('/beacon', 'beacon-data')">beacon</button>`,
            );
          }
          return send(res, 200, HTML_HEADERS, "received");
        },
      },
      async ({ page, context, sites }) => {
        const log: RouteLog = { seen: [], refused: [] };
        await context.route("**/*", (route) => {
          const url = route.request().url();
          log.seen.push(url);
          if (route.request().method() === "GET") {
            void route.continue();
            return;
          }
          log.refused.push(url);
          void route.abort();
        });
        await page.goto(`${sites.site.origin}/`);
        page.setDefaultTimeout(8000);
        await page.evaluate(() => {
          void fetch("/keepalive", { method: "POST", body: "ka", keepalive: true }).catch(
            () => undefined,
          );
          navigator.sendBeacon("/beacon", "beacon-data");
        });
        await settle();
        await page.goto(`${sites.site.origin}/`);
        await page.click("#post-form button").catch(() => undefined);
        await settle();
        expect(sites.site.hits.every((h) => h.method === "GET")).toBe(true);
        expect(sites.site.hits.every((h) => h.path === "/")).toBe(true);
        expect(log.refused.map((url) => new URL(url).pathname).sort()).toEqual([
          "/beacon",
          "/form-post",
          "/keepalive",
        ]);
      },
    );
  });

  it("E6: window.open to the other server is seen by context.route and refused", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/") {
            return html(
              res,
              `<button id="pop" onclick="window.open('${sites.other.origin}/popup')">افتح</button>`,
            );
          }
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        const log = await onlySameOrigin(context, sites.site);
        await page.goto(`${sites.site.origin}/`);
        await page.click("#pop");
        await settle();
        expect(sites.other.hits).toEqual([]);
        expect(log.seen).toContain(`${sites.other.origin}/popup`);
        expect(log.refused).toContain(`${sites.other.origin}/popup`);
      },
    );
  });

  it("WebSocket: context.routeWebSocket can refuse a WebSocket so the server never sees the upgrade", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/") {
            return html(
              res,
              `<script>
                   const ws = new WebSocket('${sites.ws.wsUrl}');
                   ws.onopen = () => { window.wsOpen = true; };
                   ws.onclose = () => { window.wsClosed = true; };
                   ws.onerror = () => { window.wsError = true; };
                 </script><p>ws page</p>`,
            );
          }
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        await context.routeWebSocket(
          (url) => url.origin === sites.ws.wsOrigin,
          (ws: WebSocketRoute) => {
            void ws.close({ code: 1008, reason: "refused" });
          },
        );
        await page.goto(`${sites.site.origin}/`);
        await page.waitForFunction(
          () => (window as { wsClosed?: boolean }).wsClosed === true,
          undefined,
          {
            timeout: 10_000,
          },
        );
        await settle();
        expect(sites.ws.upgrades).toBe(0);
        expect(sites.ws.messages).toEqual([]);
      },
    );
  });

  it("WebSocket: context.routeWebSocket can close a WebSocket that is already open and connected", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    let serverSide: WebSocketRoute | undefined;
    await run(
      {
        site: (req, res, _body, sites) => {
          const path = new URL(req.url ?? "/", sites.site.origin).pathname;
          if (path === "/") {
            return html(
              res,
              `<script>
                   const ws = new WebSocket('${sites.ws.wsUrl}');
                   ws.onopen = () => { window.wsOpen = true; ws.send('ping'); };
                   ws.onclose = () => { window.wsClosed = true; };
                 </script><p>ws page</p>`,
            );
          }
          return send(res, 404, {}, "not found");
        },
      },
      async ({ page, context, sites }) => {
        await context.routeWebSocket(
          (url) => url.origin === sites.ws.wsOrigin,
          (ws) => {
            serverSide = ws.connectToServer();
          },
        );
        await page.goto(`${sites.site.origin}/`);
        await page.waitForFunction(
          () => (window as { wsOpen?: boolean }).wsOpen === true,
          undefined,
          {
            timeout: 10_000,
          },
        );
        await settle(2000);
        expect(sites.ws.messages).toContain("ping");
        expect(sites.ws.upgrades).toBe(1);
        await serverSide?.close();
        const closed = await Promise.race([sites.ws.socketClosed, settle(3000).then(() => false)]);
        expect(closed, "server socket was not closed by the guard").toBe(true);
      },
    );
  });
});
