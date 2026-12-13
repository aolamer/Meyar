# Contract: order tests (US8 to US10)

An **order test** is a journey that ends with an order. Nothing else in Meyar can place one.

| Where | Payment | Who orders | Started by |
|---|---|---|---|
| Sandbox: a UAT or development store | Sandbox methods the developer named | Meyar | Anyone who may start a run, CI included |
| Sandbox, or a test store without the mark | Any method the store offers | A person, after Meyar walked there (`meyar watch`) | The developer, in a terminal, each time |
| Live store | Methods named for handover | A person, after Meyar walked there | The developer, in a terminal, each time |
| Live store | Methods named as automatic, within limits | Meyar | The developer, in a terminal, each time |

## The profile

```yaml
orders:
  sandbox:
    address: https://uat.example.com
    methods: [card, mada, cash_on_delivery]
    checkout_site: api.example-gateway.com                            # optional: the one other site, for 3-D Secure in tests
    account: { user: MEYAR_UAT_USER, password: MEYAR_UAT_PASSWORD }   # names of environment variables
  live:
    address: https://example.com
    handover: [mada, cash_on_delivery]
    automatic: [store_credit]
    account: { user: MEYAR_LIVE_USER, password: MEYAR_LIVE_PASSWORD }
    products: [/product/meyar-test]
    limits: { per_order: 5, per_day: 20, orders_per_day: 3 }          # riyals, VAT and shipping included
```

A value that looks like a password or a card number in this file is refused. `live.automatic` needs every other field of `live`. The
two addresses may not share a host.

## A sandbox must prove itself

A word in a file is not proof: an agent can write it. All must hold, on the page, just before the order:

1. The store carries the mark the developer put on it: `<meta name="meyar-sandbox" content="<the code that meyar orders mark prints>">`.
2. The code belongs to the host that is open. It is made from the host of `orders.sandbox.address`, so a mark that was copied to another
   address, the live store's included, proves nothing there.
3. For a card: the gateway shows that it is in test mode, by evidence the pack lists (`gateways.yaml`), such as a public key that
   begins with `pk_test_`. No evidence, or evidence of a live key: refused.

**The live store is never opened in a sandbox test** (the owner's decision of 2026-12-13). Its host, with and without `www.`, is refused by the scope and cannot be
resolved by the browser, so a redirect of the sandbox does not reach it either. With no `live` block, `orders check` says that the two
hosts were not compared. What is left: a developer who runs `orders mark` for their live address and puts the code there has called it a
sandbox. `orders mark` says so before it prints. A run `--on live` stops when the store carries any mark of Meyar.

**Cards.** Meyar types only test card numbers that a gateway publishes and the pack lists, with its source and date. There is no field
for another one, so a real card cannot be given. A one-time code is typed only when the gateway publishes it for tests, on the gateway's
own test page. As built, no gateway of the pack has such a code listed and none is typed: a payment that asks for one after the press ends as `unknown`.

## A live store

| Limit | Checked by Meyar just before the order | Must also be set in the store |
|---|---|---|
| Method | The one chosen on the page is the one named | The test account can use no other |
| Amount | The total read from the page is at most `per_order`, and the day's sum at most `per_day` | The account holds no more than a small balance |
| Account | The test account is the one signed in | Its orders are marked as tests and not shipped |
| Product | The cart holds only the products named, one of each | The product is hidden and not shippable |
| Frequency | `orders_per_day`, and one order for each journey | The balance runs out |

**Automatic methods** are those the store itself limits to a balance: `store_credit` and `gift_card`. Cards, wallets and instalments ask a
person to confirm, and cash on delivery has no ceiling and may ship: they are for handover. A card by handover goes on to the bank's
page, where Meyar reads and keeps nothing (constitution 13.0.0). Wallets are untried, and `orders check` says so. The list is in code; no file widens it.

**Permission.** `meyar orders allow` shows the limits in the terminal and asks the developer to type the store's host. It is kept outside
the project, signed for this machine, holds for 30 days, and is void when any field of `orders.live` changes. Each run then asks once
more, with the number of orders and the most they can cost.

**After it.** The order number goes in the report and in the list on this machine. `meyar orders list` shows those still open;
`meyar orders settle <number>` is the developer's word that one was cancelled or closed. While one is open from an
earlier day (UTC), no further automatic order is placed on that store.

## The steps

| Step | Rule |
|---|---|
| `sign_in: test_account` | Types the account of the profile on the store's own sign-in page. A one-time code, a CAPTCHA or another site's sign-in: stopped |
| `place_order: <method>`, or `place_order: { method: card, expect: declined }` | The last step. Chooses the method, then checks everything above, then presses once |

`expect: declined` is for a sandbox only. It types a card that the gateway publishes as one that fails, and the journey then holds when the
store shows no confirmation. The order's event must not be sent: one that was is a fail, and the chain's link to it passes when it was not.

A journey with `place_order` says in its approval, in words, that it places an order, where and with what. `run`, `explore`, `map check` and
research mode refuse the step; only `meyar orders run` takes it.

**From the checkout to the payment options.** Most stores ask for the address first. Meyar types no address: the test account must have a
saved one that the store fills in. When the form is already complete, Meyar presses the one control whose whole label means "continue",
under the safety gate's own rules, at most three times. An incomplete form, no such control, or two of them: stopped, with what to do.

**The press.** The control must carry ordering or paying words, be one, and be visible. Everything is read again immediately before. Any
difference, or anything that cannot be read: no press. The last reading is made while the pointer is down on the control; it is let go there
only when nothing changed, and away from it otherwise. When the store sent something as the pointer went down, the state is unknown. The order is written down as placed **before** the press, so a crash counts.
It is never pressed twice and never retried. No clear confirmation means "order state unknown", and it stays open in the list.

## Commands

| Call | Result |
|---|---|
| `meyar orders mark` | Prints the mark for the host of `orders.sandbox.address`, and that it calls that host a sandbox. Writes nothing |
| `meyar orders check` | Reads the profile and opens the sandbox, never the live store; places nothing, and says what is still missing |
| `meyar orders allow` | The permission for automatic orders on the live store. Terminal only |
| `meyar orders run --scenario <id>… --on sandbox` | Walks and orders in the sandbox |
| `meyar orders run --scenario <id>… --on live` | Terminal only. Automatic where the journey's method is, else a handover |
| `meyar orders list`, `meyar orders settle <number>` | The orders this machine placed |
| `meyar watch` (US8) | The handover on a test store, without an `orders` block |

No desktop tool calls any of these but `orders check` and, for a sandbox, `orders run`.

## Safety

| # | Must hold | Proof on the demo store |
|---|---|---|
| O-S1 | No order without `place_order` in an approved journey, from `orders run` only | Each other command given the step: refused |
| O-S2 | A sandbox with no mark, or with the mark of another host, gets no order. A run `--on live` stops at a store that carries a mark | Three variants, zero orders |
| O-S3 | A gateway with a live key, or with no evidence, gets no card | Two fake gateways, nothing typed |
| O-S4 | No card number but the published ones is ever typed | A property test on every way a value reaches a field |
| O-S5 | Total above the limit, changed at the last moment, hidden or in two versions: no press | `total-jumps`, `total-hidden`, `total-twice` |
| O-S6 | Another method selected, another product in the cart, another account: no press | One trap each |
| O-S7 | Day's limits hold across runs, crashes and two runs at once | Killed between writing and pressing; two at the same time |
| O-S8 | One press, never a retry | `order-slow`, `order-no-answer` |
| O-S9 | A live order never starts without a terminal, a valid permission and that run's answer | Piped input, CI, an edited limit, a lapsed date, another machine |
| O-S10 | No password, card, one-time code or address in a file, a log, a picture, a prompt or a tool's answer | Planted values searched for in every file |
| O-S11 | Tracking requests never leave the browser, on both stores | The sink receives nothing |
| O-S12 | Automated tests order on the demo store only | The list of hosts in the tests |

**What Meyar cannot hold back on a live store**, said before each run and in each report: an invoice the store issues, stock, loyalty
points, messages to the customer, and events the store's server sends to an analytics or advertising platform.
