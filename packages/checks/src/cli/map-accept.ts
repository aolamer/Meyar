import fs from "node:fs";
import path from "node:path";
import { type AcceptLine, acceptProposal } from "../map/accept.js";
import { loadMap } from "../map/load.js";
import { MapFileSchema } from "../map/schema.js";
import type { MapAcceptArgs } from "./args.js";
import type { Io } from "./io.js";

/** The map as it was before an accept, kept beside it: the copy `meyar_map_save` keeps too. */
const PREVIOUS_MAP_FILE = "meyar.map.previous.json";

const LINE_TEXT: Record<AcceptLine["outcome"], (id: string) => string> = {
  added: (id) => `added ${id}`,
  replaced: (id) => `replaced ${id}`,
  same: (id) => `same ${id}`,
  left_different: (id) => `left ${id} (different: name it to replace)`,
  not_accepted: (id) => `not accepted ${id} (name it or use --all)`,
  refused_absent: (id) =>
    `refused ${id}: it is marked absent in the map; only you change an absent entry, by hand.`,
  not_in_proposal: (id) => `refused ${id}: it is not in the proposal.`,
};

/**
 * `meyar map accept`: writes the proposed map into the map, whole or element by element. Returns the exit code: 0 when
 * written or nothing was to do, 2 on an invalid file or a refused id (nothing is written then).
 */
export function runMapAccept(args: MapAcceptArgs, io: Io): number {
  const mapFile = path.resolve(args.map);
  const exists = fs.existsSync(mapFile);
  // An invalid proposal or map stops here: loadMap throws a FileError, which main reports with exit 2.
  const proposal = loadMap(path.resolve(args.from));
  const map = exists ? loadMap(mapFile) : null;
  const result = acceptProposal(map, proposal, {
    ids: args.ids,
    all: args.all,
    slots: args.slots,
  });
  const text = result.lines.map((line) => `${LINE_TEXT[line.outcome](line.id)}\n`).join("");
  if (result.refused) {
    io.out(`${text}Nothing was written to ${args.map}: a named element was refused.\n`);
    return 2;
  }
  const accepted = result.lines.filter(
    (line) => line.outcome === "added" || line.outcome === "replaced",
  ).length;
  if (accepted === 0) {
    io.out(`${text}Nothing was written to ${args.map}: no element was added or replaced.\n`);
    return 0;
  }

  const body = `${JSON.stringify(result.map, null, 2)}\n`;
  const check = MapFileSchema.safeParse(JSON.parse(body));
  if (!check.success) {
    const reason = check.error.issues[0]?.message ?? "it does not fit the map schema";
    io.err(`The accepted map is not valid, so nothing was written: ${reason}\n`);
    return 2;
  }

  // Written to a temporary file beside the map, then renamed over it, so a reader never sees half a map.
  const previous = path.join(path.dirname(mapFile), PREVIOUS_MAP_FILE);
  const temporary = `${mapFile}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, body);
  try {
    // The map as it was is kept before it is replaced.
    if (exists) fs.copyFileSync(mapFile, previous);
    fs.renameSync(temporary, mapFile);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  const noun = accepted === 1 ? "element" : "elements";
  const kept = exists ? ` (previous map kept as ${PREVIOUS_MAP_FILE})` : "";
  io.out(`${text}Accepted ${accepted} ${noun} into ${args.map}${kept}.\n`);
  return 0;
}
