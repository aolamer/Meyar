import { PNG } from "pngjs";
import { type Adb, AdbError, type Bounds } from "./types.js";

/** The outline colour of the web report (#d6001c). */
const OUTLINE_COLOUR: readonly [number, number, number] = [214, 0, 28];
const OUTLINE_THICKNESS = 4;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from the IHDR chunk, without decoding the picture. Null when the bytes are not a PNG. */
export function pngSize(png: Uint8Array): { width: number; height: number } | null {
  if (png.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (png[i] !== PNG_SIGNATURE[i]) return null;
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const isIhdr =
    view.getUint32(8) === 13 && String.fromCharCode(...png.subarray(12, 16)) === "IHDR";
  if (!isIhdr) return null;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

/**
 * Draws a rectangle outline round `bounds` on a copy of the picture. Bounds are half-open, as the dump's
 * `[l,t][r,b]` are: `right` and `bottom` are the first pixels outside. The outline is `thickness` pixels wide and
 * sits just outside the rectangle; pixels inside `bounds` are untouched, and the outline is clipped to the picture.
 * The input is never changed.
 */
export function outlinePng(
  png: Uint8Array,
  bounds: Bounds,
  options: { thickness?: number; colour?: readonly [number, number, number] } = {},
): Uint8Array {
  const thickness = Math.max(0, Math.round(options.thickness ?? OUTLINE_THICKNESS));
  const [red, green, blue] = options.colour ?? OUTLINE_COLOUR;
  const image = PNG.sync.read(Buffer.from(png));
  const { width, height, data } = image;

  const xFrom = Math.max(0, bounds.left - thickness);
  const xTo = Math.min(width, bounds.right + thickness);
  const yFrom = Math.max(0, bounds.top - thickness);
  const yTo = Math.min(height, bounds.bottom + thickness);
  for (let y = yFrom; y < yTo; y += 1) {
    for (let x = xFrom; x < xTo; x += 1) {
      const inside = x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
      if (inside) continue;
      const at = (y * width + x) * 4;
      data[at] = red;
      data[at + 1] = green;
      data[at + 2] = blue;
      data[at + 3] = 255;
    }
  }
  return new Uint8Array(PNG.sync.write(image));
}

/** True when the picture is exactly the display's size (`right - left` by `bottom - top`). */
export function photoMatchesDisplay(png: Uint8Array, display: Bounds): boolean {
  const size = pngSize(png);
  if (size === null) return false;
  return (
    size.width === display.right - display.left && size.height === display.bottom - display.top
  );
}

/**
 * Takes the evidence photo. A failed screenshot, or a picture that is not a PNG, is `screenshot_failed`. When the
 * display size is known and the picture differs, it is `size_mismatch`: no photo is better than an outline in the
 * wrong place. With bounds, the element is outlined; without, the plain picture is returned.
 */
export async function capture(
  adb: Pick<Adb, "screenshot">,
  target: { bounds: Bounds | null; display: Bounds | null },
): Promise<
  { ok: true; png: Uint8Array } | { ok: false; why: "screenshot_failed" | "size_mismatch" }
> {
  let png: Uint8Array;
  try {
    png = await adb.screenshot();
  } catch (error) {
    if (error instanceof AdbError) return { ok: false, why: "screenshot_failed" };
    throw error;
  }
  if (pngSize(png) === null) return { ok: false, why: "screenshot_failed" };
  if (target.display !== null && !photoMatchesDisplay(png, target.display)) {
    return { ok: false, why: "size_mismatch" };
  }
  if (target.bounds === null) return { ok: true, png };
  try {
    return { ok: true, png: outlinePng(png, target.bounds) };
  } catch {
    return { ok: false, why: "screenshot_failed" };
  }
}
