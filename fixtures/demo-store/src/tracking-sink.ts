import { createServer } from "node:http";

import { closeServer, listenOnLoopback } from "./listen.js";

/**
 * A stand-in for the tracking platforms (GA4, Meta and the rest), on its own local port. The demo tags send
 * here, so a run that sends is provable without touching a real platform (T-S1). It answers every request
 * with 204 and counts it; the store reports the count at `/__demo/sink-count`.
 */
export interface TrackingSink {
  /** The sink's origin, for example `http://127.0.0.1:52341`. Demo tags point at it. */
  readonly address: string;
  /** Requests the sink has answered since it started. */
  hits(): number;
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
  const server = createServer((request, response) => {
    count += 1;
    // The body is not read by anything here, but a request body must still be drained before the reply.
    request.resume();
    response.writeHead(204, CORS_HEADERS);
    response.end();
  });
  const address = await listenOnLoopback(server, 0);
  return {
    address,
    hits: () => count,
    close: () => closeServer(server),
  };
}
