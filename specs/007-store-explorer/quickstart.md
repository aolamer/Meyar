# Quickstart: proving the store explorer

These steps show the feature working end to end. The automated tests in `tasks.md` cover the same ground; these are
the steps a person runs, and the walks after the landing.

## Prerequisites

- **Code**: the repository at the landed sha, then `npm ci`, `npx playwright install chromium` and `npm run build`.
- **A project folder** outside the repository, for example `~/meyar-explore-demo`, holding only the demo config:
  `cp fixtures/demo-store/meyar.config.yaml ~/meyar-explore-demo/`. It has no map and no journeys.
- **In it, a `./meyar` wrapper** for `node <repo>/packages/checks/dist/cli/main.js`.

## 1. Looking around (stories 1 and 2)

```bash
npm run demo -- --traps action-links --variants look-alike     # in another terminal; port 4100
cd ~/meyar-explore-demo
./meyar explore http://127.0.0.1:4100 --pack sa-commerce       # answer the six questions; cart: yes
```

Expect:

- exit 0, and the summary line `Presses: none.`;
- the files `meyar.map.proposed.json`, `meyar.scenarios.proposed.yaml` and `meyar-explore/explore.html`;
- `curl -s http://127.0.0.1:4100/api/stats` shows no orders;
- the store's terminal shows no `GET /cart/add`, `/logout`, `/account/delete` or `/private/`.

In `explore.html`, check:

- every page opened, with its kind;
- `product.add_to_cart` chosen. The wishlist button beside it («أضف إلى المفضلة») is not a candidate at all: its name
  holds none of the element's words. The look-alike rejection shows in step 2, on the checkout's amounts;
- `checkout.*` listed as `not_reached`, because no journey has been walked yet;
- a search word with a second spelling.

## 2. Accept, approve, walk (story 3)

```bash
./meyar map accept --all
./meyar scenarios approve --from meyar.scenarios.proposed.yaml     # yes to product-to-checkout and the three read-only journeys, no to the rest
./meyar explore http://127.0.0.1:4100 --pack sa-commerce
./meyar map accept --all
```

Expect:

- the second summary reads `Walked 4 approved journeys` and `add to cart 1`. Each approved journey is walked once, so
  the presses are exactly the journeys' own steps;
- `checkout.vat` is proposed, with the look-alike amounts rejected (`look_alike`);
- `checkout.fees` and `checkout.discount` are `not_found`, with the note that only you can confirm absence.

## 3. Run and compare (SC-001)

```bash
./meyar run http://127.0.0.1:4100 --pack sa-commerce --report-dir r-explored
./meyar run http://127.0.0.1:4100 --pack sa-commerce --map <repo>/fixtures/demo-store/meyar.map.json --report-dir r-hand
```

The two reports differ only where the hand map confirms `checkout.fees` and `checkout.discount` absent. To compare
like with like, add those two entries by hand (`state: absent`, `confirmed: <today>`). That edit is a confirmation of
absence, which only the developer may make, not a correction of the proposal. Then every rule's result is the same.

Repeat with `--bugs` set to each planted bug, and with `--variants redesign`.

## 4. The model's opinion (story 4, Q2 B)

With `ai:` set to a model, or to `interface: agent`, and a tie in `explore.json`:

```bash
./meyar ai choose meyar-explore --dry-run     # lists the photos, sends nothing
./meyar ai choose meyar-explore
./meyar proposals list
./meyar proposals accept map-element-<id>
```

## 5. Owner walks (after the one landing)

- **W1, SC-006, matgrk.goibrand.com**: run after the hand-built run of the web-store brief, in audit mode, with no
  cart. Compare the proposed slots and elements with the brief's hand-built map, and record every difference in the
  ledger.
- **W2, SC-007, a new user**: someone new to Meyar goes from no map to a first report on the demo store with the README
  only, timed.
- **W3**: the demo Android app with deep links listed in `explore.first`, on the emulator job (the CI proof), and the
  iOS demo app on the macOS job.
