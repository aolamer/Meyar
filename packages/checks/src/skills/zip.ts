import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { filesUnder } from "./bundled.js";

/** 1980-01-01 00:00, the earliest time a zip can hold, so the same skill always makes the same file. */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const UTF8_NAME = 0x0800;

function u16(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}
function u32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
}

export interface ZipEntry {
  /** The path inside the archive, with forward slashes. */
  readonly name: string;
  readonly data: Buffer;
}

/**
 * A zip of these files, in the order given. Files are deflated; names are UTF-8; times are fixed, so
 * the same files always make the same bytes. No other tool is needed, so it works the same on
 * Windows and Linux.
 */
export function zipFiles(entries: readonly ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const entryName = Buffer.from(name, "utf8");
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data);
    const common = [
      u16(20),
      u16(UTF8_NAME),
      u16(8),
      u16(DOS_TIME),
      u16(DOS_DATE),
      u32(crc),
      u32(packed.length),
      u32(data.length),
      u16(entryName.length),
      u16(0),
    ];
    const local = Buffer.concat([u32(0x04034b50), ...common, entryName, packed]);
    centrals.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20),
        ...common,
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        entryName,
      ]),
    );
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(centrals.length),
    u16(centrals.length),
    u32(central.length),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...locals, central, end]);
}

/** A zip of one skill folder, with the folder as the root of the archive (`check/SKILL.md`), which is the layout claude.ai takes. */
export function zipSkill(skillDir: string, name: string): Buffer {
  return zipFiles(
    filesUnder(skillDir).map((relative) => ({
      name: `${name}/${relative}`,
      data: fs.readFileSync(path.join(skillDir, relative)),
    })),
  );
}
