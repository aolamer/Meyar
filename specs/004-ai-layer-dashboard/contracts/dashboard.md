# Contract: the dashboard

`meyar dashboard <report-dir>…` starts a small server for one developer on one machine and prints its address.

## 1. Starting and stopping

| Item | Rule |
|---|---|
| Arguments | one or more report folders (each holds `report.json`), or one folder whose direct children are report folders. A folder that is neither is refused with exit 2. |
| Port | `--port N`, default 4180. If it is taken, or not allowed, the command prints so and exits 2. It never takes another port (FR-068). |
| Address | binds to `127.0.0.1` and `::1` only. Prints `http://127.0.0.1:<port>/`. There is no option to bind elsewhere. |
| Stop | `Ctrl+C` or `--for <minutes>`, after which it exits 0. No background daemon. |
| Windows and Linux | the same code and the same output. Paths in the API are always forward slashes relative to the report folder. |

## 2. What the server answers

Only `GET` and `HEAD`. Any other method gets 405 and changes nothing. There is no route that writes, and the server
process opens every file read-only.

| Path | Returns |
|---|---|
| `/` | the page |
| `/app.js`, `/app.css` | the page's script and style, shipped in the package and served from memory |
| `/api/runs` | the runs found: id, folder name, `generatedAt`, platform, persona, counts of the five results |
| `/api/run/<id>` | one run: header, results (as in `report.json`), the report's own record of each kept photo (`evidenceRecords`, which ties a result to a page), `path.json` (or null), `ai/findings.json` (or null), `ai/disclosure.json` (or null), and for each of these a field `missing` naming what the folder lacks |
| `/file/<id>/evidence/<name>` | one evidence picture; `<name>` must satisfy `isEvidencePath` |
| `/api/diff?a=<id>&b=<id>` | for each rule id, the result in `a` and in `b` and whether they differ |
| `/api/layout?runs=<id>[,<id>]` | the map of one or two runs, worked out by the server so the page only draws it: `cards` (one per page name, in the order the first run reached them, each with its journeys, its pictures, its size and whether a contact detail had been typed), `lines` (for each run the cards it passed through; a repeat of the card just before is one stop), `heat` (for each card the located presses merged within 0.02 of the picture, and the counts of presses with no position, refused and failed) and `colours` (the colour of each run's line: the Okabe-Ito palette without yellow). A missing or non-numeric `runs` is 400; an id that names no run, or more than two ids, is 404 |

Anything else is 404. A path with `..`, a backslash, an encoded slash or a name that is not a plain evidence name is
400. The id of a run is the index in the list the server built at start, never a path.

## 3. Defences

- The `Host` header must be `127.0.0.1:<port>`, `localhost:<port>` or `[::1]:<port>`, else 403 (so a page on another
  site cannot reach it through a name that resolves to this machine).
- A request with an `Origin` or `Referer` header from another origin gets 403.
- Every response carries `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self';
  img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, and
  `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
- The page and the server make no request to any other address: no remote fonts, scripts, images, analytics or update
  check. A test starts it with outgoing connections refused and loads every view.
- Text from reports, maps and findings is put on the page with text nodes only (never as markup), and an image is shown
  only from `/file/…`.
- The server reads the report folders it was given at start. A folder added afterwards is not seen until restart.

## 4. What the page shows (FR-062, FR-063, FR-065)

1. **Runs bar**: the runs found; choose one, or two for the side-by-side view. Language switch (Arabic and English)
   that also sets `dir` on the page.
2. **Map**: one card for each screen reached, in the order of the first run's path, with its picture. A line for each run
   between the cards it passed through, drawn in that run's colour. Cards with no picture show their page name and
   "no picture". A map entry that was stale in this run is marked on its card.
3. **Card detail**: the checks that read this screen: rule title, the five-result word, the expected and measured
   values, the evidence picture, the persona, and any advisory findings for this picture under a separate heading with the
   label of the layer.
4. **Heat**: an overlay on the picture from `presses`, a soft circle for each press (stronger where they pile up).
   Switchable.
5. **Side by side**: two runs, each with its own results; a list of rules whose result differs. Results of different
   personas are never merged into one number.
6. **Disclosure**: for a run that used the layer, the model, where it runs, the number of pictures sent, and the list.

A run written before this spec has no `path.json`: the page shows its results and evidence and says "This run has no
path record, so there is no map or heat." It never fails.

## 5. Size and speed

Pictures are loaded when their card scrolls into view. The list of runs and the first view must be on screen within
5 seconds for a run of 50 screens on the machines of SC-005. The server holds no picture in memory beyond the request.
