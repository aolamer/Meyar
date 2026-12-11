import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AppLogReader, longName, splitTop } from "../src/signals/app-log.js";
import type { TrackingEvent } from "../src/signals/types.js";

const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "signals",
  "firebase",
);

const START_MS = 1796947200000;

const PLANNED: Readonly<Record<string, readonly string[]>> = {
  add_to_cart: ["currency", "value", "items"],
  screen_view: ["firebase_screen", "firebase_screen_class", "user_id"],
  purchase: ["currency", "value"],
  user_engagement: ["engagement_time_msec"],
};

function reader(): AppLogReader {
  return new AppLogReader({
    endpoint: "firebase",
    plannedParams: (platform, name) => (platform === "firebase" ? (PLANNED[name] ?? []) : []),
    identifying: [],
    startMs: START_MS,
  });
}

function lines(name: string): string[] {
  return readFileSync(path.join(FIXTURES, name), "utf8").split(/\r?\n/);
}

/** Every event of a fixture, fed in order through one reader, as the run would feed them. */
function androidEvents(): TrackingEvent[] {
  const app = reader();
  return lines("android-logcat.txt").flatMap((line) => app.feedAndroidLine(line));
}

function iosEvents(): TrackingEvent[] {
  const app = reader();
  return lines("ios-log-stream.ndjson").flatMap((line) => app.feedIosRecord(line));
}

describe("AppLogReader, Android", () => {
  it("reads a line as a real emulator writes it, with the time padded by spaces (T051, run 48787560634)", () => {
    // The head of the line is copied from the emulator; the bundle is the demo app's own.
    const line =
      "         1796947200.150  2948  2948 I FA      : Logging event (FE): add_to_cart(_add), Bundle[{ga_event_origin(_o)=app, currency=SAR, value=57.5, items=[Bundle[{item_id=sample-1, item_name=Sample product, price=57.5, quantity=1}]]}]";
    const [event] = reader().feedAndroidLine(line);
    expect(event?.name).toBe("add_to_cart");
    expect(event?.atMs).toBe(150);
    expect(event?.params.currency).toBe("SAR");
  });

  it("drops a line logged before the run started: the device's log is never cleared (9.0.0)", () => {
    const [first] = lines("android-logcat.txt").filter((line) =>
      line.includes("Logging event (FE)"),
    );
    const epoch = Number.parseFloat(first ?? "");
    expect(Number.isFinite(epoch)).toBe(true);
    const late = new AppLogReader({
      endpoint: "firebase",
      plannedParams: () => [],
      identifying: [],
      startMs: epoch * 1000 + 1,
    });
    expect(late.feedAndroidLine(first ?? "")).toEqual([]);
    expect(reader().feedAndroidLine(first ?? "")).toHaveLength(1);
  });

  it("reads an FE line into the long event name, its planned parameters and its item list", () => {
    const [addToCart] = androidEvents();
    expect(addToCart?.name).toBe("add_to_cart");
    expect(addToCart?.platform).toBe("firebase");
    expect(addToCart?.endpoint).toBe("firebase");
    expect(addToCart?.delivered).toBe(true);
    expect(addToCart?.consentSignal).toBeNull();
    expect(addToCart?.atMs).toBe(100);
    expect(addToCart?.params.currency).toBe("SAR");
    expect(addToCart?.params.value).toBe(57.5);
    expect(addToCart?.params.items).toEqual([
      { item_id: "SKU-TEST-1", item_name: "Sample Shirt", quantity: 1, price: 57.5 },
    ]);
  });

  it("keeps the bundle's other parameters as names only", () => {
    const [addToCart] = androidEvents();
    expect(addToCart?.params).not.toHaveProperty("ga_event_origin");
    expect(addToCart?.otherNames).toEqual(["ga_event_origin"]);
  });

  it("drops an FA-SVC line of the same name within a second, and keeps the FE line", () => {
    const events = androidEvents();
    expect(events.filter((event) => event.name === "add_to_cart")).toHaveLength(1);
    expect(events.filter((event) => event.name === "screen_view")).toHaveLength(1);
  });

  it("keeps an FA-SVC line that has no FE line before it", () => {
    const events = androidEvents();
    expect(events.map((event) => event.name)).toEqual([
      "add_to_cart",
      "screen_view",
      "user_engagement",
    ]);
    expect(events[2]?.params.engagement_time_msec).toBe(1200);
  });

  it("ignores noise lines and a cut-off FE line", () => {
    const app = reader();
    const noise = [
      "--------- beginning of main",
      "1796947200.050  4321  4321 I ActivityThread: start proc",
      "1796947202.100  4321  4350 D FA      : Upload scheduled in 300 seconds",
      "1796947202.200  4321  4350 W FA      : Consent is not set; analytics storage stays on",
      "1796947202.300  4321  4321 I ActivityThread: 0 gc",
      "1796947204.000  4321  4350 I FA      : Logging event (FE): purchase(_p), Bundle[{currency=SAR, value=12",
      "no timestamp: I FA      : Logging event (FE): add_to_cart(_add), Bundle[{currency=SAR}]",
    ];
    expect(noise.flatMap((line) => app.feedAndroidLine(line))).toEqual([]);
  });
});

describe("AppLogReader, iOS", () => {
  it("reads the multi-line Logging event message into a named event", () => {
    const [screenView, addToCart] = iosEvents();
    expect(screenView?.name).toBe("screen_view");
    expect(screenView?.platform).toBe("firebase");
    // 10:00:01.123 at +03:00 is 07:00:01.123 UTC, measured from the run's start.
    expect(screenView?.atMs).toBe(Date.parse("2026-12-11T07:00:01.123Z") - START_MS);
    expect(screenView?.params.firebase_screen).toBe("Home");
    expect(screenView?.params.firebase_screen_class).toBe("HomeViewController");
    expect(addToCart?.name).toBe("add_to_cart");
    expect(addToCart?.params.currency).toBe("SAR");
    expect(addToCart?.params.value).toBe(57.5);
  });

  it("gives no event for a message cut off before its closing brace, or for other records", () => {
    const events = iosEvents();
    expect(events.map((event) => event.name)).toEqual(["screen_view", "add_to_cart"]);
    const app = reader();
    expect(app.feedIosRecord("not a json record")).toEqual([]);
    expect(
      app.feedIosRecord(
        '{"timestamp":"2026-12-11 10:00:03.000000+0300","eventMessage":"launched"}',
      ),
    ).toEqual([]);
  });
});

describe("identifying parameters and raw lines", () => {
  it("drops an identifying parameter's value and keeps its name", () => {
    const screenView = androidEvents().find((event) => event.name === "screen_view");
    expect(screenView?.params).not.toHaveProperty("user_id");
    expect(screenView?.identifying).toEqual(["user_id"]);
    expect(screenView?.otherNames).toEqual(["engagement_time_msec", "ga_event_origin"]);
  });

  it("holds no identifying value and no raw line text in any output", () => {
    const output = JSON.stringify([...androidEvents(), ...iosEvents()]);
    expect(output).not.toContain("TEST-USER-0001");
    expect(output).not.toContain("Logging event");
    expect(output).not.toContain("Bundle[");
    expect(output).not.toContain("I-ACS023051");
  });
});

describe("helpers", () => {
  it("reads the long name of name(short)", () => {
    expect(longName("add_to_cart(_add)")).toBe("add_to_cart");
    expect(longName("screen_view (_vs)")).toBe("screen_view");
    expect(longName("plain")).toBe("plain");
  });

  it("splits only outside brackets", () => {
    expect(splitTop("a=1, b=[x, y], c=2", ", ")).toEqual(["a=1", "b=[x, y]", "c=2"]);
  });
});

describe("the demo apps' recorded journeys, end to end", () => {
  const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const ANDROID_JOURNEY = path.join(
    REPO,
    "fixtures",
    "demo-app",
    "recorded",
    "14-analytics",
    "journey-lines.txt",
  );
  const IOS_JOURNEY = path.join(
    REPO,
    "fixtures",
    "demo-ios-app",
    "recorded",
    "analytics",
    "journey.ndjson",
  );
  const JOURNEY_NAMES = [
    "screen_view",
    "screen_view",
    "view_item",
    "add_to_cart",
    "screen_view",
    "screen_view",
    "begin_checkout",
  ];
  const planAll = () => ["currency", "value", "items", "screen_name", "screen_class"];

  function journeyReader(): AppLogReader {
    return new AppLogReader({
      endpoint: "firebase",
      plannedParams: planAll,
      identifying: [],
      startMs: START_MS,
    });
  }

  it("reads the Android journey, with an epoch prefixed to each line, into its events in order", () => {
    const app = journeyReader();
    const events = readFileSync(ANDROID_JOURNEY, "utf8")
      .split(/\r?\n/)
      .filter((line) => line.trim() !== "")
      .flatMap((line, index) => {
        // Each FE line is followed by its FA-SVC twin in the sample, 10 ms later: the twin is dropped.
        const epoch = (1796947200 + index * 0.01).toFixed(3);
        return app.feedAndroidLine(`${epoch}  4321  4350 ${line}`);
      });
    expect(events.map((event) => event.name)).toEqual(JOURNEY_NAMES);
    const viewItem = events[2];
    expect(viewItem?.params.items).toEqual([
      { item_id: "sample-1", item_name: "Sample product", price: 57.5, quantity: 1 },
    ]);
    expect(events[0]?.params.screen_name).toBe("home");
  });

  it("reads the iOS journey into its events in order, with items as a list of records", () => {
    const app = journeyReader();
    const events = readFileSync(IOS_JOURNEY, "utf8")
      .split(/\r?\n/)
      .filter((line) => line.trim() !== "")
      .flatMap((line) => app.feedIosRecord(line));
    expect(events.map((event) => event.name)).toEqual(JOURNEY_NAMES);
    const addToCart = events[3];
    expect(addToCart?.params.currency).toBe("SAR");
    expect(addToCart?.params.value).toBe(42.5);
    expect(addToCart?.params.items).toEqual([
      { item_id: "ajwa-dates-500g", item_name: "Ajwa Dates 500 g", price: 42.5, quantity: 1 },
    ]);
    expect(events[0]?.params.screen_name).toBe("home");
  });

  it("keeps an iOS items value it cannot read as text", () => {
    const app = new AppLogReader({
      endpoint: "firebase",
      plannedParams: () => ["items"],
      identifying: [],
      startMs: START_MS,
    });
    const record = (value: string) =>
      JSON.stringify({
        timestamp: "2026-12-11 09:00:01.000000+0300",
        eventMessage: `[FirebaseAnalytics][I-ACS023051] Logging event: origin, name, params: app, view_item, {\n  items = ${value};\n}`,
      });
    const [unreadable] = app.feedIosRecord(record("[{ item_id }]"));
    expect(unreadable?.params.items).toBe("[{ item_id }]");
  });
});
