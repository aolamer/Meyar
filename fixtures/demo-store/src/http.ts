import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * The content security policy of a page. The tags (T032) load from the store and send to the tracking
 * sink, whose port changes each run, so the sink's origin is added when the run has one. Without a
 * sink the page may still load its own tag script and send its first-party events. A sandbox store (spec 010, T108)
 * also frames its gateway, runs the payment page's own script, and may send a sign-in to the other site.
 */
export function contentSecurityPolicy(trackingSink = "", sandbox?: SandboxOrigins): string {
  const sink = trackingSink === "" ? "" : ` ${trackingSink}`;
  return [
    "default-src 'self'",
    `img-src 'self'${sink}`,
    "style-src 'self'",
    "font-src 'self'",
    sandbox === undefined ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
    ...(sandbox === undefined ? [] : [`frame-src ${sandbox.gateway}`]),
    `connect-src 'self'${sink}`,
    sandbox === undefined ? "form-action 'self'" : `form-action 'self' ${sandbox.otherSite}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join("; ");
}

/** The origins a sandbox store's pages reach beside their own (spec 010, T108). */
export interface SandboxOrigins {
  readonly gateway: string;
  readonly otherSite: string;
}

export interface ResponseOptions {
  readonly setCookies?: readonly string[];
  readonly allow?: string;
  /** The run's tracking sink origin, for the page's content security policy. */
  readonly trackingSink?: string;
  /** Present on a sandbox store only, for the same policy. */
  readonly sandbox?: SandboxOrigins;
}

export class BodyTooLargeError extends Error {
  constructor() {
    super("The request body is too large.");
    this.name = "BodyTooLargeError";
  }
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (header === undefined) {
    return cookies;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name !== "" && !cookies.has(name)) {
      cookies.set(name, value);
    }
  }
  return cookies;
}

export function cookieHeader(name: string, value: string, maxAgeSeconds?: number): string {
  const attributes = [`${name}=${value}`, "Path=/", "SameSite=Lax", "HttpOnly"];
  if (maxAgeSeconds !== undefined) {
    attributes.push(`Max-Age=${maxAgeSeconds}`);
  }
  return attributes.join("; ");
}

export async function readFormBody(request: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new BodyTooLargeError();
    }
    chunks.push(buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

export function sendHtml(
  response: ServerResponse,
  status: number,
  html: string,
  options: ResponseOptions = {},
): void {
  const headers: OutgoingHttpHeaders = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": contentSecurityPolicy(options.trackingSink, options.sandbox),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  };
  applyOptions(headers, options);
  response.writeHead(status, headers);
  response.end(html);
}

export function sendBytes(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: Buffer | string,
): void {
  response.writeHead(status, {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=3600",
  });
  response.end(body);
}

export function sendRedirect(
  response: ServerResponse,
  location: string,
  setCookies: readonly string[] = [],
): void {
  const headers: OutgoingHttpHeaders = { Location: location, "Cache-Control": "no-store" };
  applyOptions(headers, { setCookies });
  response.writeHead(303, headers);
  response.end();
}

function applyOptions(headers: OutgoingHttpHeaders, options: ResponseOptions): void {
  if (options.setCookies !== undefined && options.setCookies.length > 0) {
    headers["Set-Cookie"] = [...options.setCookies];
  }
  if (options.allow !== undefined) {
    headers.Allow = options.allow;
  }
}
