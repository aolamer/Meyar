import fs from "node:fs";
import { isMap, isSeq, parseDocument } from "yaml";
import { FileError } from "../files.js";
import { writeFileAtomic } from "../report/files.js";
import { RunError } from "../scan/errors.js";
import { loadPersonas, type Persona, personaHash, personaStatus } from "./load.js";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** A day as YYYY-MM-DD that is a real calendar date; anything else is refused before a file is touched. */
function checkDay(day: string): void {
  const match = DAY.exec(day);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const date = Number(match?.[3]);
  const real =
    match !== null &&
    (() => {
      const time = new Date(Date.UTC(year, month - 1, date));
      return (
        time.getUTCFullYear() === year &&
        time.getUTCMonth() === month - 1 &&
        time.getUTCDate() === date
      );
    })();
  if (!real) {
    throw new RunError("invalid_options", `The day must be a date such as 2026-12-07, not ${day}`);
  }
}

/**
 * Stamps the named personas with the day and their fingerprint. Only the named ones change; their comments,
 * the other personas and their order stay as written. A persona already approved with the same fingerprint is
 * reported as unchanged and the file is not rewritten. Nothing is written if any id is unknown or the file is invalid.
 */
export async function approvePersonas(
  file: string,
  ids: readonly string[],
  today: string,
): Promise<{ approved: string[]; unchanged: string[] }> {
  checkDay(today);
  const personas = loadPersonas(file);
  const chosen: Persona[] = [...new Set(ids)].map((id) => {
    const persona = personas.find((entry) => entry.id === id);
    if (persona === undefined) {
      const known = personas.map((entry) => entry.id).join(", ");
      throw new RunError(
        "invalid_options",
        `${file}: no persona ${id}. Known: ${known === "" ? "none" : known}.`,
      );
    }
    return persona;
  });

  const approved: string[] = [];
  const unchanged: string[] = [];
  const toStamp: Persona[] = [];
  for (const persona of chosen) {
    if (personaStatus(persona) === "approved") {
      unchanged.push(persona.id);
    } else {
      approved.push(persona.id);
      toStamp.push(persona);
    }
  }
  if (toStamp.length === 0) return { approved, unchanged };

  const doc = parseDocument(fs.readFileSync(file, "utf8"), { uniqueKeys: true });
  const list = doc.get("personas", true);
  if (!isSeq(list)) {
    throw new FileError({ file, line: 1, message: "The file has no personas list" });
  }
  for (const persona of toStamp) {
    const item = list.items.find((entry) => isMap(entry) && entry.get("id") === persona.id);
    if (!isMap(item)) {
      throw new RunError("invalid_options", `${persona.id} is not in ${file}`);
    }
    const stamp = doc.createNode({ on: today, hash: personaHash(persona) });
    if (isMap(stamp)) stamp.flow = true;
    item.set("approved", stamp);
  }
  await writeFileAtomic(file, doc.toString({ lineWidth: 0 }));
  return { approved, unchanged };
}
