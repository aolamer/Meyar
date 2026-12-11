# Contract: the pack's tracking data, signal elements, the two rules

## `tracking.yaml` (optional pack file)

```yaml
version: 1

endpoints:
  - id: ga4
    platform: ga4
    hosts: ["*.google-analytics.com", analytics.google.com]
    paths: [/g/collect]
    format: ga4
  - id: meta
    platform: meta
    hosts: [www.facebook.com, facebook.com]
    paths: [/tr]
    format: meta
  - id: tiktok
    platform: tiktok
    hosts: [analytics.tiktok.com]
    paths: [/api/v2/pixel, /api/v1/track, /api/v2/track]
    format: tiktok
  - id: snap
    platform: snap
    hosts: [tr.snapchat.com, tr6.snapchat.com, tr-shadow.snapchat.com]
    paths: [/p, /gateway/p]
    format: snap
  - id: google_ads
    platform: google_ads
    hosts: [www.googleadservices.com, www.google.com, googleads.g.doubleclick.net]
    paths: [/pagead/conversion/, /pagead/1p-conversion/, /pagead/viewthroughconversion/]
    format: google_ads

identifying: [cid, uid, _fid, em, email, phone_number, sha256_email_address, sha256_phone_number, "address.*",
  "ud[*]", fbp, fbc, "udff[*]", "context.user.*", u_hem, u_hpn, u_scsid, client_dedup_id, gclid, user_id]

out_of_reach:
  not_reachable_order:
    ga4: [purchase, refund]
    meta: [Purchase]
    tiktok: [CompletePayment, PlaceAnOrder]
    snap: [PURCHASE]
    firebase: [purchase, refund]
  not_reachable_form:
    ga4: [add_payment_info, add_shipping_info, generate_lead]
    meta: [AddPaymentInfo, Lead, CompleteRegistration, SubmitApplication, Contact]
    tiktok: [AddPaymentInfo, SubmitForm, CompleteRegistration]
    snap: [ADD_BILLING, SIGN_UP]
    firebase: [add_payment_info, add_shipping_info, generate_lead]
  not_reachable_sign_in:
    ga4: [login, sign_up]
    firebase: [login, sign_up]
```

| Field | Rule |
|---|---|
| `endpoints[].id` | `^[a-z][a-z0-9_]*$`, unique |
| `endpoints[].platform` | `^[a-z][a-z0-9_]*$`; the name plans use |
| `endpoints[].hosts` | 1 to 10; a host, `*.` plus a domain, or `self` |
| `endpoints[].paths` | 1 to 10 path prefixes starting with `/` |
| `endpoints[].format` | `ga4`, `meta`, `tiktok`, `snap`, `google_ads`, `json` or `query` |
| `event_field`, `params_field` | required for `json` and `query`, refused for the others |
| `identifying` | names; `*` at the end of a name matches any suffix; merged with the engine's built-in list, which a pack may add to and never shorten |
| `out_of_reach` | reason code to platform to event names |

The `firebase` platform has no endpoint. Its events come from the app log (research 12). The engine keeps a built-in
identifying list (`signals/identifying.ts`) with the same names. A pack's `identifying` is added to it and can never
remove a name, as a pack may add words to a safety word list and never remove one (Principle II).

## Signal elements, in `elements.yaml`

```yaml
signals.failed_calls:
  type: signal
  signal: failed_calls
signals.console_errors:
  type: signal
  signal: console_errors
```

No map entry is needed. They are read on the web only. On an app, their rules are "not applicable" through
`applies_to.platforms`.

## The two rules

```yaml
# packs/sa-commerce/rules/signals.failed-calls.yaml
id: signals.failed-calls
title:
  ar: لا يفشل أي طلب من الصفحة إلى خادم المتجر أثناء الرحلة
  en: No call from the page to the store fails during a journey
needs: [signals.failed_calls]
measure: { element: signals.failed_calls, as: failed_calls }
expect: { at_most: 0 }
severity: advice
applies_to: { platforms: [web] }
```

```yaml
# packs/sa-commerce/rules/signals.console-errors.yaml
id: signals.console-errors
title:
  ar: لا تكتب الصفحة أي خطأ في وحدة التحكم أثناء الرحلة
  en: The page writes no console error during a journey
needs: [signals.console_errors]
measure: { element: signals.console_errors, as: console_errors }
expect: { at_most: 0 }
severity: advice
applies_to: { platforms: [web] }
```

Their Arabic titles go to the Arabic review sheet (T049).
