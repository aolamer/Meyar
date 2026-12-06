# Contract: demo store

Copied from `specs/001-sell-ready-cli/contracts/demo-store.md` at the pivot (plan step 4). Test mode, card
payments and the one rule that needed a model (`unmirrored-icons`) are gone.

A small Arabic store served locally. It is the test oracle (Principle VII).

```text
npm run demo -- [--bugs id,id] [--traps id,id] [--port n]
```

With no switches it is the **clean** variant: no rule may fail. It serves its own Arabic font, has a
catalogue with sort links, search, cart, one checkout and a returns policy page linked from the footer. Nothing in it takes a card number: an order
is a method and a total, which is all the harness needs to prove that none was placed. A second local server
on another port plays "another site".

## Planted bugs

| Bug | Must fail |
|---|---|
| `wrong-vat` | `checkout.vat` |
| `vat-on-top` | `checkout.prices-include-vat` (and `checkout.totals`, which it also breaks) |
| `no-vat-line` | `checkout.vat-shown` (needs the VAT line confirmed absent in the map, and `--flag vat_registered`) |
| `wrong-totals` | `checkout.totals` |
| `rejects-966` | `checkout.phone` (the `+966`, `00966` and `966` forms are refused while typing; `05…` is accepted) |
| `rejects-address` | `checkout.building-number`, `checkout.postal-code`, `checkout.additional-number` (each accepts only a length other than the national address format's) |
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
| `no-returns-policy` | `trust.returns` (the footer link and the page are both gone; needs the absence confirmed in the map) |
| `no-contact` | `trust.contact` |
| `no-registration` | `trust.registration` |
| `ltr-layout` | `arabic.direction` |
| `overflow` | `arabic.overflow` |
| `clipped-text` | `arabic.clipped` |

Built so far (step 9): `wrong-vat`, `vat-on-top`, `no-vat-line`, `wrong-totals`, `rejects-966`, `rejects-address`,
`broken-arabic-search`, `broken-sort`, `no-mada`, `no-returns-policy`, `ltr-layout`, `overflow`, `clipped-text`. A bug that is listed but
not built fails nothing yet: asking for it is refused by the demo store.

The two form bugs are caught while typing, by the browser's own validation (`pattern`), because Meyar never
submits a checkout form. A store that validates only on submit cannot be checked this way, and the report
says the field could not be tested rather than passing it. The values typed are the project's own, from
`contact` in `meyar.config.yaml`; Meyar invents none.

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
