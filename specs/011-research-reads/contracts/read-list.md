# Contract: the read list and the research guard

1. A request whose method is `GET` or `HEAD` follows spec 009's rules, unchanged.
2. A request with any other method except `POST` is refused: `not_get`.
3. A `POST` is let out only when every check passes, in this order; the first that fails names the refusal:
   1. read `POST`s are on for this visit (`--no-read-posts` absent), else `not_get`;
   2. the page's and the visit's caps are not reached, else `read_cap`;
   3. the content type is one of FR-004's and the body is text of at most 16 KiB, else `body_unreadable`;
   4. no action word, matched as a whole token, in the address's path segments or query names, a GraphQL operation's name or
      root field, or a search parameter's name (research.md 2), else `not_get`; field selections, sort and filter keys and
      string values are not looked at;
   5. one entry matches host, path and body, and the address holds only parameter names the entry knows, written plainly
      (none that a server could read as a query or another method), else `not_get`;
   6. the robots file of the host allows the path, else `not_get`;
   7. the host passes the public-address policy, else `not_public`.
4. An allowed `POST` is recorded per page as `{host, folded path, entry id}`; its body is never stored.
5. The guard never builds, sends, repeats or changes a request. It only answers yes or no.
6. Nothing outside the tool's code adds to the list: no file, option, tool argument, agent, model or page.

Tests (demo store, `fixtures/demo-store/src/foreign.ts`): a GraphQL query selecting `rating`, `review_count` and sorting with
`orderBy` (allowed), an `addToCart` root field, a GraphQL mutation, a mixed document, an unlisted content type, an allowed
endpoint answering 307 (the repeated `POST` judged again) and 303 (a checked `GET`),
a persisted query by hash, an Algolia-shaped search sent as a form content type (allowed), a Typesense multi-search
(allowed), a cart `POST`, a newsletter `POST`, a body of 17 KiB, a binary body, a query whose root field is `cart`, a `POST` on
a path robots closes, 21 reads on one page, a visit with `--no-read-posts`. The fixture log shows which arrived.
