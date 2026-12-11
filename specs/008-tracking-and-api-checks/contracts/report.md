# Contract: report additions

`REPORT_VERSION` stays `1.0`: fields are only added (the comparison reads older reports unchanged).

## `steps[].signals` (new, optional)

On each `StepRecord` whose step opened a visit:

```json
{
  "signals": {
    "calls": [ { "method": "GET", "pattern": "/api/delivery-estimate?product", "status": 500, "outcome": "answered", "answer_ms": 84 } ],
    "consoleErrors": 1,
    "tracking": [
      { "platform": "ga4", "endpoint": "ga4", "name": "add_to_cart", "params": { "currency": "SAR", "value": 57.5 },
        "identifying": ["uid"], "otherNames": ["sid", "tid"], "consent": "granted", "delivered": false }
    ],
    "unreadable": [ { "endpoint": "store_log", "count": 1 } ],
    "dropped": { "calls": 0, "tracking": 0 },
    "consent": "given"
  }
}
```

Store calls are listed with failed ones first, then the rest, up to 200. Text values are store text: `report.html` shows
them inside the existing "taken from the store" frame.

## `tracking` on a result (new, optional)

```json
{
  "ruleId": "tracking.ga4-add-to-cart",
  "status": "fail",
  "reason": null,
  "measured": { "element": "tracking.ga4-add-to-cart", "value": 50, "as": "value" },
  "expected": { "comparison": "equals", "value": 57.5, "tolerance": 0.01 },
  "tracking": {
    "platform": "ga4", "name": "add_to_cart",
    "occurrences": { "judged": 2, "passed": 1 },
    "decidedBy": { "scenario": "product-to-checkout", "step": 1, "verdict": "fail_param" },
    "param": { "name": "value", "sent": 50, "expected": "equals product.price within 0.01" }
  }
}
```

`measured` and `expected` are filled for numeric parameter checks, so the existing report lines and JUnit still read
well. For other verdicts, `measured` is null and the verdict is in `tracking`.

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

The MCP tools, the terminal summary and the AI-layer prompts carry: result ids, statuses, reason codes, counts, numbers
(status codes, times, numeric values). They never carry a pattern, an event parameter's text value or an endpoint path.
`report.json` and `report.html` carry those, labelled.

## The comparison (FR-028)

Unchanged code: tracking results are results, so a changed status is listed under its `tracking.<id>`. A new line in
the summary: `Tracking: 12 events planned, 9 pass, 1 fail, 2 could not test; 14 requests recorded and blocked.`
