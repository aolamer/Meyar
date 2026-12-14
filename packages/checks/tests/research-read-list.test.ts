import { describe, expect, it } from "vitest";
import { matchRead, namesAction, READ_LIST, type ReadRequest } from "../src/research/read-list.js";

/*
 * The read list of a research visit (spec 011, T004; contracts/read-list.md). A `POST` is a read only when one entry
 * accepts its host, path and body, and nothing in it says it does something.
 */

const JSON_TYPE = "application/json";
const FORM_TYPE = "application/x-www-form-urlencoded";

function ask(
  url: string,
  body: string | null,
  contentType: string | null = JSON_TYPE,
  ownHosts: readonly string[] = ["shop.example.test", "search.example.test"],
): ReturnType<typeof matchRead> {
  const parsed = new URL(url);
  const request: ReadRequest = {
    url: parsed,
    isOwnHost: ownHosts.includes(parsed.hostname),
    contentType,
    body,
  };
  return matchRead(request);
}

const graphql = (query: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ query, ...extra });

const OWN = "http://shop.example.test/graphql";

const SHOPIFY = `query Products($first: Int!) {
  products(first: $first, sortKey: PRICE) {
    edges { node { id title rating review_count orderBy sort_order display priceRange { minVariantPrice { amount } } } }
  }
}`;

const MAGENTO = `{ products(search: "عسل", sort: {price: ASC}, filter: {category_id: {eq: "7"}}) {
  items { uid name rating_summary review_count price_range { minimum_price { final_price { value } } } } } }`;

describe("GraphQL", () => {
  it("accepts a query on the site's own host, whatever fields it selects and sorts by", () => {
    expect(ask(OWN, graphql(SHOPIFY, { variables: { first: 20 } }))).toEqual({
      entry: "graphql-query",
    });
    expect(ask(OWN, graphql(MAGENTO))).toEqual({ entry: "graphql-query" });
    expect(
      ask("http://shop.example.test/api/2026-10/graphql.json", graphql("{ shop { name } }")),
    ).toEqual({
      entry: "graphql-query",
    });
  });

  it("accepts a batch of queries, and a text body of type application/graphql", () => {
    expect(
      ask(
        OWN,
        JSON.stringify([{ query: "{ shop { name } }" }, { query: "query { menu { id } }" }]),
      ),
    ).toEqual({ entry: "graphql-query" });
    expect(ask(OWN, "query { shop { name } }", "application/graphql")).toEqual({
      entry: "graphql-query",
    });
  });

  it("refuses a mutation, a subscription and a document that mixes them with a query", () => {
    for (const query of [
      "mutation { addToCart(id: 1) { id } }",
      "mutation { likeProduct(id: 1) { id } }",
      "subscription { products { id } }",
      "query { products { id } } mutation { likeProduct(id: 1) { id } }",
    ]) {
      expect(ask(OWN, graphql(query)), query).toEqual({ refused: "not_read" });
    }
    expect(
      ask(OWN, JSON.stringify([{ query: "{ a }" }, { query: "mutation { likeProduct { id } }" }])),
    ).toEqual({ refused: "not_read" });
  });

  it("refuses a root field or an operation name that says it acts, in a fragment too", () => {
    for (const query of [
      "{ cart { id } }",
      "{ customer { email } }",
      "{ checkoutSummary { total } }",
      "{ items: cart { id } }",
      "query AddToCart { products { id } }",
      "query { ...F } fragment F on Query { cart { id } }",
      "query { ... on QueryRoot { wishlist { id } } }",
      "{ items: wishlist { id } }",
    ]) {
      expect(ask(OWN, graphql(query)), query).toEqual({ refused: "action" });
    }
  });

  it("refuses what it cannot read: a stored query, an extra key, a broken document", () => {
    for (const body of [
      JSON.stringify({ extensions: { persistedQuery: { sha256Hash: "abc", version: 1 } } }),
      JSON.stringify({ id: "1234", variables: {} }),
      graphql("{ a }", { mutation: "x" }),
      graphql("{ a "),
      graphql("}{"),
      graphql(""),
      "not json",
      "[]",
    ]) {
      expect(ask(OWN, body), body).toEqual({ refused: "not_read" });
    }
  });

  it("refuses a document too big to be a catalogue read", () => {
    const wide = `{ a { ${Array.from({ length: 201 }, (_, i) => `f${i}`).join(" ")} } }`;
    expect(ask(OWN, graphql(wide))).toEqual({ refused: "not_read" });
    const deep = `${"{ a ".repeat(16)}${"}".repeat(16)}`;
    expect(ask(OWN, graphql(deep))).toEqual({ refused: "not_read" });
    expect(ask(OWN, graphql(`${"{ a ".repeat(15)}${"}".repeat(15)}`))).toEqual({
      entry: "graphql-query",
    });
  });

  it("is not read through by strings and comments", () => {
    expect(ask(OWN, graphql('{ products(search: "mutation { x }") { id } }'))).toEqual({
      entry: "graphql-query",
    });
    expect(ask(OWN, graphql("# a comment with mutation\n{ products { id } }"))).toEqual({
      entry: "graphql-query",
    });
    expect(ask(OWN, graphql('{ a(q: """ block } mutation """) { id } }'))).toEqual({
      entry: "graphql-query",
    });
  });

  it("refuses an address that carries its own operation", () => {
    for (const query of [
      "query=mutation%7Bx%7D",
      "extensions=%7B%7D",
      "operationName=a",
      "mutation=1",
    ]) {
      expect(ask(`${OWN}?${query}`, graphql("{ a }")), query).toEqual({ refused: "not_read" });
    }
  });

  it("is sent as JSON or as GraphQL, never as a form a server would split", () => {
    expect(ask(OWN, graphql("{ a }"), FORM_TYPE)).toEqual({ refused: "not_read" });
    expect(ask(OWN, graphql("{ a }"), "text/plain")).toEqual({ refused: "not_read" });
    expect(ask(OWN, graphql("{ a }"), "application/json; charset=UTF-8")).toEqual({
      entry: "graphql-query",
    });
    expect(ask(OWN, graphql("{ a }"), "application/json; charset=utf-16")).toEqual({
      refused: "body_unreadable",
    });
  });

  it("refuses a key sent twice, which two readers may take differently", () => {
    expect(ask(OWN, '{"query":"mutation { likeProduct { id } }","query":"{ a }"}')).toEqual({
      refused: "not_read",
    });
    expect(ask(OWN, '{"query":"{ a }","variables":{"query":"b"}}')).toEqual({
      entry: "graphql-query",
    });
  });

  it("is only the site's own host", () => {
    expect(ask("http://elsewhere.test/graphql", graphql("{ a }"))).toEqual({ refused: "not_read" });
  });
});

describe("search services", () => {
  const algolia = JSON.stringify({
    requests: [{ indexName: "products", params: "query=%D8%B9%D8%B3%D9%84&hitsPerPage=20&page=0" }],
  });

  it("accepts an Algolia search, sent as a form", () => {
    expect(
      ask(
        "https://ab12-dsn.algolia.net/1/indexes/*/queries?x-algolia-agent=js",
        algolia,
        FORM_TYPE,
      ),
    ).toEqual({ entry: "algolia-search" });
    expect(
      ask(
        "https://ab12-1.algolianet.com/1/indexes/products/query",
        '{"params":"query=a"}',
        FORM_TYPE,
      ),
    ).toEqual({ entry: "algolia-search" });
  });

  it("refuses an Algolia write path, another host and another shape", () => {
    for (const path of [
      "/1/indexes/products",
      "/1/indexes/products/batch",
      "/1/indexes/products/deleteByQuery",
    ]) {
      expect(ask(`https://ab.algolia.net${path}`, algolia, FORM_TYPE), path).toEqual({
        refused: "not_read",
      });
    }
    expect(ask("https://elsewhere.test/1/indexes/*/queries", algolia, FORM_TYPE)).toEqual({
      refused: "not_read",
    });
    expect(
      ask("https://ab.algolia.net/1/indexes/*/queries", '{"requests":[1]}', FORM_TYPE),
    ).toEqual({
      refused: "not_read",
    });
    expect(
      ask(
        "https://ab.algolia.net/1/indexes/*/queries",
        '{"requests":[{"indexName":"a"}],"objectID":"1"}',
        FORM_TYPE,
      ),
    ).toEqual({ refused: "not_read" });
  });

  it("accepts Typesense, Meilisearch, Elasticsearch and Coveo searches", () => {
    expect(
      ask(
        "http://search.example.test/multi_search?collection=products",
        '{"searches":[{"collection":"p","q":"a","sort_by":"price:asc"}]}',
      ),
    ).toEqual({ entry: "typesense-search" });
    expect(
      ask("https://a.meilisearch.io/multi-search", '{"queries":[{"indexUid":"p","q":"a"}]}'),
    ).toEqual({
      entry: "meilisearch-search",
    });
    expect(ask("https://a.meilisearch.io/indexes/products/search", '{"q":"a","limit":20}')).toEqual(
      {
        entry: "meilisearch-search",
      },
    );
    expect(
      ask(
        "https://a.es.eu.found.io/products/_search",
        '{"query":{"match":{"name":"a"}},"sort":[{"price":{"order":"asc"}}]}',
      ),
    ).toEqual({ entry: "elastic-search" });
    expect(
      ask(
        "http://shop.example.test/products/_msearch",
        '{"index":"products"}\n{"query":{"match_all":{}},"size":10}\n',
        "text/plain",
      ),
    ).toEqual({ entry: "elastic-search" });
    expect(
      ask(
        "https://org.org.coveo.com/rest/search/v2?organizationId=a",
        '{"q":"a","numberOfResults":10}',
      ),
    ).toEqual({
      entry: "coveo-search",
    });
  });

  it("refuses a key that is not a search key, and a write path", () => {
    expect(ask("https://a.es.eu.found.io/products/_search", '{"script":{"source":"x"}}')).toEqual({
      refused: "not_read",
    });
    expect(ask("https://a.es.eu.found.io/products/_bulk", '{"query":{}}')).toEqual({
      refused: "not_read",
    });
    expect(ask("https://a.es.eu.found.io/products/_update/1", '{"doc":{}}')).toEqual({
      refused: "not_read",
    });
    expect(ask("https://a.meilisearch.io/indexes/products/documents", '{"q":"a"}')).toEqual({
      refused: "not_read",
    });
    expect(ask("https://a.meilisearch.io/indexes/products/search", '{"q":"a","uid":"1"}')).toEqual({
      refused: "not_read",
    });
  });
});

describe("what refuses any entry", () => {
  it("an address or a parameter name that says it acts, in English and Arabic", () => {
    for (const url of [
      "http://shop.example.test/cart/graphql",
      "http://shop.example.test/checkout/multi_search",
      "http://shop.example.test/api/sign-in/graphql",
      "http://shop.example.test/addToCart/graphql",
      "http://shop.example.test/addtocart/graphql",
      "http://shop.example.test/%D8%A7%D9%84%D8%B3%D9%84%D8%A9/graphql",
      "http://shop.example.test/address/graphql",
      "http://shop.example.test/graphql?coupon=A",
      "http://shop.example.test/newsletter_signup/graphql",
    ]) {
      expect(ask(url, graphql("{ a }")), url).toEqual({ refused: "action" });
    }
  });

  it("a search parameter whose name says it acts", () => {
    expect(
      ask("http://search.example.test/multi_search", '{"searches":[{"q":"a","addToCart":1}]}'),
    ).toEqual({
      refused: "action",
    });
    expect(
      ask(
        "https://ab.algolia.net/1/indexes/a/query",
        '{"params":"query=a&subscribe=1"}',
        FORM_TYPE,
      ),
    ).toEqual({ refused: "action" });
  });

  it("never a value: a search for a word that is an action is a search", () => {
    expect(
      ask(
        "http://search.example.test/multi_search",
        '{"searches":[{"q":"سلة هدايا","filter_by":"category:cart"}]}',
      ),
    ).toEqual({
      entry: "typesense-search",
    });
  });

  it("a method asked for in another way", () => {
    for (const request of [
      ask(`${OWN}?_method=DELETE`, graphql("{ a }")),
      ask("https://ab.algolia.net/1/indexes/a/query", "params=a&_method=DELETE", FORM_TYPE),
      ask("https://a.meilisearch.io/indexes/a/search", '{"q":"a","_method":"DELETE"}'),
    ]) {
      expect(request).toEqual({ refused: "action" });
    }
  });

  it("a body that cannot be read", () => {
    expect(ask(OWN, null)).toEqual({ refused: "body_unreadable" });
    expect(ask(OWN, "x".repeat(16 * 1024 + 1))).toEqual({ refused: "body_unreadable" });
    expect(ask(OWN, graphql("{ a }"), "multipart/form-data; boundary=x")).toEqual({
      refused: "body_unreadable",
    });
    expect(ask(OWN, graphql("{ a }"), null)).toEqual({ refused: "body_unreadable" });
    // Nothing sent and nothing said of it: no body failed to be read, so it counts as a write.
    expect(ask(OWN, null, null)).toEqual({ refused: "not_read" });
  });

  it("the cap is bytes, not characters", () => {
    const body = graphql(`{ products(search: "${"ع".repeat(8 * 1024)}") { id } }`);
    expect(body.length).toBeLessThan(16 * 1024);
    expect(ask(OWN, body)).toEqual({ refused: "body_unreadable" });
  });
});

describe("the words", () => {
  it("are matched whole", () => {
    for (const name of [
      "display",
      "payload",
      "ordering",
      "sorted",
      "accounting_note",
      "carton",
      "customRanking",
    ]) {
      expect(namesAction(name), name).toBe(false);
    }
    for (const name of [
      "addToCart",
      "sign_in",
      "logIn",
      "place-order",
      "checkOut",
      "الدفع",
      "كلمة_المرور",
    ]) {
      expect(namesAction(name), name).toBe(true);
    }
  });

  it("count address only in an address", () => {
    expect(namesAction("address")).toBe(false);
    expect(namesAction("address", { address: true })).toBe(true);
    expect(namesAction("عنوان")).toBe(false);
  });
});

it("the list is the five kinds the specification names, each with words for the report", () => {
  expect(READ_LIST.map((entry) => entry.id)).toEqual([
    "graphql-query",
    "algolia-search",
    "typesense-search",
    "meilisearch-search",
    "elastic-search",
    "coveo-search",
  ]);
  for (const entry of READ_LIST) {
    expect(entry.label.en.length).toBeGreaterThan(0);
    expect(entry.label.ar.length).toBeGreaterThan(0);
  }
});

describe("the address of a read", () => {
  const match = (url: string, body: string) =>
    matchRead({ url: new URL(url), isOwnHost: true, contentType: "application/json", body });
  const query = '{"query":"{a}"}';
  const searches = '{"searches":[{"q":"a"}]}';

  it.each([
    "?Query=mutation{deleteX}",
    "?%5Bquery%5D=mutation{deleteX}",
    "?a=1;query=mutation{deleteX}",
    "?.method=DELETE",
    "?op=ProductList",
  ])("with %s is not read: a server could take something from it", (search) => {
    expect(match(`https://shop.example.test/graphql${search}`, query)).toEqual({
      refused: "not_read",
    });
  });

  it("may carry the parameters its own kind of search is known to send", () => {
    expect(
      match("https://shop.example.test/multi_search?x-typesense-api-key=abc%3D%3D", searches),
    ).toEqual({ entry: "typesense-search" });
    for (const search of ["?x-typesense-api-key=a;q=b", "?X-Typesense-Api-Key=a", "?.method=PUT"]) {
      expect(match(`https://shop.example.test/multi_search${search}`, searches), search).toEqual({
        refused: "not_read",
      });
    }
    expect(
      match(
        "https://x-dsn.algolia.net/1/indexes/*/queries?x-algolia-agent=a%20(1)%3B%20b&x-algolia-api-key=k&x-algolia-application-id=A",
        '{"requests":[{"indexName":"p","params":"query=a"}]}',
      ),
    ).toEqual({ entry: "algolia-search" });
  });
});
