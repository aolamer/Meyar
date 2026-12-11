import { describe, expect, it } from "vitest";
import { PER_RUN_CAP, PER_VISIT_CAP, patternOf, SignalRecorder } from "../src/signals/recorder.js";
import type { TrackingEndpoint } from "../src/signals/types.js";

const GA4: TrackingEndpoint = {
  id: "ga4",
  platform: "ga4",
  hosts: ["self"],
  paths: ["/g/collect"],
  format: "ga4",
};

const PLANNED: Record<string, readonly string[]> = {
  add_to_cart: ["currency", "value"],
};

function recorder(send = false): SignalRecorder {
  return new SignalRecorder({
    identifying: [],
    plannedParams: (platform, name) => (platform === "ga4" ? (PLANNED[name] ?? []) : []),
    send,
  });
}

const STORE = "https://store.example";

describe("assignment", () => {
  it("sends a web input to the visit that opened its document, so an unload beacon counts for the step that opened the page", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: "product", atMs: 0, documentId: "doc-1" });
    rec.openVisit({ scenario: "buy", step: 1, page: "cart", atMs: 100, documentId: "doc-2" });

    // The previous page's beacon arrives during the next step's navigation, with its document.
    rec.trackingRequest({
      documentId: "doc-1",
      atMs: 105,
      endpoint: GA4,
      events: [{ name: "add_to_cart", params: { currency: "SAR" } }],
      delivered: false,
    });
    // A request with no document is assigned by time: the visit open at 105 is the second one.
    rec.consoleError({ documentId: null, atMs: 105 });

    const [first, second] = rec.visits();
    expect(first?.tracking.map((e) => e.name)).toEqual(["add_to_cart"]);
    expect(second?.tracking).toEqual([]);
    expect(first?.consoleErrors).toBe(0);
    expect(second?.consoleErrors).toBe(1);
  });

  it("assigns a call with no document to the visit open at its time", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: null });
    rec.openVisit({ scenario: "buy", step: 1, page: null, atMs: 100, documentId: null });
    rec.storeCall({
      documentId: null,
      atMs: 50,
      method: "GET",
      url: `${STORE}/api/a`,
      status: 200,
      outcome: "answered",
      answerMs: 10,
    });
    const [first, second] = rec.visits();
    expect(first?.calls).toHaveLength(1);
    expect(second?.calls).toHaveLength(0);
  });

  it("counts inputs before any visit in beforeFirstVisit and drops them", () => {
    const rec = recorder();
    rec.consoleError({ documentId: null, atMs: 1 });
    rec.trackingRequest({
      documentId: "unknown",
      atMs: 2,
      endpoint: GA4,
      events: [{ name: "add_to_cart", params: {} }],
      delivered: false,
    });
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 10, documentId: null });
    expect(rec.beforeFirstVisit).toBe(2);
    expect(rec.visits()[0]?.tracking).toEqual([]);
  });

  it("assigns app events by the time of the visit open at that time", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "app", step: 0, page: "home", atMs: 0, documentId: null });
    rec.openVisit({ scenario: "app", step: 1, page: "cart", atMs: 1_000, documentId: null });
    rec.appEvent({
      atMs: 1_200,
      name: "add_to_cart",
      params: { currency: "SAR" },
      platform: "firebase",
    });
    const [first, second] = rec.visits();
    expect(first?.tracking).toEqual([]);
    expect(second?.tracking.map((e) => e.name)).toEqual(["add_to_cart"]);
  });

  it("records a request that matches an endpoint but parses to nothing as unreadable", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: "doc-1" });
    rec.trackingRequest({
      documentId: "doc-1",
      atMs: 5,
      endpoint: GA4,
      events: [],
      delivered: false,
    });
    expect(rec.visits()[0]?.unreadable).toEqual({ ga4: 1 });
    expect(rec.visits()[0]?.tracking).toEqual([]);
  });
});

describe("store calls", () => {
  it("keeps the path and the sorted query names, never the values or the URL", () => {
    expect(patternOf(`${STORE}/api/delivery?product=PLANTED-QUERY-VALUE&lang=ar#frag`)).toBe(
      "/api/delivery?lang&product",
    );
    expect(patternOf(`${STORE}/api/none`)).toBe("/api/none");
    expect(patternOf("not a url")).toBe("(unparsed)");
  });

  it("caps the pattern at 200 characters", () => {
    const long = `${STORE}/${"a".repeat(300)}`;
    expect(patternOf(long)).toHaveLength(200);
  });

  it("counts failed calls by status or outcome, and never counts cancelled or refused calls as failed", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: "d" });
    const base = { documentId: "d", atMs: 1, method: "GET", url: `${STORE}/api/x` };
    rec.storeCall({ ...base, status: 500, outcome: "answered", answerMs: 840 });
    rec.storeCall({ ...base, status: null, outcome: "failed", answerMs: null });
    rec.storeCall({ ...base, status: null, outcome: "cancelled", answerMs: 3 });
    rec.storeCall({ ...base, status: null, outcome: "refused", answerMs: 4 });
    rec.storeCall({ ...base, status: 200, outcome: "answered", answerMs: 20 });
    expect(rec.stepSignals("buy", 0).calls).toEqual({ total: 5, failed: 2, slowestMs: 840 });
  });
});

describe("caps", () => {
  it("keeps 200 store calls and 200 tracking events per visit, and counts the rest as dropped", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: "d" });
    for (let i = 0; i < PER_VISIT_CAP + 1; i += 1) {
      rec.storeCall({
        documentId: "d",
        atMs: 1,
        method: "GET",
        url: `${STORE}/api/x`,
        status: 200,
        outcome: "answered",
        answerMs: 1,
      });
      rec.trackingRequest({
        documentId: "d",
        atMs: 1,
        endpoint: GA4,
        events: [{ name: "add_to_cart", params: {} }],
        delivered: false,
      });
    }
    const visit = rec.visits()[0];
    expect(visit?.calls).toHaveLength(PER_VISIT_CAP);
    expect(visit?.tracking).toHaveLength(PER_VISIT_CAP);
    expect(visit?.dropped).toEqual({ calls: 1, tracking: 1 });
    expect(rec.stepSignals("buy", 0)).toMatchObject({
      calls: { total: PER_VISIT_CAP },
      tracking: { events: PER_VISIT_CAP },
      dropped: { calls: 1, tracking: 1 },
    });
  });

  it("keeps 2,000 of each per run, across visits", () => {
    const rec = recorder();
    const visits = PER_RUN_CAP / PER_VISIT_CAP + 1;
    for (let step = 0; step < visits; step += 1) {
      rec.openVisit({ scenario: "buy", step, page: null, atMs: step, documentId: `d${step}` });
      for (let i = 0; i < PER_VISIT_CAP; i += 1) {
        rec.storeCall({
          documentId: `d${step}`,
          atMs: step,
          method: "GET",
          url: `${STORE}/api/x`,
          status: 200,
          outcome: "answered",
          answerMs: 1,
        });
      }
    }
    const kept = rec.visits().reduce((sum, v) => sum + v.calls.length, 0);
    const dropped = rec.visits().reduce((sum, v) => sum + v.dropped.calls, 0);
    expect(kept).toBe(PER_RUN_CAP);
    expect(dropped).toBe(PER_VISIT_CAP);
  });
});

describe("consent", () => {
  it("opens each visit with the journey's consent state at that moment", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: null });
    rec.setConsent("buy", "given");
    rec.openVisit({ scenario: "buy", step: 1, page: null, atMs: 10, documentId: null });
    rec.setConsent("other", "no_banner");
    rec.openVisit({ scenario: "other", step: 0, page: null, atMs: 20, documentId: null });

    const consent = rec.visits().map((v) => v.consent);
    expect(consent).toEqual(["not_asked", "given", "no_banner"]);
    expect(rec.stepSignals("buy", 1).consent).toBe("given");
  });

  it("a journey with no setConsent call is not_asked", () => {
    const rec = recorder();
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: null });
    expect(rec.visits()[0]?.consent).toBe("not_asked");
    expect(rec.stepSignals("never", 0).consent).toBe("not_asked");
  });
});

describe("latch", () => {
  function latched(send: boolean): SignalRecorder {
    const rec = recorder(send);
    rec.openVisit({ scenario: "buy", step: 0, page: "cart", atMs: 0, documentId: null });
    rec.openVisit({ scenario: "buy", step: 1, page: "pay", atMs: 100, documentId: null });
    rec.latch(150);
    rec.openVisit({ scenario: "buy", step: 2, page: "done", atMs: 200, documentId: null });
    return rec;
  }

  it("with send false, every visit stays recordable through the latch", () => {
    expect(
      latched(false)
        .visits()
        .map((v) => v.recordable),
    ).toEqual([true, true, true]);
  });

  it("with send true, a visit open at the latch or opened after it is not recordable", () => {
    expect(
      latched(true)
        .visits()
        .map((v) => v.recordable),
    ).toEqual([true, false, false]);
  });

  it("with send true and no latch, every visit is recordable", () => {
    const rec = recorder(true);
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: null });
    expect(rec.visits()[0]?.recordable).toBe(true);
  });
});

describe("what is kept", () => {
  it("never keeps a planted identifying value or a planted query value", () => {
    const rec = new SignalRecorder({
      identifying: ["ext_token"],
      plannedParams: () => ["currency", "value"],
      send: false,
    });
    rec.openVisit({ scenario: "buy", step: 0, page: null, atMs: 0, documentId: "d" });
    rec.storeCall({
      documentId: "d",
      atMs: 1,
      method: "GET",
      url: `${STORE}/api/cart?session=PLANTED-QUERY-VALUE`,
      status: 200,
      outcome: "answered",
      answerMs: 5,
    });
    rec.trackingRequest({
      documentId: "d",
      atMs: 2,
      endpoint: GA4,
      events: [
        {
          name: "add_to_cart",
          params: {
            uid: "PLANTED-IDENTIFYING-VALUE",
            ext_token: "PLANTED-PACK-VALUE",
            currency: "SAR",
            value: 57.5,
            other: "PLANTED-OTHER",
          },
        },
      ],
      delivered: false,
    });

    const text = JSON.stringify(rec.visits());
    expect(text).not.toContain("PLANTED-IDENTIFYING-VALUE");
    expect(text).not.toContain("PLANTED-PACK-VALUE");
    expect(text).not.toContain("PLANTED-QUERY-VALUE");
    expect(text).not.toContain("PLANTED-OTHER");

    const event = rec.visits()[0]?.tracking[0];
    expect(event?.params).toEqual({ currency: "SAR", value: 57.5 });
    expect(event?.identifying).toEqual(["ext_token", "uid"]);
    expect(event?.otherNames).toEqual(["other"]);
  });
});
