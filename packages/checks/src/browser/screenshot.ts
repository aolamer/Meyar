import type { Locator, Page } from "playwright";
import { saveScreenshot } from "../report/files.js";

const JPEG_QUALITY = 70;
/** The only label file names ever carry: file names never come from page text. */
const FILE_LABEL = "screenshot";

export interface ScreenshotOptions {
  /** The whole document instead of the viewport. */
  readonly fullPage?: boolean;
  /** Elements covered with an overlay, for contact details the scan must not record. */
  readonly masks?: readonly Locator[];
}

/**
 * Saves JPEG screenshots of quality 70 in `<outDir>/evidence/` and returns the
 * path relative to the report folder. A counter and one fixed label build the
 * file names, so nothing a page contains can reach a file name.
 */
export class ScreenshotSaver {
  #counter = 0;
  readonly #outDir: string;
  readonly #label: string;

  /** `label` is one of the fixed words the callers pass; the default keeps every existing file name as it was. */
  constructor(outDir: string, label: "screenshot" | "screen" = FILE_LABEL) {
    this.#outDir = outDir;
    this.#label = label;
  }

  /**
   * Saves a picture a surface took itself (an Android screenshot, already outlined) under the same counter and
   * the same fixed file names. The extension is one of two fixed values, never text from the app.
   */
  async saveBytes(bytes: Uint8Array, extension: "png" | "jpg"): Promise<string> {
    this.#counter += 1;
    return saveScreenshot(this.#outDir, `${this.#label}-${this.#counter}.${extension}`, bytes);
  }

  async take(page: Page, options: ScreenshotOptions = {}): Promise<string> {
    this.#counter += 1;
    const fileName = `${this.#label}-${this.#counter}.jpg`;
    const bytes = await page.screenshot({
      type: "jpeg",
      quality: JPEG_QUALITY,
      fullPage: options.fullPage ?? false,
      mask: options.masks === undefined ? undefined : [...options.masks],
    });
    return saveScreenshot(this.#outDir, fileName, bytes);
  }
}
