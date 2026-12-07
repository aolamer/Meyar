import type { FindingCategory } from "../report/ai-files.js";

export type { FindingCategory };

/** A rectangle on a picture, as fractions of its width and height; x and y are the top left corner. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** One finding after the cleaning of contracts/model-interface.md section 4: only fields code has checked. */
export interface CleanedFinding {
  readonly category: FindingCategory;
  readonly region: Region | null;
  readonly note: string;
}

/** What a usable answer to one picture comes to. `reportedNothing` is true only when it says so and lists no finding. */
export interface CleanedAnswer {
  readonly findings: readonly CleanedFinding[];
  readonly reportedNothing: boolean;
  /** Findings dropped for a category outside the list. */
  readonly droppedCategory: number;
  /** Findings dropped for being over the limit of 5 for one picture. */
  readonly droppedExtra: number;
}

/** The result of cleaning one answer; `usable: false` means the whole answer is dropped and counted as unusable. */
export type CleanResult =
  | { readonly usable: true; readonly answer: CleanedAnswer }
  | { readonly usable: false };

/** The language of the model's notes and of nothing else. */
export type NotesLanguage = "ar" | "en";

/** The settings of the `ai` block after they were checked (contracts/config-and-cli.md section 1). */
export interface AiSettings {
  readonly enabled: boolean;
  readonly interface: "messages" | "chat";
  readonly model: string;
  readonly where: "local" | "hosted";
  /** Null only for `messages`, which then uses the vendor's own address. */
  readonly baseUrl: string | null;
  /** The NAME of the environment variable that holds the key, never the key. Null when the model takes none. */
  readonly keyEnv: string | null;
  readonly maxImages: number;
  readonly maxMinutes: number;
  readonly maxImageKb: number;
  readonly notesIn: NotesLanguage;
}
