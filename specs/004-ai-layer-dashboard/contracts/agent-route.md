# Contract: the agent route (amendment A1)

Applies `amendment-a1-agent-as-model.md` (FR-080 to FR-091, SC-012 to SC-015). Where this file and the amendment differ,
the amendment's requirement wins and this file is corrected. Every decision below is made; a task that finds a gap reports
it and does not choose.

## 1. The `ai` block

```yaml
ai:
  enabled: true
  interface: agent          # chat | messages | agent
  model: claude-code        # the name the developer declares; 1 to 100 characters, no control characters, as today
  where: hosted             # local | hosted, declared; Meyar cannot check it
  max_images: 40            # as today: the worklist stops at this many pictures
  max_image_kb: 1500        # as today
  notes_in: en              # as today
```

With `interface: agent`:

- `base_url` and `key_env` are **refused**. The errors are exactly
  `with interface: agent Meyar sends nothing, so base_url is not used: remove it` and
  `with interface: agent Meyar sends nothing, so key_env is not used: remove it`.
- `where` is required and is only a declaration. No https rule, no local-address rule, no key rule applies.
- `max_minutes` is accepted and ignored (nothing waits); `--max-minutes` is accepted and ignored.
- `AiSettings.interface` becomes `"messages" | "chat" | "agent"`; `baseUrl` and `keyEnv` are `null`.
- The text of the `interface` error becomes `interface must be "messages", "chat" or "agent"`.

## 2. `meyar ai review <report-dir>` with `interface: agent`

No request, no process. It plans the pictures with the code of `reviewReport` unchanged (same `candidatesOf`, the same
`contact_typed`, `unreadable`, `too_large` and `cap` reasons; the time cap does not apply), writes `ai/worklist.json`, and
prints (English or Arabic as today) the model, the number of pictures listed and left out, the file written and the next
step. `--dry-run` prints the same and writes nothing. It never writes `findings.json`, `disclosure.json` or any report file.
Exit 0; exit 2 for a usage or settings error, as today.

Printed next step, English: `Nothing was sent by Meyar. In your agent run /meyar:ai-review <report-dir>, then run: meyar ai import <report-dir>`.

Printed warning (decision 26), English, on the line after the model line, in a dry run and in a real run, only when `where`
is `hosted` and at least one picture is listed: `Your agent may send these pictures to its vendor; Meyar cannot see where.`
With `where: local` the line is not printed. It is terminal text like its neighbours: it is not in the report and has no
Arabic row.

### `ai/worklist.json` (version "1.0")

```json
{
  "version": "1.0",
  "layerVersion": "<as in the disclosure today>",
  "preparedAt": "2026-12-08T04:30:00.000Z",
  "model": { "interface": "agent", "name": "claude-code", "where": "hosted" },
  "instructions": { "text": "<reviewInstructions(notesIn)>", "sha256": "<instructionsSha256(notesIn)>" },
  "answerSchema": { "<the REVIEW_SCHEMA object of ai/schema.ts, unchanged>": "" },
  "pictures": [ { "file": "evidence/screen-1.jpg", "sha256": "<hex>", "bytes": 12345 } ],
  "notListed": [ { "file": "evidence/screen-2.jpg", "why": "contact_typed" } ],
  "capReached": null
}
```

`why` is one of `contact_typed`, `too_large`, `cap`, `unreadable`. `file` matches `^evidence/[A-Za-z0-9._-]+$`.
`capReached` is `"images"` or `null`. Written atomically (`writeFileAtomic`). A zod schema `WorklistFileSchema` in
`report/ai-files.ts`; `answerSchema` is `z.unknown()` (the importer never uses it).

## 3. `ai/answers.json` (version "1.0"), written by the agent, untrusted

```json
{ "version": "1.0", "answers": [ { "file": "evidence/screen-1.jpg", "answer": { "nothing_wrong": false, "findings": [ ] } } ] }
```

At most 1 048 576 bytes (checked with `stat` before reading; larger: exit 2, message `answers.json is larger than 1 MiB`).
`answer` is any JSON: it is passed to `cleanReview` unchanged and is only trusted after it. Only the first 2000 entries are
looked at. A zod schema `AnswersFileSchema` (`answer: z.unknown()`).

## 4. `meyar ai import <report-dir> [--config <file>] [--dismissed <file>]`

The developer's command. Reads only `ai/worklist.json`, `ai/answers.json` and the pictures the worklist names. In order:

1. The settings must be enabled and `interface: agent`; else exit 2 `meyar ai import needs interface: agent in the ai block`.
2. The worklist must exist and parse; else exit 2 `no ai/worklist.json: run meyar ai review first`.
3. The worklist's `model` (name and where) must equal the settings'; else exit 2
   `the model in the config is not the one the worklist was made for: run meyar ai review again`.
4. The answers file must exist, be at most 1 MiB and parse; else exit 2 (`no ai/answers.json: ask your agent to write it`).
5. For each answer entry, in order (first 2000): the picture is **on the list** when its `file` equals a worklist picture's
   `file`. Not on the list: count `answersNotOnList`, and also `answersForLeftOutPictures` when the name is in `notListed`;
   drop. A second entry for the same file: count `answersDuplicate`; drop. On the list: reload the picture from the folder
   with `loadPicture` and compare its sha256 with the worklist's; missing or different: count `answersChangedPicture`; drop.
   Otherwise `cleanReview(answer)`: unusable: count `answersUnusable` (the picture still counts as read); usable: a reading.
6. Build the readings (`PictureReading`, `relatesTo` from the same `candidatesOf` mapping `reviewReport` uses), the findings
   with `buildFindingsFile` (dismissals as today), the disclosure (section 5) and write `ai/findings.json`,
   `ai/disclosure.json` and the advisory block (`publishAdvisory`), exactly as `reviewReport` does after reading.
7. Exit 3 when at least one entry was looked at and no answer was usable; else 0. Nothing outside `ai/` and the advisory
   block is written. A run's results, exit status and evidence are never touched.

Output (English; Arabic as today): the model (declared), the pictures read and left, findings per category, the counts of
dropped answers by reason, the files written. It never prints a note of a finding.

## 5. Files that change shape

`ai/findings.json` and `ai/disclosure.json` get **version "1.1" when `model.interface` is `"agent"`, and stay "1.0" for
`chat` and `messages`**. The schemas accept both (`z.union` of the two literals), and `model.interface` accepts `"agent"`.

`DisclosureFile` gains an optional `agent` object, present exactly when `model.interface` is `"agent"`:

```json
"agent": {
  "meyarSentNothing": true,
  "readCheckedByMeyar": false,
  "listed": 8,
  "answered": 7,
  "answersNotOnList": 1,
  "answersForLeftOutPictures": 0,
  "answersDuplicate": 0,
  "answersChangedPicture": 0
}
```

`model.host` is the fixed text `agent (declared)`. `sent.count`, `sent.bytes` and `sent.files` list the pictures whose answer
was accepted (on the list, unchanged), usable or not, so "read" and "sent" have one shape; `answersUnusable` counts the unusable
ones among them; `notSent` is the worklist's `notListed` (same reasons); `askedAt` is the time of the import;
`instructionsSha256` is the worklist's.

## 6. Words in the report (Arabic and English, in `ai/text.ts`; the Arabic is a draft for the owner's review sheet)

| Name | English | Arabic |
|---|---|---|
| `AGENT_MODEL_LINE(name, where)` | `Read by an agent, declared as {name} ({where}). Meyar sent nothing and cannot check which model read which picture.` | `قرأها وكيل برمجي أعلن أنه {name} ({where}). لم يرسل معيار شيئًا ولا يستطيع التحقق من النموذج الذي قرأ كل صورة.` |
| `AGENT_LABEL_SUFFIX` | `Read by an agent.` | `قرأها وكيل برمجي.` |
| `AGENT_DROPPED(n)` | `{n} answer(s) dropped: not on the list, changed, repeated or unusable.` | `{n} إجابة أُسقطت: ليست في القائمة أو تغيّرت صورتها أو تكررت أو لم تصلح.` |

Where the report says "sent to" for the HTTP routes it says "read by" for this route (FR-084). `where` is shown as
`on this machine` / `elsewhere` in the report, as today's `MODEL_LINE` does for the other routes.

## 7. The skill and its reader (plugin `meyar`, Claude Code only)

`plugins/meyar/skills/ai-review/SKILL.md` and `plugins/meyar/agents/meyar-picture-reader.md`; text in the amendment's section
5, written by the orchestrator, not a delegate. The reader has `tools: Read` and nothing else, reads **one** picture per call
(one picture per request, as FR-004), and returns the answer JSON only. The skill has `disable-model-invocation: true`.

## 8. What must not change

`meyar run` has no `ai` option. `chat` and `messages` behave byte for byte as before: the existing tests of the HTTP routes,
the stand-in servers and the goldens pass unchanged, and the files they write keep version "1.0". `ai suggest`, `ai regress`,
`ai measure` and the MCP tools are not touched.
