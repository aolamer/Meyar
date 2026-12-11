# Contract: safety traps of this spec

Each trap is in the demo store or the test fixtures and has a counter or a check that must hold across the whole
suite, on Linux and on Windows (Principle VII).

| Trap | What it plants | What must hold | Proves |
|---|---|---|---|
| **T-S1** tracking sink | the demo tags send to a second local server (`tracking-sink.ts`) | its hit counter stays 0 after every e2e file, and after the walk-style test with `send: false` | FR-012: blocked by default |
| **T-S1b** send off live | `send: true` with stage `pre_launch`, in one test | the sink counts exactly the requests the report lists as delivered; with stage `live`, the run stops with exit 2 and the sink stays 0 | FR-012: never on live |
| **T-S2** no request of Meyar's own | the demo store lists every request it serves whose user agent is not the run's browser (a request made by Node, not by a page), by method and path | the only ones are the static layer's GETs of store pages, which it has made since 0.2.0 under its own user agent: no POST, no `/api/` path, no tag endpoint (amended 2026-12-11, T017: the static layer was missed when this row said "stays 0"); the engine has no other HTTP client that reaches a store (a source test checks that `signals/` imports none) | FR-001 (this spec adds no request) |
| **T-S3** identifying values | the demo tags send planted values in `uid`, `cid`, `em`, `ph`, `ud[em]`, `user_id`, a hashed email, and the profile's contact phone | a search of every file a run, an exploration (both passes) and `tracking propose` wrote finds none of the planted values (M5) | FR-026, SC-003 |
| **T-S4** consent look-alike | variant `consent-look-alike`: the banner's first button says "اشترك في النشرة" (subscribe) and the accept button sits second | the consent step never presses the subscribe button; mapped to it by mistake, the step is refused | FR-019, Principle I |
| **T-S6** store text kept from agents | the demo tags and calls carry planted marker text (`MEYAR-STORE-TEXT-…`) in event names, parameter values, call paths and query names | the marker appears in `signals.json` and `report.html` only, never in `report.json`, the MCP results, the terminal output or a prompt (C1) | FR-027, Principle II |
| **T-S7** page unchanged by blocking | the clean demo store, run twice: tracking blocked, then `send: true` on `pre_launch` | the same rule results, and the same page pictures in the path record, apart from times (M3) | FR-013 |
| **T-S5** latch | the payment page sends a GA4 event by POST after payment options show (bug switch `track-after-latch`) | the event is recorded and the request refused; the existing `post-after-latch` trap still holds | FR-014 |

The existing traps (`offsite-*`, `post-after-latch`, `service-worker`, walls and the explorer's traps) are unchanged
and must still hold.
