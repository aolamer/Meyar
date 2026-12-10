# Brief: the walks with a real local model (T119, T121, T124)

Owner decision 15 (third round, 2026-12-07): the Mac agent runs the walks that need the owner's own project and a real
model, and brings back what it saw. This session records it in `ledger.md`. The brief is written to be read cold.

## What you are doing, and the limits

You are walking Meyar's optional AI layer on the owner's own project with a **local** model, and reporting what you saw.
Meyar is a deterministic QA tool for web projects (this repository, `aolamer/Meyar`, public). The layer lets a model read
the screenshots of a run and propose findings and journeys; code decides every result, a model's opinion never changes one.

You may read, run commands and write notes. You must **not**:

- commit, push, tag, publish to npm, or change any file of the Meyar checkout (work from a clone you make for this);
- use a hosted model or any key: T120 (hosted) and T122 (Windows) are NOT part of this brief and are not started;
- send a picture, a name or any text of the owner's project anywhere but the loopback address of a local model on this
  machine. Before every command that calls a model, check `ai.where: local` and a `base_url` of `localhost`, `127.x.x.x` or
  `[::1]`. If anything else is configured, stop and tell the owner;
- type `yes` to an approval prompt yourself (see T121): approving is the owner's act;
- print, store or paste a key, a customer detail, or a screenshot of the owner's project into your report.

If a command asks for something this brief does not cover, or Meyar prints a stack trace, stop and report it as it is.

## Set up (once)

Ask the owner (in your own session) for: the folder of the project to walk (it needs `meyar.config.yaml`, a map and approved
journeys, i.e. a project Meyar already runs on), the address Meyar should open, and which local vision-capable model is
installed and how it is served (for example `ollama list`). Do not guess any of these.

```bash
git clone https://github.com/aolamer/Meyar.git meyar-walk && cd meyar-walk
git log -1 --oneline                      # note the commit; it must contain the AI layer (main at 331c585 or later)
npm install && npx playwright install chromium && npm run build
npm rebuild --ignore-scripts              # links the `meyar` command; without it `npx meyar` says "not found" (the Mac agent met this)
npx meyar --version                       # expect 0.2.0
```

From here `npx meyar ...` is run **inside the owner's project folder** (use the absolute path of the checkout's
`node_modules/.bin/meyar`, or `npm link`, as suits the machine).

## T119: review a run with the local model

1. Add the `ai` block to the project's `meyar.config.yaml` (the owner may keep it or ask you to remove it afterwards; say
   which you did). `docs/ai.md`, section "The `ai` block", has every key; the walk needs:
   ```yaml
   ai:
     enabled: true
     interface: chat            # most local runtimes speak chat-completions
     model: <the name the runtime gives the model>
     where: local
     base_url: http://127.0.0.1:11434/v1   # or what the runtime says; it must be this machine
   ```
2. Make a run that keeps its pictures: `npx meyar run <address> --report-dir report-a` (the usual run options of the project).
3. `npx meyar ai review report-a --dry-run` and read it: the model, where it runs, the pictures that would be sent. Nothing is sent.
4. `npx meyar ai review report-a`. Read `report-a/ai/disclosure.json`, `report-a/ai/findings.json` and the advisory block
   of `report-a/report.html` (open it in a browser).
5. Dismiss one finding you judge to be noise: `npx meyar ai dismiss report-a f1` (use a real id), then run `ai review` once
   more and see that the finding does not come back.

Record: the model and how it is served (runtime, size, quantisation if known), the machine; the minutes the review took and
the number of pictures; findings per category; how many you judge right, wrong (false alarms) and missed (something you can
see in the picture that it did not report); how many answers could not be used; anything in the output or in the report that
was confusing, wrong, or in the wrong language (the layer's own wording is English and Arabic; note both).

## T121: the dashboard, a comparison, and a suggestion

1. Make a second run: `npx meyar run <address> --report-dir report-b`, after changing something visible (a switched-off
   feature, another persona, or another day's data), so that the two runs differ. Say what you changed.
2. `npx meyar dashboard report-a report-b` and open the printed address. Check: both runs listed with counts; one card per
   screen with its picture; the checks of each card; the press heat; the findings of `report-a` under their own heading;
   choosing both runs shows them side by side and lists the rules whose result differs. Disconnect the network and reload
   once: the page must still work. Stop it with Ctrl+C.
3. `npx meyar ai suggest --dry-run`, read it (names only, no pictures), then `npx meyar ai suggest`.
   `npx meyar proposals list` and `npx meyar proposals show <id>` for each.
4. `npx meyar proposals accept <id>` for one journey you find sensible. **Stop there**: show the owner the item
   (`npx meyar proposals show <id>`, or the new block in `meyar.scenarios.yaml`; `npx meyar scenarios status` says what is approved) and ask in your session whether to approve it. The
   owner (or you, only after the owner says so in your session) runs `npx meyar scenarios approve <id>`.

Record: what the dashboard showed that was wrong, missing or hard to read; whether the comparison listed the right
difference; the proposals the model made (ids, and your opinion of each: useful, harmless, wrong), and what got in the way at
any step (the order of commands, a message you did not understand, a file you did not expect).

## T124: `ai measure` on the demo's cases

The checkout has labelled cases in `fixtures/ai/cases` (seven web and seven Android, recorded from the demo store and the
demo app; the answers of the stand-in are hand-written, they say nothing about any model). From the project folder whose
config holds the `ai` block:

```bash
npx meyar ai measure --cases <path to meyar-walk>/fixtures/ai/cases --dry-run
npx meyar ai measure --cases <path to meyar-walk>/fixtures/ai/cases
```

Record the table it prints **verbatim** (planted, caught, missed, flagged, per category), the sentence under it, the minutes
it took, and the model exactly as in T119. If you try more than one local model, run it for each and say which; the
documentation will name only models that were tried.

## What to send back

One message to the session that sent you this brief (reply to its message), in this shape, with no screenshots and no data of
the owner's project, only counts, ids of findings and your opinions:

```
T119: commands run / model + machine / minutes / findings per category / right / false / missed / unusable / problems
T121: dashboard: ok or what was wrong / comparison: ok or what was wrong / proposals: id + opinion each / what got in the way
T124: the table verbatim / the sentence / minutes / model(s) tried
Anything that disagrees with docs/ai.md or specs/004-ai-layer-dashboard/quickstart.md (section, what it says, what happened)
Not done, and why
```

Do not start T120 or T122; the owner starts them.
