import type { WatchedWhere } from "../watch/report.js";

// Spec 010 (W-S3, W-S8): what a person's window needs from the command line. `meyar watch` and `meyar orders run --on live`
// share it: the window's turn lines, the screen check, the answers, and Ctrl+C, which the two commands handle alike.

/** The exit code of a command that Ctrl+C ended. */
export const INTERRUPTED = 130;

/** The answer to a yes/no question: `y`, `yes` and `نعم` are yes; anything else, an empty line included, is no. */
export function isYes(answer: string | null): boolean {
  if (answer === null) return false;
  const word = answer.trim().toLowerCase();
  return word === "y" || word === "yes" || word === "نعم";
}

/** The answer after the window closed: yes, no, or nothing that counts as either. */
export function wordOf(answer: string | null): "yes" | "no" | "not_answered" {
  if (answer === null) return "not_answered";
  const word = answer.trim().toLowerCase();
  if (word === "y" || word === "yes" || word === "نعم") return "yes";
  if (word === "n" || word === "no" || word === "لا") return "no";
  return "not_answered";
}

/** True when a screen can show a window: on Linux one of the display variables is set; elsewhere always. */
export function screenThere(deps: { readonly hasScreen?: boolean }): boolean {
  if (deps.hasScreen !== undefined) return deps.hasScreen;
  if (process.platform !== "linux") return true;
  return (process.env.DISPLAY ?? "") !== "" || (process.env.WAYLAND_DISPLAY ?? "") !== "";
}

/** Counts Ctrl+C from the moment the window opens. `ended` settles when one of them ends the command. */
export class InterruptWatch {
  readonly ended: Promise<number>;
  #end: (code: number) => void = () => undefined;
  #window: AbortController | null = null;
  readonly #listener = (): void => {
    if (this.#window === null || this.#window.signal.aborted) this.#end(INTERRUPTED);
    else this.#window.abort();
  };

  constructor() {
    this.ended = new Promise((resolve) => {
      this.#end = resolve;
    });
    process.on("SIGINT", this.#listener);
  }

  /** From here on the first Ctrl+C ends the person's window, and not the command. */
  forWindow(): AbortSignal {
    this.#window = new AbortController();
    return this.#window.signal;
  }

  /** The person's window is over: the next Ctrl+C ends the command, also during the next journey's walk. */
  windowOver(): void {
    this.#window = null;
  }

  stop(): void {
    process.off("SIGINT", this.#listener);
  }
}

/** The lines the window's visit is written with, in English and Arabic. */
export function turnLines(options: {
  readonly journey: string | null;
  readonly minutes: number;
  readonly where: WatchedWhere;
  /** "window": a live order's window, where Ctrl+C ends only the window; absent: a watch, which Ctrl+C ends. */
  readonly closing?: "window";
}): { readonly en: string[]; readonly ar: string[] } {
  const closing =
    options.closing === "window"
      ? {
          en: "Closing the window or pressing Ctrl+C ends this window only: the question about the order is still asked.",
          ar: "إغلاق النافذة أو الضغط على Ctrl+C ينهي هذه النافذة فقط، ويبقى السؤال عن الطلب.",
        }
      : {
          en: "Closing the window or pressing Ctrl+C ends the watch.",
          ar: "إغلاق النافذة أو الضغط على Ctrl+C ينهي المراقبة.",
        };
  const en = [
    "It is your turn. Meyar is watching this window and presses nothing: place the order in it.",
    options.journey === null
      ? "Meyar opened the store at its first page."
      : `Meyar walked the journey ${options.journey}.`,
    "Once the store confirms the order, stay on that page for a few seconds: its events are sent there.",
    closing.en,
    `The window closes by itself after ${options.minutes} minutes.`,
  ];
  const ar = [
    "دورك الآن. معيار يراقب هذه النافذة ولا يضغط شيئًا: ضع الطلب فيها.",
    options.journey === null
      ? "فتح معيار المتجر عند صفحته الأولى."
      : `سار معيار في الرحلة ${options.journey}.`,
    "بعد أن يؤكد المتجر الطلب، ابقَ في تلك الصفحة ثوانيَ قليلة: فمنها تُرسل أحداث الطلب.",
    closing.ar,
    `تُغلق النافذة وحدها بعد ${options.minutes} دقيقة.`,
  ];
  if (options.where === "checkout") {
    en.push("Type the address in the window too, then choose the payment and place the order.");
    ar.push("اكتب العنوان في النافذة أيضًا، ثم اختر الدفع وضع الطلب.");
  }
  return { en, ar };
}
