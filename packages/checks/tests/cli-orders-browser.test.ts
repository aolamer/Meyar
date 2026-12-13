import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { RunError } from "../src/scan/errors.js";

// Spec 010 (T116, T119): a browser that cannot start is not a store that cannot be read. `meyar orders check` gives the
// browser's own message, so nobody looks for the fault in the store.
vi.mock("../src/browser/session.js", async (original) => ({
  ...(await original<typeof import("../src/browser/session.js")>()),
  createBrowserSession: async () => {
    throw new RunError("prerequisite_missing", "the browser could not start: do this");
  },
}));

it("says that the browser could not start, with exit 2, and blames no page of the store", async () => {
  const { main } = await import("../src/cli/main.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-orders-browser-"));
  const config = path.join(dir, "meyar.config.yaml");
  fs.writeFileSync(
    config,
    "version: 1\nmode: builder\ncountries: [SA]\nstage: pre_launch\norders:\n  sandbox:\n    address: http://127.0.0.1:9/\n    methods: [cash_on_delivery]\n",
  );
  let text = "";
  const add = (part: string): void => {
    text += part;
  };
  try {
    const code = await main(["orders", "check", "--config", config], { out: add, err: add });
    expect(code).toBe(2);
    expect(text).toContain("the browser could not start: do this");
    expect(text).not.toContain("could not be read");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
