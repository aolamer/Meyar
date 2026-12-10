/**
 * The loopback HTTP client of the iOS helper (contracts/helper-protocol.md). Only `ios/sim.ts` uses it. It talks to
 * 127.0.0.1 and nothing else, sends the run's token on every request, sends only the routes of section 4, and refuses
 * every call the helper would refuse before it opens a connection. It reads no environment and no file, and it writes
 * nothing. Error messages never carry a value the caller passed (a typed digit or a label is contact detail).
 */
import { request as httpRequest } from "node:http";
import {
  type ExpectedElement,
  type HelperSnapshot,
  type HelperState,
  validateCoordinate,
  validateDigits,
  validateExpected,
  validateLength,
} from "./types.js";

const HOST = "127.0.0.1";
const TOKEN_HEADER = "X-Meyar-Token";

/** The most a request body may weigh, in bytes. */
const MAX_BODY_BYTES = 4 * 1024;
/** The most an answer may weigh, in bytes. A snapshot over this is refused, never cut and used. */
const MAX_ANSWER_BYTES = 4 * 1024 * 1024;
/** The most elements a snapshot may carry, as the helper caps them. */
const MAX_SNAPSHOT_ELEMENTS = 5_000;
/** The swipe duration the helper accepts, in milliseconds. */
const SWIPE_MIN_MS = 100;
const SWIPE_MAX_MS = 1_000;

/** The timeout of every route but the snapshot and a swipe (a swipe adds its duration), in milliseconds. */
const TIMEOUT_MS = 5_000;
/**
 * A press the helper answered after its own deadline (8 s for a tap, a leave and an activate, 5 s and the swipe's duration
 * for a swipe) is not one the Mac may have given up on: the helper does not stop a press that has begun, so a call the Mac
 * reported as failed could still land. These timeouts are longer than the helper's deadlines (spec 005, review of 4d16a70).
 */
const PRESS_TIMEOUT_MS = 10_000;
const SWIPE_TIMEOUT_MS = 7_000;
/** The timeout of `GET /snapshot`, which walks the whole tree, in milliseconds. */
const SNAPSHOT_TIMEOUT_MS = 20_000;
/**
 * A link is handed to the system, which may start the app: the helper waits up to 25 s for it. On a Mac mini the call
 * takes 0.2 to 5 s; on a GitHub runner it took 5 to 12 s, and a deadline of 10 s answered `busy` for a call that then
 * went through.
 */
const OPEN_TIMEOUT_MS = 30_000;
/**
 * Typing and clearing take as long as the Simulator takes to key each character: "abc" took 7.4 s on iOS 26.5 and 2.4 s on
 * 27.2 on the CI Mac (spike.md, F12). So these two calls get a base and a share per key, up to a cap.
 */
const KEYS_BASE_MS = 20_000;
const PER_KEY_MS = 3_000;
const KEYS_CAP_MS = 180_000;

/** The timeout of a call that sends `keys` keys: a base and a share per key, never more than three minutes. */
export function keysTimeoutMs(keys: number): number {
  return Math.min(KEYS_CAP_MS, KEYS_BASE_MS + PER_KEY_MS * keys);
}

/** A helper reason code is a short lower-case word. Anything else is dropped, never echoed. */
const REASON_PATTERN = /^[a-z][a-z_]{0,39}$/u;
/** The form of a link the helper opens: a scheme, `://`, then 1 to 280 characters with no space or control character. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the link must refuse control characters, that is the point
const LINK_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^\s\u0000-\u001f]{1,280}$/u;

// ---------------------------------------------------------------------------------------------------------------------
// The route table (contracts/helper-protocol.md section 4), as data

export type HelperMethod = "GET" | "POST";

export interface HelperRoute {
  readonly method: HelperMethod;
  readonly path: string;
  /** The timeout of one call, in milliseconds. A swipe adds its duration to it. */
  readonly timeoutMs: number;
}

/** Every route the helper has. A request to any other method or path is never sent. */
export const HELPER_ROUTES = {
  health: { method: "GET", path: "/health", timeoutMs: TIMEOUT_MS },
  state: { method: "GET", path: "/state", timeoutMs: TIMEOUT_MS },
  snapshot: { method: "GET", path: "/snapshot", timeoutMs: SNAPSHOT_TIMEOUT_MS },
  tap: { method: "POST", path: "/tap", timeoutMs: PRESS_TIMEOUT_MS },
  type: { method: "POST", path: "/type", timeoutMs: TIMEOUT_MS },
  clear: { method: "POST", path: "/clear", timeoutMs: TIMEOUT_MS },
  swipe: { method: "POST", path: "/swipe", timeoutMs: SWIPE_TIMEOUT_MS },
  leaveField: { method: "POST", path: "/leave-field", timeoutMs: PRESS_TIMEOUT_MS },
  activate: { method: "POST", path: "/activate", timeoutMs: PRESS_TIMEOUT_MS },
  open: { method: "POST", path: "/open", timeoutMs: OPEN_TIMEOUT_MS },
  shutdown: { method: "POST", path: "/shutdown", timeoutMs: TIMEOUT_MS },
} as const satisfies Readonly<Record<string, HelperRoute>>;

/** Finds the route for a method and a path, or throws before anything is sent. The query string is not allowed. */
export function resolveRoute(method: string, path: string): HelperRoute {
  for (const route of Object.values(HELPER_ROUTES)) {
    if (route.method === method && route.path === path) return route;
  }
  throw new HelperError("unknown_route", "The helper has no route for that request.");
}

// ---------------------------------------------------------------------------------------------------------------------
// Errors

/**
 * The codes of a call that did not get the answer it asked for. `refused` carries the helper's own reason code when it
 * sent a valid one; `unavailable` is the reason `leaveField` answers, and the client maps it to a result.
 */
export type HelperErrorCode =
  | "unknown_route"
  | "bad_argument"
  | "not_listening"
  | "unreachable"
  | "timeout"
  | "unauthorized"
  | "not_found"
  | "bad_request"
  | "refused"
  | "oversize_answer"
  | "bad_answer";

export class HelperError extends Error {
  readonly code: HelperErrorCode;
  /** The helper's reason code, when it sent one that is a short lower-case word. */
  readonly reason: string | undefined;

  constructor(code: HelperErrorCode, message: string, reason?: string) {
    super(message);
    this.name = "HelperError";
    this.code = code;
    this.reason = reason;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The client

/** Where the helper listens and the run's token. The caller gets both from the run's start, never from this module. */
export interface HelperConnection {
  readonly port: number;
  readonly token: string;
  /**
   * Replaces the table's timeout of every route, for tests that must not wait five seconds. Production code leaves it
   * out. A swipe still adds its duration.
   */
  readonly timeoutMs?: number;
}

/** The size of the screen in points, from the last `state` reading. A point outside it is refused before a request. */
export interface ScreenBounds {
  readonly width: number;
  readonly height: number;
}

/** What `leaveField` answers: the field was left, or neither way of leaving it worked. */
export type LeaveFieldAnswer = "left" | "unavailable";

export interface HelperClient {
  health(): Promise<{ readonly version: string; readonly app: string }>;
  state(): Promise<HelperState>;
  snapshot(): Promise<HelperSnapshot>;
  tap(bounds: ScreenBounds, x: number, y: number, expect: ExpectedElement): Promise<void>;
  typeDigits(text: string): Promise<void>;
  clearField(length: number): Promise<void>;
  leaveField(
    bounds: ScreenBounds,
    x: number,
    y: number,
    expect: ExpectedElement,
  ): Promise<LeaveFieldAnswer>;
  swipe(
    bounds: ScreenBounds,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ms: number,
  ): Promise<void>;
  activate(): Promise<void>;
  /** Opens a link of a declared scheme in the app under test, without the question `simctl openurl` raises. */
  openLink(url: string): Promise<void>;
  shutdown(): Promise<void>;
}

/**
 * Returns a client for one helper. Requests go one at a time: a call waits until the one before it has ended. Every
 * argument is checked before the first connection, and a bad one rejects with `bad_argument`.
 */
export function createHelperClient(connection: HelperConnection): HelperClient {
  const { port, token, timeoutMs: override } = connection;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new HelperError("bad_argument", "The helper port is not a valid port number.");
  }
  if (typeof token !== "string" || token.length === 0) {
    throw new HelperError("bad_argument", "The helper token is missing.");
  }

  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task);
    queue = result.then(noop, noop);
    return result;
  };

  const baseTimeout = (route: HelperRoute): number => override ?? route.timeoutMs;
  const keysTimeout = (keys: number): number => override ?? keysTimeoutMs(keys);

  /** Sends one route with its body, waits for the answer and passes the answer to `read`. */
  const call = <T>(
    route: HelperRoute,
    timeoutMs: number,
    body: Readonly<Record<string, unknown>> | undefined,
    read: (answer: Record<string, unknown>) => T,
  ): Promise<T> => {
    const checked = resolveRoute(route.method, route.path);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined && Buffer.byteLength(payload) > MAX_BODY_BYTES) {
      throw new HelperError("bad_argument", "The request is larger than the helper accepts.");
    }
    return serial(async () => {
      const answer = await exchange(checked, timeoutMs, payload);
      return read(answer);
    });
  };

  const exchange = (
    route: HelperRoute,
    timeoutMs: number,
    payload: string | undefined,
  ): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string | number> = {
        [TOKEN_HEADER]: token,
        Accept: "application/json",
      };
      if (payload !== undefined) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = Buffer.byteLength(payload);
      }

      let timedOut = false;
      let tooLarge = false;
      let ended = false;
      let settled = false;
      const finish = (error: HelperError | undefined, answer?: Record<string, unknown>): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error !== undefined) reject(error);
        else if (answer !== undefined) resolve(answer);
      };

      const req = httpRequest(
        { host: HOST, port, method: route.method, path: route.path, headers },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_ANSWER_BYTES) {
              tooLarge = true;
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => {
            ended = true;
            if (tooLarge) return;
            const text = Buffer.concat(chunks).toString("utf8");
            try {
              finish(undefined, interpret(res.statusCode ?? 0, text));
            } catch (error) {
              finish(error instanceof HelperError ? error : undefined);
            }
          });
        },
      );

      const failure = (error?: NodeJS.ErrnoException): HelperError => {
        if (timedOut) return new HelperError("timeout", "The helper did not answer in time.");
        if (tooLarge)
          return new HelperError("oversize_answer", "The helper's answer is too large.");
        if (error?.code === "ECONNREFUSED") {
          return new HelperError("not_listening", "No helper is listening on the run's port.");
        }
        return new HelperError("unreachable", "The helper could not be reached.");
      };

      const timer = setTimeout(() => {
        timedOut = true;
        req.destroy();
      }, timeoutMs);

      req.on("error", (error: NodeJS.ErrnoException) => finish(failure(error)));
      req.on("close", () => {
        if (!ended) finish(failure());
      });
      req.end(payload);
    });

  const expectOk = (answer: Record<string, unknown>): void => {
    if (answer.ok !== true) {
      throw new HelperError("bad_answer", "The helper's answer does not say ok.");
    }
  };

  return {
    async health() {
      return call(HELPER_ROUTES.health, baseTimeout(HELPER_ROUTES.health), undefined, (answer) => {
        expectOk(answer);
        if (typeof answer.version !== "string" || typeof answer.app !== "string") {
          throw new HelperError("bad_answer", "The helper's health answer is not as expected.");
        }
        return { version: answer.version, app: answer.app };
      });
    },

    async state() {
      return call(HELPER_ROUTES.state, baseTimeout(HELPER_ROUTES.state), undefined, readState);
    },

    async snapshot() {
      return call(
        HELPER_ROUTES.snapshot,
        baseTimeout(HELPER_ROUTES.snapshot),
        undefined,
        readSnapshot,
      );
    },

    async tap(bounds, x, y, expect) {
      checkBounds(bounds);
      checkPoint(bounds, x, y);
      const named = validateExpected(expect);
      if (named === null) {
        throw new HelperError("bad_argument", "The element a tap names is missing or malformed.");
      }
      return call(
        HELPER_ROUTES.tap,
        baseTimeout(HELPER_ROUTES.tap),
        { x, y, expect: named },
        expectOk,
      );
    },

    async typeDigits(text) {
      if (!validateDigits(text)) {
        throw new HelperError("bad_argument", "The text is not 1 to 20 digits or plus signs.");
      }
      return call(HELPER_ROUTES.type, keysTimeout(text.length), { text }, expectOk);
    },

    async clearField(length) {
      if (!validateLength(length)) {
        throw new HelperError("bad_argument", "The length is not an integer from 0 to 200.");
      }
      return call(HELPER_ROUTES.clear, keysTimeout(length + 2), { length }, expectOk);
    },

    async leaveField(bounds, x, y, expect) {
      checkBounds(bounds);
      checkPoint(bounds, x, y);
      const named = validateExpected(expect);
      if (named === null) {
        throw new HelperError("bad_argument", "The element a tap names is missing or malformed.");
      }
      try {
        await call(
          HELPER_ROUTES.leaveField,
          baseTimeout(HELPER_ROUTES.leaveField),
          { x, y, expect: named },
          expectOk,
        );
        return "left";
      } catch (error) {
        if (
          error instanceof HelperError &&
          error.code === "refused" &&
          error.reason === "unavailable"
        ) {
          return "unavailable";
        }
        throw error;
      }
    },

    async swipe(bounds, x1, y1, x2, y2, ms) {
      checkBounds(bounds);
      checkPoint(bounds, x1, y1);
      checkPoint(bounds, x2, y2);
      if (!Number.isInteger(ms) || ms < SWIPE_MIN_MS || ms > SWIPE_MAX_MS) {
        throw new HelperError("bad_argument", "The swipe duration is outside 100 to 1000 ms.");
      }
      return call(
        HELPER_ROUTES.swipe,
        baseTimeout(HELPER_ROUTES.swipe) + ms,
        { x1, y1, x2, y2, ms },
        expectOk,
      );
    },

    async activate() {
      return call(HELPER_ROUTES.activate, baseTimeout(HELPER_ROUTES.activate), undefined, expectOk);
    },

    async openLink(url) {
      if (!LINK_PATTERN.test(url)) {
        throw new HelperError(
          "bad_argument",
          "The link is not a scheme and at most 280 characters.",
        );
      }
      return call(HELPER_ROUTES.open, baseTimeout(HELPER_ROUTES.open), { url }, expectOk);
    },

    async shutdown() {
      return call(HELPER_ROUTES.shutdown, baseTimeout(HELPER_ROUTES.shutdown), undefined, expectOk);
    },
  };
}

function noop(): void {}

function checkBounds(bounds: ScreenBounds): void {
  if (!validateCoordinate(bounds.width) || !validateCoordinate(bounds.height)) {
    throw new HelperError("bad_argument", "The screen size is not valid.");
  }
  if (bounds.width <= 0 || bounds.height <= 0) {
    throw new HelperError("bad_argument", "The screen size is not valid.");
  }
}

/** A point is inside the frame when it is at or after the top left and before the far edges. */
function checkPoint(bounds: ScreenBounds, x: number, y: number): void {
  if (!validateCoordinate(x) || !validateCoordinate(y)) {
    throw new HelperError("bad_argument", "A point is not a finite number of points.");
  }
  if (x >= bounds.width || y >= bounds.height) {
    throw new HelperError("bad_argument", "A point is outside the app's frame.");
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Answers

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reasonOf(value: unknown): string | undefined {
  return typeof value === "string" && REASON_PATTERN.test(value) ? value : undefined;
}

/** Turns a status and a body into the parsed answer, or throws the error the status and the body name. */
function interpret(status: number, text: string): Record<string, unknown> {
  if (status === 401) throw new HelperError("unauthorized", "The helper refused the token.");
  if (status === 404) throw new HelperError("not_found", "The helper has no such route.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HelperError("bad_answer", "The helper answered with something that is not JSON.");
  }
  if (!isRecord(parsed)) {
    throw new HelperError("bad_answer", "The helper's answer is not an object.");
  }
  if (parsed.ok === false) {
    // The reason is one of the helper's fixed words (`modal`, `busy`, ...): it says nothing the app showed.
    const reason = reasonOf(parsed.reason);
    const named = reason === undefined ? "" : ` (${reason})`;
    throw new HelperError("refused", `The helper refused the request${named}.`, reason);
  }
  if (status === 400) throw new HelperError("bad_request", "The helper rejected the request.");
  if (status !== 200)
    throw new HelperError("bad_answer", "The helper answered with an unexpected status.");
  return parsed;
}

function readState(answer: Record<string, unknown>): HelperState {
  const { app, modal, keyboardUp, screen } = answer;
  const apps = ["foreground", "background", "notRunning", "unknown"];
  const modals = ["none", "alert", "sheet", "unknown"];
  if (
    typeof app !== "string" ||
    !apps.includes(app) ||
    typeof modal !== "string" ||
    !modals.includes(modal) ||
    typeof keyboardUp !== "boolean" ||
    !isRecord(screen) ||
    typeof screen.width !== "number" ||
    typeof screen.height !== "number" ||
    typeof screen.scale !== "number"
  ) {
    throw new HelperError("bad_answer", "The helper's state answer is not as expected.");
  }
  return {
    app: app as HelperState["app"],
    modal: modal as HelperState["modal"],
    keyboardUp,
    screen: { width: screen.width, height: screen.height, scale: screen.scale },
  };
}

function readSnapshot(answer: Record<string, unknown>): HelperSnapshot {
  const { elements, truncated } = answer;
  if (!Array.isArray(elements) || typeof truncated !== "boolean") {
    throw new HelperError("bad_answer", "The helper's snapshot answer is not as expected.");
  }
  if (elements.length > MAX_SNAPSHOT_ELEMENTS) {
    throw new HelperError("oversize_answer", "The helper's snapshot has too many elements.");
  }
  // The elements' own shape is checked by `tree.ts`, which cuts or refuses a hostile tree.
  return { elements: elements as HelperSnapshot["elements"], truncated };
}
