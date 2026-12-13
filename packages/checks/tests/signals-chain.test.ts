import { describe, expect, it } from "vitest";
import { normalizeProfile } from "../src/profile.js";
import type { RuleResult, StoppedStep } from "../src/run/types.js";
import { AppLogReader } from "../src/signals/app-log.js";
import { followedNames, judgeChains } from "../src/signals/chain.js";
import type { JourneyStepKind } from "../src/signals/judge.js";
import { parseTrackingRequest } from "../src/signals/parsers/index.js";
import { parseTrackingPlan, type TrackingPlan } from "../src/signals/plan.js";
import { SignalRecorder, type VisitRecord } from "../src/signals/recorder.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";

const GA4: TrackingEndpoint = {
  id: "ga4",
  platform: "ga4",
  hosts: ["*.google-analytics.com"],
  paths: ["/g/collect"],
  format: "ga4",
};
const META: TrackingEndpoint = {
  id: "meta",
  platform: "meta",
  hosts: ["www.facebook.com"],
  paths: ["/tr"],
  format: "meta",
};
const TIKTOK: TrackingEndpoint = {
  id: "tiktok",
  platform: "tiktok",
  hosts: ["analytics.tiktok.com"],
  paths: ["/api/v2/pixel"],
  format: "tiktok",
};

/** The plan's own events: what the run can say about each step and page. */
const PLAN_EVENTS = `  - id: ga4-select-item
    platform: ga4
    name: select_item
    on: { step: open_item }
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
  - id: ga4-purchase
    platform: ga4
    name: purchase
    on: { page: checkout }
`;

/** A search chain: a shopper's search word (espresso) is carried, never written. */
const SEARCH = `  - id: bought-from-search
    platform: ga4
    follows: { product: item_id }
    starts: { event: select_item, where: { items.item_list_id: search_results } }
    then: [add_to_cart, purchase]
    carries: [items.item_list_id, items.search_term]
    once: [purchase]
`;

/** A chain that follows every product of the first event. */
const BASKET = `  - id: basket
    platform: ga4
    follows: { products: item_id }
    starts: { event: select_item }
    then: [add_to_cart]
    carries: [items.item_list_id]
`;

function basketJourney(clicked: string, added: string): Visit[] {
  const step = (index: number, kind: string, name: string, query: string): Visit => ({
    scenario: "buy",
    step: index,
    kind,
    atMs: index * 10,
    requests: [{ endpoint: GA4, request: ga4(name, query) }],
  });
  return [
    step(1, "open_item", "select_item", clicked),
    step(2, "add_to_cart", "add_to_cart", added),
  ];
}

function planOf(chains: string): TrackingPlan {
  return parseTrackingPlan(
    "meyar.tracking.yaml",
    `version: 1\nevents:\n${PLAN_EVENTS}chains:\n${chains}`,
    [GA4, META, TIKTOK],
  );
}

/** One GA4 request, for the account (its `tid`) the test names. */
function ga4(name: string, query = "", account = "G-TEST0001"): TrackingRequestInput {
  return {
    url: `https://www.google-analytics.com/g/collect?v=2&tid=${account}&en=${name}${query}`,
    method: "GET",
    body: null,
    contentType: null,
  };
}

/** One GA4 product: `pr1=` with its id, its list and a search term (the custom field `search_term`). */
function item(id: string, list: string | null, term: string | null): string {
  const parts = [`id${id}`];
  if (list !== null) parts.push(`li${encodeURIComponent(list)}`);
  if (term !== null) parts.push("k0search_term", `v0${encodeURIComponent(term)}`);
  return `&pr1=${parts.join("~")}`;
}

interface Req {
  readonly endpoint: TrackingEndpoint;
  readonly request: TrackingRequestInput;
}

interface Visit {
  readonly scenario: string;
  readonly step: number;
  /** The step's kind, as the plan's `on.step` names it. */
  readonly kind: string;
  readonly page?: string | null;
  readonly atMs: number;
  readonly requests: readonly Req[];
  readonly stoppedAt?: StoppedStep;
}

/** Plays the visits through the real recorder and parsers, as a run does. */
function record(
  plan: TrackingPlan,
  visits: readonly Visit[],
): { visits: readonly VisitRecord[]; steps: JourneyStepKind[] } {
  const recorder = new SignalRecorder({
    identifying: [],
    plannedParams: () => [],
    followedParams: (platform, name) => followedNames(plan, platform, name),
    send: false,
  });
  for (const visit of visits) {
    recorder.openVisit({
      scenario: visit.scenario,
      step: visit.step,
      page: visit.page ?? null,
      atMs: visit.atMs,
      documentId: null,
    });
    for (const [index, req] of visit.requests.entries()) {
      recorder.trackingRequest({
        documentId: null,
        atMs: visit.atMs + 1 + index,
        endpoint: req.endpoint,
        events: parseTrackingRequest(req.request, req.endpoint),
        delivered: true,
      });
    }
  }
  const steps = visits.map((visit) => ({
    scenario: visit.scenario,
    index: visit.step,
    kind: visit.kind,
    page: visit.page ?? null,
    ...(visit.stoppedAt === undefined ? {} : { stoppedAt: visit.stoppedAt }),
  }));
  return { visits: recorder.visits(), steps };
}

function judge(plan: TrackingPlan, visits: readonly Visit[]): RuleResult[] {
  const played = record(plan, visits);
  return judgeChains({
    plan,
    profile: normalizeProfile({ countries: ["SA"] }),
    endpoints: [GA4, META, TIKTOK],
    reachability: [],
    visits: played.visits,
    steps: played.steps,
  });
}

function linkOf(results: readonly RuleResult[], id: string): RuleResult {
  const found = results.find((result) => result.ruleId === id);
  if (found === undefined) throw new Error(`no result ${id}`);
  return found;
}

/** The search journey: a click on a product of the search list, the add to the cart, then the order. */
function searchJourney(
  overrides: {
    readonly account?: string;
    readonly clicks?: readonly string[];
    readonly add?: string;
    readonly addList?: string | null;
    readonly addTerm?: string | null;
    readonly purchase?: string;
    readonly orderId?: string;
    readonly purchaseTerm?: string | null;
  } = {},
): Visit[] {
  const account = overrides.account ?? "G-TEST0001";
  const clicks = overrides.clicks ?? [item("SKU-1", "search_results", "espresso-beans-77")];
  return [
    {
      scenario: "buy",
      step: 1,
      kind: "open_item",
      atMs: 10,
      requests: clicks.map((query) => ({
        endpoint: GA4,
        request: ga4("select_item", query, account),
      })),
    },
    {
      scenario: "buy",
      step: 2,
      kind: "add_to_cart",
      atMs: 20,
      requests: [
        {
          endpoint: GA4,
          request: ga4(
            "add_to_cart",
            item(
              overrides.add ?? "SKU-1",
              overrides.addList === undefined ? "search_results" : overrides.addList,
              overrides.addTerm === undefined ? "espresso-beans-77" : overrides.addTerm,
            ),
            account,
          ),
        },
      ],
    },
    {
      scenario: "buy",
      step: 3,
      kind: "checkout",
      page: "checkout",
      atMs: 30,
      requests: [
        {
          endpoint: GA4,
          request: ga4(
            "purchase",
            `${item(overrides.purchase ?? "SKU-1", "search_results", overrides.purchaseTerm === undefined ? "espresso-beans-77" : overrides.purchaseTerm)}&ep.transaction_id=${overrides.orderId ?? "T1"}`,
            account,
          ),
        },
      ],
    },
  ];
}

describe("the chain judge (T079)", () => {
  it("passes every link when the product, its list and its search term are carried through", () => {
    const results = judge(planOf(SEARCH), searchJourney());
    expect(linkOf(results, "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "pass",
      tracking: {
        chain: "bought-from-search",
        verdict: "pass",
        platform: "ga4",
        name: "add_to_cart",
      },
    });
    expect(linkOf(results, "tracking.bought-from-search.purchase")).toMatchObject({
      status: "pass",
    });
  });

  it("fails the link that holds another product, and names no value", () => {
    const results = judge(planOf(SEARCH), searchJourney({ add: "SKU-2" }));
    const link = linkOf(results, "tracking.bought-from-search.add_to_cart");
    expect(link).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_missing_product", param: null },
    });
  });

  it("names the detail that is absent, and the one that is changed", () => {
    const missing = linkOf(
      judge(planOf(SEARCH), searchJourney({ addTerm: null })),
      "tracking.bought-from-search.add_to_cart",
    );
    expect(missing).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_missing", param: "items.search_term" },
    });
    const changed = linkOf(
      judge(planOf(SEARCH), searchJourney({ addTerm: "tea" })),
      "tracking.bought-from-search.add_to_cart",
    );
    expect(changed).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_changed", param: "items.search_term" },
    });
  });

  it("fails a once link sent twice for one order, and passes two orders", () => {
    const twice = judge(planOf(SEARCH), [
      ...searchJourney(),
      {
        scenario: "buy",
        step: 4,
        kind: "checkout",
        page: "checkout",
        atMs: 40,
        requests: [
          {
            endpoint: GA4,
            request: ga4(
              "purchase",
              `${item("SKU-1", "search_results", "espresso-beans-77")}&ep.transaction_id=T1`,
            ),
          },
        ],
      },
    ]);
    expect(linkOf(twice, "tracking.bought-from-search.purchase")).toMatchObject({
      status: "fail",
      tracking: { verdict: "fail_times" },
    });
    const twoOrders = judge(planOf(SEARCH), searchJourney({ orderId: "T2" }));
    expect(linkOf(twoOrders, "tracking.bought-from-search.purchase")).toMatchObject({
      status: "pass",
    });
  });

  it("decides by the last product clicked that the cart then adds, not by the first click", () => {
    const results = judge(
      planOf(SEARCH),
      searchJourney({
        clicks: [
          item("SKU-1", "search_results", "espresso-beans-77"),
          item("SKU-2", "search_results", "espresso-beans-77"),
        ],
        add: "SKU-2",
      }),
    );
    expect(linkOf(results, "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "pass",
    });
  });

  it("ignores a click of the same product from another list: only the search's first event counts", () => {
    const results = judge(
      planOf(SEARCH),
      searchJourney({
        clicks: [item("SKU-1", "search_results", "espresso-beans-77"), item("SKU-1", "home", null)],
      }),
    );
    expect(linkOf(results, "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "pass",
    });
  });

  it("judges each account on its own: one account that loses the list fails the journey", () => {
    const journey = [
      ...searchJourney(),
      ...searchJourney({
        account: "G-OTHER002",
        addList: null,
        purchaseTerm: "espresso-beans-77",
      }).slice(0, 2),
    ];
    const results = judge(planOf(SEARCH), journey);
    expect(linkOf(results, "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_missing", param: "items.item_list_id", accounts: 2 },
    });
  });

  it("says a chain could not start when its first event is not seen, and step_not_reached when the journey stopped", () => {
    const plan = planOf(SEARCH);
    const noClick: Visit[] = [
      { scenario: "buy", step: 1, kind: "open_item", atMs: 10, requests: [] },
    ];
    expect(linkOf(judge(plan, noClick), "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "could_not_test",
      reason: "chain_not_started",
    });
    const stopped: Visit[] = [
      {
        scenario: "buy",
        step: 1,
        kind: "open_item",
        atMs: 10,
        requests: [],
        stoppedAt: {
          scenario: "buy",
          step: 1,
          verb: "open_item",
          element: null,
          reason: "page_not_reached",
        },
      },
    ];
    expect(linkOf(judge(plan, stopped), "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "could_not_test",
      reason: "step_not_reached",
    });
  });

  it("says fail_not_sent for a link the plan expects after the first event, and no_occurrence when nothing expects it", () => {
    const plan = planOf(SEARCH);
    const expected: Visit[] = [
      {
        scenario: "buy",
        step: 1,
        kind: "open_item",
        atMs: 10,
        requests: [
          {
            endpoint: GA4,
            request: ga4("select_item", item("SKU-1", "search_results", "espresso-beans-77")),
          },
        ],
      },
      { scenario: "buy", step: 2, kind: "add_to_cart", atMs: 20, requests: [] },
    ];
    expect(linkOf(judge(plan, expected), "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "fail",
      tracking: { verdict: "fail_not_sent" },
    });
    const ended: Visit[] = [
      {
        scenario: "buy",
        step: 1,
        kind: "open_item",
        atMs: 10,
        requests: [
          {
            endpoint: GA4,
            request: ga4("select_item", item("SKU-1", "search_results", "espresso-beans-77")),
          },
        ],
      },
    ];
    expect(linkOf(judge(plan, ended), "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "could_not_test",
      reason: "no_occurrence",
    });
  });

  it("says the link could not be tested when the endpoint could not be read", () => {
    const unreadable = searchJourney().map((visit) =>
      visit.step === 2
        ? { ...visit, requests: [{ endpoint: GA4, request: ga4("", "", "G-TEST0001") }] }
        : visit,
    );
    expect(
      linkOf(judge(planOf(SEARCH), unreadable), "tracking.bought-from-search.add_to_cart"),
    ).toMatchObject({
      status: "could_not_test",
      reason: "endpoint_unreadable",
    });
  });

  it("never writes a value of an event into a result", () => {
    const results = judge(planOf(SEARCH), searchJourney({ addTerm: "tea", orderId: "ORDER-9001" }));
    const text = JSON.stringify(results);
    expect(text).not.toContain("espresso");
    expect(text).not.toContain("tea");
    expect(text).not.toContain("ORDER-9001");
    expect(text).not.toContain("SKU-1");
  });

  it("judges a Meta chain by its contents, and a TikTok chain by its items, through the real parsers", () => {
    const plan = parseTrackingPlan(
      "meyar.tracking.yaml",
      `version: 1
events:
${PLAN_EVENTS}chains:
  - id: meta-cart
    endpoint: meta
    follows: { product: id }
    starts: { event: AddToCart }
    then: [Purchase]
    carries: [currency, contents.quantity]
  - id: tiktok-cart
    endpoint: tiktok
    follows: { product: content_id }
    starts: { event: AddToCart }
    then: [CompletePayment]
    carries: [currency]
`,
      [GA4, META, TIKTOK],
    );
    const contents = encodeURIComponent(JSON.stringify([{ id: "SKU-1", quantity: 1 }]));
    const metaUrl = (event: string, currency: string): string =>
      `https://www.facebook.com/tr/?id=900000000000001&ev=${event}&cd[currency]=${currency}&cd[contents]=${contents}`;
    const tiktok = (event: string, currency: string): string =>
      JSON.stringify({ event, properties: { currency, contents: [{ content_id: "SKU-1" }] } });
    const visits: Visit[] = [
      {
        scenario: "buy",
        step: 1,
        kind: "add_to_cart",
        atMs: 10,
        requests: [
          {
            endpoint: META,
            request: {
              url: metaUrl("AddToCart", "SAR"),
              method: "GET",
              body: null,
              contentType: null,
            },
          },
          {
            endpoint: TIKTOK,
            request: {
              url: "https://analytics.tiktok.com/api/v2/pixel",
              method: "POST",
              body: tiktok("AddToCart", "SAR"),
              contentType: "application/json",
            },
          },
        ],
      },
      {
        scenario: "buy",
        step: 2,
        kind: "checkout",
        page: "checkout",
        atMs: 20,
        requests: [
          {
            endpoint: META,
            request: {
              url: metaUrl("Purchase", "USD"),
              method: "GET",
              body: null,
              contentType: null,
            },
          },
          {
            endpoint: TIKTOK,
            request: {
              url: "https://analytics.tiktok.com/api/v2/pixel",
              method: "POST",
              body: tiktok("CompletePayment", "SAR"),
              contentType: "application/json",
            },
          },
        ],
      },
    ];
    const results = judge(plan, visits);
    expect(linkOf(results, "tracking.meta-cart.Purchase")).toMatchObject({
      status: "fail",
      tracking: { platform: "meta", verdict: "chain_changed", param: "currency" },
    });
    expect(linkOf(results, "tracking.tiktok-cart.CompletePayment")).toMatchObject({
      status: "pass",
      tracking: { platform: "tiktok" },
    });
  });

  it("follows a journey: the later event holds the first event's value as a product's field", () => {
    const plan = planOf(
      `  - id: banner-to-cart\n    platform: ga4\n    follows: journey\n    starts: { event: select_promotion }\n    then: [add_to_cart]\n    carries: [{ from: promotion_id, to: items.promotion_id }]\n`,
    );
    const visits = (shown: string, added: string): Visit[] => [
      {
        scenario: "buy",
        step: 1,
        kind: "open",
        atMs: 10,
        requests: [
          { endpoint: GA4, request: ga4("select_promotion", `&ep.promotion_id=${shown}`) },
        ],
      },
      {
        scenario: "buy",
        step: 2,
        kind: "add_to_cart",
        atMs: 20,
        requests: [{ endpoint: GA4, request: ga4("add_to_cart", `&pr1=idSKU-1~pi${added}`) }],
      },
    ];
    expect(
      linkOf(judge(plan, visits("P1", "P1")), "tracking.banner-to-cart.add_to_cart"),
    ).toMatchObject({ status: "pass" });
    expect(
      linkOf(judge(plan, visits("P1", "P2")), "tracking.banner-to-cart.add_to_cart"),
    ).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_changed", param: "items.promotion_id" },
    });
  });

  it("follows every product: each product of the first event must be in the later one", () => {
    const plan = planOf(
      `  - id: basket\n    platform: ga4\n    follows: { products: item_id }\n    starts: { event: select_item }\n    then: [add_to_cart]\n    carries: [items.item_list_id]\n`,
    );
    const visits = (added: string): Visit[] => [
      {
        scenario: "buy",
        step: 1,
        kind: "open_item",
        atMs: 10,
        requests: [
          {
            endpoint: GA4,
            request: ga4("select_item", "&pr1=idSKU-1~liresults&pr2=idSKU-2~liresults"),
          },
        ],
      },
      {
        scenario: "buy",
        step: 2,
        kind: "add_to_cart",
        atMs: 20,
        requests: [{ endpoint: GA4, request: ga4("add_to_cart", added) }],
      },
    ];
    expect(
      linkOf(
        judge(plan, visits("&pr1=idSKU-1~liresults&pr2=idSKU-2~liresults")),
        "tracking.basket.add_to_cart",
      ),
    ).toMatchObject({ status: "pass" });
    expect(
      linkOf(judge(plan, visits("&pr1=idSKU-1~liresults")), "tracking.basket.add_to_cart"),
    ).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_missing_product" },
    });
  });

  it("says not started, and blames no later event, when one product of the first event lacks the detail", () => {
    const plan = planOf(BASKET);
    const results = judge(
      plan,
      basketJourney("&pr1=idSKU-1~liresults&pr2=idSKU-2", "&pr1=idSKU-1~liresults&pr2=idSKU-2"),
    );
    expect(linkOf(results, "tracking.basket.add_to_cart")).toMatchObject({
      status: "could_not_test",
      reason: "chain_not_started",
    });
  });

  it("asks every followed product for a detail that comes from the event itself", () => {
    const plan = planOf(
      BASKET.replace("items.item_list_id", "{ from: search_term, to: items.search_term }"),
    );
    const both = "&ep.search_term=tea&pr1=idSKU-1&pr2=idSKU-2";
    const link = (added: string): RuleResult =>
      linkOf(judge(plan, basketJourney(both, added)), "tracking.basket.add_to_cart");
    expect(link("&pr1=idSKU-1~k0search_term~v0tea&pr2=idSKU-2~k0search_term~v0tea")).toMatchObject({
      status: "pass",
    });
    expect(link("&pr1=idSKU-1~k0search_term~v0tea&pr2=idSKU-2")).toMatchObject({
      status: "fail",
      tracking: { verdict: "chain_missing", param: "items.search_term" },
    });
  });

  it("finds the detail on any line of the cart that holds the followed product", () => {
    const visits = searchJourney().map((visit) =>
      visit.step === 2
        ? {
            ...visit,
            requests: [
              {
                endpoint: GA4,
                request: ga4(
                  "add_to_cart",
                  "&pr1=idSKU-1&pr2=idSKU-1~lisearch_results~k0search_term~v0espresso-beans-77",
                ),
              },
            ],
          }
        : visit,
    );
    expect(
      linkOf(judge(planOf(SEARCH), visits), "tracking.bought-from-search.add_to_cart"),
    ).toMatchObject({ status: "pass" });
  });

  it("still fails an event whose own step was done, when the journey stopped at a later one", () => {
    const [click, add] = searchJourney() as [Visit, Visit, Visit];
    const stoppedAt: StoppedStep = {
      scenario: "buy",
      step: 3,
      verb: "checkout",
      element: "cart.checkout",
      reason: "element_not_found" as StoppedStep["reason"],
    };
    const results = judge(planOf(SEARCH), [
      click,
      { ...add, requests: [] },
      {
        scenario: "buy",
        step: 3,
        kind: "checkout",
        page: "checkout",
        atMs: 30,
        requests: [],
        stoppedAt,
      },
    ]);
    expect(linkOf(results, "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "fail",
      tracking: { verdict: "fail_not_sent" },
    });
    expect(linkOf(results, "tracking.bought-from-search.purchase")).toMatchObject({
      status: "could_not_test",
      reason: "step_not_reached",
      tracking: { stoppedAt },
    });
  });

  it("is not held up by a page that could not be read before the first event", () => {
    const [click, add] = searchJourney() as [Visit, Visit, Visit];
    const results = judge(planOf(SEARCH), [
      {
        scenario: "buy",
        step: 0,
        kind: "open",
        atMs: 1,
        requests: [{ endpoint: GA4, request: ga4("") }],
      },
      click,
      { ...add, requests: [] },
    ]);
    expect(linkOf(results, "tracking.bought-from-search.add_to_cart")).toMatchObject({
      status: "fail",
      tracking: { verdict: "fail_not_sent" },
    });
  });

  it("names the followed fields a chain needs, for each event, and the transaction id of a once event", () => {
    const plan = planOf(SEARCH);
    expect(followedNames(plan, "ga4", "select_item")).toEqual(["items"]);
    expect(followedNames(plan, "ga4", "add_to_cart")).toEqual(["items"]);
    expect(followedNames(plan, "ga4", "purchase")).toEqual(["items", "transaction_id"]);
    expect(followedNames(plan, "meta", "purchase")).toEqual([]);
  });

  it("judges a Firebase app's chain through the app log reader, as a run feeds it", () => {
    const plan = parseTrackingPlan(
      "meyar.tracking.yaml",
      `version: 1\nevents:\n${PLAN_EVENTS}chains:\n  - id: app-cart\n    platform: firebase\n    follows: { product: item_id }\n    starts: { event: add_to_cart }\n    then: [purchase]\n    carries: [currency]\n`,
      [GA4, META, TIKTOK],
    );
    const startMs = 1_796_947_199_000;
    const reader = new AppLogReader({
      endpoint: "firebase",
      plannedParams: (platform, name) => followedNames(plan, platform, name),
      identifying: [],
      startMs,
    });
    const recorder = new SignalRecorder({
      identifying: [],
      plannedParams: () => [],
      followedParams: (platform, name) => followedNames(plan, platform, name),
      send: false,
    });
    recorder.openVisit({ scenario: "buy", step: 1, page: null, atMs: 0, documentId: null });
    recorder.openVisit({ scenario: "buy", step: 2, page: null, atMs: 5_000, documentId: null });
    const lines = [
      "1796947200.100  4321  4350 I FA      : Logging event (FE): add_to_cart(_add), Bundle[{currency=SAR, items=[Bundle[{item_id=SKU-1, quantity=1}]]}]",
      "1796947205.100  4321  4350 I FA      : Logging event (FE): purchase(_p), Bundle[{currency=SAR, transaction_id=T1, items=[Bundle[{item_id=SKU-1, quantity=1}]]}]",
    ];
    for (const line of lines) {
      for (const event of reader.feedAndroidLine(line)) {
        recorder.appEvent({
          atMs: event.atMs,
          name: event.name,
          params: event.params,
          platform: "firebase",
        });
      }
    }
    const visits = recorder.visits();
    const steps = [
      { scenario: "buy", index: 1, kind: "add_to_cart", page: null },
      { scenario: "buy", index: 2, kind: "checkout", page: "checkout" },
    ];
    const results = judgeChains({
      plan,
      profile: normalizeProfile({ countries: ["SA"] }),
      endpoints: [GA4, META, TIKTOK],
      reachability: [],
      visits,
      steps,
    });
    expect(linkOf(results, "tracking.app-cart.purchase")).toMatchObject({
      status: "pass",
      tracking: { platform: "firebase", chain: "app-cart" },
    });
  });
});
