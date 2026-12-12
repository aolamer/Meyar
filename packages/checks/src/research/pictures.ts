import fs from "node:fs";
import path from "node:path";
import { stopOnInterrupt } from "../interrupt.js";

export type PictureOutcome = "kept" | "deleted";

/**
 * Same shape as `stopOnInterrupt` in `../interrupt.ts` minus exit/source: the hook hands the caller
 * a `stop` to run when the run is interrupted and takes its listeners back through the returned
 * function, so tests can record `stop` instead of signalling the process.
 */
export type InterruptHook = (stop: () => Promise<void>) => () => void;

export interface PictureStore {
  /** `<visitFolder>/evidence` */
  readonly dir: string;
  /** Writes one picture (bytes) as `<pageId>.png` and returns its file name. Creates the folder. */
  save(pageId: string, bytes: Uint8Array): string;
  /** Deletes every picture file in the folder unless `keep`, then lists it. Idempotent. */
  finish(keep: boolean): PictureOutcome;
}

/** The file types a page photograph may carry; anything else in `evidence/` is never a picture. */
const PICTURE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function isPictureFile(name: string): boolean {
  return PICTURE_EXTENSIONS.has(path.extname(name).toLowerCase());
}

export function createPictureStore(visitFolder: string): PictureStore {
  const dir = path.join(visitFolder, "evidence");

  /** The folder's files, or nothing when the folder does not exist (yet or any more). */
  function listFiles(): fs.Dirent[] {
    try {
      return fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
  }

  return {
    dir,
    save(pageId, bytes) {
      fs.mkdirSync(dir, { recursive: true });
      const name = `${pageId}.png`;
      fs.writeFileSync(path.join(dir, name), bytes);
      return name;
    },
    finish(keep) {
      if (keep) return "kept";
      for (const entry of listFiles()) {
        if (entry.isFile() && isPictureFile(entry.name)) {
          fs.rmSync(path.join(dir, entry.name), { force: true });
        }
      }
      const left = listFiles();
      const pictureLeft = left.some((entry) => isPictureFile(entry.name));
      // An empty evidence folder has no reason to outlive the visit; a folder holding anything else
      // (the visit's own records, a file someone added) stays.
      if (!pictureLeft && left.length === 0) fs.rmSync(dir, { recursive: true, force: true });
      return pictureLeft ? "kept" : "deleted";
    },
  };
}

/**
 * Runs `work`; `finish(keep)` runs in a `finally` however `work` ends, and is also registered on
 * interrupt. The remover is called back before the deletion, so a signal that arrives after the run
 * ended by itself cannot run the deletion a second time through the handler.
 */
export async function withPictures<T>(
  store: PictureStore,
  keep: boolean,
  work: () => Promise<T>,
  interrupt: InterruptHook = (stop) => stopOnInterrupt(stop),
): Promise<T> {
  const stop = async (): Promise<void> => {
    store.finish(keep);
  };
  const removeListeners = interrupt(stop);
  try {
    return await work();
  } finally {
    removeListeners();
    await stop();
  }
}
