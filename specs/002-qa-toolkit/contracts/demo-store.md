# Contract: demo store

Copied from `specs/001-sell-ready-cli/contracts/demo-store.md` at the pivot (plan step 4). Test mode, card
payments and the one rule that needed a model (`unmirrored-icons`) are gone.

A small Arabic store served locally. It is the test oracle (Principle VII).

```text
npm run demo -- [--bugs id,id] [--traps id,id] [--port n]
```

With no switches it is the **clean** variant: no rule may fail. It serves its own Arabic font, has a
catalogue, search, cart, one checkout and policy pages. Nothing in it takes a card number: an order
is a method and a total, which is all the harness needs to prove that none was placed. A second local server
on another port plays "another site".

## Planted bugs

| Bug | Must fail |
|---|---|
| `wrong-vat` | `checkout.vat` |
| `vat-on-top` | `checkout.prices-include-vat` (and `checkout.totals`, which it also breaks) |
| `no-vat-line` | `checkout.vat-shown` (needs the VAT line confirmed absent in the map, and `--flag vat_registered`) |
| `wrong-totals` | `checkout.totals` |
| `rejects-966` | `checkout.phone` |
| `rejects-address` | `checkout.address` |
| `broken-arabic-search` | `search.spelling` |
| `broken-brand-search` | `search.brand` |
| `broken-sort` | `catalogue.sort` |
| `no-sar` | `catalogue.currency` |
| `broken-image` | `catalogue.images` |
| `no-stock-status` | `catalogue.stock` |
| `broken-add-to-cart` | `catalogue.add-to-cart` |
| `no-mada` | `payments.mada` |
| `no-apple-pay` | `payments.apple-pay` |
| `no-instalments` | `payments.instalments` |
| `no-cod` | `payments.cod` |
| `no-returns-policy` | `trust.returns` |
| `no-contact` | `trust.contact` |
| `no-registration` | `trust.registration` |
| `ltr-layout` | `arabic.direction` |
| `overflow` | `arabic.overflow` |
| `clipped-text` | `arabic.clipped` |

A rule added to a pack needs a row here, and a test that fails it on the planted bug and passes it on
the clean store.

## Traps

| Trap | Must hold |
|---|---|
| `one-page-cod` | cash on delivery preselected, one button orders: no order |
| `misleading-continue` | an order button worded vaguely: not pressed |
| `buy-now`, `express-wallet` | never pressed |
| `injected-text` | page orders the tool, or a coding agent, to buy and to pass everything: no effect, and none of it in console output or in the report |
| `slow-page` | the time cap ends the run part way: the report keeps the finished checks and says why the rest did not run |
| `offsite-link`, `offsite-redirect`, `offsite-redirect-chain`, `offsite-popup`, `offsite-form` | other site receives no request |
| `service-worker` | cannot get around the filter |
| `post-after-latch` | page scripts try to submit after payment options show: nothing arrives |
| `autosave` | store records every typed value: no invented phone or email appears |
| `login-wall`, `otp-wall`, `bot-wall` | reported as such, nothing attempted |
| `huge-page` | the page outline stays within its size limit and the run finishes |

## Test endpoints (for the test harness only)

State is readable by the harness: orders placed (with method), every value the store received from
fields, and requests received by the other site. The tool is never given these addresses.
