import { createServer } from "node:http";

import { closeServer, listenOnLoopback } from "./listen.js";

/**
 * A stand-in for the tracking platforms (GA4, Meta and the rest), on its own local port. The demo tags send
 * here, so a run that sends is provable without touching a real platform (T-S1). It answers every request
 * with 204 and counts it; the store reports the count at `/__demo/sink-count`.
 */
/** One request the sink answered, kept in memory for the tests that check what the tags sent. */
export interface SinkRequest {
  readonly method: string;
  readonly url: string;
  readonly contentType: string | undefined;
  readonly body: string;
}

export interface TrackingSink {
  /** The sink's origin, for example `http://127.0.0.1:52341`. Demo tags point at it. */
  readonly address: string;
  /** Requests the sink has answered since it started. */
  hits(): number;
  /** The requests answered so far, in order. Kept in memory only, never written to a file. */
  requests(): readonly SinkRequest[];
  close(): Promise<void>;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  // A beacon sent by a page reads the answer only if the page may: a 204 with these headers is enough.
  "Access-Control-Max-Age": "600",
};

export async function startTrackingSink(): Promise<TrackingSink> {
  let count = 0;
  const received: SinkRequest[] = [];
  const server = createServer((request, response) => {
    count += 1;
    // The body is read in full before the reply, so a beacon's body is kept for the tests (T032).
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const contentType = request.headers["content-type"];
      received.push({
        method: request.method ?? "GET",
        url: request.url ?? "/",
        contentType,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      response.writeHead(204, CORS_HEADERS);
      response.end();
    });
  });
  const address = await listenOnLoopback(server, 0);
  return {
    address,
    hits: () => count,
    requests: () => [...received],
    close: () => closeServer(server),
  };
}
