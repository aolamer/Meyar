# Contract: the research report

`research.json` is the record; `research.html` is made from it, offline, in Arabic and English (the language switch the other
reports have). Both are written to the visit folder (`data-model.md`).

## Rules the files hold

1. **The label.** `research.html` shows, above the fold, "Observed from public pages by an automated visit" in both languages,
   and `research.json` carries it as `label`. Every section of the page sits under it; the dashboard-style summary lines and the
   terminal summary repeat it.
2. **No verdict.** There is no pass, fail, score, grade, rank, count of failures or `results`. The schema is strict: a key outside
   the list below makes the file invalid, and `research-no-verdict.test.ts` checks that no key of those names can be added.
3. **What was not reached.** Every page kind has an entry; a kind with no opened page says "not reached by following links".
   The report never says a site "has no" cart or checkout.
4. **Short, escaped text only.** The only text taken from the site is a page's title (at most 120 characters), the labels of a
   consent notice's buttons (at most 40 characters each) and the names of tracking services as the pack names them. Each is shown
   as plain, escaped text under the words "text taken from the site". Page bodies, source, cookies and parameter values are
   never written.
5. **Hosts and refusals are listed.** Every host opened, every host contacted for a sub-request, every wall, every skipped
   link (capped) and the count of requests the filter refused, by reason.
6. **Pictures** appear only when kept. When deleted the report says "no pictures were kept".
7. **The profile and the law.** The report states the project's profile if the visit ran inside a project that has one (`profile`
   in the record, otherwise `null`), and says that it is not legal advice and that the user alone answers for the site's terms
   (Principle III). When `own_site_hint` is true the report adds that an ordinary audit (`meyar run`) gives the full rules for a
   site the user owns. The report also says that it holds no pass, fail or score because the site is not the user's, and that
   no rule of a pack was run against it.

## `research.json`

```text
{
  "schema": 1,
  "tool_version": "<semver>",
  "label": { "en": "...", "ar": "..." },
  "profile": null,
  "own_site_hint": false,
  "user_agent": "<browser agent> Meyar/<version>",
  "address": "<normalised start address>",
  "host": "<host>",
  "scope": { "domain": "<registrable domain>", "shared_platform": false },
  "confirmation": { "date": "YYYY-MM-DD", "valid_until": "YYYY-MM-DD" },
  "started": "<ISO>", "ended": "<ISO>",
  "ended_because": "done | budget_pages | budget_time | wall | robots_unreadable | nothing_opened | interrupted | site_refused",
  "budgets": { "pages": 25, "minutes": 6, "pause_ms": 2000, "page_timeout_ms": 20000, "ceilings": { "pages": 60, "minutes": 15 } },
  "pictures": "kept | deleted",
  "hosts": [ { "host": "", "robots": "found | missing | unreadable", "pages": 0 } ],
  "subresource_hosts": [ "" ],
  "pages": [ { "id": "p1", "address": "", "host": "", "kind": "", "kind_basis": "", "steps_from_start": 0,
               "links_to": [ "p2" ], "links_out": { "off_site": 0, "robots": 0, "variant": 0, "action": 0, "file": 0, "never": 0, "budget": 0 },
               "wall": null, "refused_requests": { "not_get": 0, "not_public": 0, "off_scope": 0 },
               "tracking": [ "" ], "own_calls": [ { "host": "", "path": "" } ], "consent": { "seen": false, "buttons": [ "" ] }, "picture": null, "title": "" } ],
  "reach": [ { "kind": "home | category | product | search | cart | checkout | content", "reached": true, "first_page": "p1", "steps": 0 } ],
  "walls": [ { "kind": "login | otp | bot | system | timeout | site_refused | private_address | robots_unreadable", "page": "p4", "host": "" } ],
  "skipped": { "kept": [ { "from": "p1", "address": "", "reason": "robots", "via": "link" } ], "total": 0 },
  "refused_requests": { "not_get": 0, "not_public": 0, "off_scope": 0 },
  "stories": null
}
```

`stories` is `null` or `{ "file": "research-stories.json", "label": "a model's opinion, not a result" }`; the stories themselves
live only in their own file, so that removing it (FR-019) changes nothing else.

## `research-stories.json`

```text
{ "schema": 1, "label": { "en": "A model's opinion, not a result", "ar": "..." },
  "model": "<name the developer gave>", "instructions_sha256": "<hash>", "pictures_sent": 0,
  "items": [ { "id": "s1", "kind": "story | observation", "page": "p2", "text": "<at most 400 characters>" } ] }
```

With `interface: agent` the tool writes `research-worklist.json` (the pictures an agent may read) and sends nothing; the report
says it cannot check what the agent read.

## `research.html`

Sections in this order: the label and the visit's one-line account (the site, the date, why it ended); what was reached (the kind
table with steps); the pages (a list, each with its kind and its links); walls and refusals; tracking and consent notices by
name; the hosts; the budgets; the duty ("responsible for the site's terms; a robots file is not permission; do not commit or
publish this folder"); and, when present, the advisory stories under their own heading. It loads nothing from the network.
