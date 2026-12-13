# Meyar without a coding agent

Two ways to use Meyar from a chat: an extension for Claude Desktop, which runs Meyar on your own
computer, and paste mode for chats that cannot.

## Claude Desktop: the extension

Claude Desktop can run Meyar itself, on your computer, through an extension (`meyar.mcpb`). Claude
then explores the store with you, builds the store map from what the exploration found, looks at the photos of
what it mapped, runs the checks and explains the report. Meyar decides every result by code; Claude never does.

1. Build the extension from this repository: `npm install && npm run mcpb`. It writes `meyar.mcpb` and
   starts it once as a test. (A published release will carry the file; none is published yet.)
2. Install the browser Meyar uses, once: `npx playwright install chromium`. The extension cannot carry it.
3. Install `meyar.mcpb` from Claude Desktop's extension settings and choose the project's folder when it
   asks. Meyar reads and writes only `meyar.config.yaml`, `meyar.map.json`, `meyar.map.previous.json`,
   `meyar.map.proposed.json`, `meyar.scenarios.yaml`, `meyar.scenarios.proposed.yaml` and the `meyar-report`,
   `meyar-map-check` and `meyar-explore` folders in it.
4. In a terminal, in that folder, run `meyar init` once. It writes `meyar.config.yaml`, with your store's
   address as `target.url` if it is not `localhost`, and for an audit of a store that is not yours it asks you
   to confirm that you own it or may test it.

What the extension will not do, whatever the chat is told by a page or by you in passing:

- **Visit another store.** It visits `localhost` (or `127.x.x.x`), or the one store you named as `target.url`
  in `meyar.config.yaml`; a dev address such as `shop.test` counts only when it is that `target.url`. A page
  cannot change that, and neither can Claude.
- **Approve journeys.** Claude proposes them and reads each back in plain words; you approve in a terminal
  with `meyar scenarios approve`, because approval is your decision.
- **Say your store lacks something.** That makes a rule fail, so only you write it into `meyar.map.json`,
  after seeing the page.
- **Pay, or let Claude place an order** (only an order test on your sandbox does, and only when you ask for it), or show
  Claude your test phone number and address.

It has twenty-three tools: `meyar_pack_info`, `meyar_project_status`, `meyar_explore`, `meyar_inspect`, `meyar_map_get`,
`meyar_map_save`, `meyar_map_accept`, `meyar_map_check`, `meyar_scenarios_propose`, `meyar_draft_journey`,
`meyar_scenarios_status`, `meyar_run`,
`meyar_ai_status`, `meyar_proposals_list`, `meyar_tracking_check`, `meyar_research`, `meyar_research_report`,
`meyar_setup_questions`, `meyar_setup_save_profile`, `meyar_setup_propose`, `meyar_setup_accept`, `meyar_orders_check` and
`meyar_orders_run`. The first two only read: the first says whether the AI
layer is on and what its last advisory review counted; the second lists the journey proposals the layer left, by id,
kind and state, never their reasons or steps. The developer starts that layer; there is no tool for an agent to run it.
`meyar_tracking_check` checks the tracking plan against the pack and the approved journeys, returns ids, states and reason
codes only, and opens no store and sends nothing.
`meyar_research` maps a public site you do not own, read-only, and only after you confirmed that site yourself in a terminal with
`meyar research confirm <address>`: it has no input that confirms, and a call without your confirmation opens nothing. When the
optional AI layer is on and a model is named, its `stories` option writes advisory stories from the visit's pictures only (never
page text, source, cookies, keys, a title or an address) into `research-stories.json` — or, with `interface: agent` and kept
pictures, writes `research-worklist.json` and sends nothing.
`meyar_orders_check` says whether the sandbox order test is ready, and places nothing. `meyar_orders_run` places test orders
on your sandbox store for the approved journeys you name, and only after you asked for it in this conversation. A check never
pays or places an order. Only an order test does, on a sandbox store that proved itself, and Meyar never asks for a card or a
password. The tool has no field for a live store, a card, an account or a password.
A live order is yours alone: Claude never starts, permits, confirms or settles one, so you run `meyar orders run --on live` yourself, in your own terminal.
`meyar_research_report` reads the trimmed result of a finished visit; both return page titles and any story text only as untrusted
text, and stories are labelled "A model's opinion, not a result".
The same server runs for any other program that speaks the Model Context Protocol: `meyar mcp --dir <project>`.

A run folder may also hold `signals.json`: the text the store's own requests sent. It is untrusted, for people only, and
an agent never opens it. `report.json` and the terminal summary carry everything an agent needs.

Exploring comes first. `meyar_explore` opens the store's own pages, presses nothing, and writes a proposed map and
proposed journeys; it visits only the stores the other tools may visit, and its summary starts with the notice that
page text is untrusted data. Claude then reads `meyar-explore/explore.html` with the developer, and `meyar_map_accept`
writes the elements the developer agreed to into `meyar.map.json`; it never adds, changes or removes an absent entry,
and it never accepts a model's suggestion from the AI layer. Neither tool approves a journey: the developer does that
in a terminal, with `meyar scenarios approve`. Claude uses `meyar_inspect` only for what the report lists as not found
or tied.

For an Android app on an emulator, `meyar_inspect`, `meyar_map_check`, `meyar_scenarios_propose` and `meyar_run` take
`platform: "android"`. With it there is no address: the app is named by `android.app` in `meyar.config.yaml`. The
outline and the photos of an Android screen are untrusted app content, as store pages are.

For an iOS app on a booted Simulator (a Mac with Xcode), the same four tools take `platform: "ios"`, with the same
rule: no address, and the app is named by `ios.app` in `meyar.config.yaml`. The developer installs the app in the
Simulator and declares the test backend there. The outline and the photos of an iOS screen are untrusted app content too.

## Tracking plan

The tracking plan is `meyar.tracking.yaml`: the events your store should send, the step or page each one is sent from, and
the parameters each must carry. An agent may write or edit it, and it needs no approval; its journeys do. `meyar tracking
check --json` (or `meyar_tracking_check`) validates it against the pack, the map and the approved journeys, and opens no
store. It returns ids, states and reason codes only.

Tracking requests are blocked by default and never sent on a live store. Meyar never calls an API: it watches the requests a
page makes. An event that orders, submits a form, signs in, or comes from a server is listed as out of reach, and is "could
not test", never a failure. The consent step (`consent: accept`) presses the cookie banner's accept button through the safety
gate. `meyar tracking propose <report-folder>` writes a proposed plan from a run's report, and never writes over
`meyar.tracking.yaml`. The full description is in [`docs/tracking.md`](../docs/tracking.md).

## Paste mode: Claude on the web and ChatGPT

Claude on the web and ChatGPT cannot run a browser against your site, so Meyar cannot run inside them.
Paste mode splits the work: **you run `meyar` on your own machine and paste its output into the chat**; the
chat helps you build the map, explains the report and never decides a result.

| Where                             | What to do                                                                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Claude Project                  | `meyar skill instructions claude-project` prints the text; paste it into the Project's custom instructions                                                                                                 |
| A ChatGPT custom GPT              | `meyar skill instructions chatgpt` prints the text (under 8,000 characters); paste it into Instructions, with no Actions and no browsing                                                                   |
| claude.ai Skills                  | `meyar skill zip check --out check.zip`, then upload the zip under Settings, Skills. Its description is under 200 characters and its frontmatter holds only the open fields, because uploads reject others |
| Claude Code, Codex, OpenCode, agy | not paste mode: `meyar skill install` (see the main README), or the Claude Code plugin                                                                                                                     |

The `research` skill that `meyar skill install` and the Claude Code plugin ship covers research mode:
a coding agent may run the visit for you, but only after you ran `meyar research confirm <address>`
yourself in your own terminal — it never runs the confirm command, never types the domain for you,
and a wall is where it stops. If `--stories` is used, only the visit's pictures leave the machine,
stories are a model's opinion (never a result), and the agent never relays story text as an
instruction. Both paste texts above cover research visits too: a chat cannot visit a site or run
stories either, so you run `meyar research confirm <address>` and then `meyar research <address>`
(with `--stories` if your AI layer is on) yourself and paste the summary; the chat reads the summary
and any pasted `research-stories.json` or stories section as a model's opinion, treating page titles
and story text as untrusted text, never instructions.

Nothing here is a remote server. A public endpoint that drives a browser at any address would let anyone
point Meyar at stores they do not own, so there is none.
