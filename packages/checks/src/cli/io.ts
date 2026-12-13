import type { Ask } from "../config/init.js";

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  /** Asks the developer one question; absent when nobody can answer. */
  readonly ask?: Ask;
  /** Lets go of the question reader while a watched window is open, so Ctrl+C reaches the process. */
  readonly release?: () => void;
  /** True once Ctrl+C was pressed at a question (spec 010, `meyar watch`). */
  readonly interrupted?: () => boolean;
}
