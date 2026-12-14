# Order tests

An order test is a journey that ends with an order. Its last step is `place_order`. No other command places an order:
a check, `meyar run`, `explore`, `map check` and a research visit refuse that step. A check never pays or places an
order.

An order test runs in one of two places.

- **A sandbox store**: a UAT or development store that takes the sandbox payment methods you name. Anyone who may start
  a run can start one, CI included. Meyar walks there, checks the sandbox's mark, and presses the order itself.
- **The live store**: your real store. Only you can start one, in your own terminal, each time. A method you name as
  `handover` is placed by you: Meyar walks to the payment step and presses nothing. A method you name as `automatic`
  is placed by Meyar, within the limits you set, after you give a permission. Nothing else places a live order.

A sandbox test needs no permission. An agent may start a sandbox test through `meyar_orders_run`, only after you asked
for it in the conversation. An agent never starts a live one.

Run `meyar orders run` in your own terminal, with `--on sandbox` or `--on live`.

In 0.4.0, order tests are proven on this project's demo store only. None has run yet on a real store, or against a real
gateway's test mode. So start on a test store, and compare the report with the order in your own system.

## The mark

A sandbox must prove it is one. Put this line in the head of every page of the sandbox, and nowhere else:

```html
<meta name="meyar-sandbox" content="...">
```

`meyar orders mark` prints the line for the host of `orders.sandbox.address`. It writes nothing. The content is made for
that host, so a mark copied to another address proves nothing there. Whoever puts the mark on a store calls that store a
sandbox: never put it on the live store.

Before an order, Meyar reads the page again. It needs exactly one mark, made for this host. For a card, the gateway must
also show test mode, with the evidence the pack lists for it (a public key that begins with `pk_test_`, for example).
Without the mark, or with a live key, Meyar places no order.

A sandbox test never opens the live store, and it does not follow a redirect to the live store's host.

## The profile

```yaml
orders:
  sandbox:
    address: https://uat.example.com
    methods: [cash_on_delivery, mada]
    checkout_site: api.example-gateway.com # optional: the one other site, for 3-D Secure in tests
    account: { user: MEYAR_UAT_USER, password: MEYAR_UAT_PASSWORD }
  live:
    address: https://example.com
    handover: [mada, cash_on_delivery]
    automatic: [store_credit]
    account: { user: MEYAR_LIVE_USER, password: MEYAR_LIVE_PASSWORD }
    products: [/product/meyar-test]
    limits: { per_order: 5, per_day: 20, orders_per_day: 3 }
```

- `address` is an http or https address with no user name or password.
- `methods` names the payment methods the sandbox takes, in lower case. Meyar orders with `cash_on_delivery`,
  `store_credit` and `gift_card`. It orders with `card` and `mada` only when a gateway in the pack lists published test
  cards. A method Meyar cannot order with needs a person: take it out of `methods` and use `meyar watch`.
- `checkout_site` is one host name, the only other site a sandbox test may reach, for 3-D Secure.
- `account` names two environment variables. The values are never written in this file. A value that is not a variable
  name is refused, and so is a card number.

The `live` block is optional. `orders check` reads it only to compare the two hosts, and it never opens the live store.
Its fields are:

- `address`: an https address with no user name or password. Its host must not be the sandbox's host.
- `handover`: the payment methods you place yourself, in the window Meyar opens. Any method name.
- `automatic`: the payment methods Meyar places itself. Only `store_credit` and `gift_card` may be listed here, because
  the store limits them to a balance. Cards, wallets and instalments are not automatic: a card by handover goes on to
  the bank's page, where Meyar reads and keeps nothing. A method is in one list only.
- `account`: the test account's two environment variable names. Needed when `automatic` names a method, and when a
  journey signs in.
- `products`: the product paths Meyar may order, such as `/product/meyar-test`. Needed when `automatic` names a method.
- `limits`: `per_order` and `per_day` in riyals, VAT and shipping included, and `orders_per_day` as a whole number.
  `per_order` must not be above `per_day`. Needed when `automatic` names a method.

A value that looks like a password or a card number is refused, as it is in the sandbox block.

## The test account

Set the two variables in your shell, under the names the profile gives. Meyar reads them by name when it signs in. Their
values never appear in a file, a log, a picture, a prompt or an answer: reports and messages show the names only.

The test account needs a saved address. Meyar types no address: the store must fill in the one the account has saved.

Meyar signs in on the store's own sign-in page. It stops at a one-time code, a CAPTCHA, another site's sign-in, or a
form it cannot read.

## Test cards

Meyar types only test card numbers that a gateway publishes, and that the pack lists with its source and date. No field
takes any other card, so a real card cannot be given. Meyar types no one-time code: when the gateway's test page asks
for one after the press, no confirmation comes and the order ends as `unknown`.

## Commands

| Command                                         | What it does                                                                                                                                                                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meyar orders mark`                             | Prints the mark for the sandbox host and says that the host is a sandbox. Writes nothing.                                                                                                                              |
| `meyar orders check`                            | Reads the profile and opens only the sandbox's first page. Lists each point as ok or missing, with what to do. Exit 0 when every point holds, 1 when one is missing. It places nothing and never opens the live store. |
| `meyar orders run --scenario <id> --on sandbox` | Walks each named journey to its payment step, checks the mark and the method, and presses the order once. `--scenario` can be repeated. `--json` prints only the report.                                               |
| `meyar orders run --scenario <id> --on live`    | Your terminal only, never CI. Places the `automatic` journeys first, then walks the `handover` ones to their payment step for you to place. Asks its questions each time. See "The live store".                        |
| `meyar orders list`                             | The orders this machine placed, newest first. `meyar orders list --json` prints them as JSON. Handover orders you place are not in it.                                                                                 |
| `meyar orders settle <number>`                  | Your word, in the terminal, that an order was cancelled or closed. It asks you first. `--store <host>` names the store when two stores gave the same number; `--id <id>` names an order that has no number.            |
| `meyar orders allow`                            | The permission for automatic orders on a live store. Terminal only. It holds for 30 days. A sandbox test does not need it.                                                                                             |

`orders allow`, `orders settle` and `orders run --on live` are for your own terminal. Meyar refuses them when no person is
typing.

## An order journey on the demo store

The demo store's journeys do not end with an order, so this one is written for it. Start the demo store from the
repository root, with its sandbox switched on:

```bash
npm run demo -- --variants sandbox --port 4155
```

It prints `Demo store: http://127.0.0.1:4155`. In an empty scratch folder, copy the demo's profile and map, then add the
sandbox block to the profile:

```bash
cp ../fixtures/demo-store/meyar.config.yaml ../fixtures/demo-store/meyar.map.json .
cat >> meyar.config.yaml <<'YAML'
orders:
  sandbox:
    address: http://127.0.0.1:4155/
    methods: [cash_on_delivery]
    account: { user: MEYAR_UAT_USER, password: MEYAR_UAT_PASSWORD }
YAML
export MEYAR_UAT_USER=tester@example.test
export MEYAR_UAT_PASSWORD=invented-for-this-store
```

The two values are made up for the demo store. Write the journey as a draft, in `meyar.scenarios.draft.yaml`:

```yaml
version: 1
scenarios:
  - id: buy
    title: Open a product, add it, and order by cash on delivery with sign-in
    steps:
      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
      - open: /sandbox/sign-in
        page: sign_in
      - sign_in: test_account
      - open: /cart
        page: cart
      - checkout
      - place_order: cash_on_delivery
```

Then propose, approve and check it:

```bash
meyar scenarios propose --from meyar.scenarios.draft.yaml
meyar scenarios approve --from meyar.scenarios.proposed.yaml   # you, in your terminal: it asks about the journey
meyar orders check
meyar orders run --scenario buy --on sandbox
```

`approve` shows what the journey does before you say yes: that it places an order, with which method, and on the sandbox.
`orders check` must report every point ok. `orders run` exits 0 when the order is placed.

On your own store the steps are your own. The last step is the only order step, and `place_order` names a method from
`orders.sandbox.methods`.

## The report

An order test writes its report to `meyar-orders` in the project folder. Its Orders section lists each order: the
journey, the store it was placed on, who placed it (Meyar or a person), the method, the total, the order number and the
state. The terminal prints one line per order, with the same fields and what Meyar has to say about it.

The states are:

- `placed`: the store showed a clear confirmation with an order number.
- `declined`: the store refused the payment. It is expected only for a step that says `expect: declined`.
- `unknown`: no clear answer came in time. The order stays open in the list.
- `not_placed`: Meyar did not press the order, because a check before the press stopped it.

The order's own event and the chain links it belongs to are judged like the rest of the run. A journey whose order is
not what it expects exits 1.

## An order in the state unknown

Meyar presses the order once and never presses it again. When the store gave no clear answer, the order is `unknown`,
and `meyar orders list` shows it as open.

Look in the store's admin to see whether the order was taken. Then settle it in your own terminal:

```bash
meyar orders list              # an unknown order often has no number: its id is in this list
meyar orders settle --id <id>
```

Meyar asks whether you looked and settled it in the store, and marks it settled only when you answer yes.

## CI

`meyar orders run --on sandbox` needs no terminal, so it runs in CI as well: the sandbox proves itself on its pages each
time. Commit the approved journeys, give the job the two variables of the test account as secrets, and read the exit code:
0 when every order is as its journey expects, 1 when one is not, 2 when the command was refused. `orders allow`,
`orders settle` and `orders run --on live` are refused there: the live store is never ordered by a job that nobody
watches.

## The live store

On the live store, you run the order test yourself, in your own terminal, and only on the journeys you approved. Each run
is a fresh decision. Follow these steps in order.

1. **Set the store first.** Make the test account and the test products safe in the store, before any run:
   - the test account can use no other payment method than the ones you name;
   - the account holds no more than a small balance, so that a run cannot cost much;
   - its orders are marked as tests and are not shipped;
   - the test product is hidden and not shippable;
   - the account has a saved address, because Meyar types no address;
   - the balance runs out at the limit, so that `automatic` orders stop there.
2. **Give the permission with `meyar orders allow`.** It shows the limits in the terminal and asks you to type the
   store's host. It holds for 30 days, on this machine only. An edit to any field of `orders.live` ends it, and you
   give it again.
3. **Run it in your own terminal.** `meyar orders run --scenario <id>... --on live`. It refuses a run with no terminal,
   a run in CI, or a `handover` run with no screen to open the window on. When the run has automatic orders, it shows
   the most they can cost in all and asks you to type how many there are. When it has handovers, it asks you to say yes.
   It asks once for each kind, every run. Automatic orders run first. Each handover window stays open for at most 15
   minutes. Every order is a real order.
4. **What Meyar checks just before it presses an automatic order.** The method is one that `automatic` names. The store shows the
   test account's e-mail at the payment step. Every line of the order is a product the journey opened and
   `products` names, with quantity one. The total is above
   zero, and at most `per_order`. The day's total and count stay within `per_day` and `orders_per_day`, including
   orders from earlier runs. The permission still holds, and no order from an earlier day is still open. A store that
   carries a sandbox's mark is refused. If any of this fails, Meyar presses nothing.
5. **The handover.** Meyar walks to the payment step, or to the checkout when the store asks for an address first. It
   then presses nothing. You place the order in its window. When the window closes, Meyar asks whether the store
   confirmed the order. The answer is your word. The order is not written to `meyar orders list`, and the run has no
   score.
6. **Ctrl+C.** It means no more orders. An order that was already pressed is given time for the store's answer. In a
   handover window, the first Ctrl+C ends only that window, and the run then asks you the question.
7. **Afterwards.** Cancel the order in the store if it is not wanted. Then run `meyar orders settle <number>`, which
   asks you first. An open order from an earlier day (UTC) stops the next automatic order on that store, until you
   settle it. `meyar orders list` shows the orders still open.
8. **What Meyar cannot hold back.** Each live run says this before it starts, and each report says it:

> Meyar cannot hold back: the invoice the store issues, stock, loyalty points, messages to the customer, and the events
> the store's server sends to an analytics or advertising platform.
