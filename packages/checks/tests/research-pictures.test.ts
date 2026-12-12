import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPictureStore, type InterruptHook, withPictures } from "../src/research/pictures.js";

let scratch: string | undefined;

afterEach(() => {
  if (scratch !== undefined) fs.rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
});

function store(): ReturnType<typeof createPictureStore> {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-pictures-"));
  return createPictureStore(scratch);
}

/** A hook that stands in for the interrupt handler: it records `stop` and never touches `process`. */
function recordedHook(): {
  hook: InterruptHook;
  stop: () => Promise<void>;
  removed: () => boolean;
} {
  let saved: (() => Promise<void>) | undefined;
  let removed = false;
  const hook: InterruptHook = (stop) => {
    saved = stop;
    return () => {
      removed = true;
    };
  };
  return {
    hook,
    stop: () => {
      if (saved === undefined) throw new Error("the hook never ran");
      return saved();
    },
    removed: () => removed,
  };
}

describe("PictureStore.save", () => {
  it("writes the page's bytes as <pageId>.png and creates the evidence folder", () => {
    const pictures = store();
    expect(pictures.dir).toBe(path.join(scratch ?? "", "evidence"));
    const name = pictures.save("p1", new Uint8Array([137, 80, 78, 71]));
    expect(name).toBe("p1.png");
    expect(Array.from(fs.readFileSync(path.join(pictures.dir, "p1.png")))).toEqual([
      137, 80, 78, 71,
    ]);
  });
});

describe("PictureStore.finish", () => {
  it("keeps everything when asked, and reports kept", () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    expect(pictures.finish(true)).toBe("kept");
    expect(fs.existsSync(path.join(pictures.dir, "p1.png"))).toBe(true);
  });

  it("deletes every picture file and then the folder, and reports deleted", () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    for (const name of ["p2.jpg", "p3.jpeg", "p4.webp"]) {
      fs.writeFileSync(path.join(pictures.dir, name), "x", "utf8");
    }
    expect(pictures.finish(false)).toBe("deleted");
    expect(fs.existsSync(pictures.dir)).toBe(false);
  });

  it("never deletes a file that is not a picture, and keeps the folder when it is not empty", () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    fs.writeFileSync(path.join(pictures.dir, "research.json"), "{}", "utf8");
    expect(pictures.finish(false)).toBe("deleted");
    expect(fs.existsSync(path.join(pictures.dir, "research.json"))).toBe(true);
    expect(fs.existsSync(pictures.dir)).toBe(true);
  });

  it("is idempotent: finishing twice is safe", () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    expect(pictures.finish(false)).toBe("deleted");
    expect(pictures.finish(false)).toBe("deleted");
    expect(fs.existsSync(pictures.dir)).toBe(false);
  });
});

describe("withPictures", () => {
  it("deletes the pictures when work succeeds and keep is false", async () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    const result = await withPictures(pictures, false, async () => "done");
    expect(result).toBe("done");
    expect(fs.existsSync(pictures.dir)).toBe(false);
    expect(pictures.finish(false)).toBe("deleted");
  });

  it("deletes the pictures when work throws, and the error still propagates", async () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    const failure = new Error("the visit failed");
    await expect(
      withPictures(pictures, false, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(fs.existsSync(pictures.dir)).toBe(false);
  });

  it("registers stop on the hook before work and calls the remover after", async () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    const { hook, stop, removed } = recordedHook();
    let stopDuringWork: (() => Promise<void>) | undefined;
    const result = await withPictures(
      pictures,
      false,
      async () => {
        stopDuringWork = stop;
        return "ran";
      },
      hook,
    );
    expect(result).toBe("ran");
    expect(stopDuringWork).toBeDefined();
    expect(removed()).toBe(true);
    // The remover ran, so a stop the test fires now still cleans the folder without a handler left.
    await stop();
    expect(fs.existsSync(pictures.dir)).toBe(false);
  });

  it("deletes the pictures when the injected hook's stop fires during work", async () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    const { hook, stop } = recordedHook();
    await withPictures(
      pictures,
      false,
      async () => {
        await stop();
        return "interrupted";
      },
      hook,
    );
    expect(fs.existsSync(pictures.dir)).toBe(false);
  });

  it("keeps the pictures when asked", async () => {
    const pictures = store();
    pictures.save("p1", new Uint8Array([1]));
    await withPictures(pictures, true, async () => "done");
    expect(fs.existsSync(path.join(pictures.dir, "p1.png"))).toBe(true);
    expect(pictures.finish(true)).toBe("kept");
  });
});
