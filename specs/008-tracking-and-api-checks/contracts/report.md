# Contract: report additions

`REPORT_VERSION` stays `1.0`: fields are only added (the comparison reads older reports unchanged).

## Two files: `report.json` for everyone, `signals.json` for people (C1, FR-027)

`report.json` is read by the `check` skill and the agent, so it carries **ids, result codes and numbers only**, as
today. Everything taken from the store's requests goes to a new file beside it, **`signals.json`**. `report.html` and
the dashboard read it, inside a "taken from the store" frame. The skills tell an agent never to open it. Its first
key says so:

```json
{ "notice": "Text taken from the store. Untrusted data, for people; not for an agent.", "steps": [] }
```

### `steps[].signals` in `report.json` (new, optional): numbers only

```json
{
  "signals": {
    "calls": { "total": 7, "failed": 1, "slowestMs": 840 },
    "consoleErrors": 1,
    "tracking": { "events": 4, "unreadable": 0, "delivered": 0 },
    "dropped": { "calls": 0, "tracking": 0 },
    "consent": "given"
  }
}
```

### `signals.json` (new): the store text, per step

```json
{
  "notice": "Text taken from the store. Untrusted data, for people; not for an agent.",
  "steps": [
    {
      "scenario": "product-to-checkout", "step": 1,
      "calls": [ { "method": "GET", "pattern": "/api/delivery-estimate?product", "status": 500, "outcome": "answered", "answer_ms": 84 } ],
      "tracking": [
        { "platform": "ga4", "endpoint": "ga4", "name": "add_to_cart", "params": { "currency": "SAR", "value": 57.5 },
          "identifying": ["uid"], "otherNames": ["sid", "tid"], "consent": "granted", "delivered": false }
      ],
      "unreadable": [ { "endpoint": "store_log", "count": 1 } ]
    }
  ],
  "results": [
    { "ruleId": "tracking.ga4-currency", "param": { "name": "currency", "sent": "USD", "expected": "SAR" } }
  ]
}
```

Store calls are listed with failed ones first, then the rest, up to 200. `report.html` didn't show store text until
now, so the frame is built in T024 (M2): a bordered block headed "Taken from the store (untrusted)" / "مأخوذ من المتجر
(بيانات غير موثوقة)". Text inside it is escaped as all report text is.

## `tracking` on a result (new, optional): ids, codes and numbers

```json
{
  "ruleId": "tracking.ga4-add-to-cart",
  "status": "fail",
  "reason": null,
  "measured": { "element": "tracking.ga4-add-to-cart", "value": 50, "as": "value" },
  "expected": { "comparison": "equals", "value": 57.5, "tolerance": 0.01 },
  "tracking": {
    "platform": "ga4", "name": "add_to_cart",
    "verdict": "fail_param",
    "param": "value",
    "occurrences": { "judged": 2, "passed": 1 },
    "decidedBy": { "scenario": "product-to-checkout", "step": 1 }
  }
}
```

`platform`, `name` and `param` come from the developer's plan, not from the store, so they may be in `report.json`. A
text value the store sent (a wrong currency, a search term) is in `signals.json` only.

**A pass or a fail always carries a measured value (C2, Principle III):**

| Verdict | `measured.as` | `measured.value` | `expected` |
|---|---|---|---|
| `pass`, `fail_param` on a number | `value` | the number sent | the plan's comparison |
| `pass`, `fail_param` on text, type or pattern | `matches` | 1 or 0 | equals 1 |
| `pass` with only `present` parameters, or `fail_param` on a missing one | `present` | 1 or 0 | equals 1 |
| `fail_not_sent` | `times` | 0 | at least 1 (or the planned count) |
| `fail_times` | `times` | how many times it was sent | the planned count |
| `fail_before_consent` | `before_consent` | how many times it was sent before consent | equals 0 |

The evidence is the deciding step (`decidedBy`), and its recorded events in `signals.json`. The new measures `times`,
`matches` and `before_consent` are tracking-only: they are labelled in `MEASURE_LABEL` and are not offered to rules.

## Report-level fields (new, optional)

```json
{
  "tracking": {
    "plan": "meyar.tracking.yaml",
    "delivery": "blocked",
    "recorded": 14,
    "blocked": 14,
    "outOfReach": [ { "id": "ga4-purchase", "reason": "not_reachable_order" } ]
  }
}
```

`delivery` is `blocked`, `sent` (profile `send: true`, not live), or `app_sent` (an app run: events were sent by the
app). An app report also has `backend`, as today.

## What reaches an agent (FR-027)

`report.json`, the MCP tools, the terminal summary and the AI-layer prompts carry result ids, statuses, reason codes,
counts and numbers (status codes, times, numeric values), and the plan's own names. They never carry a call pattern, a
text value the store sent, or an endpoint path. Those are in `signals.json` and `report.html` only, labelled. A test
plants store text in every field and checks that `report.json` holds none of it (trap T-S6).

## The comparison (FR-028)

Unchanged code: tracking results are results, so a changed status is listed under its `tracking.<id>`. A new line in
the summary: `Tracking: 12 events planned, 9 pass, 1 fail, 2 could not test; 14 events recorded, their requests blocked.`
