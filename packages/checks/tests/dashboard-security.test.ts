import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RUN_COLOURS } from "../src/dashboard/layout.js";
import { loadRuns, type Run } from "../src/dashboard/runs.js";
import {
  DashboardPortError,
  type RunningDashboard,
  startDashboard,
} from "../src/dashboard/server.js";

const GOLDEN = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const ASSETS = {
  indexHtml: '<!doctype html><html><body><main id="app"></main></body></html>',
  appJs: "/* page script */",
  appCss: "main { display: block; }",
};

const PATH_RECORD = {
  version: "1.0",
  platform: "web",
  startedAt: "2026-12-07T05:40:00.000Z",
  screens: [
    {
      id: "s1",
      scenario: "arabic-pages",
      page: "home",
      picture: "evidence/screen-1.png",
      size: { width: 2, height: 2 },
      contactTyped: false,
    },
  ],
  presses: [
    {
      screen: "s1",
      step: 0,
      verb: "add_to_cart",
      element: "cart.add",
      x: 0.81,
      y: 0.64,
      outcome: "done",
    },
  ],
};

const PNG_BYTES = PNG.sync.write(new PNG({ width: 2, height: 2 }));
const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

let root: string;
let runs: Run[];
let server: RunningDashboard;
let port: number;

/** A report folder with a report, a picture, a JPEG, a file that is not a picture, and a path record. */
function makeFolder(name: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  fs.copyFileSync(GOLDEN, path.join(dir, "report.json"));
  fs.writeFileSync(path.join(dir, "evidence", "screen-1.png"), PNG_BYTES);
  fs.writeFileSync(path.join(dir, "evidence", "screen-2.jpg"), JPEG_BYTES);
  fs.writeFileSync(path.join(dir, "evidence", "notes.txt"), "not a picture");
  fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(PATH_RECORD));
  return dir;
}

/** Every file of a folder with its bytes, so a test can show that nothing changed. */
function snapshot(dir: string): string {
  const parts: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs
      .readdirSync(current, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else parts.push(`${path.relative(dir, full)}=${fs.readFileSync(full).toString("base64")}`);
    }
  };
  walk(dir);
  return parts.join("\n");
}

function expectSecurityHeaders(reply: Reply): void {
  expect(reply.headers["content-security-policy"]).toBe(CSP);
  expect(reply.headers["x-content-type-options"]).toBe("nosniff");
  expect(reply.headers["cache-control"]).toBe("no-store");
  expect(reply.headers["referrer-policy"]).toBe("no-referrer");
}

function exchange(options: {
  method?: string;
  path: string;
  headers?: Record<string, string>;
}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "GET",
        path: options.path,
        agent: false,
        headers: { host: `127.0.0.1:${port}`, ...options.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** Every reply in these tests goes through here, so the four headers are checked on each one. */
async function send(options: {
  method?: string;
  path: string;
  headers?: Record<string, string>;
}): Promise<Reply> {
  const reply = await exchange(options);
  expectSecurityHeaders(reply);
  return reply;
}

function json(reply: Reply): unknown {
  return JSON.parse(reply.body.toString("utf8"));
}

/** Writes raw bytes to the port and returns everything the server answers before it closes. */
function raw(text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => socket.write(text));
    const chunks: Buffer[] = [];
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.on("end", () => resolve(Buffer.concat(chunks).toString("latin1")));
    socket.on("error", reject);
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error("no answer"));
    });
  });
}

/** The error code of a connection attempt, or null when it connects. */
function connectCode(host: string, target: number): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = net.connect(target, host);
    socket.on("connect", () => {
      socket.destroy();
      resolve(null);
    });
    socket.on("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? "error"));
  });
}

const LAN_ADDRESSES = Object.values(os.networkInterfaces())
  .flatMap((list) => list ?? [])
  .filter((info) => info.family === "IPv4" && !info.internal)
  .map((info) => info.address);

const ROUTES = [
  "/",
  "/app.js",
  "/app.css",
  "/api/runs",
  "/api/run/0",
  "/file/0/evidence/screen-1.png",
  "/api/diff?a=0&b=1",
  "/api/layout?runs=0",
];

// Each row is a request target and the status it must get. None of them may reach a file outside the folder.
const HOSTILE: [string, number][] = [
  ["/api/run/..", 400],
  ["/api/run/%2e%2e", 400],
  ["/%2e%2e/report.json", 400],
  ["/%2E%2E/", 400],
  ["/api/run/0/../0", 400],
  ["/file/0/evidence/../report.json", 400],
  ["/file/0/evidence/..%2freport.json", 400],
  ["/file/0/evidence/%2e%2e%2freport.json", 400],
  ["/file/0/evidence/..%5creport.json", 400],
  ["/file/0/evidence/a%5cb.png", 400],
  ["/file/0/evidence/a%2Fb.png", 400],
  ["/file/0/evidence/a%2fb.png", 400],
  ["/api/run/0\\..\\..", 400],
  ["/file/0/evidence/sub/screen-1.png", 400],
  ["/file/0/evidence/screen-1.png%00", 400],
  ["/file/0/evidence/screen%00.png", 400],
  ["/file/0/evidence/.hidden.png", 400],
  ["/file/0/evidence/", 400],
  [`/file/0/evidence/${"a".repeat(130)}.png`, 400],
  [`/api/runs?x=${"a".repeat(2000)}`, 400],
  ["/api//runs", 404],
  [`/${"a/".repeat(300)}`, 404],
  ["/api/run/01", 404],
  ["/api/run/-1", 404],
  ["/api/run/1.5", 404],
  ["/api/run/abc", 404],
  ["/api/run/%31", 404],
  ["/api/run/0x1", 404],
  ["/api/run/99", 404],
  ["/api/run/0/", 404],
  ["/api/run/0/extra", 404],
  ["/file/01/evidence/screen-1.png", 404],
  ["/file/99/evidence/screen-1.png", 404],
  ["/file/0/evidence/missing.png", 404],
  ["/index.html", 404],
  ["/api/unknown", 404],
];

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-security-"));
  runs = await loadRuns([makeFolder("first"), makeFolder("second")]);
  server = await startDashboard({ runs, port: 0, assets: ASSETS });
  port = Number(new URL(server.address).port);
});

afterEach(async () => {
  await server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the Host and Origin checks", () => {
  it("accepts the three names of this machine, with the real port", async () => {
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]) {
      expect((await send({ path: "/api/runs", headers: { host } })).status, host).toBe(200);
    }
  });

  it("accepts the host name in any letter case", async () => {
    const reply = await send({ path: "/api/runs", headers: { host: `LOCALHOST:${port}` } });
    expect(reply.status).toBe(200);
  });

  it.each([
    ["another name", `evil.example:${port}`],
    ["the wrong port", `127.0.0.1:${port + 1}`],
    ["no port", "127.0.0.1"],
    ["a name that ends in localhost", `evil.localhost:${port}`],
  ])("refuses a Host header with %s with 403 and no detail", async (_label, host) => {
    const reply = await send({ path: "/api/runs", headers: { host } });
    expect(reply.status).toBe(403);
    expect(reply.body.toString("utf8")).not.toContain("evil");
  });

  it("refuses a request with no Host header at all", async () => {
    const answer = await raw(`GET /api/runs HTTP/1.1\r\nConnection: close\r\n\r\n`);
    expect(answer.startsWith("HTTP/1.1 403")).toBe(true);
    expect(answer.toLowerCase()).toContain(`content-security-policy: ${CSP}`);
  });

  it("refuses an Origin from another site, and the null origin", async () => {
    for (const origin of ["http://evil.example", "null", `http://127.0.0.1:${port + 1}`]) {
      expect((await send({ path: "/api/runs", headers: { origin } })).status, origin).toBe(403);
    }
  });

  it("accepts an Origin from this machine's own names", async () => {
    for (const origin of [`http://127.0.0.1:${port}`, `http://localhost:${port}`]) {
      expect((await send({ path: "/api/runs", headers: { origin } })).status, origin).toBe(200);
    }
  });

  it("refuses a Referer from another site and accepts one from this machine", async () => {
    const refused = await send({ path: "/", headers: { referer: "http://evil.example/page" } });
    expect(refused.status).toBe(403);
    const accepted = await send({
      path: "/api/runs",
      headers: { referer: `http://127.0.0.1:${port}/some/page` },
    });
    expect(accepted.status).toBe(200);
  });

  it("refuses when either header is foreign, even if the other is this machine's", async () => {
    const reply = await send({
      path: "/api/runs",
      headers: { origin: `http://127.0.0.1:${port}`, referer: "http://evil.example/" },
    });
    expect(reply.status).toBe(403);
  });

  it("allows a request with neither Origin nor Referer", async () => {
    expect((await send({ path: "/api/runs" })).status).toBe(200);
  });
});

describe("the response headers", () => {
  it("carries the four headers on the page, the script, the style and the API", async () => {
    for (const target of ["/", "/app.js", "/app.css", "/api/runs"]) {
      const reply = await send({ path: target });
      expect(reply.status, target).toBe(200);
      expectSecurityHeaders(reply);
    }
  });

  it("serves the page, the script and the style with their own types", async () => {
    expect((await send({ path: "/" })).headers["content-type"]).toBe("text/html; charset=utf-8");
    expect((await send({ path: "/app.js" })).headers["content-type"]).toBe(
      "text/javascript; charset=utf-8",
    );
    expect((await send({ path: "/app.css" })).headers["content-type"]).toBe(
      "text/css; charset=utf-8",
    );
  });

  it("answers JSON as UTF-8 JSON", async () => {
    expect((await send({ path: "/api/runs" })).headers["content-type"]).toBe(
      "application/json; charset=utf-8",
    );
  });

  it("carries the headers on refusals too", async () => {
    await send({ path: "/api/run/99" });
    await send({ path: "/api/run/..", headers: {} });
    await send({ path: "/", method: "POST" });
    await send({ path: "/", headers: { host: "evil.example" } });
  });
});

describe("the paths", () => {
  it.each(HOSTILE)("answers %s with %i", async (target, status) => {
    const reply = await send({ path: target });
    expect(reply.status).toBe(status);
  });

  it("answers the routes that exist", async () => {
    for (const target of ROUTES) {
      expect((await send({ path: target })).status, target).toBe(200);
    }
  });

  it("answers a malformed request with 400 and the same headers", async () => {
    const answer = await raw("NOT A REQUEST AT ALL\r\n\r\n");
    expect(answer.startsWith("HTTP/1.1 400")).toBe(true);
    expect(answer.toLowerCase()).toContain(`content-security-policy: ${CSP}`);
  });

  it("answers a URL of exactly 2000 characters, and refuses one of 2001", async () => {
    const pad = (length: number): string => `/api/runs?x=${"a".repeat(length - 12)}`;
    expect((await send({ path: pad(2000) })).status).toBe(200);
    expect((await send({ path: pad(2001) })).status).toBe(400);
  });
});

describe("only GET and HEAD", () => {
  it("answers HEAD with the headers of GET and no body", async () => {
    const get = await send({ path: "/api/runs" });
    const head = await send({ method: "HEAD", path: "/api/runs" });
    expect(head.status).toBe(200);
    expect(head.body.length).toBe(0);
    expect(head.headers["content-type"]).toBe(get.headers["content-type"]);
    expect(head.headers["content-length"]).toBe(String(get.body.length));
  });

  it("answers HEAD of a picture with its length and no body", async () => {
    const head = await send({ method: "HEAD", path: "/file/0/evidence/screen-1.png" });
    expect(head.status).toBe(200);
    expect(head.headers["content-type"]).toBe("image/png");
    expect(head.headers["content-length"]).toBe(String(PNG_BYTES.length));
    expect(head.body.length).toBe(0);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "answers %s to every route with 405, Allow, and an empty body",
    async (method) => {
      for (const target of ROUTES) {
        const reply = await send({ method, path: target });
        expect(reply.status, `${method} ${target}`).toBe(405);
        expect(reply.headers.allow, `${method} ${target}`).toBe("GET, HEAD");
        expect(reply.body.length, `${method} ${target}`).toBe(0);
      }
    },
  );

  it("changes no byte of the report folders when every write is tried", async () => {
    const before = snapshot(path.join(root, "first")) + snapshot(path.join(root, "second"));
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const target of ROUTES) await send({ method, path: target });
    }
    const after = snapshot(path.join(root, "first")) + snapshot(path.join(root, "second"));
    expect(after).toBe(before);
  });

  it("decides the method after the Host check", async () => {
    const reply = await send({ method: "POST", path: "/", headers: { host: "evil.example" } });
    expect(reply.status).toBe(403);
  });
});

describe("the ports", () => {
  it("refuses a port another server holds, names the port, and leaves that server working", async () => {
    const other = http.createServer((_req, res) => {
      res.end("other");
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", () => resolve()));
    try {
      const taken = (other.address() as net.AddressInfo).port;
      const started = startDashboard({ runs, port: taken, assets: ASSETS });
      await expect(started).rejects.toBeInstanceOf(DashboardPortError);
      await expect(started).rejects.toMatchObject({
        message: `Port ${taken} is already in use or is not allowed. Choose another with --port.`,
      });
      const answer = await fetch(`http://127.0.0.1:${taken}/`);
      expect(await answer.text()).toBe("other");
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });

  it("listens on loopback only: a non-loopback address refuses the same port", async () => {
    for (const address of LAN_ADDRESSES) {
      expect(await connectCode(address, port), address).toBe("ECONNREFUSED");
    }
  });

  it.skipIf(LAN_ADDRESSES.length === 0)("has a loopback address answer on the port", async () => {
    expect(await connectCode("127.0.0.1", port)).toBeNull();
  });
});

describe("stopping", () => {
  it("closes by itself when forMinutes is over, through the injected schedule", async () => {
    let fire: () => void = () => {};
    let delay = -1;
    let cancelled = false;
    const timed = await startDashboard({
      runs,
      port: 0,
      assets: ASSETS,
      forMinutes: 2,
      schedule: (fn, ms) => {
        fire = fn;
        delay = ms;
        return () => {
          cancelled = true;
        };
      },
    });
    expect(delay).toBe(2 * 60_000);
    expect(cancelled).toBe(false);
    fire();
    await expect(timed.stopped).resolves.toBeUndefined();
    await expect(timed.close()).resolves.toBeUndefined();
  });

  it("resolves stopped and tolerates a second close()", async () => {
    const running = await startDashboard({ runs, port: 0, assets: ASSETS });
    const stopped = running.stopped;
    await running.close();
    await running.close();
    await expect(stopped).resolves.toBeUndefined();
  });
});

describe("evidence", () => {
  it("serves a picture byte for byte with its type", async () => {
    const png = await send({ path: "/file/0/evidence/screen-1.png" });
    expect(png.status).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.body.equals(PNG_BYTES)).toBe(true);
    const jpeg = await send({ path: "/file/1/evidence/screen-2.jpg" });
    expect(jpeg.headers["content-type"]).toBe("image/jpeg");
    expect(jpeg.body.equals(JPEG_BYTES)).toBe(true);
  });

  it("answers 415 for a file under evidence/ that is not a picture", async () => {
    expect((await send({ path: "/file/0/evidence/notes.txt" })).status).toBe(415);
  });
});

describe("the layout and the diff", () => {
  it("answers one run and two runs with one heat entry per card and the palette", async () => {
    const one = json(await send({ path: "/api/layout?runs=0" })) as Record<string, unknown>;
    const cards = one.cards as unknown[];
    expect(cards.length).toBeGreaterThan(0);
    expect(one.heat as unknown[]).toHaveLength(cards.length);
    expect(one.lines as unknown[]).toHaveLength(1);
    expect(one.colours).toEqual([...RUN_COLOURS]);
    const two = json(await send({ path: "/api/layout?runs=0,1" })) as Record<string, unknown>;
    expect(two.lines as unknown[]).toHaveLength(2);
  });

  it("refuses more than two runs, an unknown run, and a run id that is not a number", async () => {
    expect((await send({ path: "/api/layout?runs=0,1,0" })).status).toBe(404);
    expect((await send({ path: "/api/layout?runs=9" })).status).toBe(404);
    expect((await send({ path: "/api/layout?runs=0,9" })).status).toBe(404);
    expect((await send({ path: "/api/layout?runs=x" })).status).toBe(400);
    expect((await send({ path: "/api/layout?runs=0,x" })).status).toBe(400);
  });

  it("answers the diff of two runs and refuses a bad id", async () => {
    const diff = json(await send({ path: "/api/diff?a=0&b=1" })) as { rows: unknown[] };
    expect(Array.isArray(diff.rows)).toBe(true);
    expect((await send({ path: "/api/diff?a=x&b=1" })).status).toBe(400);
    expect((await send({ path: "/api/diff?a=0&b=9" })).status).toBe(404);
  });
});
