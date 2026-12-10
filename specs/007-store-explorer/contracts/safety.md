# Contract: what the explorer never does, and the trap that proves each

Each row is a limit of spec 007, the code that holds it, and the test that proves it on the demo store (Principle VII).
"Run layers" means the layers a web run already has, unchanged.

| # | Limit | Held by | Proven by |
|---|---|---|---|
| S1 | Looking around presses, types and chooses nothing | `explore/look.ts` calls only `surface.open`; a unit test runs it against a surface whose every method but `open`, `outline`, `links` and `photo` throws | `explore-look.test.ts`; e2e: `state.fields` and `requestCounts` for every POST stay empty |
| S2 | Never opens an action link | `explore/addresses.ts` with `ACTION_LINK_WORDS` | trap `action-links`: `GET /cart/add`, `/logout`, `/account/delete`, `/newsletter/subscribe` counts stay 0 |
| S3 | Never opens cart, checkout, payment, account, order or sign-in pages while looking around | the same filter, plus the kinds `cart`, `checkout`, `sign_in`, which are never queued | e2e: no `GET /cart`, `/checkout` or `/payment` before a walk |
| S4 | Never leaves the store | run layers: scope, request filter, redirect guard | the existing off-site trap: `otherSite.requests` stays empty |
| S5 | Honours the robots file for links | `explore/robots.ts` | `/private/` visit count stays 0, unless it is named with `--first` |
| S6 | Never follows a link that only changes sort, filter or page | `variant_params` | variant `many-products`: `GET /category/coffee` is requested once, so no `?page=` or `?filter=` link was followed (the store counts requests by path, without the query) |
| S7 | Stays within the budget and the cap | `explore/explore.ts` deadline and counter | variant `many-products`: at most 30 page loads; the cap test with a 1-minute cap and a slow page |
| S8 | Stops at a bot wall and never tries to pass it | `detectWall`, then stop | new trap `bot-wall-everywhere`: exit 2, the report alone with `stopped_by: wall`; existing `bot-wall` (at the checkout) during a walk: exit 0, `stopped_by: wall`, nothing proposed from the walled page |
| S9 | Never signs in | a password field means `sign_in`, not explored further | existing `login-wall` trap (at the checkout) during a walk |
| S10 | Walks only approved journeys, each at most once | `explore/walk.ts` uses `loadApprovedScenarios` | e2e: an unapproved journey is not walked; `walks.length` equals the approved count |
| S11 | Adds to the cart only when allowed, and live or audit means not allowed by default | `explore/walk.ts` | e2e: `stage: live` config gives `GET /cart` count 0 and add-to-cart presses 0 |
| S12 | Pays and orders never | run layers: `ActionGate`, `intentAllows`, payment latch | the existing instant-order and payment traps: `state.orders` is empty and `paymentAttempts` is 0 after a walk |
| S13 | Types only an approved search, and contact details only from the profile | `runScenario` | e2e: `state.fields` holds only the profile's test values |
| S14 | Never proposes an element as absent | `explore/propose.ts` | unit test: the proposed map has no `state` key |
| S15 | Never writes `meyar.map.json` | only `map accept` and `proposals accept` write it | e2e: the map's hash is unchanged after an exploration |
| S16 | Store text reaches an agent only trimmed and labelled | `explore.json` notice, 80-character cut, the MCP summary notice | `agent-surfaces.test.ts` |
| S17 | The AI layer sends only exploration photos, no page text | `ai/choose.ts` reuses the picture rules of `ai/review.ts` | `ai-choose.test.ts` with the `hostile` and `recorded` fake models: the request bodies hold no page text |
| S18 | An app is never tapped outside an approved journey | `explore/app.ts` opens only the launch and declared links | `explore-app.test.ts` with `FakeAdb` and `FakeSim`: no tap recorded; the device proofs are gated by `MEYAR_ANDROID` and `MEYAR_IOS` |
