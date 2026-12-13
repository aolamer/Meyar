# Order tests

An order test is a journey that ends with an order. Its last step is `place_order`. No other command places an order:
a check, `meyar run`, `explore`, `map check` and a research visit refuse that step. A check never pays or places an
order.

An order test runs in one place only: **a sandbox store**, a UAT or development store that takes the sandbox payment
methods you name. Meyar never orders on a live store. `meyar orders run --on live` is not built yet: it opens no store
and places no order.

You start an order test. Run `meyar orders run` in your own terminal. An agent may start one through
`meyar_orders_run`, only after you asked for it in the conversation.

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
```

- `address` is an http or https address with no user name or password.
- `methods` names the payment methods the sandbox takes, in lower case. Meyar orders with `cash_on_delivery`,
  `store_credit` and `gift_card`. It orders with `card` and `mada` only when a gateway in the pack lists published test
  cards. A method Meyar cannot order with needs a person: take it out of `methods` and use `meyar watch`.
- `checkout_site` is one host name, the only other site a sandbox test may reach, for 3-D Secure.
- `account` names two environment variables. The values are never written in this file. A value that is not a variable
  name is refused, and so is a card number.

The profile may also hold a `live` block. `orders check` reads it only to compare the two hosts. Nothing is ordered on
the live store yet.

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
| `meyar orders list`                             | The orders this machine placed, newest first. `meyar orders list --json` prints them as JSON.                                                                                                                          |
| `meyar orders settle <number>`                  | Your word, in the terminal, that an order was cancelled or closed. It asks you first. `--store <host>` names the store when two stores gave the same number; `--id <id>` names an order that has no number.            |
| `meyar orders allow`                            | The permission for automatic orders on a live store. Terminal only. A sandbox test does not need it.                                                                                                                   |

`orders settle` and `orders allow` are for your own terminal. Meyar refuses them when no person is typing.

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
0 when every order is as its journey expects, 1 when one is not, 2 when the command was refused. `orders allow` and
`orders settle` are refused there.

## The live store

Not there yet. There is no order test on a live store in this release.
