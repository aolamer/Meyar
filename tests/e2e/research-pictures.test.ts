import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVisitFolder } from "../../packages/checks/src/research/folder.js";
import {
  createPictureStore,
  type InterruptHook,
  withPictures,
} from "../../packages/checks/src/research/pictures.js";
import {
  createResearchHarness,
  type ForeignSite,
  type ResearchHarness,
  readResearchRecord,
  startForeignSite,
} from "./helpers.js";

/*
 * The pictures of a research visit, end to end (spec 009, T022; quickstart 7; FR-022, SC-011).
 * Every opened page is photographed into the visit folder's `evidence/` while the visit runs, and
 * the folder's pictures are deleted at the end unless `--keep-pictures` was given. The interrupt
 * case at the bottom runs `withPictures` on a real folder: the in-process CLI offers no way to
 * interrupt a visit (the MainDeps seam has no signal and the command passes none), so that is the
 * seam the task names as the fallback.
 */

const TIMEOUT = 60_000;
/** The file types a page photograph may carry, the same list pictures.ts deletes by. */
const PICTURE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

/** The picture files a folder holds, or an empty list when the folder is gone. */
function pictureFilesIn(dir: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter(
      (entry) => entry.isFile() && PICTURE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()),
    )
    .map((entry) => entry.name);
}

describe("the pictures of a research visit", () => {
  let site: ForeignSite;
  let harness: ResearchHarness;
  let deletedFolder: string;
  let deletedRecord: ReturnType<typeof readResearchRecord>;
  let keptFolder: string;
  let keptRecord: ReturnType<typeof readResearchRecord>;

  beforeAll(async () => {
    site = await startForeignSite();
    harness = createResearchHarness(site);
    harness.confirm("example.test");
    // Three pages, so more than one photograph exists when the visit ends: the deletion is proven
    // on a folder that held several, and the kept run proves one picture per opened page.
    const deleted = await harness.visit([site.address, "--max-pages", "3"]);
    if (deleted.folder === null) throw new Error(`the first visit wrote no folder: ${deleted.err}`);
    deletedFolder = deleted.folder;
    deletedRecord = readResearchRecord(deletedFolder);
    const kept = await harness.visit([site.address, "--max-pages", "3", "--keep-pictures"]);
    if (kept.folder === null) throw new Error(`the second visit wrote no folder: ${kept.err}`);
    keptFolder = kept.folder;
    keptRecord = readResearchRecord(keptFolder);
  }, TIMEOUT);

  afterAll(async () => {
    await harness.close();
    await site.close();
  });

  it("both visits exit 0 and opened more than the start page", () => {
    expect(deletedRecord.ended_because).toBe("budget_pages");
    expect(keptRecord.ended_because).toBe("budget_pages");
    expect(deletedRecord.pages.length).toBeGreaterThanOrEqual(2);
    expect(keptRecord.pages.length).toBeGreaterThanOrEqual(2);
  });

  it("without --keep-pictures the record says deleted and lists no picture", () => {
    expect(deletedRecord.pictures).toBe("deleted");
    for (const page of deletedRecord.pages) {
      expect(page.picture, page.id).toBeNull();
    }
  });

  it("without --keep-pictures the evidence folder holds no picture", () => {
    expect(pictureFilesIn(path.join(deletedFolder, "evidence"))).toEqual([]);
    expect(fs.existsSync(path.join(deletedFolder, "research.json"))).toBe(true);
  });

  it("with the flag the record says kept and every opened page has its picture", () => {
    expect(keptRecord.pictures).toBe("kept");
    for (const page of keptRecord.pages) {
      expect(page.picture, page.id).toMatch(/^evidence\/screen-\d+\.jpg$/u);
    }
  });

  it("with the flag every picture file is on disk, with bytes in it", () => {
    const evidence = path.join(keptFolder, "evidence");
    const onDisk = new Set(pictureFilesIn(evidence));
    for (const page of keptRecord.pages) {
      const name = page.picture === null ? "" : path.basename(page.picture);
      expect(onDisk.has(name), name).toBe(true);
      expect(fs.statSync(path.join(evidence, name)).size).toBeGreaterThan(0);
    }
  });

  it("the base folder's .gitignore is exactly *", () => {
    const ignore = path.join(path.dirname(keptFolder), ".gitignore");
    expect(fs.readFileSync(ignore, "utf8")).toBe("*\n");
  });
});

describe("an interrupt in the middle of a visit", () => {
  it("leaves no picture in a real visit folder", async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-research-interrupt-"));
    try {
      const folder = createVisitFolder(
        base,
        "shop.example.test",
        new Date().toISOString().slice(0, 10),
      );
      const pictures = createPictureStore(folder);
      // Two photographs a mid-visit interrupt must not outlive, with real bytes in them.
      const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
      pictures.save("p1", png);
      pictures.save("p2", png);
      expect(pictureFilesIn(pictures.dir).length).toBe(2);
      let stopOfHandler: (() => Promise<void>) | undefined;
      // What stopOnInterrupt does with the hook: hold `stop` for the signal, take it back after.
      const hook: InterruptHook = (stop) => {
        stopOfHandler = stop;
        return () => {
          stopOfHandler = undefined;
        };
      };
      await withPictures(
        pictures,
        false,
        async () => {
          const stop = stopOfHandler;
          if (stop === undefined) throw new Error("the interrupt handler was never registered");
          await stop();
          expect(
            pictureFilesIn(pictures.dir),
            "already gone at the moment of the interrupt",
          ).toEqual([]);
          return "interrupted";
        },
        hook,
      );
      expect(pictureFilesIn(pictures.dir)).toEqual([]);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});
