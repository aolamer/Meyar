import type { Ask } from "../config/init.js";

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  /** Asks the developer one question; absent when nobody can answer. */
  readonly ask?: Ask;
}
