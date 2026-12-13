/**
 * The answer Meyar gives to a tracking request that may not leave (spec 010, FR-040). The request goes nowhere, and the page
 * gets a success with nothing in it. Up to 0.3.2 it got a failed request instead, and a tag that sends again when a request
 * fails then sent twice: the run counted an event the store sends once as sent twice.
 */

/** A see-through picture of one pixel, for a tag that sends by asking for a picture. */
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export interface LocalAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Buffer;
}

export interface AskedRequest {
  /** Playwright's resource type, in lower case. The browser layer's word for an iframe or a ping reads the same here. */
  readonly resourceType: string;
  readonly headers: Readonly<Record<string, string>>;
}

export function localAnswer(request: AskedRequest): LocalAnswer {
  const sent = new Map(
    Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
  // A request with credentials, as every beacon is, takes an answer for its own origin only, never "*".
  const origin = sent.get("origin");
  const headers: Record<string, string> = {
    "access-control-allow-origin": origin ?? "*",
    ...(origin === undefined ? {} : { "access-control-allow-credentials": "true" }),
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
    "access-control-allow-headers": sent.get("access-control-request-headers") ?? "*",
    "cross-origin-resource-policy": "cross-origin",
    "cache-control": "no-store",
  };
  if (request.resourceType === "image") {
    return { status: 200, headers: { ...headers, "content-type": "image/gif" }, body: PIXEL };
  }
  // A script element takes an answer with no content as a failure, so it gets an empty script.
  if (request.resourceType === "script") {
    return {
      status: 200,
      headers: { ...headers, "content-type": "text/javascript" },
      body: Buffer.alloc(0),
    };
  }
  return { status: 204, headers, body: Buffer.alloc(0) };
}
