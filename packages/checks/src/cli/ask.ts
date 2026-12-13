import readline from "node:readline";
import type { Ask } from "../config/init.js";

/** What a question reader reads from and writes its prompts to. */
export interface AskStreams {
  readonly input: NodeJS.ReadableStream;
  readonly output: NodeJS.WritableStream;
  /** True when a person types: a line typed before a question is then dropped, never taken as its answer. */
  readonly person: boolean;
}

export interface Asker {
  readonly ask: Ask;
  /**
   * Closes the line reader, so that Ctrl+C reaches the process while a watched window is open (spec 010, W-S8). The next
   * question opens it again. Nothing is marked as ended by this.
   */
  readonly release: () => void;
  /** True once Ctrl+C was pressed at a question: every later question then gets no answer. */
  readonly interrupted: () => boolean;
  readonly close: () => void;
}

/**
 * Reads one line for each question. Once the input has ended nobody can answer, and the answer is null: never an empty
 * line, which would take the default (spec 010, FR-001). Lines piped in ahead of their questions are kept in order.
 * Nothing is read before the first question: `meyar mcp` owns standard input.
 */
export function createAsker(streams: AskStreams): Asker {
  const ahead: string[] = [];
  let lines: readline.Interface | null = null;
  let ended = false;
  let waiting: ((answer: string | null) => void) | null = null;
  let interrupted = false;

  const answer = (text: string | null): void => {
    const resolve = waiting;
    waiting = null;
    resolve?.(text);
  };
  const open = (): readline.Interface => {
    const made = readline.createInterface({ input: streams.input, output: streams.output });
    made.on("line", (line) => {
      if (waiting !== null) answer(line);
      else if (!streams.person) ahead.push(line);
    });
    // Ctrl+C at a question closes the reader, as it always did; it is remembered, so a command can tell it from the end.
    made.on("SIGINT", () => {
      interrupted = true;
      made.close();
    });
    made.once("close", () => {
      // A reader closed on purpose (release) is not the end of the input.
      if (made !== lines) return;
      ended = true;
      // The prompt has no line end of its own, and what is printed next starts on a new line.
      if (waiting !== null) streams.output.write("\n");
      answer(null);
    });
    return made;
  };

  return {
    ask: (prompt) =>
      new Promise((resolve) => {
        lines ??= open();
        const next = ahead.shift();
        if (next !== undefined) {
          streams.output.write(`${prompt}\n`);
          resolve(next);
          return;
        }
        if (ended) {
          resolve(null);
          return;
        }
        waiting = resolve;
        lines.setPrompt(prompt);
        lines.prompt();
      }),
    release: () => {
      const made = lines;
      lines = null;
      made?.close();
    },
    interrupted: () => interrupted,
    close: () => lines?.close(),
  };
}
