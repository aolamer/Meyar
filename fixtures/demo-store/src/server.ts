import { pathToFileURL } from "node:url";

export async function serveDemoStore(): Promise<void> {
  throw new Error("The demo store is not implemented yet");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await serveDemoStore();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
