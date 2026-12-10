import fs from "node:fs";
import { FileError, parseStructured, validateFile } from "../files.js";
import { MapFileSchema, type MeyarMap } from "./schema.js";

/** Reads `meyar.map.json`. A map that cannot be read or does not fit the schema stops the run. */
export function loadMap(file: string): MeyarMap {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The map file cannot be read" });
  }
  return validateFile(file, parseStructured(file, text), MapFileSchema);
}
