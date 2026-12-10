import { createServer } from "node:http";

import { closeServer, listenOnLoopback } from "./listen.js";

export interface ReceivedRequest {
  readonly method: string;
  readonly url: string;
  readonly receivedAt: string;
}

export interface OtherSite {
  readonly address: string;
  readonly requests: ReceivedRequest[];
  close(): Promise<void>;
}

export async function startOtherSite(): Promise<OtherSite> {
  const requests: ReceivedRequest[] = [];
  const server = createServer((request, response) => {
    requests.push({
      method: request.method ?? "",
      url: request.url ?? "",
      receivedAt: new Date().toISOString(),
    });
    response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("موقع آخر");
  });
  const address = await listenOnLoopback(server, 0);
  return { address, requests, close: () => closeServer(server) };
}
