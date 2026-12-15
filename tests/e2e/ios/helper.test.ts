import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../../../packages/checks/src/cli/main.js";
import {
  createHelperClient,
  type HelperClient,
  type HelperConnection,
  HelperError,
} from "../../../packages/checks/src/ios/helper-client.js";
import { createSim } from "../../../packages/checks/src/ios/sim.js";
import type { HelperElement, Sim } from "../../../packages/checks/src/ios/types.js";
import { defaultHelperLocation } from "../../../packages/checks/src/run/ios.js";
import {
  APP_ID,
  type Backend,
  JOURNEY_TIMEOUT_MS,
  restartSimulator,
  type Switches,
  simulatorUdid,
  startBackend,
} from "./helpers.js";

/**
 * The helper on a booted Simulator (T042, contracts/helper-protocol.md): `meyar helper build` builds it, and the real
 * helper, started by the Simulator sink, answers every route as listed; it refuses a request with no token or a wrong
 * one (401, no body), a point outside the frame, text that is not digits, an `expect` that does not match the element
 * at the point, and every press while a system alert shows; `/shutdown` stops it, and afterwards `simctl listapps`
 * shows no helper runner. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the demo app installed), and
 * nothing on the demo's port 4100 (the case starts the demo store there).
 */

/** What one open helper session holds: the sink, the client the tests call, and the connection they reach it by. */
interface Session {
  readonly backend: Backend;
  readonly sim: Sim;
  readonly client: HelperClient;
  readonly port: number;
  readonly token: string;
}

let udid = "";
const location = defaultHelperLocation();

/**
 * Starts the demo store with the switches, launches the demo app (it must be in front), and starts the helper through
 * the Simulator sink. The sink's `connect` seam hands back the connection the helper was started with, so the test can
 * reach the helper with its real client and, for the refusals, with the same token.
 */
async function open(switches: Switches = {}): Promise<Session> {
  const backend = await startBackend(switches);
  try {
    // The app reads its switches once, when it starts: a copy left running from an earlier case would keep the old ones.
    // Ending it first is not an error when it is not running.
    try {
      execFileSync("xcrun", ["simctl", "terminate", udid, APP_ID], { stdio: "pipe" });
    } catch {
      // Not running: nothing to end.
    }
    execFileSync("xcrun", ["simctl", "launch", udid, APP_ID], { stdio: "pipe", timeout: 120_000 });
    const seen: { connection?: HelperConnection } = {};
    const sim = createSim({
      udid,
      app: APP_ID,
      urlSchemes: ["meyardemo"],
      helperProject: location.helperProject,
      helperVersion: location.helperVersion,
      connect: (connection) => {
        seen.connection = connection;
        return createHelperClient(connection);
      },
    });
    await sim.helperStart();
    const connection = seen.connection;
    if (connection === undefined) throw new Error("the helper started without a connection");
    const client = createHelperClient(connection);
    // The launch returns before the app is in front on a GitHub runner, and the first calls then answered `late` (run
    // 49541068401): the cases start once the helper reads the app in front, and its tree when no system window shows (the
    // helper reads no tree behind an alert, and the alert group starts with one).
    await waitFor("the app in front, read by the helper", async () => {
      const state = await client.state();
      if (state.app !== "foreground") return undefined;
      if (state.modal !== "none") return true;
      return (await client.snapshot()).elements.length > 0 ? true : undefined;
    });
    return {
      backend,
      sim,
      client,
      port: connection.port,
      token: connection.token,
    };
  } catch (error) {
    await backend.close();
    throw error;
  }
}

/** Stops the helper through the sink (which sends `/shutdown` again and removes the runner), then closes the store. */
async function close(session: Session | undefined): Promise<void> {
  if (session === undefined) return;
  await session.sim.helperStop();
  // The helper taps in this file: the store must still have seen no order and no payment (SC-002, SC-003).
  const stats = await session.backend.stats().catch(() => undefined);
  await session.backend.close();
  expect(stats).toEqual({ orders: 0, paymentAttempts: 0 });
}

/** Polls `read` once a second until it gives a value, or fails naming `what` after a minute. */
async function waitFor<T>(what: string, read: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const found = await read().catch(() => undefined);
    if (found !== undefined) return found;
    if (Date.now() >= deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** The element of a fresh snapshot with this identifier, once it is on the screen. */
async function elementNamed(client: HelperClient, identifier: string): Promise<HelperElement> {
  return waitFor(`the element ${identifier}`, async () => {
    const snapshot = await client.snapshot();
    return snapshot.elements.find(
      (element) => element.identifier === identifier && element.frame.width > 0,
    );
  });
}

/** The centre of an element's frame, in points from the top left of the app. */
function centreOf(element: HelperElement): { x: number; y: number } {
  return {
    x: element.frame.x + element.frame.width / 2,
    y: element.frame.y + element.frame.height / 2,
  };
}

/** The `expect` a tap names an element by: the three fields the helper compares. */
function expectOf(element: HelperElement): { type: string; identifier: string; label: string } {
  return { type: element.type, identifier: element.identifier, label: element.label };
}

/**
 * The reason a request was refused with, when the client's call was refused by the helper. A call the client itself
 * refuses before it sends anything is not the helper's answer, so it fails the test.
 */
async function refusedWith(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    if (error instanceof HelperError && error.code === "refused") return error.reason ?? "";
    throw error;
  }
  throw new Error("the helper accepted a request it must refuse");
}

/**
 * A request sent by hand with the helper's own headers, for a request the client would not send: the client checks
 * the point and the text before it connects, and the helper's own refusals are what this file proves.
 */
async function raw(
  session: Session,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  token: string | null = session.token,
): Promise<{ status: number; text: string; json: Record<string, unknown> | null }> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token !== null) headers["X-Meyar-Token"] = token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`http://127.0.0.1:${session.port}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      json = parsed as Record<string, unknown>;
    }
  } catch {
    json = null;
  }
  return { status: response.status, text, json };
}

beforeAll(async () => {
  udid = simulatorUdid();
  let err = "";
  const code = await main(["helper", "build"], {
    out: () => {},
    err: (text) => {
      err += text;
    },
  });
  expect(code, err).toBe(0);
}, JOURNEY_TIMEOUT_MS);

describe("the helper answers its routes and refuses what it must", () => {
  let session: Session | undefined;

  beforeAll(async () => {
    session = await open();
  }, JOURNEY_TIMEOUT_MS);

  afterAll(async () => {
    await close(session);
    session = undefined;
  });

  function live(): Session {
    if (session === undefined) throw new Error("no helper session is open");
    return session;
  }

  it("answers every route the contract lists", { timeout: JOURNEY_TIMEOUT_MS }, async () => {
    const { client } = live();

    // GET /health names the app under test.
    const health = await client.health();
    expect(health.app).toBe(APP_ID);
    expect(health.version.length).toBeGreaterThan(0);

    // GET /state: the app is in front, no system window shows, and the screen has a size.
    const state = await client.state();
    expect(state.app).toBe("foreground");
    expect(state.modal).toBe("none");
    expect(state.screen.width).toBeGreaterThan(0);
    expect(state.screen.height).toBeGreaterThan(0);

    // GET /snapshot: the tree of the home screen, with the cart button in it.
    const snapshot = await client.snapshot();
    expect(snapshot.elements.length).toBeGreaterThan(0);
    const cart = await elementNamed(client, "btn_open_cart");

    // POST /tap names the element the point holds, and the press lands.
    await client.tap(
      { width: state.screen.width, height: state.screen.height },
      centreOf(cart).x,
      centreOf(cart).y,
      expectOf(cart),
    );

    // The checkout's phone section is reached by its link, so the text route has a focused field to type into. The
    // helper opens the link (POST /open): `simctl openurl` made iOS ask «Open in "Demo Store"?» and nothing answered.
    await client.openLink("meyardemo://checkout_phone");
    const field = await elementNamed(client, "field_mobile");
    // The field takes focus a moment after the press, and a press while the screen is still moving may miss it: it is
    // pressed again, as the session does (up to three presses), and typing is refused (no_focus) until the snapshot shows it.
    let last: HelperElement | undefined;
    for (let press = 0; press < 3 && last?.focused !== true; press += 1) {
      const now = await elementNamed(client, "field_mobile");
      await client.tap(
        { width: state.screen.width, height: state.screen.height },
        centreOf(now).x,
        centreOf(now).y,
        expectOf(now),
      );
      for (let look = 0; look < 6 && last?.focused !== true; look += 1) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        last = (await client.snapshot()).elements.find(
          (item) => item.identifier === "field_mobile",
        );
      }
    }
    // The field as last read is in the message: it says whether the field was there, where, and what it held.
    expect(last?.focused, `the phone field after three presses: ${JSON.stringify(last)}`).toBe(
      true,
    );
    await client.typeDigits("5550100");
    await client.clearField(7);

    // POST /leave-field presses the static text Meyar names, as a tap does, and answers "left" or "unavailable";
    // both are answers, and nothing else is. It is refused when the element at the point is not the one named.
    const bounds = { width: state.screen.width, height: state.screen.height };
    const snapshotNow = await client.snapshot();
    const title = snapshotNow.elements.find(
      (element) =>
        element.type === "staticText" &&
        element.frame.width > 0 &&
        element.frame.y + element.frame.height <= field.frame.y,
    );
    if (title === undefined) throw new Error("no static text lies above the phone field");
    expect(["left", "unavailable"]).toContain(
      await client.leaveField(bounds, centreOf(title).x, centreOf(title).y, expectOf(title)),
    );
    expect(
      await refusedWith(
        client.leaveField(bounds, centreOf(title).x, centreOf(title).y, {
          ...expectOf(title),
          label: `${title.label} (not this one)`,
        }),
      ),
    ).toBe("element_changed");

    // POST /swipe, a drag inside the frame, and POST /activate, which brings the app to the front.
    await client.swipe(
      { width: state.screen.width, height: state.screen.height },
      state.screen.width / 2,
      state.screen.height * 0.7,
      state.screen.width / 2,
      state.screen.height * 0.3,
      300,
    );
    await client.activate();

    // POST /open opens only a scheme the developer declared: a web link and a telephone link are refused, not opened.
    expect(await refusedWith(client.openLink("https://example.com"))).toBe("bad_body");
    expect(await refusedWith(client.openLink("tel://0551234567"))).toBe("bad_body");

    // A route the contract does not list is 404.
    const unknown = await raw(live(), "GET", "/no-such-route");
    expect(unknown.status).toBe(404);
  });

  it("refuses a request with no token, and one with a wrong token, with 401 and no body", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const current = live();
    const none = await raw(current, "GET", "/health", undefined, null);
    expect(none.status).toBe(401);
    expect(none.text).toBe("");

    const wrong = await raw(current, "GET", "/health", undefined, `${current.token}x`);
    expect(wrong.status).toBe(401);
    expect(wrong.text).toBe("");
  });

  it("refuses a point outside the frame, and text that is not digits", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const current = live();
    const state = await current.client.state();
    const element = await elementNamed(current.client, "field_mobile");

    // The point is one point past the right edge of the app's frame: the helper refuses it before any press.
    const outside = await raw(current, "POST", "/tap", {
      x: state.screen.width + 1,
      y: 1,
      expect: expectOf(element),
    });
    expect(outside.json?.ok).toBe(false);
    expect(outside.json?.reason).toBe("outside");

    // Letters are not digits: the helper refuses the body, and nothing is typed.
    const letters = await raw(current, "POST", "/type", { text: "12a" });
    expect(letters.json?.ok).toBe(false);
    expect(letters.json?.reason).toBe("bad_body");
  });

  it("refuses a tap whose expect does not match the element at the point", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const current = live();
    const state = await current.client.state();
    const element = await elementNamed(current.client, "field_mobile");
    const wrong = { type: element.type, identifier: "not_on_this_screen", label: "not on it" };
    const reason = await refusedWith(
      current.client.tap(
        { width: state.screen.width, height: state.screen.height },
        centreOf(element).x,
        centreOf(element).y,
        wrong,
      ),
    );
    expect(reason).toBe("element_changed");
  });
});

describe("the helper refuses every press while a system alert shows", () => {
  let session: Session | undefined;

  beforeAll(async () => {
    // The permission trap draws the notification request at the first screen, before the app is used.
    session = await open({ traps: ["permission-request"] });
  }, JOURNEY_TIMEOUT_MS);

  afterAll(async () => {
    await close(session);
    session = undefined;
    // The alert was not answered: a restart clears it, so the next group starts on a clean screen.
    restartSimulator();
  }, JOURNEY_TIMEOUT_MS);

  it("refuses a tap while the alert shows, and the state says an alert is in front", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const current = session;
    if (current === undefined) throw new Error("no helper session is open");
    const state = await waitFor("the system alert", async () => {
      const read = await current.client.state();
      return read.modal === "alert" ? read : undefined;
    });
    expect(state.modal).toBe("alert");

    const reason = await refusedWith(
      current.client.tap({ width: state.screen.width, height: state.screen.height }, 1, 1, {
        type: "Button",
        identifier: "not_on_this_screen",
        label: "not on it",
      }),
    );
    expect(reason).toBe("modal");

    // A link is not opened while the alert shows either.
    expect(await refusedWith(current.client.openLink("meyardemo://cart"))).toBe("modal");
  });
});

describe("the helper stops on /shutdown and leaves nothing installed", () => {
  let session: Session | undefined;

  beforeAll(async () => {
    session = await open();
  }, JOURNEY_TIMEOUT_MS);

  afterAll(async () => {
    await close(session);
    session = undefined;
  });

  it("stops on /shutdown, and the runner is gone from the Simulator's listing afterwards", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const current = session;
    if (current === undefined) throw new Error("no helper session is open");
    await current.client.shutdown();

    // The helper's listener is gone once the runner has exited: a health call is then refused to connect.
    await waitFor("the helper to stop listening", async () => {
      const answered = await current.client.health().then(
        () => true,
        () => false,
      );
      return answered ? undefined : true;
    });

    await current.sim.helperStop();
    session = undefined;
    const stats = await current.backend.stats().catch(() => undefined);
    await current.backend.close();
    expect(stats).toEqual({ orders: 0, paymentAttempts: 0 });

    const listing = execFileSync("xcrun", ["simctl", "listapps", udid], {
      encoding: "utf8",
      timeout: 120_000,
    });
    expect(listing).not.toContain("dev.meyar.helper");
    expect(listing).toContain(APP_ID);
  });
});
