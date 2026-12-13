import type { Find } from "../map/schema.js";
import { isAtLeast } from "../safety/phases.js";
import type { FoundMapElement, Handle, Surface } from "../surface/surface.js";
import { containsAny } from "../text/fold.js";
import { addressToReturnTo } from "./address.js";
import type { Cover } from "./cover.js";
import { type EntryStep, entryStatus } from "./load.js";
import { type EntryRefusal, entryPressAllowed } from "./safety.js";
import type { EntryAction, EntryKind } from "./schema.js";

export type EntryOutcome = "done" | "not_shown" | "stale" | "refused" | "not_approved" | "failed";

export interface EntryRecord {
  readonly scenario: string | null;
  readonly step: number | null;
  readonly page: string | null;
  readonly id: string;
  readonly kind: EntryKind;
  readonly value: string | null;
  readonly outcome: EntryOutcome;
  /** With `refused`. */
  readonly reason?: EntryRefusal;
  /** The name of the control pressed, trimmed to 80 characters. */
  readonly control?: string;
  readonly uncertain?: true;
}

export interface CoverRecord {
  readonly scenario: string | null;
  readonly step: number | null;
  readonly page: string | null;
  readonly extent: "page" | "element";
  readonly element: string | null;
  readonly inFrame: boolean;
  readonly photo: string | null;
  readonly handledBy: string | null;
  readonly returned: boolean;
}

export interface EntryActorOptions {
  readonly surface: Surface;
  /** EVERY step of the file; the actor itself sorts out which are approved. */
  readonly steps: readonly EntryStep[];
  readonly scenario: string | null;
  /** The journey's language, or the profile's first one. */
  readonly language: string | null;
  readonly consentWords: readonly string[];
  /** False in research mode and wherever nothing may be pressed: covers are recorded, no step acts. */
  readonly mayPress: boolean;
  readonly photo?: () => Promise<string | null>;
  /** Epoch milliseconds. Past it, nothing more is pressed. */
  readonly deadline: () => number;
  readonly waitMs?: number;
  /**
   * True where Meyar looks at a store to set it up: the first page is watched for a late cover whether or not a step
   * is approved for it (FR-024), or nobody would learn of it. A run waits for an approved step's cover only.
   */
  readonly waitForAny?: boolean;
}

/** At most this many steps act on one page load. */
const MAX_ACTS_PER_LOAD = 3;
/** At most this many steps act in the actor's life, which is one journey. */
const MAX_ACTS_PER_JOURNEY = 10;
const DEFAULT_WAIT_MS = 3_000;
const POLL_MS = 100;
/** How long a page may take, after a step closed its cover, to start moving to another page. */
const MOVE_WAIT_MS = 500;
const NAME_LIMIT = 80;

type TurnResult = "clear" | "covered";
/** What one step did: `done` closed the cover, `refused` was stopped by the gate, `stopped` ran out of time. */
type ActOutcome = "done" | "refused" | "stale" | "failed" | "stopped";
type Reader = () => Promise<Cover | null>;

interface Turn {
  readonly page: string | null;
  readonly step: number | null;
  readonly extent: "page" | "element";
  readonly element: string | null;
  /** The covered element itself, for an element's cover: what is inside is asked of its cover. */
  readonly over?: Handle;
  /** True on the first page of a visit: an approved step's sheet may still be opening. */
  readonly waitFirst: boolean;
}

/** What the actor knows about the current page load. A load ends at a new page or a first page. */
interface Load {
  readonly page: string | null;
  acts: number;
  readonly refused: Set<string>;
  readonly notApproved: Set<string>;
  /** Cover keys closed on this load, with the steps that closed them. */
  readonly closed: Map<string, Set<string>>;
  /** The key of the cover last seen, or null when none was. */
  currentKey: string | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Two readings are the same cover when they are the same layer with the same text and place. */
function coverKey(turn: Turn, cover: Cover): string {
  const { x, y, width, height } = cover.box;
  return [turn.extent, turn.element ?? "", cover.kind, cover.text, x, y, width, height].join("|");
}

function freshLoad(page: string | null): Load {
  return {
    page,
    acts: 0,
    refused: new Set(),
    notApproved: new Set(),
    closed: new Map(),
    currentKey: null,
  };
}

/**
 * Handles what covers a store's page or one element on it, with the approved entry steps (spec 010, research 5 to 7).
 * It presses only what the entry gate allows, and it records what it saw. It never throws.
 */
export class EntryActor {
  readonly #options: EntryActorOptions;
  readonly #records: EntryRecord[] = [];
  readonly #covers: CoverRecord[] = [];
  /** The key of each cover record, in the same order as `#covers`. */
  readonly #coverKeys: string[] = [];
  readonly #notShown = new Set<string>();
  #load: Load = freshLoad(null);
  #lifeActs = 0;

  constructor(options: EntryActorOptions) {
    this.#options = options;
  }

  get records(): readonly EntryRecord[] {
    return [...this.#records];
  }

  get covers(): readonly CoverRecord[] {
    return [...this.#covers];
  }

  /** Handles what covers the page now. `firstPage` true: waits up to `waitMs` for a cover to open late. */
  async clearPage(at: {
    readonly page: string | null;
    readonly step: number | null;
    readonly firstPage?: boolean;
  }): Promise<TurnResult> {
    const surface = this.#options.surface;
    if (surface.cover === undefined) return "clear";
    if (at.firstPage === true || at.page !== this.#load.page) this.#load = freshLoad(at.page);
    const turn: Turn = {
      page: at.page,
      step: at.step,
      extent: "page",
      element: null,
      waitFirst: at.firstPage === true,
    };
    const read: Reader = () =>
      surface.cover === undefined ? Promise.resolve(null) : surface.cover();
    return this.#guarded(async () => {
      const before = this.#addressNow();
      const acted = this.#lifeActs;
      const result = await this.#turn(turn, read);
      if (this.#lifeActs === acted) return result;
      const back = await this.#comeBack(before);
      if (back !== "opened") return back === "stayed" ? result : "covered";
      // The page is a new load of the same page: what covers it now is handled once more, and then it is left.
      const again = await this.#turn({ ...turn, waitFirst: false }, read);
      return this.#leftPage(before) === null ? again : "covered";
    });
  }

  /** The same for what covers one element, just before a press on it. */
  async clearElement(
    handle: Handle,
    at: { readonly page: string | null; readonly step: number | null; readonly element: string },
  ): Promise<TurnResult> {
    const surface = this.#options.surface;
    if (surface.coverOf === undefined) return "clear";
    const turn: Turn = {
      page: at.page,
      step: at.step,
      extent: "element",
      element: at.element,
      over: handle,
      waitFirst: false,
    };
    return this.#guarded(async () => {
      const before = this.#addressNow();
      const acted = this.#lifeActs;
      const result = await this.#turn(turn, () =>
        surface.coverOf === undefined ? Promise.resolve(null) : surface.coverOf(handle),
      );
      if (this.#lifeActs === acted) return result;
      // The caller finds the element again after a step acted, so the page it stood on is enough.
      return (await this.#comeBack(before)) === "failed" ? "covered" : result;
    });
  }

  #addressNow(): string | null {
    return this.#options.surface.address?.() ?? null;
  }

  /** The address to go back to when the shopper is no longer on the page they were on; null when they are. */
  #leftPage(before: string | null): string | null {
    const now = this.#addressNow();
    if (before === null || now === null) return null;
    return addressToReturnTo(before, now, this.#options.surface.scope);
  }

  /**
   * Opens the page again that the shopper was on, when a step's press moved them to another one. Opening an address
   * presses and sends nothing. A store may move the shopper a moment after its cover closed, so it is looked at twice.
   */
  async #comeBack(before: string | null): Promise<"stayed" | "opened" | "failed"> {
    const { surface } = this.#options;
    if (before === null) return "stayed";
    await surface.settle();
    const end = Date.now() + Math.min(MOVE_WAIT_MS, this.#options.waitMs ?? DEFAULT_WAIT_MS);
    while (this.#leftPage(before) === null && Date.now() < end && !this.#past()) {
      await sleep(POLL_MS);
    }
    const target = this.#leftPage(before);
    if (target === null) return "stayed";
    if (this.#past()) return "failed";
    const opened = await surface.open(target);
    if (opened !== "opened") return "failed";
    await surface.settle();
    return "opened";
  }

  /** Any error that escapes a turn ends it as covered: an unreadable page is never taken as clear. */
  async #guarded(work: () => Promise<TurnResult>): Promise<TurnResult> {
    try {
      return await work();
    } catch {
      return "covered";
    }
  }

  #past(): boolean {
    return Date.now() >= this.#options.deadline();
  }

  /** Whether a step may act at all now: research and payment both say no. */
  #canAct(): boolean {
    return this.#options.mayPress && !this.#paying();
  }

  /** From the checkout on, no entry step acts. */
  #paying(): boolean {
    return isAtLeast(this.#options.surface.phaseController.current, "checkout");
  }

  #atLimit(): boolean {
    return this.#load.acts >= MAX_ACTS_PER_LOAD || this.#lifeActs >= MAX_ACTS_PER_JOURNEY;
  }

  #pageAllowed(step: EntryStep, page: string | null): boolean {
    if (step.pages === "any") return true;
    return page !== null && step.pages.includes(page);
  }

  #languageAllowed(step: EntryStep): boolean {
    return step.language === null || step.language === this.#options.language;
  }

  /** Whether a step is for this page and language: the first test every step must pass. */
  #fitsPage(step: EntryStep, page: string | null): boolean {
    return this.#pageAllowed(step, page) && this.#languageAllowed(step);
  }

  async #inside(handle: Handle, over: Handle | undefined): Promise<boolean> {
    const { surface } = this.#options;
    if (surface.insideCover === undefined) return false;
    return surface.insideCover(handle, over);
  }

  /** The handles of the visible matches of a find, with `after` read as a label. */
  async #visible(find: Find, turn: Turn): Promise<Handle[]> {
    const { surface } = this.#options;
    const mapped: FoundMapElement = { page: turn.page ?? "any", find };
    const result = await surface.candidates(mapped, { label: find.after !== undefined });
    if (result.state !== "ok") return [];
    const found: Handle[] = [];
    for (const [index, item] of result.items.entries()) {
      if (!item.visible) continue;
      if (find.after !== undefined && !containsAny(item.label, [find.after])) continue;
      found.push(result.handleOf(index));
    }
    return found;
  }

  /** Those of the visible matches that lie inside the cover. */
  async #insideVisible(find: Find, turn: Turn): Promise<Handle[]> {
    const found: Handle[] = [];
    for (const handle of await this.#visible(find, turn)) {
      if (await this.#inside(handle, turn.over)) found.push(handle);
    }
    return found;
  }

  #record(
    turn: Turn,
    step: EntryStep,
    outcome: EntryOutcome,
    extra: Partial<EntryRecord> = {},
  ): void {
    this.#records.push({
      scenario: this.#options.scenario,
      step: turn.step,
      page: turn.page,
      id: step.id,
      kind: step.kind,
      value: step.value,
      outcome,
      ...extra,
    });
  }

  #controlName(name: string, visibleText: string): string | undefined {
    const text = (name.trim() !== "" ? name : visibleText).trim();
    return text === "" ? undefined : text.slice(0, NAME_LIMIT);
  }

  async #recordCover(turn: Turn, cover: Cover, key: string, returned: boolean): Promise<void> {
    const { photo } = this.#options;
    const picture = photo === undefined ? null : await photo();
    this.#covers.push({
      scenario: this.#options.scenario,
      step: turn.step,
      page: turn.page,
      extent: turn.extent,
      element: turn.element,
      inFrame: cover.kind === "frame",
      photo: picture,
      handledBy: null,
      returned,
    });
    this.#coverKeys.push(key);
  }

  /** Marks the last cover record with this key as closed by the step. */
  #markClosed(key: string, stepId: string): void {
    const index = this.#coverKeys.lastIndexOf(key);
    const record = this.#covers[index];
    if (index >= 0 && record !== undefined) {
      this.#covers[index] = { ...record, handledBy: stepId };
    }
    const closers = this.#load.closed.get(key) ?? new Set<string>();
    closers.add(stepId);
    this.#load.closed.set(key, closers);
  }

  /** The approved steps for this page and language whose expect finds something inside the cover. */
  async #fitting(turn: Turn): Promise<EntryStep[]> {
    const fitting: EntryStep[] = [];
    for (const step of this.#options.steps) {
      if (!this.#fitsPage(step, turn.page)) continue;
      const found = await this.#insideVisible(step.expect, turn);
      if (found.length === 0) continue;
      if (entryStatus(step) !== "approved") {
        if (!this.#load.notApproved.has(step.id)) {
          this.#load.notApproved.add(step.id);
          this.#record(turn, step, "not_approved");
        }
        continue;
      }
      if (!this.#load.refused.has(step.id)) fitting.push(step);
    }
    return fitting;
  }

  /** Waits on a first page for a cover that opens late; null when none opened in time. */
  async #waitFor(read: Reader): Promise<Cover | null> {
    const end = Date.now() + (this.#options.waitMs ?? DEFAULT_WAIT_MS);
    for (;;) {
      if (this.#past()) return null;
      const cover = await read();
      if (cover !== null) return cover;
      if (Date.now() >= end) return null;
      await sleep(POLL_MS);
    }
  }

  async #turn(turn: Turn, read: Reader): Promise<TurnResult> {
    let cover = await read();
    if (cover === null) {
      const waiting = this.#options.steps.filter(
        (step) => entryStatus(step) === "approved" && this.#fitsPage(step, turn.page),
      );
      const expected = this.#canAct() && waiting.length > 0;
      if (!(turn.waitFirst && (expected || this.#options.waitForAny === true))) {
        this.#load.currentKey = null;
        return "clear";
      }
      cover = await this.#waitFor(read);
      if (cover === null) {
        for (const step of expected ? waiting : []) {
          if (this.#notShown.has(step.id)) continue;
          this.#notShown.add(step.id);
          this.#record(turn, step, "not_shown");
        }
        this.#load.currentKey = null;
        return "clear";
      }
    }

    for (;;) {
      const key = coverKey(turn, cover);
      const isNew = key !== this.#load.currentKey;
      this.#load.currentKey = key;
      const fitting = await this.#fitting(turn);
      const next = fitting[0];
      const canAct = this.#canAct() && !this.#atLimit();
      if (next === undefined || !canAct) {
        if (next !== undefined && this.#options.mayPress && this.#paying()) {
          for (const step of fitting) {
            this.#load.refused.add(step.id);
            this.#record(turn, step, "refused", { reason: "phase" });
          }
        }
        if (isNew) await this.#recordCover(turn, cover, key, false);
        return "covered";
      }
      if (isNew) {
        const returned = this.#load.closed.get(key)?.has(next.id) === true;
        await this.#recordCover(turn, cover, key, returned);
      }
      const outcome = await this.#act(turn, next, cover, read, key);
      if (outcome === "stale" || outcome === "failed" || outcome === "stopped") return "covered";
      const after = await read();
      if (after === null) {
        this.#load.currentKey = null;
        return "clear";
      }
      cover = after;
    }
  }

  /** Runs one approved step's actions in order. Each action is read and checked again before it is taken. */
  async #act(
    turn: Turn,
    step: EntryStep,
    cover: Cover,
    read: Reader,
    key: string,
  ): Promise<ActOutcome> {
    this.#load.acts += 1;
    this.#lifeActs += 1;
    const last = step.do.length - 1;
    for (const [index, action] of step.do.entries()) {
      if (this.#past()) return "stopped";
      if (index > 0) {
        const now = await read();
        if (now === null || coverKey(turn, now) !== key) {
          this.#record(turn, step, "stale");
          return "stale";
        }
      }
      const outcome = await this.#one(turn, step, action, cover, read, key, index === last);
      if (outcome !== "done") return outcome;
    }
    return "done";
  }

  /** One action: find the control, check it, then press or choose. After the last action, waits for the cover to change. */
  async #one(
    turn: Turn,
    step: EntryStep,
    action: EntryAction,
    cover: Cover,
    read: Reader,
    key: string,
    isLast: boolean,
  ): Promise<ActOutcome> {
    const { surface } = this.#options;
    const find: Find = "press" in action ? action.press : action.choose.find;
    const option = "choose" in action ? action.choose.option : null;
    const found = await this.#insideVisible(find, turn);
    const [handle] = found;
    if (handle === undefined && (await this.#visible(find, turn)).length > 0) {
      // The control is on the page, and what covers the page does not hold it.
      this.#load.refused.add(step.id);
      this.#record(turn, step, "refused", { reason: "outside_cover" });
      return "refused";
    }
    if (found.length !== 1 || handle === undefined) {
      this.#record(turn, step, "stale");
      return "stale";
    }
    const facts = await surface.facts(handle);
    if (facts === null) {
      this.#record(turn, step, "stale");
      return "stale";
    }
    const control = this.#controlName(facts.name, facts.visibleText);
    const decision = entryPressAllowed({
      step: { kind: step.kind },
      action: option === null ? "press" : "choose",
      option,
      facts,
      insideCover: true,
      consentWords: this.#options.consentWords,
      coverText: cover.text,
      phase: surface.phaseController.current,
      scope: surface.scope,
    });
    if (!decision.allowed) {
      this.#load.refused.add(step.id);
      this.#record(turn, step, "refused", {
        reason: decision.reason,
        ...(control === undefined ? {} : { control }),
      });
      return "refused";
    }
    if (this.#past()) return "stopped";

    try {
      if (option === null) {
        await surface.press(handle);
      } else {
        if (surface.choose === undefined) throw new Error("This surface cannot choose an option");
        await surface.choose(handle, option);
      }
      if (!isLast) return "done";
      const end = Date.now() + (this.#options.waitMs ?? DEFAULT_WAIT_MS);
      for (;;) {
        const now = await read();
        if (now === null || coverKey(turn, now) !== key) break;
        if (Date.now() >= end || this.#past()) {
          this.#record(turn, step, "failed", control === undefined ? {} : { control });
          return "failed";
        }
        await sleep(POLL_MS);
      }
    } catch {
      this.#record(turn, step, "failed", control === undefined ? {} : { control });
      return "failed";
    }
    this.#markClosed(key, step.id);
    this.#record(turn, step, "done", {
      ...(control === undefined ? {} : { control }),
      ...(decision.uncertain ? { uncertain: true as const } : {}),
    });
    return "done";
  }
}
