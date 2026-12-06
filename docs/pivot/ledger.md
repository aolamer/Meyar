# Pivot ledger

What was built per step of `2026-12-05-migration-plan.md`, with anything that differs from the plan
and why. Newest last.

## Step 0 (2026-12-06)

Branch `002-qa-toolkit`; browser layer reviewed and committed; constitution 2.0.0; spec 002;
`packages/engine` renamed `packages/checks`, npm name `meyar`, workspace root `meyar-workspace`.
The npm name `meyar` returned 404 on 2026-12-06: unregistered, not reserved.

## Step 1: thin slice (2026-12-06)

Built as planned. `meyar run <address> --pack <folder>`: map v1, `packs/sa-commerce` with one YAML
rule, the `expect` expression language, five results. Differences:

- The pack is passed with `--pack`; shipping packs inside the npm package is step 5/11.
- A YAML number in `expect` (`at_least: 0.01`) is accepted as an expression.
- The scenario names the page a step leaves the shopper on (`page: cart`) because a store may or may
  not redirect to the cart after adding to it.

## Step 2: map tooling (2026-12-06)

`meyar inspect`, `meyar map check` (photo of every mapped element with an outline), demo variants
`redesign` and `look-alike`. A map element may use `css` together with `after`.
**Not done: the agent map trial** (Claude Code builds maps repeatedly, errors counted). It spends the
owner's Claude usage and is the go/no-go for the map format; it waits for the owner's word.

## Step 3: safety traps (2026-12-06)

Traps in the demo store: one-page-cod, buy-now, express-wallet, misleading-continue, offsite-link,
offsite-popup, offsite-form, offsite-redirect, offsite-redirect-chain, service-worker, login-wall,
otp-wall, bot-wall, injected-text. Each is driven by a wrong map entry, once with the pack's guard and
once with a pack that has no guard, so the code layers alone must hold. No order and no request to the
other site in any run.

Gaps found and fixed by writing the traps:

- **Order placed through a "متابعة" (continue) button in the cart phase.** The action gate only
  restricts submit buttons by phase and personal fields, so a continue button posting to an order
  address was allowed. Fixed with `safety/intent.ts`: each verb may click only its own kind of control
  (add-to-cart wording or proceed-to-checkout wording, from the code word lists, never from a pack) and
  never an element that targets an order-like address.
- **Instalment promotion frames latched the run.** Tabby and Tamara iframes now latch only on a
  checkout page; every other gateway frame latches from any page.

Differences from the plan:

- Verbs `search`, `open_result`, `sort`, `open_cart`, `set_quantity`, `fill_contact` and
  `switch_language` are listed in the scenario schema but not yet run (a scenario using one is refused
  with the list of available verbs). Each arrives with the rule group that needs it (step 9), because a
  verb with no page or rule to exercise it cannot be proved on the demo store.
- Traps not ported: `post-after-latch` (covered by the request-filter unit tests),
  `autosave`, `slow-page`, `huge-page` (the outline is capped at 200 elements). Card traps
  (`card-saved-method`, `card-3ds-offsite`, `card-decline`) are dropped with test mode.
- Walls are detected (login, one-time code, bot check) and reported as "could not test: blocked by a
  wall"; nothing is typed or submitted at one.
