import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as folder from "../src/research/folder.js";

let scratch: string | undefined;

afterEach(() => {
  if (scratch !== undefined) fs.rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
});

function temp(): string {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-folder-"));
  return scratch;
}

describe("folderNameOf", () => {
  it("lower-cases the host and keeps letters, digits, dots and dashes", () => {
    expect(folder.folderNameOf("Shop.Test", "2026-12-12")).toBe("shop.test-2026-12-12");
    expect(folder.folderNameOf("sub-blog.example.com", "2026-01-02")).toBe(
      "sub-blog.example.com-2026-01-02",
    );
  });

  it("turns a port, IPv6 brackets and non-ASCII letters into underscores, one per character", () => {
    expect(folder.folderNameOf("shop.test:8080", "2026-12-12")).toBe("shop.test_8080-2026-12-12");
    expect(folder.folderNameOf("[::1]", "2026-12-12")).toBe("___1_-2026-12-12");
    expect(folder.folderNameOf("bücher.example", "2026-12-12")).toBe("b_cher.example-2026-12-12");
    expect(folder.folderNameOf("مثال.موقع", "2026-12-12")).toBe("____.____-2026-12-12");
    expect(folder.folderNameOf("😀.test", "2026-12-12")).toBe("_.test-2026-12-12");
  });

  it("collapses runs of dots into one underscore and never starts with a dot", () => {
    expect(folder.folderNameOf("a..b.test", "2026-12-12")).toBe("a_b.test-2026-12-12");
    expect(folder.folderNameOf("...shop.test", "2026-12-12")).toBe("_shop.test-2026-12-12");
    expect(folder.folderNameOf(".hidden.example", "2026-12-12")).toBe("_hidden.example-2026-12-12");
  });
});

describe("createVisitFolder", () => {
  it("creates the dated folder under base and returns its absolute path", () => {
    const base = temp();
    const made = folder.createVisitFolder(base, "shop.test", "2026-12-12");
    expect(path.basename(made)).toBe("shop.test-2026-12-12");
    expect(path.isAbsolute(made)).toBe(true);
    expect(fs.existsSync(made)).toBe(true);
  });

  it("creates a base that does not exist yet", () => {
    const root = temp();
    const made = folder.createVisitFolder(
      path.join(root, "meyar-research"),
      "shop.test",
      "2026-12-12",
    );
    expect(fs.existsSync(made)).toBe(true);
  });

  it("suffixes -2 and -3 when the name exists, and never writes into an existing folder", () => {
    const base = temp();
    const first = folder.createVisitFolder(base, "shop.test", "2026-12-12");
    fs.writeFileSync(path.join(first, "research.json"), "{}", "utf8");
    const second = folder.createVisitFolder(base, "shop.test", "2026-12-12");
    const third = folder.createVisitFolder(base, "shop.test", "2026-12-12");
    expect(path.basename(second)).toBe("shop.test-2026-12-12-2");
    expect(path.basename(third)).toBe("shop.test-2026-12-12-3");
    expect(fs.readFileSync(path.join(first, "research.json"), "utf8")).toBe("{}");
    expect(fs.existsSync(path.join(second, "research.json"))).toBe(false);
    expect(fs.existsSync(path.join(third, "research.json"))).toBe(false);
  });
});

describe("ensureIgnored", () => {
  it("writes a single star exactly once", () => {
    const dir = temp();
    expect(folder.ensureIgnored(dir)).toBe(true);
    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf8")).toBe("*\n");
    expect(folder.ensureIgnored(dir)).toBe(false);
    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf8")).toBe("*\n");
  });

  it("leaves an existing ignore file's content alone", () => {
    const dir = temp();
    fs.writeFileSync(path.join(dir, ".gitignore"), "*\n# a project rule\n", "utf8");
    expect(folder.ensureIgnored(dir)).toBe(false);
    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf8")).toBe("*\n# a project rule\n");
  });
});
