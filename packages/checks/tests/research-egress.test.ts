import http from "node:http";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicAddressPolicy, type Resolver } from "../src/research/address-policy.js";
import { type Egress, EgressRefused, egressRequest, startEgress } from "../src/research/egress.js";

/*
 * The egress point of a research visit (spec 011, T005; contracts/egress.md): every connection goes to an address the
 * public-address policy checked, the one it checked. `connect` is replaced here, so nothing leaves the machine: the
 * "public" addresses lead to a local server, and every address the proxy asked for is kept.
 */

const PUBLIC = "93.184.216.34";
const PUBLIC_6 = "2606:2800:220:1:248:1893:25c8:1946";

let origin: http.Server;
let originPort: number;
const dialled: string[] = [];
const seen: http.IncomingHttpHeaders[] = [];

beforeAll(async () => {
  origin = http.createServer((req, res) => {
    seen.push(req.headers);
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(`${req.method} ${req.url} ${Buffer.concat(chunks).toString()}`);
    });
  });
  await new Promise<void>((done) => origin.listen(0, "127.0.0.1", done));
  originPort = (origin.address() as net.AddressInfo).port;
});

afterAll(async () => {
  origin.closeAllConnections();
  await new Promise((done) => origin.close(done));
});

function connectLocal(address: string): net.Socket {
  dialled.push(address);
  return net.connect(originPort, "127.0.0.1");
}

async function start(resolve: Resolver): Promise<Egress> {
  dialled.length = 0;
  return startEgress({ policy: createPublicAddressPolicy({ resolve }), connect: connectLocal });
}

const authorisation = (egress: Egress): string =>
  `Basic ${Buffer.from(`${egress.username}:${egress.password}`).toString("base64")}`;

/** One absolute-form request through the proxy. */
function through(
  egress: Egress,
  url: string,
  options: { auth?: boolean; method?: string; body?: string } = {},
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: "127.0.0.1",
        port: egress.port,
        method: options.method ?? "GET",
        path: url,
        headers: {
          host: new URL(url).host,
          ...(options.auth === false ? {} : { "proxy-authorization": authorisation(egress) }),
        },
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("error", reject);
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () =>
          resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString() }),
        );
      },
    );
    request.on("error", reject);
    request.end(options.body);
  });
}

/** A CONNECT, then whatever the far end says to `hello` through the tunnel. */
function tunnel(egress: Egress, target: string, auth = true): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(egress.port, "127.0.0.1");
    let answer = "";
    let opened = false;
    socket.on("data", (chunk) => {
      answer += chunk.toString();
      if (!opened && answer.startsWith("HTTP/1.1 200")) {
        opened = true;
        socket.write("GET /tunnelled HTTP/1.1\r\nhost: a\r\nconnection: close\r\n\r\n");
      }
    });
    socket.on("close", () => resolve(answer));
    socket.on("error", reject);
    socket.write(
      `CONNECT ${target} HTTP/1.1\r\nhost: ${target}\r\n${auth ? `proxy-authorization: ${authorisation(egress)}\r\n` : ""}\r\n`,
    );
  });
}

describe("the egress point", () => {
  it("listens on the loopback only and refuses a connection without the visit's token", async () => {
    const egress = await start(async () => [PUBLIC]);
    expect(egress.server).toBe(`http://127.0.0.1:${egress.port}`);
    await expect(through(egress, "http://a.example.test/", { auth: false })).resolves.toMatchObject(
      {
        status: 407,
      },
    );
    await expect(tunnel(egress, "a.example.test:443", false)).resolves.toMatch(/^HTTP\/1\.1 407/u);
    expect(dialled).toEqual([]);
    await egress.close();
  });

  it("carries a request and its body, without the token, to the checked address", async () => {
    const egress = await start(async () => [PUBLIC]);
    seen.length = 0;
    await expect(
      through(egress, "http://a.example.test/graphql?x=1", { method: "POST", body: "{a}" }),
    ).resolves.toEqual({ status: 200, text: "POST /graphql?x=1 {a}" });
    expect(dialled).toEqual([PUBLIC]);
    expect(seen[0]?.host).toBe("a.example.test");
    expect(seen[0]?.["proxy-authorization"]).toBeUndefined();
    await egress.close();
  });

  it("tunnels a CONNECT without opening it: the far end is what answers", async () => {
    const egress = await start(async () => [PUBLIC]);
    const answer = await tunnel(egress, "a.example.test:443");
    expect(answer).toMatch(/^HTTP\/1\.1 200 Connection Established\r\n\r\nHTTP\/1\.1 200 OK/u);
    expect(answer).toContain("GET /tunnelled");
    await egress.close();
  });

  it("keeps a log of host, port and address only", async () => {
    const egress = await start(async () => [PUBLIC]);
    await through(egress, "http://a.example.test/secret?q=1", { method: "POST", body: "token" });
    expect(egress.log()).toEqual([{ host: "a.example.test", port: 80, address: PUBLIC }]);
    await egress.close();
  });

  it("refuses a host that resolves to a private address, or not at all, and counts it", async () => {
    const egress = await start(async (host) => {
      if (host === "gone.example.test") throw new Error("no such host");
      return host === "mixed.example.test" ? [PUBLIC, "10.0.0.1"] : ["192.168.1.1"];
    });
    for (const host of ["private.example.test", "mixed.example.test", "gone.example.test"]) {
      await expect(egress.dial(host, 80)).rejects.toThrow(EgressRefused);
    }
    await expect(through(egress, "http://private.example.test/")).resolves.toMatchObject({
      status: 502,
    });
    await expect(tunnel(egress, "mixed.example.test:443")).resolves.toMatch(/^HTTP\/1\.1 502/u);
    expect(dialled).toEqual([]);
    expect(egress.refusals()).toBe(5);
    await egress.close();
  });

  it("checks an IP literal as an address and never resolves it", async () => {
    let lookups = 0;
    const egress = await start(async () => {
      lookups += 1;
      return [PUBLIC];
    });
    for (const literal of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "[::1]",
      "[::ffff:10.0.0.1]",
    ]) {
      await expect(tunnel(egress, `${literal}:443`), literal).resolves.toMatch(/^HTTP\/1\.1 502/u);
    }
    await expect(tunnel(egress, `[${PUBLIC_6}]:443`)).resolves.toMatch(/^HTTP\/1\.1 200/u);
    expect(dialled).toEqual([PUBLIC_6]);
    expect(lookups).toBe(0);
    await egress.close();
  });

  // The four ways a name changes its answer to get past a check made before the connection.
  const rebinding: readonly (readonly [string, (call: number) => string[]])[] = [
    ["public first, private after", (call) => [call === 0 ? PUBLIC : "127.0.0.1"]],
    ["private first, public after", (call) => [call === 0 ? "10.0.0.1" : PUBLIC]],
    ["public and private in one answer", () => [PUBLIC, "127.0.0.1"]],
    ["a new answer every time", (call) => [call % 2 === 0 ? PUBLIC : "192.168.0.1"]],
  ];

  it.each(rebinding)("connects only to what it checked: %s, 100 times", async (_name, answers) => {
    let call = 0;
    const egress = await start(async () => answers(call++));
    const results = await Promise.all(
      Array.from({ length: 100 }, () =>
        egress.dial("rebind.example.test", 80).then(
          (socket) => {
            socket.destroy();
            return "connected";
          },
          () => "refused",
        ),
      ),
    );
    // One lookup for the visit: what was checked is what is connected to, or nothing is.
    expect(call).toBe(1);
    expect(new Set(dialled).size).toBeLessThanOrEqual(1);
    for (const address of dialled) expect(address).toBe(PUBLIC);
    expect(new Set(results).size).toBe(1);
    await egress.close();
  });

  it("tries the next checked address when one does not answer", async () => {
    const egress = await startEgress({
      policy: createPublicAddressPolicy({ resolve: async () => [PUBLIC_6, PUBLIC] }),
      connect: (address) =>
        address === PUBLIC_6 ? net.connect(1, "127.0.0.1") : net.connect(originPort, "127.0.0.1"),
    });
    const socket = await egress.dial("a.example.test", 80);
    expect(egress.log()).toEqual([{ host: "a.example.test", port: 80, address: PUBLIC }]);
    socket.destroy();
    await egress.close();
  });

  it("closes its port and every connection through it", async () => {
    const egress = await start(async () => [PUBLIC]);
    const held = await egress.dial("a.example.test", 80);
    const gone = new Promise((done) => held.on("close", done));
    await egress.close();
    await gone;
    await expect(through(egress, "http://a.example.test/")).rejects.toThrow(/ECONNREFUSED/u);
    await egress.close();
  });
});

describe("a hostile answer", () => {
  /** A server that writes these bytes and closes, whatever it was asked. */
  async function raw(bytes: Buffer): Promise<{ port: number; close(): void }> {
    const server = net.createServer((socket) => {
      socket.once("data", () => socket.end(bytes));
      socket.on("error", () => {});
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    return { port: (server.address() as net.AddressInfo).port, close: () => server.close() };
  }

  const leading = (port: number) =>
    startEgress({
      policy: createPublicAddressPolicy({ resolve: async () => [PUBLIC] }),
      connect: () => net.connect(port, "127.0.0.1"),
    });

  const CUT_GZIP = Buffer.concat([
    Buffer.from("HTTP/1.1 200 OK\r\ncontent-encoding: gzip\r\ncontent-length: 1000\r\n\r\n"),
    Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03]),
  ]);

  it.each([
    ["a trailer on an answer with no body", "HTTP/1.1 204 No Content\r\nTrailer: x\r\n\r\n"],
    ["a status no server may send", "HTTP/1.1 099 Odd\r\n\r\n"],
    ["a body cut off", "HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\nshort"],
    [
      "an upgrade nobody asked for",
      "HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n",
    ],
  ])("%s ends that request only", { timeout: 10_000 }, async (_name, answer) => {
    const server = await raw(Buffer.from(answer));
    const egress = await leading(server.port);
    const ended = await through(egress, "http://a.example.test/").then(
      (got) => got.status,
      () => "cut",
    );
    expect(ended).toBeDefined();
    await egress.close();
    server.close();
  });

  it("a robots file whose compressed body is cut off ends with an error", {
    timeout: 10_000,
  }, async () => {
    const server = await raw(CUT_GZIP);
    const egress = await leading(server.port);
    const request = egressRequest(egress);
    await expect(
      request(new URL("http://a.example.test/robots.txt"), {}).then((response) => response.text()),
    ).rejects.toThrow();
    await egress.close();
    server.close();
  });
});
