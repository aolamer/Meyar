import type { BrowserContext } from "playwright";
import type { SiteScope } from "../safety/scope.js";

/** Counts since the session began. The text of a message box is never kept or printed. */
export interface PromptRecord {
  readonly dialogs: {
    readonly alert: number;
    readonly confirm: number;
    readonly prompt: number;
    readonly beforeunload: number;
  };
  readonly permissions: { readonly geolocation: number; readonly notifications: number };
}

type DialogKind = keyof PromptRecord["dialogs"];
type PermissionKind = keyof PromptRecord["permissions"];

/** The binding the init script calls. A page can call it too, so only the two permission words count. */
export const PROMPT_CHANNEL = "meyarPromptCount";
/** Each counter stops here, so a page that spams the channel cannot grow the record without bound. */
export const PROMPT_CAP = 1000;

const DIALOG_KINDS: readonly DialogKind[] = ["alert", "confirm", "prompt", "beforeunload"];
const PERMISSION_KINDS: readonly PermissionKind[] = ["geolocation", "notifications"];

function isOneOf<T extends string>(words: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (words as readonly string[]).includes(value);
}

function bump<K extends string>(counts: Record<K, number>, key: K): void {
  counts[key] = Math.min(counts[key] + 1, PROMPT_CAP);
}

/** Holds the counts; it keeps no text, so nothing a page sends is ever stored as a string. */
export class PromptRecorder {
  readonly #dialogs: Record<DialogKind, number> = {
    alert: 0,
    confirm: 0,
    prompt: 0,
    beforeunload: 0,
  };
  readonly #permissions: Record<PermissionKind, number> = { geolocation: 0, notifications: 0 };

  /** Takes the dialog's type only; the message is never read. Any other type is ignored. */
  recordDialog(kind: string): void {
    if (isOneOf(DIALOG_KINDS, kind)) bump(this.#dialogs, kind);
  }

  /** Takes a permission word from the page's channel; anything else is ignored. */
  recordPermission(word: unknown): void {
    if (isOneOf(PERMISSION_KINDS, word)) bump(this.#permissions, word);
  }

  snapshot(): PromptRecord {
    return { dialogs: { ...this.#dialogs }, permissions: { ...this.#permissions } };
  }
}

/**
 * Wraps the page's permission functions before any page script runs. Each call is counted, then
 * handed to the browser's own function with the same `this`, arguments, result and errors. A failing
 * count is swallowed, so the page always sees the answer it would have seen without recording.
 * Kept as a string, not a function, so no compiler helper can reach the page.
 */
function promptInitScript(channel: string): string {
  return `(() => {
  try {
    const send = window[${JSON.stringify(channel)}];
    const count = (word) => {
      try {
        if (typeof send === "function") Promise.resolve(send(word)).catch(() => undefined);
      } catch (_error) {
        // A failing channel never reaches the page.
      }
    };
    const wrap = (owner, key, word) => {
      try {
        const original = owner[key];
        if (typeof original !== "function") return;
        owner[key] = function (...args) {
          count(word);
          return Reflect.apply(original, this, args);
        };
      } catch (_error) {
        // A function that cannot be replaced stays the browser's own.
      }
    };
    if (navigator.geolocation) {
      wrap(navigator.geolocation, "getCurrentPosition", "geolocation");
      wrap(navigator.geolocation, "watchPosition", "geolocation");
    }
    if (typeof Notification === "function") {
      wrap(Notification, "requestPermission", "notifications");
    }
  } catch (_error) {
    // Plain pages without these APIs carry on unwrapped.
  }
})();`;
}

/**
 * Adds the channel and the init script to the context. Call before the first navigation. A call from
 * a frame whose address is outside the scope (a third-party frame) is not counted; the call still
 * reaches the browser's own function, so the frame sees the same answer.
 */
export async function installPromptRecording(
  context: BrowserContext,
  recorder: PromptRecorder,
  scope: SiteScope,
): Promise<void> {
  await context.exposeBinding(PROMPT_CHANNEL, (source, word: unknown) => {
    if (!scope.allows(source.frame.url())) return;
    recorder.recordPermission(word);
  });
  await context.addInitScript(promptInitScript(PROMPT_CHANNEL));
}
