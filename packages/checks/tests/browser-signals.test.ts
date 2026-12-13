import type { IncomingMessage, ServerResponse } from "node:http";
import { chromium, type Page } from "playwright";
import { describe, expect, it } from "vitest";
import { PhaseController } from "../src/safety/phases.js";
import {
  contextOptionsBlockingServiceWorkers,
  createRequestFilter,
  type RequestFilter,
} from "../src/safety/request-filter.js";
import { createSiteScope } from "../src/safety/scope.js";
import { SignalRecorder, type VisitRecord } from "../src/signals/recorder.js";
import type { TrackingEndpoint } from "../src/signals/types.js";
import { type NamedShape, WebSignals } from "../src/signals/web.js";
import { html, type Site, send, startSite } from "./test-servers.js";

const TEST_TIMEOUT = 30_000;

/** The tracking host is a second local server: same address, another port, so not the store. */
const GA4: TrackingEndpoint = {
  id: "test.ga4",
  platform: "ga4",
  hosts: ["127.0.0.1"],
  paths: ["/g/collect"],
  format: "ga4",
};

type Rig = {
  site: Site;
  tracker: Site;
  page: Page;
  phases: PhaseController;
  filter: RequestFilter;
  signals: WebSignals;
};

async function withRig(
  options: { send: boolean; page: (tracker: Site) => string; shapes?: readonly NamedShape[] },
  fn: (rig: Rig) => Promise<void>,
): Promise<void> {
  const tracker = await startSite((_req, res) => send(res, 204, {}, ""));
  const site = await startSite((req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (path === "/") return html(res, options.page(tracker));
    if (path === "/next") return html(res, "<p>صفحة ثانية</p>");
    if (path === "/api/ok") return send(res, 200, { "content-type": "application/json" }, "{}");
    if (path === "/api/broken") return send(res, 500, {}, "broken");
    if (path === "/api/drop") return res.socket?.destroy();
    if (path === "/api/slow") {
      setTimeout(() => send(res, 200, {}, "{}"), 2_000);
      return;
    }
    return send(res, 404, {}, "not found");
  });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
    const page = await context.newPage();
    const scope = createSiteScope(site.origin);
    const phases = new PhaseController();
    const signals = new WebSignals({
      recorder: new SignalRecorder({
        identifying: [],
        plannedParams: () => [],
        send: options.send,
      }),
      scope,
      storeHost: new URL(site.origin).host,
      planEndpoints: [],
      packEndpoints: [GA4],
      send: options.send,
      ...(options.shapes === undefined ? {} : { shapes: options.shapes }),
    });
    const filter = await createRequestFilter(context, {
      scope,
      page,
      phases: () => phases.current,
      signals,
    });
    signals.attach(page);
    await fn({ site, tracker, page, phases, filter, signals });
  } finally {
    await browser.close();
    await site.close();
    await tracker.close();
  }
}

/** Opens the step's visit, goes to the address, lands the visit and waits for `done` on the page. */
async function step(rig: Rig, index: number, address: string): Promise<void> {
  rig.signals.openVisit({ scenario: "buy", step: index, page: null });
  await rig.page.goto(address);
  rig.signals.landVisit("buy", "home");
  await rig.page.waitForFunction(() => (window as { done?: boolean }).done === true, undefined, {
    timeout: 10_000,
  });
}

function onlyVisit(signals: WebSignals): VisitRecord {
  const visits = signals.recorder.visits();
  expect(visits).toHaveLength(1);
  return visits[0] as VisitRecord;
}

const CALLS_PAGE = `<p>المتجر</p><script>
  const aborter = new AbortController();
  const calls = [
    fetch("/api/ok?email=secret%40example.com&city=riyadh"),
    fetch("/api/broken"),
    fetch("/api/drop"),
    fetch("/api/slow", { signal: aborter.signal }),
  ];
  setTimeout(() => aborter.abort(), 100);
  console.error("the page broke");
  Promise.allSettled(calls).then(() => setTimeout(() => { window.done = true; }, 200));
</script>`;

describe("the page's calls to the store and its console (T018)", () => {
  it("records a 500, a dropped call, a cancelled call and a console error, by outcome", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await withRig({ send: false, page: () => CALLS_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      const visit = onlyVisit(rig.signals);
      const byPattern = new Map(visit.calls.map((call) => [call.pattern.split("?")[0], call]));
      expect(byPattern.get("/api/ok")).toMatchObject({
        method: "GET",
        status: 200,
        outcome: "answered",
      });
      expect(byPattern.get("/api/broken")).toMatchObject({ status: 500, outcome: "answered" });
      expect(byPattern.get("/api/drop")).toMatchObject({ status: null, outcome: "failed" });
      expect(byPattern.get("/api/slow")).toMatchObject({ status: null, outcome: "cancelled" });
      expect(visit.calls).toHaveLength(4);
      expect(visit.consoleErrors).toBe(1);
      const counts = rig.signals.recorder.stepSignals("buy", 0);
      expect(counts.calls).toMatchObject({ total: 4, failed: 2 });
      expect(counts.consoleErrors).toBe(1);
    });
  });

  it("keeps a query's names and never its values", { timeout: TEST_TIMEOUT }, async () => {
    await withRig({ send: false, page: () => CALLS_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      const visit = onlyVisit(rig.signals);
      expect(visit.calls.map((call) => call.pattern)).toContain("/api/ok?city&email");
      const kept = JSON.stringify(rig.signals.recorder.visits());
      expect(kept).not.toContain("secret");
      expect(kept).not.toContain("riyadh");
    });
  });

  it("records a call the filter refused as refused, never as failed", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const page = () => `<p>الدفع</p><script>
      window.post = () => fetch("/api/ok", { method: "POST", body: "{}" })
        .catch(() => undefined)
        .then(() => setTimeout(() => { window.posted = true; }, 200));
      window.done = true;
    </script>`;
    await withRig({ send: false, page }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      rig.phases.advanceTo("payment-latched");
      await rig.filter.latch();
      await rig.page.evaluate(() => (window as unknown as { post: () => void }).post());
      await rig.page.waitForFunction(() => (window as { posted?: boolean }).posted === true);
      const posted = onlyVisit(rig.signals).calls.filter((call) => call.method === "POST");
      expect(posted).toEqual([expect.objectContaining({ outcome: "refused", status: null })]);
      expect(rig.signals.recorder.stepSignals("buy", 0).calls.failed).toBe(0);
      expect(rig.site.hits.filter((hit) => hit.method === "POST")).toEqual([]);
    });
  });
});

const TRACKING_PAGE = (tracker: Site) => `<p>منتج</p><script>
  fetch("${tracker.origin}/g/collect?v=2&tid=G-TEST&en=page_view&ep.page_type=product", {
    method: "POST", mode: "no-cors", keepalive: true,
  }).catch(() => undefined).then(() => setTimeout(() => { window.done = true; }, 200));
</script>`;

describe("tracking requests in the request filter (T026)", () => {
  it("records a tracking request and stops it by default; it never reaches its host", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await withRig({ send: false, page: TRACKING_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      const visit = onlyVisit(rig.signals);
      expect(visit.tracking.map((event) => [event.name, event.delivered])).toEqual([
        ["page_view", false],
      ]);
      expect(rig.tracker.hits).toEqual([]);
      // A tracking request is not a call to the store.
      expect(visit.calls).toEqual([]);
      expect(rig.filter.blocked).toEqual([]);
    });
  });

  // Spec 010, FR-040: a tag that sees a failure sends again, and the run would count the event twice.
  it("answers every way a tag sends as a success, and nothing reaches its host", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const page = (tracker: Site) => `<p>منتج</p><script>
      const to = (name) => "${tracker.origin}/g/collect?v=2&tid=G-TEST&en=" + name;
      const element = (tag, name) => new Promise((resolve) => {
        const made = document.createElement(tag);
        made.onload = () => resolve(tag + " loaded");
        made.onerror = () => resolve(tag + " failed");
        made.src = to(name);
        document.head.append(made);
      });
      const xhr = () => new Promise((resolve) => {
        const request = new XMLHttpRequest();
        request.onload = () => resolve("xhr " + request.status);
        request.onerror = () => resolve("xhr failed");
        request.withCredentials = true;
        request.open("POST", to("by_xhr"));
        request.send("{}");
      });
      const asked = (name, options) =>
        fetch(to(name), options).then((answer) => "fetch " + answer.ok, () => "fetch failed");
      Promise.all([
        asked("by_fetch", { method: "POST", credentials: "include" }),
        asked("by_json", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }),
        xhr(), element("img", "by_picture"), element("script", "by_script"),
      ]).then((all) => { window.outcomes = all; window.done = true; });
    </script>`;
    await withRig({ send: false, page }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      const outcomes = await rig.page.evaluate(
        () => (window as unknown as { outcomes: string[] }).outcomes,
      );
      expect(outcomes).toEqual([
        "fetch true",
        "fetch true",
        "xhr 204",
        "img loaded",
        "script loaded",
      ]);
      const sent = onlyVisit(rig.signals).tracking;
      expect(sent.map((event) => event.name).sort()).toEqual([
        "by_fetch",
        "by_json",
        "by_picture",
        "by_script",
        "by_xhr",
      ]);
      expect(sent.every((event) => !event.delivered)).toBe(true);
      expect(rig.tracker.hits).toEqual([]);
    });
  });

  it("lets it through with send on, and records it as delivered", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await withRig({ send: true, page: TRACKING_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      expect(onlyVisit(rig.signals).tracking.map((event) => event.delivered)).toEqual([true]);
      expect(rig.tracker.hits.map((hit) => hit.path)).toEqual(["/g/collect"]);
    });
  });

  it("stops it after the latch even with send on, and still records it", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const page = (tracker: Site) => `<p>الدفع</p><script>
      window.track = () => fetch("${tracker.origin}/g/collect?v=2&tid=G-TEST&en=purchase", {
        method: "POST", mode: "no-cors",
      }).catch(() => undefined).then(() => setTimeout(() => { window.tracked = true; }, 200));
      window.done = true;
    </script>`;
    await withRig({ send: true, page }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      rig.phases.advanceTo("payment-latched");
      await rig.filter.latch();
      await rig.page.evaluate(() => (window as unknown as { track: () => void }).track());
      await rig.page.waitForFunction(() => (window as { tracked?: boolean }).tracked === true);
      expect(onlyVisit(rig.signals).tracking.map((e) => [e.name, e.delivered])).toEqual([
        ["purchase", false],
      ]);
      expect(rig.tracker.hits).toEqual([]);
    });
  });

  it("leaves a request that matches no endpoint as the filter decided before", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const page = (tracker: Site) => `<p>المتجر</p><img src="${tracker.origin}/logo.png" alt="شعار"
      onload="window.done = true" onerror="window.done = true">`;
    await withRig({ send: false, page }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      expect(rig.tracker.hits.map((hit) => hit.path)).toEqual(["/logo.png"]);
      expect(onlyVisit(rig.signals).tracking).toEqual([]);
    });
  });

  it("gives a page's tracking request to the step that opened the page, not the next step", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await withRig({ send: false, page: TRACKING_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      rig.signals.openVisit({ scenario: "buy", step: 1, page: null });
      await rig.page.goto(`${rig.site.origin}/next`);
      rig.signals.landVisit("buy", "cart");
      const [first, second] = rig.signals.recorder.visits();
      expect(first?.tracking.map((event) => event.name)).toEqual(["page_view"]);
      expect(second?.tracking).toEqual([]);
    });
  });
});

describe("requests a page sends while it is being left", () => {
  // The browser sends these for a page that is going away, so no page route sees them. Measured on
  // 2026-12-11: without the browser layer, every one reached its host.
  const LEAVING_PAGE = (tracker: Site) => `<p>المتجر</p><script>
    window.addEventListener("pagehide", () => {
      navigator.sendBeacon("${tracker.origin}/g/collect?v=2&tid=G-TEST&en=user_engagement", "");
      fetch("${tracker.origin}/g/collect?v=2&tid=G-TEST&en=scroll", {
        method: "POST", mode: "no-cors", keepalive: true,
      }).catch(() => undefined);
      fetch("/api/ok", { method: "POST", body: "{}", keepalive: true }).catch(() => undefined);
    });
    window.done = true;
  </script>`;

  async function leave(rig: Rig): Promise<void> {
    rig.signals.openVisit({ scenario: "buy", step: 1, page: null });
    await rig.page.goto(`${rig.site.origin}/next`);
    rig.signals.landVisit("buy", "cart");
    await rig.page.waitForTimeout(500);
  }

  it("records a tracking beacon for the page being left, and stops it", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await withRig({ send: false, page: LEAVING_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      await leave(rig);
      const [first, second] = rig.signals.recorder.visits();
      expect(first?.tracking.map((event) => [event.name, event.delivered]).sort()).toEqual([
        ["scroll", false],
        ["user_engagement", false],
      ]);
      expect(second?.tracking).toEqual([]);
      expect(rig.tracker.hits).toEqual([]);
      // Before the latch, the page's own call to the store goes, as it would from a live page.
      expect(rig.site.hits.filter((hit) => hit.method === "POST").map((hit) => hit.path)).toEqual([
        "/api/ok",
      ]);
    });
  });

  it("sends nothing once the network is closed", { timeout: TEST_TIMEOUT }, async () => {
    await withRig({ send: true, page: LEAVING_PAGE }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      rig.phases.advanceTo("payment-latched");
      await rig.filter.latch();
      // The page is left by the browser closing it: the latch refuses every navigation.
      await rig.page.close({ runBeforeUnload: false });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(rig.tracker.hits).toEqual([]);
      expect(rig.site.hits.filter((hit) => hit.method === "POST")).toEqual([]);
    });
  });
});

describe("a named call's answer against its shape (T020, T021)", () => {
  it("counts the fields the answer lacks, and keeps their paths, never a value", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const page = () => `<p>منتج</p><script>
      fetch("/api/ok").then(() => setTimeout(() => { window.done = true; }, 200));
    </script>`;
    const shapes: NamedShape[] = [
      { method: "GET", path: "/api/ok", shape: { type: "object", required: ["days"] } },
    ];
    await withRig({ send: false, page, shapes }, async (rig) => {
      await step(rig, 0, `${rig.site.origin}/`);
      const [answered] = onlyVisit(rig.signals).calls;
      expect(answered?.shape?.errors).toBe(1);
      expect(answered?.shape?.paths).toHaveLength(1);
    });
  });
});
