# Examples

Five things to copy from. Each one is run by a test, so it keeps working as Meyar changes.

| Example                                             | What it is                                                                                                  | Use it to                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`journeys/`](journeys)                             | A journey of your own: `full-checkout.yaml` reads every checkout rule in one browser session                | write your own scenario instead of using the proposed ones                         |
| [`starter-pack/`](starter-pack)                     | A rule pack of your own: one rule, one constant, one journey                                                | add a check the store sets for itself, with no change to the engine                |
| [`tracking/`](tracking)                             | A tracking plan for the demo store: the events its tags send, with one that no journey reaches              | check that a store's tracking sends what its plan says, with every request blocked |
| [`ci/`](ci)                                         | Three GitHub Actions workflows: a store's address, an Android app on an emulator, an iOS app on a Simulator | fail a pull request when a rule fails                                              |
| [`../fixtures/demo-store/`](../fixtures/demo-store) | A small Arabic store with bugs you can switch on, and a working profile, map and approved journeys          | see a whole project (the three files Meyar needs) and try Meyar safely             |

The README's [Scenarios](../README.md#scenarios-the-journeys-a-run-walks) section explains the steps a journey
can use; [`docs/rule-guide.md`](../docs/rule-guide.md) explains rules.

## Try them on the demo store

Build once, start a store with a bug switched on, and work in a scratch folder with the demo store's profile and map
(the same setup as the README's walk-through):

```bash
npm install
npx playwright install chromium
npm run build
npm rebuild --ignore-scripts                        # links the `meyar` command (it does not exist before the build)
npm run demo -- --bugs wrong-vat --port 4155        # terminal 1

mkdir scratch && cd scratch                         # terminal 2; git ignores scratch
cp ../fixtures/demo-store/meyar.config.yaml ../fixtures/demo-store/meyar.map.json .
```

**A journey of your own.** Approve it (Meyar shows each journey and asks), then run:

```bash
npx meyar scenarios approve --from ../examples/journeys/full-checkout.yaml
npx meyar run http://127.0.0.1:4155
```

`checkout.vat` fails with `measured 22.20 SAR, expected 19.30 SAR (within 0.05)`, and the run exits 1. The rules of pages this journey does not
reach (the Arabic home page, search, sorting) say `could not test`: add the bundled journeys for them with
`npx meyar scenarios propose` and `approve arabic-pages search-arabic-spelling sort-by-price`.

**A rule pack of your own.** Start a store with no bug, then:

```bash
npx meyar pack check ../examples/starter-pack                               # reads every file, no store
npx meyar scenarios propose --pack ../examples/starter-pack
npx meyar scenarios approve --from meyar.scenarios.proposed.yaml
npx meyar run http://127.0.0.1:4155 --pack ../examples/starter-pack
```

`shop.shipping-cap` passes: `measured 25.00 SAR, expected at most 50.00 SAR`. Change `max_shipping` in
`starter-pack/pack.yaml` to 20 and it fails. A run with `--pack <folder>` uses that pack alone, so the sa-commerce rules
are not run.
