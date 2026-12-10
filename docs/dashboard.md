# The dashboard

`meyar dashboard` reads the reports of your runs in the browser, on this machine. It shows what a run reached and what
it checked, with the pictures. It changes nothing, and it never runs a journey.

## Start it

```bash
meyar dashboard meyar-report                 # one report folder
meyar dashboard reports/                     # a folder whose direct children are report folders
meyar dashboard reports/ --port 4181 --for 30
```

Each argument is a report folder (one that holds `report.json`), or a folder whose direct children are report folders.
Give one or more. A folder that is neither exits 2, and so does a report that cannot be read. It prints the address:

```text
Dashboard: http://127.0.0.1:4180/
Reading 2 run(s). Stop with Ctrl+C.
```

| Option            | Meaning                                                       |
| ----------------- | ------------------------------------------------------------- |
| `--port <n>`      | the port, from 1 to 65535. The default is 4180.               |
| `--for <minutes>` | stop by itself after this many minutes: above 0, at most 1440 |

No other option is accepted.

## Address, port and stopping

- It listens on `127.0.0.1` and on `::1`, the loopback addresses of this machine, and on no other address. There is no
  option to listen elsewhere. Where the machine has no IPv6 loopback, it runs on IPv4 alone.
- The port is the one you give, or 4180. It never takes another port. If the port is taken, it says so and exits 2.
  To choose another, pass `--port`.
- Stop it with Ctrl+C, or let `--for` stop it. It then exits 0. No background process is left.
- It reads the report folders it was given when it starts. A folder added later is seen after a restart.

## What it does not do

- **It is read-only.** It accepts only `GET` and `HEAD`; any other method gets 405. No route writes anything, and every
  file is opened read-only.
- **It never runs a journey.** It reads files. It does not start a browser, press anything, or contact a store.
- **It makes no request to any other address.** The page loads nothing from the internet: no fonts, scripts, images,
  analytics or update checks. It works with the network disconnected.
- **It only accepts requests from this machine.** A request whose host name is not `127.0.0.1`, `localhost` or `[::1]`
  with the dashboard's own port is refused, and so is a request from another site.

## What it shows

- **The runs bar.** Each run found, by its folder name, its date and its platform. Choose one run, or two to see them side by side. The
  page is in English or Arabic; the switch sets the reading direction of the page. A run against a production backend
  shows `Production · read-only` or `Production · full` beside its name — Arabic إنتاج · للقراءة فقط or إنتاج · كامل —
  and a test run shows nothing new.
- **The map of screens.** One card for each screen a run reached, in the order of the first run's path, with its
  picture. A line for each run joins the cards it passed through, drawn in that run's colour. A card with no picture
  says "no picture". A map entry that was stale in this run is marked on its card.
- **The checks of a card.** Each rule that read this screen, with its result in words (Passed, Failed, Not applicable,
  Could not test, Map stale), its expected and measured values, and its picture.
- **The advisory findings.** The AI layer's findings for a picture appear under their own heading, "AI opinion
  (advisory, not a result)", apart from the checks. A picture with no finding says so. See [the AI layer](ai.md).
- **The heat of presses.** An overlay on the picture, a soft circle for each press that has a position on it. It can be
  switched on and off. Presses with no position, refused presses and failed presses are counted, not drawn.
- **Side by side.** Two runs, each with its own results, and the list of rules whose result differs between them. Two
  runs are never merged into one number. Results of different personas are never merged either.
- **The persona of each run.** The screen, the language, the text size and the dark mode, when the run used a persona.
- **What was sent to a model.** For a run that used the layer: the model, where it runs, the number of pictures sent
  and the list of them.

## Older reports

- A report written before the path record has no `path.json`. The dashboard shows its results and its pictures and
  says "This run has no path record, so there is no map or heat." It does not fail.
- A run without the AI layer says "The AI layer was not run on this run."

## Android reports

The dashboard reads the report folders of Android runs in the same way, because it reads `report.json`, `path.json` and
the pictures. The emulator run that proves this on real Android folders has not been run yet; see
[docs/android.md](android.md).
