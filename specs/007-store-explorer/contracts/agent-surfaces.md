# Contract: agent surfaces

## MCP tools: thirteen, two of them new

| Tool | Input | Writes | Refuses |
|---|---|---|---|
| `meyar_explore` | `{address?, platform?, interests?, cart?, pages?}` | `meyar.map.proposed.json`, `meyar.scenarios.proposed.yaml`, `meyar-explore/` | an address that `checkAddress` does not allow (not loopback and not the config's `target.url`); asking questions (it never interviews); `--confirm-production` |
| `meyar_map_accept` | `{elements?: [id], all?: boolean, slots?: boolean}` | `meyar.map.json`, `meyar.map.previous.json` | any absent entry; a `map-element` proposal of the AI layer (those are accepted only from the command line) |

- **What `meyar_explore` returns**: the terminal summary, plus the `elements` list of `explore.json` cut to id, status
  and find. It starts with the outline's untrusted notice. Candidate text appears only trimmed, inside the notice.
- **The manifest**: `mcpb/manifest.json` lists the same thirteen tools, with the server's descriptions.
  `tests/agent-surfaces.test.ts` checks them.
- **The instructions**: `INSTRUCTIONS` in `mcp/tools.ts` puts exploring first in the run order: explore, accept, ask
  the developer to approve, explore again, accept, run.

## Skills

- **`plugins/meyar/skills/check/SKILL.md`**:
  1. explore;
  2. read `meyar-explore/explore.html` with the developer;
  3. accept;
  4. ask the developer to approve the journeys;
  5. explore again;
  6. use `meyar inspect` only for what the report lists as not found or tied.
- **`references/map-format.md`**: gains "Starting from a proposal".
- **`plugins/meyar/skills/ai-review/SKILL.md`**: reads an exploration worklist too, and answers yes, no or unsure per
  picture.
- **The ground rules stay**: the agent never approves a journey, never marks an element absent, and never accepts a
  model's proposal.

## Paste-mode instructions

`agents/claude-project.md` and `agents/chatgpt.md` gain the explore step, and the "eleven tools" wording becomes
"thirteen".
