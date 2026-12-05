import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PRODUCTS } from "./catalogue.js";

const ASSET_ROOT = fileURLToPath(new URL("../assets/", import.meta.url));

export interface StaticFile {
  readonly path: string;
  readonly contentType: string;
}

const STATIC_FILES = buildStaticFiles();

export function findStaticFile(urlPath: string): StaticFile | undefined {
  return STATIC_FILES.get(urlPath);
}

function buildStaticFiles(): Map<string, StaticFile> {
  const files = new Map<string, StaticFile>();
  for (const name of ["Tajawal-Regular.ttf", "Tajawal-Bold.ttf"]) {
    files.set(`/assets/fonts/${name}`, {
      path: join(ASSET_ROOT, "fonts", name),
      contentType: "font/ttf",
    });
  }
  for (const product of PRODUCTS) {
    files.set(`/assets/images/${product.slug}.svg`, {
      path: join(ASSET_ROOT, "images", `${product.slug}.svg`),
      contentType: "image/svg+xml",
    });
  }
  return files;
}
