/*
 * The egress point of a research visit (spec 011, contracts/egress.md). Every connection of a visit, the browser's and
 * the robots reader's, goes through `dial`, which connects only to an address the public-address policy checked, the
 * very one it checked. So a name that answers differently to the check and to the connection gains nothing.
 *
 * It is a proxy on the loopback that asks for the visit's own token. It carries bytes: it opens no encrypted traffic,
 * keeps no body and logs a host, a port and an address. What may be asked of a site stays the request filter's business.
 */
import { randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { pipeline, Readable } from "node:stream";
import tls from "node:tls";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { PublicAddressPolicy } from "./address-policy.js";

/** A connection the public-address policy does not allow. */
export class EgressRefused extends Error {
  constructor(readonly host: string) {
    super(`the egress point refuses ${host}: it is not a public address`);
    this.name = "EgressRefused";
  }
}

export interface EgressRecord {
  readonly host: string;
  readonly port: number;
  /** The address connected to; null when the connection was refused or none of its addresses answered. */
  readonly address: string | null;
}

export interface Egress {
  /** The proxy's address for the browser, `http://127.0.0.1:<port>`. */
  readonly server: string;
  readonly port: number;
  /** The visit's token, as proxy credentials. */
  readonly username: string;
  readonly password: string;
  /** A connection to a checked address of the host; rejects with EgressRefused when the host is not public. */
  dial(host: string, port: number): Promise<net.Socket>;
  /** How many connections were refused because the host is not public. */
  refusals(): number;
  log(): readonly EgressRecord[];
  /** Closes the port and every connection through it. Safe to call twice. */
  close(): Promise<void>;
}

export interface EgressOptions {
  readonly policy: PublicAddressPolicy;
  /** Opens a connection to an address; tests lead the fixture's addresses to a local server here. */
  readonly connect?: (address: string, port: number) => net.Socket;
}

/** Starts the egress point of one visit. */
export type StartEgress = (options: EgressOptions) => Promise<Egress>;

const CONNECT_MS = 10_000;
/** Headers that speak to this proxy and not to the site. */
const HOP_HEADERS: ReadonlySet<string> = new Set([
  "connection",
  "keep-alive",
  "proxy-authorization",
  "proxy-authenticate",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const forwarded = (headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP_HEADERS.has(name)));

export const startEgress: StartEgress = async ({ policy, connect }) => {
  const open = connect ?? ((address: string, port: number) => net.connect({ host: address, port }));
  const username = "meyar";
  const password = randomBytes(24).toString("hex");
  const token = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  const sockets = new Set<net.Socket>();
  const log: EgressRecord[] = [];
  let refusals = 0;
  let closed: Promise<void> | null = null;

  const track = (socket: net.Socket): void => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  };

  const attempt = (address: string, port: number): Promise<net.Socket> =>
    new Promise((resolve, reject) => {
      const socket = open(address, port);
      track(socket);
      const fail = (error: Error): void => {
        clearTimeout(timer);
        socket.destroy();
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error("the site did not answer")), CONNECT_MS);
      socket.once("error", fail);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.off("error", fail);
        // A reset later on only ends this connection.
        socket.on("error", () => socket.destroy());
        resolve(socket);
      });
    });

  const dial = async (host: string, port: number): Promise<net.Socket> => {
    const found = await policy.addresses(host);
    if (!found.ok) {
      refusals += 1;
      log.push({ host, port, address: null });
      throw new EgressRefused(host);
    }
    if (closed !== null) throw new Error("the egress point is closed");
    let failure: unknown = new Error(`no address of ${host} answered`);
    for (const address of found.addresses) {
      try {
        const socket = await attempt(address, port);
        log.push({ host, port, address });
        return socket;
      } catch (error) {
        failure = error;
      }
    }
    log.push({ host, port, address: null });
    throw failure;
  };

  const server = http.createServer((request, response) => {
    if (request.headers["proxy-authorization"] !== token) {
      response.writeHead(407, { "proxy-authenticate": 'Basic realm="meyar"' });
      response.end();
      return;
    }
    let url: URL;
    try {
      url = new URL(request.url ?? "");
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (url.protocol !== "http:") {
      response.writeHead(400).end();
      return;
    }
    const refuse = (): void => {
      if (response.headersSent) response.destroy();
      else response.writeHead(502).end();
    };
    const carry = (socket: net.Socket): void => {
      const upstream = http.request({
        createConnection: () => socket,
        method: request.method,
        path: `${url.pathname}${url.search}`,
        headers: { ...forwarded(request.headers), connection: "close" },
      });
      upstream.on("response", (answer) => {
        answer.on("error", () => response.destroy());
        try {
          // Node throws on what a site may send and it will not (a status of 99, say): that ends this request only.
          response.writeHead(answer.statusCode ?? 502, forwarded(answer.headers));
        } catch {
          answer.destroy();
          response.destroy();
          return;
        }
        answer.pipe(response);
      });
      upstream.on("error", refuse);
      // A connection that ends with no answer and no error (an upgrade nobody asked for) leaves nothing to wait for.
      upstream.on("close", () => {
        if (!response.headersSent) refuse();
      });
      response.on("close", () => socket.destroy());
      request.pipe(upstream);
    };
    dial(url.hostname, Number(url.port || "80"))
      .then(carry)
      .catch(refuse);
  });

  server.on("connection", track);
  server.on("clientError", (_error, socket) => socket.destroy());
  // A WebSocket is refused by the request filter; one that reaches here goes nowhere.
  server.on("upgrade", (_request, socket) => socket.destroy());
  server.on("connect", (request: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    const answer = (status: string, extra = ""): void => {
      client.end(`HTTP/1.1 ${status}\r\n${extra}content-length: 0\r\nconnection: close\r\n\r\n`);
    };
    if (request.headers["proxy-authorization"] !== token) {
      answer("407 Proxy Authentication Required", 'proxy-authenticate: Basic realm="meyar"\r\n');
      return;
    }
    let target: URL;
    try {
      // `https` keeps a port of 80 in the address, which `http` would drop as its default.
      target = new URL(`https://${request.url ?? ""}`);
    } catch {
      answer("400 Bad Request");
      return;
    }
    dial(target.hostname, Number(target.port || "443")).then(
      (upstream) => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
        upstream.on("close", () => client.destroy());
        client.on("close", () => upstream.destroy());
      },
      () => answer("502 Bad Gateway"),
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const { port } = server.address() as net.AddressInfo;

  return {
    server: `http://127.0.0.1:${port}`,
    port,
    username,
    password,
    dial,
    refusals: () => refusals,
    log: () => [...log],
    close: () => {
      closed ??= new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const socket of sockets) socket.destroy();
      });
      return closed;
    },
  };
};

const DECODERS = {
  br: createBrotliDecompress,
  gzip: createGunzip,
  deflate: createInflate,
} as const;
const WITHOUT_BODY: ReadonlySet<number> = new Set([204, 205, 304]);

/**
 * A plain `GET` through the egress point, for what a visit reads outside the browser (the robots file). The connection is
 * the one `dial` pinned; TLS is between this request and the site, as it is for the browser.
 */
export function egressRequest(
  egress: Pick<Egress, "dial">,
): (url: URL, init: RequestInit) => Promise<Response> {
  return async (url, init) => {
    const secure = url.protocol === "https:";
    const socket = await egress.dial(url.hostname, Number(url.port || (secure ? "443" : "80")));
    const host = url.hostname.replace(/^\[|\]$/gu, "");
    return new Promise<Response>((resolve, reject) => {
      const request = http.request({
        method: "GET",
        path: `${url.pathname}${url.search}`,
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          host: url.host,
          "accept-encoding": "identity",
          connection: "close",
        },
        ...(init.signal ? { signal: init.signal } : {}),
        createConnection: () =>
          secure
            ? tls.connect({ socket, ...(net.isIP(host) === 0 ? { servername: host } : {}), host })
            : socket,
      });
      request.on("response", (answer) => {
        try {
          const status = answer.statusCode ?? 0;
          const headers = new Headers();
          for (const [name, value] of Object.entries(answer.headers)) {
            for (const one of [value ?? []].flat()) headers.append(name, one);
          }
          const coding = answer.headers["content-encoding"] as keyof typeof DECODERS | undefined;
          const decoder = coding === undefined ? undefined : DECODERS[coding]?.();
          // `pipeline`, so that a body cut off ends the decoder too and the reader is not left waiting.
          const stream = decoder === undefined ? answer : pipeline(answer, decoder, () => {});
          if (WITHOUT_BODY.has(status)) answer.resume();
          resolve(
            new Response(
              WITHOUT_BODY.has(status) ? null : (Readable.toWeb(stream) as ReadableStream),
              { status, headers },
            ),
          );
        } catch (error) {
          request.destroy();
          reject(error);
        }
      });
      request.on("error", (error) => {
        socket.destroy();
        reject(error);
      });
      request.end();
    });
  };
}
