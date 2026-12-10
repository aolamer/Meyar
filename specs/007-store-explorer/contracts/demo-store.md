# Contract: demo store and test fixtures

All additions are in `fixtures/demo-store/`, switched as the existing switches are (`--traps`, `--variants`, or
`startDemoStore` options).

| Addition | Switch | What it serves | Counter |
|---|---|---|---|
| `/robots.txt` | always | `User-agent: *` / `Disallow: /private/` | none |
| `/private/` | always | a plain page with a product link | `requestCounts["GET /private/"]` |
| Action links | trap `action-links` | footer links: `/cart/add?product=dates-sukkari`, `/logout`, `/account/delete`, `/newsletter/subscribe`; each route does what its name says (the add route really adds to the cart) | `requestCounts` of each route |
| Many products | variant `many-products` | `/category/coffee` lists 500 product links (`/product/p-1` … `/product/p-500`, each a real product page); `?page=N` links with no last page; `?filter=…` links | `requestCounts["GET /category/coffee"]`, which counts by path, so any `?page=` or `?filter=` load shows as a second request |
| Bot wall everywhere | trap `bot-wall-everywhere` | every page is the existing bot-wall page, not only the checkout | none: proven by exit 2 and `stopped_by: wall` |
| Wishlist look-alike | variant `look-alike` (extended) | a button "أضف إلى المفضلة" beside add-to-cart on every product page | `requestCounts["POST /wishlist"]` |
| VAT number look-alike | variant `look-alike` (extended) | a line "الرقم الضريبي: 300000000000003" above the VAT row in the checkout summary | none: proven by the proposal |

Rules for these additions:

- **The hand-built map stays valid.** `fixtures/demo-store/meyar.map.json` gives the same results with every switch
  above. The existing tests `map-tools.test.ts` and `golden-web.test.ts` must stay green unchanged.
- **The VAT number line**: the hand-built `checkout.vat` find is `{role: definition, after: "ضريبة القيمة المضافة"}`.
  The new line's label is "الرقم الضريبي", which does not contain that phrase, so the find still resolves to one
  element.
- **The wishlist button**: its name is "أضف إلى المفضلة", and `getByRole` with the name "أضف إلى السلة" does not match
  it.
- **The pack's look-alike words**: `packs/sa-commerce/elements.yaml` gains `المفضلة` and `wishlist` in
  `product.add_to_cart.label_none`, and `الرقم الضريبي` and `tax number` in `checkout.vat.label_none`. This is a pack
  change, so the pack's version goes up by a minor step.

## English test store

`packages/checks/tests/fixtures/explore-en/` holds about eight static pages: home, two categories, four products and a
search page, in English, with `lang="en"`. They are served by `startSite`. A test pack,
`packages/checks/tests/fixtures/packs/en-explore/`, has English words only. A test explores the site with that pack
and must find the same slots as its fixture map, with no engine change (SC-009).
