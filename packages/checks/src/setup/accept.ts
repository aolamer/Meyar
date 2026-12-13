import fs from "node:fs";
import path from "node:path";
import { Document, isMap, isSeq, parseDocument, type YAMLSeq } from "yaml";
import { canonicalJson, contentHash } from "../approval/stamp.js";
import { ENTRY_FILE, type EntryStep, entryHash, entryStatus, parseEntry } from "../entry/load.js";
import { FileError } from "../files.js";
import { isAbsent, type MapElement, MapFileSchema, type MeyarMap } from "../map/schema.js";
import { writeFileAtomic } from "../report/files.js";
import {
  type ElementLine,
  type EntryLine,
  lineKey,
  type SetupLine,
  type SetupProposal,
} from "./proposal.js";

/*
 * Writes what the developer said yes to (spec 010, FR-019 to FR-022, FR-027). The judgement of each
 * line is made again against the map and the entry file as they are now, since either may have
 * changed after the proposal was shown.
 */

/** The map file, as `meyar map accept` names it. */
const MAP_FILE = "meyar.map.json";
const PREVIOUS_MAP_FILE = "meyar.map.previous.json";
/** A run reads the whole entry file, so the number of steps is capped. */
const MAX_STEPS = 20;

export interface AcceptChoice {
  /** Keys the developer named (lineKey); empty: every acceptable line except those that differ. */
  readonly named: readonly string[];
  readonly except: readonly string[];
}

export type AcceptOutcome =
  | "added"
  | "replaced"
  | "same"
  | "left_different"
  | "left_out"
  | "cannot_accept"
  | "not_in_proposal";

export interface SetupAccepted {
  readonly map: MeyarMap;
  /** null: the entry file does not change */
  readonly entryText: string | null;
  readonly lines: readonly { readonly key: string; readonly outcome: AcceptOutcome }[];
  /** True: nothing may be written. */
  readonly refused: boolean;
}

/** The entry step as the loader reads it back, from the form written in the proposal. */
type StepForm = EntryLine["step"];

/**
 * What a line is now, judged against the files as they are. `unstamped`: the same content, with
 * no approval yet.
 */
type Judgement = "new" | "unstamped" | "differs" | "same" | "cannot";

/** Only a map line or an entry line can change; a change to either file is what makes the write. */
function isChanged(outcome: AcceptOutcome): boolean {
  return outcome === "added" || outcome === "replaced";
}

/**
 * The keys of entry lines start with `entry:`; no element or page key does, so this tells the two
 * files apart.
 */
function touchesMap(key: string): boolean {
  return !key.startsWith("entry:");
}

function asRead(step: StepForm): EntryStep {
  return {
    id: step.id,
    kind: step.kind,
    value: step.value ?? null,
    language: step.language ?? null,
    pages: step.pages,
    expect: step.expect,
    do: step.do,
    approval: null,
  };
}

function judgeElement(line: ElementLine, map: MeyarMap): Judgement {
  const current: MapElement | undefined = map.elements[line.id];
  if (current === undefined) return "new";
  if (isAbsent(current)) return "cannot";
  const same =
    canonicalJson({ page: current.page, find: current.find }) ===
    canonicalJson({ page: line.page, find: line.find });
  return same ? "same" : "differs";
}

function judgeSlot(name: string, value: string, map: MeyarMap): Judgement {
  const current: string | undefined = map.slots?.[name];
  if (current === undefined) return "new";
  return current === value ? "same" : "differs";
}

function judgeEntry(line: EntryLine, steps: ReadonlyMap<string, EntryStep>): Judgement {
  const existing = steps.get(line.id);
  if (existing === undefined) return "new";
  if (entryHash(asRead(line.step)) !== entryHash(existing)) return "differs";
  return entryStatus(existing) === "approved" ? "same" : "unstamped";
}

function judge(line: SetupLine, map: MeyarMap, steps: ReadonlyMap<string, EntryStep>): Judgement {
  // A line the check could not find or refused cannot be accepted, whatever the files hold.
  if (line.state === "not_found" || line.state === "refused") return "cannot";
  if (line.kind === "element") return judgeElement(line, map);
  if (line.kind === "page") return judgeSlot(line.id, line.path, map);
  if (line.kind === "word") return judgeSlot(line.id, line.word, map);
  return judgeEntry(line, steps);
}

/**
 * What one line gets, given how the developer chose. Names decide; with no names every new line
 * is wanted.
 */
function decide(
  judgement: Judgement,
  key: string,
  named: ReadonlySet<string>,
  except: ReadonlySet<string>,
): AcceptOutcome {
  if (judgement === "cannot") return "cannot_accept";
  if (judgement === "same") return "same";
  const isNamed = named.has(key);
  const isExcepted = except.has(key);
  if (judgement === "differs") return isNamed && !isExcepted ? "replaced" : "left_different";
  const wanted = !isExcepted && (isNamed || named.size === 0);
  if (!wanted) return "left_out";
  return judgement === "new" ? "added" : "replaced";
}

/** Whether a map's web part (its elements and slots) is what its `accepted` stamp covers. */
export function mapFingerprint(map: MeyarMap): string {
  return contentHash({ elements: map.elements, slots: map.slots });
}

/**
 * "accepted" when the stamp matches, "changed" when the map was edited since, "none" without a
 * stamp.
 */
export function mapAcceptance(map: MeyarMap): "accepted" | "changed" | "none" {
  if (map.accepted === undefined) return "none";
  return map.accepted.hash === mapFingerprint(map) ? "accepted" : "changed";
}

/** Throws when the fingerprint given in the chat is not the one of the list as it is now. */
export function requireFingerprint(proposal: SetupProposal, given: string, file: string): void {
  if (given === proposal.fingerprint) return;
  throw new FileError({
    file,
    line: 0,
    message:
      "The setup list changed after it was shown, so this yes does not cover it. Run: meyar setup propose <address>, then accept the list it prints.",
  });
}

/**
 * The entry file with the given steps written in: a step with the same id is replaced where it
 * stands, a new one is added at the end. Comments and other steps stay as they were written.
 */
function entryTextWith(
  existing: string | null,
  changes: readonly StepForm[],
  how: "chat" | "terminal",
  on: string,
): string {
  const doc =
    existing === null
      ? new Document({ version: 1, steps: [] })
      : parseDocument(existing, { uniqueKeys: true });
  const seq = doc.get("steps", true);
  if (!isSeq(seq)) {
    throw new FileError({ file: ENTRY_FILE, line: 1, message: "The file has no steps list" });
  }
  const list = seq as YAMLSeq;
  // `steps: []` becomes a block list once there is something in it.
  if (list.items.length === 0) list.flow = false;
  for (const step of changes) {
    const approved = { on, how, hash: entryHash(asRead(step)) };
    const form = { ...step, approved };
    const index = list.items.findIndex((item) => isMap(item) && item.get("id") === step.id);
    if (index === -1) {
      list.add(doc.createNode(form));
      continue;
    }
    // The comments written above or beside the replaced step stay with it.
    const previous = list.items[index];
    const node = doc.createNode(form);
    if (isMap(previous)) {
      node.commentBefore = previous.commentBefore;
      node.comment = previous.comment;
    }
    list.items[index] = node;
  }
  if (list.items.length > MAX_STEPS) {
    throw new FileError({
      file: ENTRY_FILE,
      line: 0,
      message: `The entry file would hold ${list.items.length} steps; at most ${MAX_STEPS} are allowed. Remove a step by hand, then accept again.`,
    });
  }
  return doc.toString({ lineWidth: 0 });
}

/**
 * Pure: what accepting would write. Nothing is written here. A refused accept (a name that is not
 * in the list, a name that cannot be accepted, a name also excepted) carries `refused: true` and
 * no new text.
 */
export function planAccept(input: {
  readonly proposal: SetupProposal;
  readonly map: MeyarMap | null;
  readonly entryText: string | null;
  readonly choice: AcceptChoice;
  readonly how: "chat" | "terminal";
  readonly today: string;
}): SetupAccepted {
  const { proposal, choice, how, today } = input;
  const named = new Set(choice.named);
  const except = new Set(choice.except);
  const keys = new Set(proposal.lines.map(lineKey));
  const base: MeyarMap = input.map ?? { version: 1, store: proposal.store, elements: {} };
  const steps = new Map(
    (input.entryText === null ? [] : parseEntry(ENTRY_FILE, input.entryText)).map((step) => [
      step.id,
      step,
    ]),
  );

  const elements = { ...base.elements };
  const slots: Record<string, string> = { ...(base.slots ?? {}) };
  const entries: StepForm[] = [];
  const lines: { key: string; outcome: AcceptOutcome }[] = [];
  for (const line of proposal.lines) {
    const key = lineKey(line);
    const outcome = decide(judge(line, base, steps), key, named, except);
    lines.push({ key, outcome });
    if (!isChanged(outcome)) continue;
    if (line.kind === "element") elements[line.id] = { page: line.page, find: line.find };
    else if (line.kind === "page") slots[line.id] = line.path;
    else if (line.kind === "word") slots[line.id] = line.word;
    else entries.push(line.step);
  }

  const unknown = [...new Set([...named, ...except])].filter((key) => !keys.has(key));
  for (const key of unknown) lines.push({ key, outcome: "not_in_proposal" });
  const namedAndExcepted = [...named].filter((key) => except.has(key));
  const refused =
    unknown.length > 0 ||
    namedAndExcepted.length > 0 ||
    lines.some((line) => named.has(line.key) && line.outcome === "cannot_accept");
  if (refused) return { map: base, entryText: null, lines, refused: true };

  const mapChanged = lines.some((line) => isChanged(line.outcome) && touchesMap(line.key));
  const hasSlots = base.slots !== undefined || Object.keys(slots).length > 0;
  const shaped: MeyarMap = {
    ...base,
    elements,
    ...(hasSlots ? { slots } : {}),
  };
  // The stamp covers the web part only. It is written after the change, so it matches the file.
  const map: MeyarMap = mapChanged
    ? { ...shaped, accepted: { on: today, how, hash: mapFingerprint(shaped) } }
    : base;
  if (mapChanged) {
    const check = MapFileSchema.safeParse(JSON.parse(JSON.stringify(map)));
    if (!check.success) {
      const reason = check.error.issues[0]?.message ?? "it does not fit the map schema";
      throw new FileError({
        file: MAP_FILE,
        line: 0,
        message: `The accepted map is not valid, so nothing was written: ${reason}`,
      });
    }
  }

  const entryText =
    entries.length === 0 ? null : entryTextWith(input.entryText, entries, how, today);
  if (entryText !== null) {
    // Read back with the real loader: each written step must now read as approved.
    const readBack = parseEntry(ENTRY_FILE, entryText);
    for (const step of entries) {
      const read = readBack.find((candidate) => candidate.id === step.id);
      if (read === undefined || entryStatus(read) !== "approved") {
        throw new FileError({
          file: ENTRY_FILE,
          line: 0,
          message: `The entry step ${step.id} did not read back as approved, so nothing was written.`,
        });
      }
    }
  }
  return { map, entryText, lines, refused: false };
}

/**
 * Writes both files, each atomically; the entry file first. Writes nothing when no line changes,
 * and nothing when refused. If the second write fails, the error says which file was written.
 */
export async function writeAccepted(
  files: { readonly map: string; readonly entry: string },
  accepted: SetupAccepted,
): Promise<void> {
  if (accepted.refused) {
    throw new FileError({
      file: files.map,
      line: 0,
      message:
        "Nothing was written: a line named or excepted cannot be accepted. Check the names with meyar setup.",
    });
  }
  const mapChanged = accepted.lines.some((line) => isChanged(line.outcome) && touchesMap(line.key));
  let wroteEntry = false;
  try {
    if (accepted.entryText !== null) {
      await writeFileAtomic(files.entry, accepted.entryText);
      wroteEntry = true;
    }
    if (mapChanged) {
      // The map as it was is kept before it is replaced, as `meyar map accept` does.
      if (fs.existsSync(files.map)) {
        fs.copyFileSync(files.map, path.join(path.dirname(files.map), PREVIOUS_MAP_FILE));
      }
      await writeFileAtomic(files.map, `${JSON.stringify(accepted.map, null, 2)}\n`);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (accepted.entryText !== null && !wroteEntry) {
      throw new FileError({
        file: files.entry,
        line: 0,
        message: `${files.entry} was not written (${reason}). Nothing else was written.`,
      });
    }
    if (!wroteEntry) {
      throw new FileError({
        file: files.map,
        line: 0,
        message: `${files.map} was not written (${reason}).`,
      });
    }
    throw new FileError({
      file: files.map,
      line: 0,
      message: `${files.entry} was written, but ${files.map} was not (${reason}). Run meyar setup accept again to finish.`,
    });
  }
}
