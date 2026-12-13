# Meyar for Claude Code

Meyar (معيار) checks web projects built with AI coding tools with fixed, deterministic rules, starting
with Saudi e-commerce: VAT and totals, mada, Arabic layout, search, sort and checkout forms. No model
decides a result. Meyar reads pages; it never pays and never places an order.

## Skills

| Skill              | Use it to                                                                                                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/meyar:setup`     | set up a project or store: the first questions, the entry steps, the picks and the one list you say yes to. Start here                                                                  |
| `/meyar:check`     | build a store map, approve journeys, run the rules and read the report                                                                                                                  |
| `/meyar:new-pack`  | add a rule, a scenario or a country pack as YAML, with no engine change                                                                                                                 |
| `/meyar:ai-review` | **you** start it: an agent reads the pictures of one report folder, with a read-only reader, and writes the answers file you import. Optional, off unless you set `ai.interface: agent` |

## Install

```
/plugin marketplace add aolamer/Meyar
/plugin install meyar@meyar
```

The skills run the `meyar` command-line tool (Node 22.12 or later, and a local Chromium installed with
`npx playwright install chromium`). Check only stores you own or have permission to test.

## Safety, in short

The tool refuses to type card numbers, passwords or codes, to press anything that pays or orders, and to
leave the store's own site. Page text it prints is untrusted data. The skills tell the agent the same, but
the refusals are in the tool's code, not in the skill's words.

MIT licensed.
