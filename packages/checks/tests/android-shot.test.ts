import { readFileSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { capture, outlinePng, photoMatchesDisplay, pngSize } from "../src/android/shot.js";
import { AdbError, type Bounds } from "../src/android/types.js";
import { RECORDED_DIR } from "./support/recorded.js";

/** A white PNG of the given size, as the bytes `PNG` writes. */
function whitePng(width: number, height: number): Uint8Array {
  const image = new PNG({ width, height });
  image.data.fill(255);
  return new Uint8Array(PNG.sync.write(image));
}

/** The RGB of one pixel of a PNG's bytes, as six hex digits. */
function pixelHex(png: Uint8Array, x: number, y: number): string {
  const image = PNG.sync.read(Buffer.from(png));
  const at = (y * image.width + x) * 4;
  return [image.data[at], image.data[at + 1], image.data[at + 2]]
    .map((channel) => (channel ?? 0).toString(16).padStart(2, "0"))
    .join("");
}

function box(left: number, top: number, right: number, bottom: number): Bounds {
  return { left, top, right, bottom };
}

const recordedScreenshot = new Uint8Array(
  readFileSync(path.join(RECORDED_DIR, "09-timings", "screenshot.png")),
);

describe("pngSize", () => {
  it("reads the size of the recorded emulator screenshot from IHDR", () => {
    expect(pngSize(recordedScreenshot)).toEqual({ width: 1080, height: 2400 });
  });

  it("returns null for bytes that are not a PNG", () => {
    expect(pngSize(new TextEncoder().encode("this is not a picture at all, just text"))).toBeNull();
    expect(pngSize(new Uint8Array(0))).toBeNull();
  });
});

describe("outlinePng", () => {
  const small = whitePng(40, 30);
  const bounds = box(10, 8, 30, 20);

  it("paints the pixels just outside the rectangle in #d6001c", () => {
    const out = outlinePng(small, bounds);
    expect(pixelHex(out, 9, 12)).toBe("d6001c"); // just left of the rectangle
    expect(pixelHex(out, 30, 12)).toBe("d6001c"); // just right (right is the first pixel outside)
    expect(pixelHex(out, 15, 7)).toBe("d6001c"); // just above
    expect(pixelHex(out, 15, 20)).toBe("d6001c"); // just below
    expect(pixelHex(out, 6, 12)).toBe("d6001c"); // the outer edge of a 4 px outline
  });

  it("leaves pixels inside the rectangle and far away unchanged", () => {
    const out = outlinePng(small, bounds);
    expect(pixelHex(out, 15, 12)).toBe("ffffff");
    expect(pixelHex(out, 10, 8)).toBe("ffffff");
    expect(pixelHex(out, 0, 0)).toBe("ffffff");
    expect(pixelHex(out, 39, 29)).toBe("ffffff");
  });

  it("does not modify the input array", () => {
    const before = new Uint8Array(small);
    outlinePng(small, bounds);
    expect(small).toEqual(before);
  });

  it("clips a rectangle at the edge without throwing", () => {
    const out = outlinePng(small, box(0, 0, 20, 10));
    expect(pixelHex(out, 21, 5)).toBe("d6001c");
    expect(pixelHex(out, 25, 5)).toBe("ffffff");
    expect(pixelHex(out, 5, 5)).toBe("ffffff");
  });

  it("clips a rectangle that is wholly outside without throwing, and returns a valid PNG", () => {
    const out = outlinePng(small, box(100, 100, 120, 120));
    expect(pngSize(out)).toEqual({ width: 40, height: 30 });
  });

  it("returns a valid PNG of the same size", () => {
    const out = outlinePng(small, bounds);
    expect(pngSize(out)).toEqual({ width: 40, height: 30 });
    expect(PNG.sync.read(Buffer.from(out)).width).toBe(40);
  });

  it("uses the thickness and colour given", () => {
    const out = outlinePng(small, bounds, { thickness: 1, colour: [0, 0, 255] });
    expect(pixelHex(out, 9, 12)).toBe("0000ff");
    expect(pixelHex(out, 8, 12)).toBe("ffffff");
  });

  it("outlines the recorded screenshot", () => {
    const out = outlinePng(recordedScreenshot, box(42, 42, 249, 115));
    expect(pngSize(out)).toEqual({ width: 1080, height: 2400 });
  });
});

describe("photoMatchesDisplay", () => {
  it("is true when the picture is the display's size", () => {
    expect(photoMatchesDisplay(whitePng(1080, 2400), box(0, 0, 1080, 2400))).toBe(true);
  });

  it("is false when the width or height differs", () => {
    expect(photoMatchesDisplay(whitePng(1080, 2399), box(0, 0, 1080, 2400))).toBe(false);
    expect(photoMatchesDisplay(whitePng(1079, 2400), box(0, 0, 1080, 2400))).toBe(false);
  });

  it("is false for bytes that are not a PNG", () => {
    expect(photoMatchesDisplay(new Uint8Array([1, 2, 3]), box(0, 0, 1080, 2400))).toBe(false);
  });
});

describe("capture", () => {
  const picture = whitePng(40, 30);
  const display = box(0, 0, 40, 30);
  const ok = (adb: { screenshot: () => Promise<Uint8Array> }) => adb;

  it("returns the outlined picture when bounds are given and the size matches", async () => {
    const result = await capture(ok({ screenshot: async () => picture }), {
      bounds: box(10, 8, 30, 20),
      display,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(pixelHex(result.png, 9, 12)).toBe("d6001c");
  });

  it("returns the plain picture when bounds are null", async () => {
    const result = await capture(ok({ screenshot: async () => picture }), {
      bounds: null,
      display: null,
    });
    expect(result).toEqual({ ok: true, png: picture });
  });

  it("returns the plain picture with no display check when display is null", async () => {
    const result = await capture(ok({ screenshot: async () => whitePng(10, 10) }), {
      bounds: null,
      display: null,
    });
    expect(result.ok).toBe(true);
  });

  it("returns size_mismatch when the picture differs from the display", async () => {
    const result = await capture(ok({ screenshot: async () => picture }), {
      bounds: box(10, 8, 30, 20),
      display: box(0, 0, 1080, 2400),
    });
    expect(result).toEqual({ ok: false, why: "size_mismatch" });
  });

  it("returns screenshot_failed when the screenshot throws an AdbError", async () => {
    const result = await capture(
      ok({
        screenshot: async () => {
          throw new AdbError("failed", "screencap exited 1");
        },
      }),
      { bounds: null, display: null },
    );
    expect(result).toEqual({ ok: false, why: "screenshot_failed" });
  });

  it("returns screenshot_failed when the result is not a PNG", async () => {
    const result = await capture(
      ok({ screenshot: async () => new TextEncoder().encode("not a png") }),
      { bounds: box(0, 0, 5, 5), display: null },
    );
    expect(result).toEqual({ ok: false, why: "screenshot_failed" });
  });

  it("lets an error that is not an AdbError propagate", async () => {
    await expect(
      capture(
        ok({
          screenshot: async () => {
            throw new TypeError("a bug, not a device failure");
          },
        }),
        { bounds: null, display: null },
      ),
    ).rejects.toThrow(TypeError);
  });
});
