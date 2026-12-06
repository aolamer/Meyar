/**
 * A small Model Context Protocol server over standard input and output: one JSON message per line.
 * It speaks only what Meyar needs (initialize, ping, tools/list, tools/call) and is checked against the
 * official SDK's client in the tests. It has no dependency, so an installed Meyar carries none for it.
 */

export const SERVER_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export type ToolContent =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly data: string; readonly mimeType: string };

export interface ToolResult {
  readonly content: readonly ToolContent[];
  readonly isError?: boolean;
}

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  /** JSON Schema for the arguments; an object. */
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations?: Readonly<Record<string, unknown>>;
}

export interface ToolContext {
  /** Tells the client the tool is still working, so a long run is not given up on. */
  readonly progress: (message: string) => void;
}

export interface McpHandlers {
  readonly serverName: string;
  readonly serverVersion: string;
  readonly instructions: string;
  readonly tools: readonly ToolDefinition[];
  readonly call: (name: string, args: unknown, context: ToolContext) => Promise<ToolResult>;
}

type Id = string | number | null;

interface Request {
  readonly jsonrpc: "2.0";
  readonly id?: Id;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
/** A long run reports it is alive this often. */
const PROGRESS_EVERY_MS = 10_000;

function reply(id: Id, result: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, result });
}

function fail(id: Id, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Handles one line of input and returns the lines to send back: a reply to a request, nothing to a
 * notification. Notifications the server makes itself (progress) go through `notify`.
 */
export function createServer(handlers: McpHandlers, notify: (line: string) => void) {
  let chain: Promise<unknown> = Promise.resolve();

  async function handle(request: Request): Promise<string | null> {
    const id = request.id ?? null;
    const isNotification = request.id === undefined;
    switch (request.method) {
      case "initialize": {
        const wanted = request.params?.protocolVersion;
        const version =
          typeof wanted === "string" && SERVER_PROTOCOL_VERSIONS.includes(wanted)
            ? wanted
            : (SERVER_PROTOCOL_VERSIONS[0] as string);
        return reply(id, {
          protocolVersion: version,
          capabilities: { tools: {} },
          serverInfo: { name: handlers.serverName, version: handlers.serverVersion },
          instructions: handlers.instructions,
        });
      }
      case "ping":
        return reply(id, {});
      case "tools/list":
        return reply(id, { tools: handlers.tools });
      case "tools/call": {
        // A call with no id could never be answered; it is not run.
        if (isNotification) return null;
        const name = request.params?.name;
        if (typeof name !== "string" || !handlers.tools.some((tool) => tool.name === name)) {
          return fail(id, INVALID_PARAMS, "That tool does not exist");
        }
        const meta = request.params?._meta;
        const token = isRecord(meta) ? meta.progressToken : undefined;
        let step = 0;
        const progress = (message: string): void => {
          if (typeof token !== "string" && typeof token !== "number") return;
          step += 1;
          notify(
            JSON.stringify({
              jsonrpc: "2.0",
              method: "notifications/progress",
              params: { progressToken: token, progress: step, message },
            }),
          );
        };
        const timer = setInterval(() => progress("Meyar is still working"), PROGRESS_EVERY_MS);
        try {
          const result = await handlers.call(name, request.params?.arguments ?? {}, { progress });
          return reply(id, result);
        } catch {
          return reply(id, {
            content: [
              { type: "text", text: "Meyar stopped on an unexpected error. Run it again." },
            ],
            isError: true,
          });
        } finally {
          clearInterval(timer);
        }
      }
      default:
        // A notification (initialized, cancelled, ...) needs no answer; any other method is unknown.
        return isNotification ? null : fail(id, METHOD_NOT_FOUND, "That method is not supported");
    }
  }

  /**
   * Reads one line. Tool calls are answered one at a time, because a run uses one browser and one
   * folder; everything else (ping, listing the tools) is answered at once, even while a run is going.
   * A client's cancellation is not acted on: a run that has started finishes within its time cap.
   */
  function receive(line: string): Promise<string | null> {
    const text = line.trim();
    if (text === "") return Promise.resolve(null);
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return Promise.resolve(fail(null, PARSE_ERROR, "That is not JSON"));
    }
    if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      // A response from the client to something we never asked is dropped; anything else is invalid.
      const isResponse = isRecord(message) && ("result" in message || "error" in message);
      return Promise.resolve(
        isResponse ? null : fail(null, INVALID_REQUEST, "That is not a request"),
      );
    }
    const request = message as unknown as Request;
    // A call with no id could never be answered, so it is dropped before it can queue behind a run.
    if (request.method === "tools/call" && request.id === undefined) return Promise.resolve(null);
    const failed = () => fail(request.id ?? null, INTERNAL_ERROR, "Meyar could not answer that");
    if (request.method !== "tools/call") return handle(request).catch(failed);
    const next = chain.then(
      () => handle(request),
      () => handle(request),
    );
    chain = next.catch(() => null);
    return next.catch(failed);
  }

  return { receive, whenIdle: () => chain.then(() => undefined) };
}
