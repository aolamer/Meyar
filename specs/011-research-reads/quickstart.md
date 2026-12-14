# Quickstart: proving research reads (spec 011)

All on the demo store's foreign site; nothing touches a real site.

## Prerequisites

Node 22.12+, `npm ci`, `npx playwright install chromium`, a build (`npm run build`).

## Scenarios

1. **A catalogue page read by POST** (US1, SC-001): run the research e2e tests
   (`npx vitest run tests/e2e/research-reads*.test.ts`). The foreign site's `/category/post` and `/search/post` pages load
   their products only through a GraphQL query and an Algolia-shaped search. Expected: the report lists their products and
   kinds, and two read requests per page by entry; with `--no-read-posts` the same pages list none.
2. **Writes never arrive** (SC-002): the same tests read the fixture's request log: no `PUT`, `PATCH`, `DELETE`, and no
   `POST` but the allowed reads; each refusal case of `contracts/read-list.md` is counted under its reason.
3. **The DNS window is closed** (US2, SC-003): `npx vitest run tests/e2e/research-egress*.test.ts`. Expected: 0 connections
   to a private address in the four patterns, 100 tries each at the egress point (`research-egress.test.ts` in
   `packages/checks/tests`) and 3 whole visits each for the browser and the robots request; `not_public` counted.
4. **Bypass and lifecycle**: the same file; a direct request is `bypassed`; the proxy port is closed after every kind of end;
   a visit whose egress point cannot start ends with `egress_unavailable`.
5. **Old reports** (SC-006): `npx vitest run packages/checks/tests/research-schema*.test.ts` loads the 0.4.0 fixture.
6. **Time** (SC-005): the e2e timing test runs the same visit with and without the egress point and expects at most 15%
   more.
7. **The gate**: `npm run typecheck`, `npm run lint`, `npm test`, then `npm run release:check` once at the end.

## By hand (owner, SC-007)

`meyar research <a public store that loads its catalogue by POST>`; the owner records in the ledger which page now shows
its products.
