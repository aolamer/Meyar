import fs from "node:fs";
import path from "node:path";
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
  const parsed = parseStructured(file, text);
  const map = validateFile(file, parsed, MapFileSchema);
  // The project folder is the one the map sits in; a shape file is read from it, so it must not reach outside.
  const projectFolder = path.dirname(path.resolve(file));
  for (const [name, call] of Object.entries(map.calls ?? {})) {
    if (call.shape === undefined) continue;
    const relative = path.relative(projectFolder, path.resolve(projectFolder, call.shape));
    if (path.isAbsolute(call.shape) || relative === ".." || relative.startsWith(`..${path.sep}`)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["calls", name, "shape"]),
        message: `shape ${call.shape} must be a path inside the project folder, not an absolute path or one that goes up out of it`,
      });
    }
  }
  return map;
}
