import fs from "node:fs";
import { contentHash, type StampStatus, stampStatus } from "../approval/stamp.js";
import { FileError, parseStructured, validateFile } from "../files.js";
import { RunError } from "../scan/errors.js";
import { type Persona, PersonasFileSchema } from "./schema.js";

export type { Persona } from "./schema.js";

/** The personas of a file's text, checked exactly as loadPersonas checks a file; `file` only names it in a message. */
export function parsePersonas(file: string, text: string): Persona[] {
  const parsed = parseStructured(file, text);
  const data = validateFile(file, parsed, PersonasFileSchema);
  const seen = new Set<string>();
  data.personas.forEach((persona, index) => {
    if (seen.has(persona.id)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["personas", index, "id"]),
        message: `The persona ${persona.id} appears twice`,
      });
    }
    seen.add(persona.id);
  });
  return data.personas;
}

/** The personas of a project's file. A missing file has none; an unreadable or invalid one is an error. */
export function loadPersonas(file: string): Persona[] {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw new FileError({ file, line: 0, message: "The personas file cannot be read" });
  }
  return parsePersonas(file, text);
}

/**
 * The fingerprint of what an approval covers: the id, the resolved screen, the language, the text size and
 * the dark mode. Not the title and not the approval, so a title fix does not need a new approval.
 */
export function personaHash(persona: Persona): string {
  return contentHash({
    id: persona.id,
    screen: {
      width: persona.screen.width,
      height: persona.screen.height,
      scale: persona.screen.scale,
    },
    language: persona.language,
    text_size: persona.text_size,
    dark_mode: persona.dark_mode,
  });
}

/** Whether the persona's approval still matches what it is now. */
export function personaStatus(persona: Persona): StampStatus {
  return stampStatus(persona.approval, personaHash(persona));
}

/**
 * The approved persona with this id. Nothing is opened before this is called: the caller checks the
 * persona's file first, and a run stops here before it touches the browser or the device.
 */
export function requireApprovedPersona(
  personas: readonly Persona[],
  id: string,
  file: string,
): Persona {
  const persona = personas.find((entry) => entry.id === id);
  if (persona === undefined) {
    const known = personas.map((entry) => entry.id).join(", ");
    throw new RunError(
      "invalid_options",
      `${file}: no persona ${id}. Known: ${known === "" ? "none" : known}.`,
    );
  }
  const status = personaStatus(persona);
  if (status === "unapproved") {
    throw new RunError(
      "invalid_options",
      `${file}: persona ${id} is not approved. Read it, then: meyar personas approve ${id}`,
    );
  }
  if (status === "changed") {
    throw new RunError(
      "invalid_options",
      `${file}: persona ${id} was changed after it was approved. Read it, then: meyar personas approve ${id}`,
    );
  }
  return persona;
}

/** A test condition a persona sets: the screen, the language, the text size and the dark mode. */
export type Condition = "screen" | "language" | "text_size" | "dark_mode";

export const CONDITIONS: readonly Condition[] = ["screen", "language", "text_size", "dark_mode"];

/** The conditions a persona sets. Every persona names all four, so this is always all of them. */
export function conditionsOf(_persona: Persona): Condition[] {
  return [...CONDITIONS];
}

/** The conditions of a persona that the given set cannot set and read back; a run refuses these by name (FR-041). */
export function unsupported(persona: Persona, available: ReadonlySet<Condition>): Condition[] {
  return conditionsOf(persona).filter((condition) => !available.has(condition));
}

/** What a web run can set and read back: all four (FR-041). */
export const WEB_CONDITIONS: ReadonlySet<Condition> = new Set<Condition>(CONDITIONS);
