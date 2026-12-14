/*
 * The read list of a research visit (spec 011, contracts/read-list.md): the only `POST`s a visit lets out. It ships with
 * the tool, and nothing outside this file adds to it: no file, option, tool argument, model or page.
 *
 * A request passes when its body can be read, nothing in it says it does something, and one entry accepts its host,
 * path and body. This file only answers; it never builds, sends or changes a request, and keeps none of its content.
 */

export const READ_ENTRY_IDS = [
  "graphql-query",
  "algolia-search",
  "typesense-search",
  "meilisearch-search",
  "elastic-search",
  "coveo-search",
] as const;
export type ReadEntryId = (typeof READ_ENTRY_IDS)[number];

export interface ReadRequest {
  readonly url: URL;
  readonly isOwnHost: boolean;
  readonly contentType: string | null;
  /** The body as text, or null when there is none or it is not text. */
  readonly body: string | null;
}

/** `body_unreadable`: the check could not read it; `action`: it says it does something; `not_read`: no entry accepts it. */
export type ReadMatch =
  | { readonly entry: ReadEntryId }
  | { readonly refused: "body_unreadable" | "action" | "not_read" };

export const READ_BODY_MAX_BYTES = 16 * 1024;
const GRAPHQL_MAX_FIELDS = 200;
const GRAPHQL_MAX_DEPTH = 15;

const JSON_TYPE = "application/json";
const GRAPHQL_TYPE = "application/graphql";
const FORM_TYPE = "application/x-www-form-urlencoded";
const TEXT_TYPE = "text/plain";
const CONTENT_TYPES: readonly string[] = [JSON_TYPE, GRAPHQL_TYPE, FORM_TYPE, TEXT_TYPE];

// ---------------------------------------------------------------------------------------------------------------------
// Action words: matched as whole tokens, only where a request says what it does.

const ACTION_WORDS: ReadonlySet<string> = new Set([
  ..."cart basket bag checkout order pay payment login signin logout register signup".split(" "),
  ..."account password subscribe newsletter contact review rating wishlist favorite favourite".split(
    " ",
  ),
  ..."coupon voucher addtocart addtobasket addtobag addtowishlist placeorder createorder".split(
    " ",
  ),
  // Arabic, written without the article so that both forms match.
  ..."سلة دفع طلب تسجيل دخول حساب كلمةمرور اشتراك نشرة تواصل تقييم مفضلة قسيمة".split(" "),
]);
/** Words that count only in an address: the Arabic one also means a title. */
const ADDRESS_WORDS: ReadonlySet<string> = new Set(["address", "عنوان", "customer"]);

/** A name's words: split on case and on every mark that is not a letter or a digit. */
function words(name: string): string[] {
  return name
    .normalize("NFKC")
    .replace(/[\p{M}\u0640]/gu, "")
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")
    .map((word) =>
      word
        .toLowerCase()
        .replace(/^ال(?=..)/u, "")
        .replace(/(?<=\p{L})\p{N}+$/u, ""),
    );
}

/**
 * Whether a name says the request does something. `address` is for an address or a root field, where the words for an
 * address and a customer count too.
 */
export function namesAction(name: string, where: { readonly address?: boolean } = {}): boolean {
  // Frameworks read `_method` as "treat this POST as another method".
  if (name.toLowerCase() === "_method") return true;
  const list = words(name);
  const known = (word: string): boolean =>
    ACTION_WORDS.has(word) || (where.address === true && ADDRESS_WORDS.has(word));
  return list.some((word, index) => {
    const next = list[index + 1];
    // `orderBy` and `sort_order` sort a list; they buy nothing.
    if (word === "order" && (next === "by" || list[index - 1] === "sort")) return false;
    // `sign-in`, `log out` and `check out` are one word written as two.
    if (next !== undefined && known(`${word}${next}`)) return true;
    return known(word) || (word.endsWith("s") && known(word.slice(0, -1)));
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// JSON

type Json = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether an object names a key twice: two readers may then take different values, so the request is not read. */
function hasDuplicateKey(text: string): boolean {
  const open: (Set<string> | null)[] = [];
  for (const match of text.matchAll(/"(?:\\.|[^"\\])*"(\s*:)?|[{}[\]]/gu)) {
    const token = match[0];
    if (token === "{") open.push(new Set());
    else if (token === "[") open.push(null);
    else if (token === "}" || token === "]") open.pop();
    else if (match[1] !== undefined) {
      const key = JSON.parse(token.slice(0, token.length - match[1].length)) as string;
      const keys = open.at(-1);
      if (keys?.has(key) === true) return true;
      keys?.add(key);
    }
  }
  return false;
}

/** The parsed body, or undefined when it is not JSON or repeats a key. */
function json(text: string): unknown {
  try {
    const value = JSON.parse(text) as unknown;
    return hasDuplicateKey(text) ? undefined : value;
  } catch {
    return undefined;
  }
}

const onlyKeys = (value: Json, allowed: ReadonlySet<string>): boolean =>
  Object.keys(value).every((key) => allowed.has(key));

// ---------------------------------------------------------------------------------------------------------------------
// GraphQL: enough of the language to know that a document only reads.

const GRAPHQL_TOKEN =
  /[\s,\uFEFF]+|#[^\n\r]*|("""(?:\\"""|(?!""")[\s\S])*"""|"(?:\\.|[^"\\\n\r])*"|\.\.\.|[!$&():=@[\]{|}]|[_A-Za-z][_0-9A-Za-z]*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/uy;

/** The document's tokens, or null when it holds something GraphQL does not. */
function tokens(document: string): string[] | null {
  const found: string[] = [];
  GRAPHQL_TOKEN.lastIndex = 0;
  while (GRAPHQL_TOKEN.lastIndex < document.length) {
    const match = GRAPHQL_TOKEN.exec(document);
    if (match === null) return null;
    if (match[1] !== undefined) found.push(match[1]);
  }
  return found;
}

const NAME = /^[_A-Za-z]/u;

interface Selections {
  readonly fields: string[];
  readonly spreads: string[];
}

class NotARead extends Error {}

/**
 * The names a document of queries says it does: its operation names and its root fields, fragments followed. Null when
 * the document is not one or more queries: a mutation, a subscription, something broken or too big.
 */
function queryNames(document: string): string[] | null {
  const list = tokens(document);
  if (list === null) return null;
  let at = 0;
  let fieldCount = 0;
  const next = (): string => {
    const token = list[at];
    if (token === undefined) throw new NotARead();
    at += 1;
    return token;
  };
  const take = (expected: string): void => {
    if (next() !== expected) throw new NotARead();
  };
  const name = (): string => {
    const token = next();
    if (!NAME.test(token)) throw new NotARead();
    return token;
  };
  /** Skips a bracketed group whose content says nothing about what the request does. */
  const group = (): void => {
    take("(");
    for (let depth = 1; depth > 0; ) {
      const token = next();
      if (token === "(") depth += 1;
      else if (token === ")") depth -= 1;
    }
  };
  const directives = (): void => {
    while (list[at] === "@") {
      at += 1;
      name();
      if (list[at] === "(") group();
    }
  };
  const selectionSet = (depth: number, into: Selections): void => {
    if (depth > GRAPHQL_MAX_DEPTH) throw new NotARead();
    take("{");
    do {
      if (list[at] === "...") {
        at += 1;
        if (list[at] !== "on" && NAME.test(list[at] ?? "")) {
          into.spreads.push(name());
          directives();
        } else {
          if (list[at] === "on") {
            at += 1;
            name();
          }
          directives();
          // An inline fragment adds no level: its fields are this level's.
          selectionSet(depth, into);
        }
        continue;
      }
      let field = name();
      if (list[at] === ":") {
        at += 1;
        field = name();
      }
      fieldCount += 1;
      if (fieldCount > GRAPHQL_MAX_FIELDS) throw new NotARead();
      into.fields.push(field);
      if (list[at] === "(") group();
      directives();
      if (list[at] === "{") selectionSet(depth + 1, { fields: [], spreads: [] });
    } while (list[at] !== "}");
    at += 1;
  };

  const operationNames: string[] = [];
  const roots: Selections[] = [];
  const fragments = new Map<string, Selections>();
  try {
    while (at < list.length) {
      const into: Selections = { fields: [], spreads: [] };
      const kind = list[at] === "{" ? "query" : next();
      if (kind === "fragment") {
        const fragment = name();
        take("on");
        name();
        directives();
        selectionSet(1, into);
        if (fragments.has(fragment)) return null;
        fragments.set(fragment, into);
        continue;
      }
      if (kind !== "query") return null;
      if (NAME.test(list[at] ?? "")) operationNames.push(name());
      if (list[at] === "(") group();
      directives();
      selectionSet(1, into);
      roots.push(into);
    }
  } catch (error) {
    if (error instanceof NotARead) return null;
    throw error;
  }
  if (roots.length === 0) return null;

  // A root field reached through a fragment is a root field.
  const rootFields = roots.flatMap((root) => root.fields);
  const seen = new Set<string>();
  const pending = roots.flatMap((root) => root.spreads);
  for (let spread = pending.pop(); spread !== undefined; spread = pending.pop()) {
    if (seen.has(spread)) continue;
    seen.add(spread);
    const fragment = fragments.get(spread);
    if (fragment === undefined) return null;
    rootFields.push(...fragment.fields);
    pending.push(...fragment.spreads);
  }
  return [...operationNames, ...rootFields];
}

// ---------------------------------------------------------------------------------------------------------------------
// The entries

/** What an entry read in a body: the names that say what it does, or null when the body is not this entry's. */
type BodyNames = readonly string[] | null;

/** A name that is an address's or a root field's counts the words for an address too. */
interface Reading {
  readonly names: BodyNames;
  readonly address?: boolean;
}

export interface ReadEntry {
  readonly id: ReadEntryId;
  readonly label: { readonly en: string; readonly ar: string };
  /** The only parameter names its address may carry. */
  readonly params: readonly string[];
  readonly accepts: (request: ReadRequest) => boolean;
  readonly read: (body: string, type: string) => Reading;
}

const onVendor = (host: string, ...domains: string[]): boolean =>
  domains.some((domain) => host.endsWith(`.${domain}`));

const NOT_THIS: Reading = { names: null };

const GRAPHQL_KEYS: ReadonlySet<string> = new Set(["query", "variables", "operationName"]);

function graphqlBody(body: string, type: string): Reading {
  if (type === GRAPHQL_TYPE) return { names: queryNames(body), address: true };
  if (type !== JSON_TYPE) return NOT_THIS;
  const parsed = json(body);
  const operations = Array.isArray(parsed) ? parsed : [parsed];
  if (operations.length === 0) return NOT_THIS;
  const names: string[] = [];
  for (const operation of operations) {
    if (!isObject(operation) || !onlyKeys(operation, GRAPHQL_KEYS)) return NOT_THIS;
    const { query, variables, operationName } = operation;
    if (typeof query !== "string") return NOT_THIS;
    if (variables !== undefined && variables !== null && !isObject(variables)) return NOT_THIS;
    if (typeof operationName === "string") names.push(operationName);
    else if (operationName !== undefined && operationName !== null) return NOT_THIS;
    const found = queryNames(query);
    if (found === null) return NOT_THIS;
    names.push(...found);
  }
  return { names, address: true };
}

const ALGOLIA_REQUEST_KEYS: ReadonlySet<string> = new Set(["indexName", "params"]);

/** The parameter names of one Algolia request, whose `params` is a form-encoded text. */
function algoliaNames(request: unknown): BodyNames {
  if (!isObject(request) || !onlyKeys(request, ALGOLIA_REQUEST_KEYS)) return null;
  const { indexName, params } = request;
  if (indexName !== undefined && typeof indexName !== "string") return null;
  if (params === undefined) return indexName === undefined ? null : [];
  return typeof params === "string" ? [...new URLSearchParams(params).keys()] : null;
}

function algoliaBody(body: string): Reading {
  const parsed = json(body);
  if (!isObject(parsed)) return NOT_THIS;
  const keys = Object.keys(parsed);
  if (keys.length !== 1) return NOT_THIS;
  const requests = keys[0] === "requests" ? parsed["requests"] : [parsed];
  if (!Array.isArray(requests) || requests.length === 0) return NOT_THIS;
  const names = requests.map(algoliaNames);
  return names.includes(null) ? NOT_THIS : { names: names.flatMap((list) => list ?? []) };
}

/** A JSON body sent as JSON or as plain text, never as a form a server would split at its `&`. */
function plainJson(body: string, type: string): unknown {
  return type === JSON_TYPE || type === TEXT_TYPE ? json(body) : undefined;
}

function typesenseBody(body: string, type: string): Reading {
  const parsed = plainJson(body, type);
  if (!isObject(parsed) || Object.keys(parsed).join() !== "searches") return NOT_THIS;
  const searches = parsed["searches"];
  if (!Array.isArray(searches) || !searches.every(isObject)) return NOT_THIS;
  return { names: searches.flatMap((search) => Object.keys(search)) };
}

const MEILISEARCH_KEYS: ReadonlySet<string> = new Set(
  (
    "q indexUid offset limit hitsPerPage page filter facets attributesToRetrieve attributesToCrop cropLength " +
    "cropMarker attributesToHighlight highlightPreTag highlightPostTag showMatchesPosition sort matchingStrategy " +
    "showRankingScore showRankingScoreDetails attributesToSearchOn hybrid vector retrieveVectors " +
    "rankingScoreThreshold distinct locales federationOptions _method"
  ).split(" "),
);

function meilisearchBody(body: string, type: string): Reading {
  const parsed = plainJson(body, type);
  if (!isObject(parsed)) return NOT_THIS;
  const queries = "queries" in parsed ? parsed["queries"] : [parsed];
  if ("queries" in parsed && !onlyKeys(parsed, new Set(["queries", "federation", "_method"]))) {
    return NOT_THIS;
  }
  if (!Array.isArray(queries) || !queries.every(isObject)) return NOT_THIS;
  if (!queries.every((query) => onlyKeys(query, MEILISEARCH_KEYS))) return NOT_THIS;
  return { names: [...Object.keys(parsed), ...queries.flatMap((query) => Object.keys(query))] };
}

const ELASTIC_KEYS: ReadonlySet<string> = new Set(
  (
    "query from size sort _source aggs aggregations highlight post_filter suggest fields stored_fields " +
    "docvalue_fields track_total_hits track_scores min_score search_after collapse rescore knn explain version " +
    "timeout pit terminate_after indices_boost seq_no_primary_term"
  ).split(" "),
);
const ELASTIC_HEADER_KEYS: ReadonlySet<string> = new Set(
  (
    "index preference routing search_type request_cache ignore_unavailable allow_no_indices expand_wildcards " +
    "allow_partial_search_results ccs_minimize_roundtrips"
  ).split(" "),
);

const isSearch = (value: unknown, keys: ReadonlySet<string>): boolean =>
  isObject(value) && onlyKeys(value, keys);

function elasticBody(body: string, type: string): Reading {
  const whole = plainJson(body, type);
  if (isSearch(whole, ELASTIC_KEYS)) return { names: [] };
  // `_msearch` sends one header line and one search line for each search.
  const lines = body.split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0 || lines.length % 2 !== 0) return NOT_THIS;
  const read = lines.every((line, index) =>
    isSearch(plainJson(line, type), index % 2 === 0 ? ELASTIC_HEADER_KEYS : ELASTIC_KEYS),
  );
  return read ? { names: [] } : NOT_THIS;
}

function coveoBody(body: string, type: string): Reading {
  const parsed = plainJson(body, type);
  return isObject(parsed) ? { names: Object.keys(parsed) } : NOT_THIS;
}

export const READ_LIST: readonly ReadEntry[] = [
  {
    id: "graphql-query",
    label: { en: "GraphQL catalogue query", ar: "استعلام GraphQL للكتالوج" },
    // A server may take a query or a method from the address, over the body's: only the shop's choice of
    // language, country and currency may be there.
    params: ["locale", "lang", "language", "currency", "country", "store"],
    accepts: ({ url, isOwnHost }) => isOwnHost && /\/graphql(?:\.json)?$/u.test(url.pathname),
    read: graphqlBody,
  },
  {
    id: "algolia-search",
    label: { en: "Algolia search", ar: "بحث Algolia" },
    params: ["x-algolia-agent", "x-algolia-api-key", "x-algolia-application-id"],
    accepts: ({ url }) =>
      onVendor(url.hostname, "algolia.net", "algolianet.com") &&
      /^\/1\/indexes\/(?:\*\/queries|(?!\*\/)[^/]+\/query)$/u.test(url.pathname),
    read: algoliaBody,
  },
  {
    id: "typesense-search",
    label: { en: "Typesense search", ar: "بحث Typesense" },
    params: ["x-typesense-api-key", "use_cache", "cache_ttl", "collection", "q", "query_by"],
    accepts: ({ url, isOwnHost }) =>
      (isOwnHost || onVendor(url.hostname, "typesense.net")) && url.pathname === "/multi_search",
    read: typesenseBody,
  },
  {
    id: "meilisearch-search",
    label: { en: "Meilisearch search", ar: "بحث Meilisearch" },
    params: [],
    accepts: ({ url, isOwnHost }) =>
      (isOwnHost || onVendor(url.hostname, "meilisearch.io")) &&
      /^\/(?:multi-search|indexes\/[^/]+\/search)$/u.test(url.pathname),
    read: meilisearchBody,
  },
  {
    id: "elastic-search",
    label: { en: "Elasticsearch-style search", ar: "بحث بأسلوب Elasticsearch" },
    params: [
      "typed_keys",
      "ignore_unavailable",
      "allow_no_indices",
      "preference",
      "request_cache",
      "search_type",
      "rest_total_hits_as_int",
    ],
    accepts: ({ url, isOwnHost }) =>
      (isOwnHost || onVendor(url.hostname, "elastic-cloud.com", "found.io")) &&
      /^\/(?:[^/_][^/]*\/)?_m?search$/u.test(url.pathname),
    read: elasticBody,
  },
  {
    id: "coveo-search",
    label: { en: "Coveo search", ar: "بحث Coveo" },
    params: ["organizationId"],
    accepts: ({ url }) =>
      onVendor(url.hostname, "coveo.com") &&
      /^\/rest\/search\/v2(?:\/querySuggest)?$/u.test(url.pathname),
    read: coveoBody,
  },
];

// ---------------------------------------------------------------------------------------------------------------------

/** The media type of a content type header, or null when it is one the check does not read. */
function mediaType(contentType: string | null): string | null {
  if (contentType === null) return null;
  const [type = "", ...parameters] = contentType
    .split(";")
    .map((part) => part.trim().toLowerCase());
  const charset = parameters.find((parameter) => parameter.startsWith("charset="));
  if (charset !== undefined && !/^charset="?utf-8"?$/u.test(charset)) return null;
  return CONTENT_TYPES.includes(type) ? type : null;
}

/** Whether the address says it does something, in its path or its parameter names. */
function addressNamesAction(url: URL): boolean {
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return true;
  }
  return [...path.split("/"), ...url.searchParams.keys()].some((name) =>
    namesAction(name, { address: true }),
  );
}

/**
 * Whether the address holds only these parameters, written plainly. A server may read a name by another spelling
 * (another case, brackets, a dot) or split a value at a `;`, so anything else is not taken.
 */
function plainQuery(url: URL, names: readonly string[]): boolean {
  if (url.search === "") return true;
  return url.search
    .slice(1)
    .split("&")
    .every((pair) => {
      const at = pair.indexOf("=");
      return at > 0 && names.includes(pair.slice(0, at)) && !pair.includes(";");
    });
}

export function matchRead(request: ReadRequest): ReadMatch {
  const type = mediaType(request.contentType);
  const { body, url } = request;
  // A `POST` that carries nothing and says nothing of what it carries asks for nothing: it is a write, not an
  // unreadable read.
  if (request.contentType === null && (body === null || body === ""))
    return { refused: "not_read" };
  if (type === null || body === null || Buffer.byteLength(body, "utf8") > READ_BODY_MAX_BYTES) {
    return { refused: "body_unreadable" };
  }
  if (addressNamesAction(url) || (type === FORM_TYPE && new URLSearchParams(body).has("_method"))) {
    return { refused: "action" };
  }
  for (const entry of READ_LIST) {
    if (!entry.accepts(request) || !plainQuery(url, entry.params)) continue;
    const { names, address } = entry.read(body, type);
    if (names === null) continue;
    const acts = names.some((name) => namesAction(name, { address: address === true }));
    return acts ? { refused: "action" } : { entry: entry.id };
  }
  return { refused: "not_read" };
}
