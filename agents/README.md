# Meyar without a coding agent: paste mode

Claude on the web, Claude Desktop chat and ChatGPT cannot run a browser against your store, so Meyar
cannot run inside them. Paste mode splits the work: **you run `meyar` on your own machine and paste its
output into the chat**; the chat helps you build the store map, explains the report and never decides
a result.

| Where                             | What to do                                                                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Claude Project                  | `meyar skill instructions claude-project` prints the text; paste it into the Project's custom instructions                                                                                                 |
| A ChatGPT custom GPT              | `meyar skill instructions chatgpt` prints the text (under 8,000 characters); paste it into Instructions, with no Actions and no browsing                                                                   |
| claude.ai Skills                  | `meyar skill zip check --out check.zip`, then upload the zip under Settings, Skills. Its description is under 200 characters and its frontmatter holds only the open fields, because uploads reject others |
| Claude Code, Codex, OpenCode, agy | not paste mode: `meyar skill install` (see the main README), or the Claude Code plugin                                                                                                                     |

Nothing here is a remote server. A public endpoint that drives a browser at any address would let anyone
point Meyar at stores they do not own, so there is none.
