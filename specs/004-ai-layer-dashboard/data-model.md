# Data model: optional AI layer and screen map dashboard

Everything is a file next to the project or inside the report folder. Nothing is a database. Types are written as the
files hold them; the formats are in [contracts/files.md](contracts/files.md). "New" means added by this spec; every
other file keeps its format.

## 1. Where each thing lives

| Thing | File | Written by | Read by |
|---|---|---|---|
| AI settings | `ai` block of `meyar.config.yaml` | the developer | the layer, the analysis |
| Path record | `<report>/path.json` | every run (layer off or on) | dashboard, layer |
| Screen pictures | `<report>/evidence/screen-N.jpg` or `.png` | every run | dashboard, layer |
| Disclosure | `<report>/ai/disclosure.json` | the layer | report, dashboard |
| Findings | `<report>/ai/findings.json` | the layer | report, dashboard |
| Advisory region of the HTML | `<!-- meyar:advisory -->` block in `report.html` | the run (off line), then the layer | the developer |
| Dismissals | `meyar.dismissed.yaml` | the developer (command) | the layer, report |
| Proposals | `meyar-proposals/<id>.yaml` | the layer, the analysis | the developer |
| Personas | `meyar.personas.yaml` | the developer, from an accepted proposal | run |
| Project rules | `meyar-rules/*.yaml`, `meyar-rules/elements.yaml` | the developer, from an accepted proposal | run |

## 2. Entities

### AI settings (`ai` block, optional)

| Field | Type | Rule |
|---|---|---|
| `enabled` | boolean | default `false`. With `false`, or no block, no layer command sends anything. |
| `interface` | `"messages"` or `"chat"` | `messages` is Claude's own interface; `chat` is the common one (FR-002a). Required when enabled. |
| `model` | string, 1 to 100 | The model's name as its service knows it. No default. Required when enabled. |
| `where` | `"local"` or `"hosted"` | Required when enabled. `local` is accepted only when the address is this machine (loopback). |
| `base_url` | URL | Required for `chat`; optional for `messages` (default is the vendor's own address). No user name or password. |
| `key_env` | string | The name of the environment variable that holds the key. The key itself is never in a file. Not needed for a local model that takes none. |
| `max_images` | integer 1 to 500 | default 40 |
| `max_minutes` | integer 1 to 60 | default 10 |
| `max_image_kb` | integer 50 to 5000 | default 1500 |
| `notes_in` | `"ar"` or `"en"` | the language of the model's short notes; default the first language of the profile, else `en` |

### Screen picture and path record (new, every run)

A **screen** is a mapped page reached by one scenario. The run saves one plain picture of it, without an outline, when
the page is reached and before any contact detail is typed.

`path.json` holds:

- `screens[]`: `id` (`s1`, `s2`, ... in order), `scenario`, `page` (the map's name for it), `picture` (`evidence/...`
  or null when none could be taken), `size` (width and height of the picture), `contactTyped` (true if a contact value
  was in a field when the picture was taken; such a picture is never sent to a model).
- `presses[]`: `screen` (id), `step` (index in the scenario), `verb`, `element` (the map's id of what was pressed, or
  null), `x` and `y` (0 to 1, from the left and the top of the picture), `outcome` (`done`, `refused`, `failed`).
- `platform`, `startedAt`, `reportVersion`.

It holds no typed value, no text from the store or app, and no contact detail. A picture or a press that could not
be taken is recorded as missing, never invented.

### Disclosure (new, written by every layer command)

`model` (`interface`, `name`, `where`, the host of the address and never its path or query), `askedAt`, `sent`
(`count`, `bytes`, `files[]`: evidence names and the sha256 of each), `notSent[]` (`file`, `why`: `contact_typed`,
`too_large`, `cap`, `dismissed`, `unreadable`), `capReached` (null or which cap), `answersUnusable` (count),
`instructionsSha256`, `layerVersion`. It is written when a call was tried, even if every call failed.

### Advisory finding (new)

| Field | Rule |
|---|---|
| `id` | `f1`, `f2`, ... in the file |
| `picture` | an evidence name that was sent; a finding about anything else is dropped |
| `pictureSha256` | the content hash of that picture: the key for dismissal |
| `category` | one of `cut_off_or_overlap`, `not_translated`, `layout_breaks`, `confusing_wording`, `dead_end`, `other` |
| `region` | null, or `x`, `y`, `w`, `h` each 0 to 1 inside the picture |
| `note` | plain text, at most 240 characters, control characters removed; `other` may carry up to 240, the rest up to 120 |
| `relatesTo` | null, or the rule id of a code result on the same page (a link, never a merge) |

A finding has no status of the five results and none of its fields is read by code that decides anything.

### Dismissal (new)

One entry in `meyar.dismissed.yaml`: `picture` (a sha256), `category`, `on` (a date). The same category on a picture
with that hash is left out of the report, and the report says how many were left out.

### Proposal (new)

One file `meyar-proposals/<id>.yaml`: `kind` (`journey`, `check`, `persona`), `id`, `proposed_by` (`model`,
`interface`, `on`, `from`: the report folder and the pictures it drew on), `reason` (one or two sentences, in the
notes language), `needs_map_entry` (list of element or page names missing from the map; when it is not empty the
proposal is not offered as runnable), and `payload` in the live format of its kind.

States of a proposal's life: `proposed` (in the folder) then `accepted` (copied into the live file, not approved)
then `approved` (the stamp matches the hash) and `changed` (the hash no longer matches: refused until approved again).
A proposal never skips a state and nothing the model writes can set a stamp.

### Persona (new)

An entry of `meyar.personas.yaml`: `id`, `title`, `screen` (a named preset such as `phone-small`, `phone`, `tablet`,
or `width` and `height` and `scale`), `language` (`ar` or `en`), `text_size` (`small`, `normal`, `large`,
`largest`), `dark_mode` (boolean), and `approved` (`on`, `hash`). The text direction is not a field: it follows the
language and is verified from the screen, not set. On the web the text size is set as the browser's default text size
(small 14, normal 16, large 18, largest 21 pixels) and read back, and the report says text with a fixed pixel size does not follow it; on Android it is read and compared.

Status is `approved`, `unapproved` or `changed`, computed as for a journey. A run under a persona records
`persona` (`id`, the conditions it applied or verified) in the report header.

### Regression meta on a project rule (new, optional)

`regression` on a rule file in `meyar-rules/`: `from` (a finding id or a note), `bug_present` (boolean), `on` (a
date). It is not part of the rule's hash. While `bug_present` is true a pass of that rule is reported as "the check does
not catch the bug it was written for"; the developer sets it to false when the bug is fixed.

### Dashboard view (not stored)

Built when a page is requested from: one or more report folders, their `report.json`, `path.json`, evidence,
`ai/findings.json`, the map file if present. Nothing is cached on disk.

## 3. Relationships

```text
report folder ── report.json (results, unchanged)
              ├─ path.json ── screens ── picture (evidence/…) ── findings (ai/findings.json) ── dismissal
              │                  └─ presses
              ├─ ai/disclosure.json (what was sent, to which model)
              └─ report.html (advisory block replaced in place)

project ── meyar.config.yaml (ai block)
        ├─ meyar.scenarios.yaml ◄── accepted journey proposal
        ├─ meyar.personas.yaml  ◄── accepted persona proposal
        ├─ meyar-rules/         ◄── accepted check proposal
        └─ meyar-proposals/     ◄── layer / analysis (never anywhere else)
```

## 4. State changes that must never happen

- A finding is never turned into a result, and a result is never read from `ai/`.
- A proposal is never written outside `meyar-proposals/` by the layer.
- A stamp (`approved`) is written only by the developer's approve command, never by a model's text.
- `report.json` and `report.junit.xml` are never rewritten by the layer.
