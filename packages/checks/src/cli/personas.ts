import path from "node:path";
import { approvePersonas } from "../personas/approve.js";
import { loadPersonas, type Persona, personaStatus } from "../personas/load.js";
import { PERSONAS_FILE } from "../personas/schema.js";
import { ANDROID_FONT_SCALE, TEXT_SIZE_PIXELS } from "../personas/screens.js";
import { RunError } from "../scan/errors.js";
import type { PersonasArgs } from "./args.js";
import type { Io } from "./io.js";

const STATUS_TEXT = {
  approved: "approved",
  unapproved: "not approved",
  changed: "changed after it was approved",
} as const;

/** The answers that approve; anything else, an empty answer included, leaves the persona as it is. */
const YES = ["yes", "y", "نعم"];

/** The summary of one persona, in English, as the reviewer reads it before answering. */
function summaryOf(persona: Persona): string {
  const { screen } = persona;
  const size = `${screen.width}x${screen.height} at ${screen.scale}x`;
  const screenName = persona.screenName ?? `${screen.width}x${screen.height}`;
  return [
    `${persona.id}  ${persona.title}`,
    `  Screen: ${screenName} (${size})`,
    `  Language: ${persona.language === "ar" ? "Arabic" : "English"}`,
    `  Text size: ${persona.text_size} (${TEXT_SIZE_PIXELS[persona.text_size]} px on the web, font scale ${ANDROID_FONT_SCALE[persona.text_size]} on Android)`,
    `  Dark mode: ${persona.dark_mode ? "yes" : "no"}`,
    `  Status: ${STATUS_TEXT[personaStatus(persona)]}`,
    "",
  ].join("\n");
}

/**
 * `meyar personas approve <id>...`: stamps each named persona of meyar.personas.yaml with the day and its fingerprint,
 * after the developer has read a summary of it. Nothing is written unless every id is found.
 */
export async function runPersonas(args: PersonasArgs, io: Io): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const file = path.resolve(args.dir, PERSONAS_FILE);
  const personas = loadPersonas(file);
  const known = personas.map((persona) => persona.id).join(", ");
  for (const id of args.ids) {
    if (!personas.some((persona) => persona.id === id)) {
      throw new RunError(
        "invalid_options",
        `${file}: no persona ${id}. Known: ${known === "" ? "none" : known}.`,
      );
    }
  }
  if (!args.yes && io.ask === undefined) {
    throw new RunError(
      "invalid_options",
      "Nobody can be asked: give --yes to approve the named personas.",
    );
  }

  const chosen: string[] = [];
  for (const id of args.ids) {
    const persona = personas.find((entry) => entry.id === id);
    if (persona === undefined) continue;
    io.out(summaryOf(persona));
    if (args.yes) {
      chosen.push(id);
      continue;
    }
    const reply = await io.ask?.(`Approve ${id}? (yes/no) [no]: `);
    if (reply !== undefined && YES.includes(reply.trim().toLowerCase())) chosen.push(id);
  }

  if (chosen.length > 0) await approvePersonas(file, chosen, today);
  io.out(chosen.length === 0 ? "Nothing approved.\n" : `Approved: ${chosen.join(", ")}\n`);
  return 0;
}
