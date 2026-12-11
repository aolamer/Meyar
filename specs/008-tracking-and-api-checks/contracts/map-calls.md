# Contract: named calls in the map, and the answer shape

## `calls` in `meyar.map.json` (web only)

```json
{
  "version": 1,
  "elements": { "…": "…" },
  "calls": {
    "call.delivery_estimate": {
      "page": "product",
      "method": "GET",
      "path": "/api/delivery-estimate",
      "shape": "shapes/delivery-estimate.json"
    },
    "call.cart_summary": { "page": "cart", "method": "GET", "path": "/api/cart*" }
  }
}
```

| Field | Rule |
|---|---|
| key | an element id that starts with `call.` |
| `page` | a page name |
| `method` | an upper-case HTTP method |
| `path` | starts with `/`; at most 300 characters; a final `*` makes it a prefix; no query part (query values are never recorded) |
| `shape` | optional; a path relative to the map file, inside the project folder |

`map check` lists named calls as "checked when a run reaches the page", and does not photograph them. `map accept` and
the explorer never write `calls`.

## Readings

| Measure | Reading |
|---|---|
| `made` | 1 when a matching store call was sent on a visit to `page`, else 0 |
| `status` | the status of the first matching call of the visit; unreadable when it had no answer |
| `answer_ms` | its time to the answer |
| `shape_errors` | how many fields of the shape were missing or of the wrong type; needs `shape` |

The project's own rules read them, for example:

```yaml
id: project.delivery-estimate
title: { ar: تقدير التوصيل يجيب, en: The delivery estimate answers }
needs: [call.delivery_estimate]
measure: { element: call.delivery_estimate, as: status }
expect: { at_most: 299 }
severity: advice
applies_to: { platforms: [web] }
```

When the page was reached and no matching call was made, `made` is 0. Every other reading is then unreadable, so a
rule that measures `status` is "could not test" with `unreadable_value`. A rule that needs the call to be made measures
`made` and expects 1.

## The answer shape

A JSON file holding a subset of JSON Schema: `type` (object, array, string, number, integer, boolean, null),
`required`, `properties` and `items`, to a depth of 6. Any other keyword is refused when the map is loaded, naming the
file and the keyword. Only answers with a JSON content type, under 1 MB, are checked. Otherwise the reading is
unreadable. The report lists the paths of the fields that failed (`items[].price: expected number`), never a value.
