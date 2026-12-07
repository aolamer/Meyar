# Contract: the files

All JSON is UTF-8, two-space indented, one trailing newline, written atomically (temporary file, flush, rename), as the
report is today. Unknown fields are ignored by readers and never written by anything but the writer named here.

## 1. `path.json` (every run)

```json
{
  "version": "1.0",
  "platform": "web",
  "startedAt": "2026-12-07T05:40:00.000Z",
  "screens": [
    {
      "id": "s1",
      "scenario": "product-to-checkout",
      "page": "product",
      "picture": "evidence/screen-1.jpg",
      "size": { "width": 1280, "height": 720 },
      "contactTyped": false
    }
  ],
  "presses": [
    { "screen": "s1", "step": 2, "verb": "add_to_cart", "element": "cart.add", "x": 0.81, "y": 0.64, "outcome": "done" }
  ]
}
```

- `platform` is `web` or `android`. `page` and `element` are names from the map, never text from the store or app.
- `x` and `y` are the centre of what was pressed, as a fraction of the picture, to three decimals. A press with no
  known position is written with `x` and `y` null.
- A picture name is always `evidence/<fixed label>-<counter>.<jpg|png>`, as for every evidence file. A page that could
  not be photographed has `picture: null`.
- `contactTyped` is true when any contact field held a value of the project's contact details when the picture was
  taken. The run takes the picture on arrival at the page, before `fill_contact`, so it is false in normal runs; the flag
  exists so that a later change cannot send a picture of typed details by accident.
- No value that was typed, no text read from the page, no URL.
- Written by the run after its last scenario, also when the run reached its time cap. A failure to write it logs one
  line and changes no result and no exit status.

## 2. `ai/disclosure.json`

```json
{
  "version": "1.0",
  "layerVersion": "0.1.0",
  "askedAt": "2026-12-07T06:02:11.000Z",
  "model": { "interface": "chat", "name": "llava:13b", "where": "local", "host": "127.0.0.1:11434" },
  "sent": {
    "count": 12,
    "bytes": 1840221,
    "files": [{ "file": "evidence/screen-1.jpg", "sha256": "…" }]
  },
  "notSent": [{ "file": "evidence/screen-9.jpg", "why": "too_large" }],
  "capReached": null,
  "answersUnusable": 1,
  "instructionsSha256": "…"
}
```

The disclosure lists the pictures by name and hash. It lists nothing else, because nothing else is sent (FR-004). It
holds no key, no request body and no answer text.

## 3. `ai/findings.json`

```json
{
  "version": "1.0",
  "model": { "interface": "chat", "name": "llava:13b", "where": "local" },
  "label": { "ar": "رأي من الذكاء الاصطناعي، للاستئناس فقط، وقد يخطئ وقد يختلف في المرة القادمة", "en": "Advisory AI opinion: may be wrong and may differ next time" },
  "findings": [
    {
      "id": "f1",
      "picture": "evidence/screen-3.jpg",
      "pictureSha256": "…",
      "category": "cut_off_or_overlap",
      "region": { "x": 0.1, "y": 0.62, "w": 0.7, "h": 0.06 },
      "note": "The delivery fee line looks cut off at the right edge.",
      "relatesTo": null
    }
  ],
  "reportedNothing": ["evidence/screen-1.jpg"],
  "dismissedLeftOut": 1
}
```

- `reportedNothing` lists the pictures the model read and said nothing about. It is shown as "the model reported nothing",
  never as OK.
- Notes were cleaned before writing: control characters removed, at most 240 characters, no change of case, no markup
  interpreted (the characters stay; the readers show them as plain text).
- A finding in `findings.json` is data for people. No Meyar code that decides, scores, gates or summarizes for an
  agent reads its `note`.

## 4. The advisory block of `report.html`

The run writes, at the end of the body, exactly one block:

```html
<!-- meyar:advisory:start -->
<section id="advisory">…the layer was off…</section>
<!-- meyar:advisory:end -->
```

with the text "The AI layer was not used" in Arabic and English. `meyar ai review` replaces the text between the two
markers and nothing else, atomically. A test strips the block from the file before and after and demands the same bytes.
If a report has no markers (written before this spec), the layer writes `ai/findings.html` beside it and says so.

The block holds: the label, the model and whether it is local, the count of pictures read, the findings with the
picture, the marked region and the note (as text), and the line "n findings dismissed by the team".

## 5. `meyar.dismissed.yaml`

```yaml
version: 1
dismissed:
  - picture: sha256:…
    category: cut_off_or_overlap
    on: 2026-12-07
```

## 6. A proposal file `meyar-proposals/<id>.yaml`

```yaml
kind: journey                 # journey, check or persona
id: cart-to-delivery-fee
proposed_by:
  model: llava:13b
  interface: chat
  on: 2026-12-07
  from: { report: meyar-report, pictures: [evidence/screen-3.jpg] }
reason: The map has the delivery fee on the cart page and no approved journey reaches it.
needs_map_entry: []
payload:                      # the live format of the kind
  id: cart-to-delivery-fee
  steps: [ { open: product }, { add_to_cart: product }, { open: cart } ]
```

- The id is `a-z`, digits and hyphens, at most 60, and never the id of an existing approved item.
- A journey payload is checked by the scenarios loader with the platform's verbs; a verb that is not in the vocabulary
  (for example one that pays) is rejected before the file is written, and counted.
- A check payload is a rule file in the pack format and is checked by the pack loader against the map's elements and the
  measurements in `measure.ts`; a name that is not there is rejected.
- A persona payload is checked against the persona schema.
- A proposal that fails its check is not written; the run of the command prints how many were dropped and why.

## 7. `meyar.personas.yaml`

```yaml
version: 1
personas:
  - id: small-phone-ar-largest
    title: Small phone, Arabic, largest text, dark mode
    screen: phone-small
    language: ar
    text_size: largest
    dark_mode: true
    approved: { on: 2026-12-07, hash: sha256:… }
```

The hash covers `id`, `screen`, `language`, `text_size` and `dark_mode`, not `title`.

## 8. `meyar-rules/`

Rule files in the format of `packs/*/rules`, plus an optional `elements.yaml` in the format of the pack's. They are
loaded after the pack's rules and add to them. A file here that uses an id the pack has is refused, and so is one that
names an element neither file defines. A rule file here that carries `proposed_by` runs only with an `approved` stamp
whose hash matches the rule's content (without `regression` and `approved`). Without it the run stops before touching
the store or the app, naming the file, as an invalid file does today.

## 9. What a run under a persona adds to `report.json`

`persona: { id, screen, language, textSize, darkMode, applied: ["viewport","language","dark_mode","text_size"], verified: [...] }`.
`text_size` appears on the web when the persona names a text size, and the report states the browser's default text size in pixels
(small 14, normal 16, large 18, largest 21) and that text with a fixed pixel size does not follow it. On Android the text size is verified, never applied.
A report without a persona has no such field and is byte-identical to today's apart from what this spec adds to every
run (nothing in `report.json`; `path.json` and the advisory block only).
