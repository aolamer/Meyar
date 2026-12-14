import { describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { firstMessage } from "../src/research/text.js";

/*
 * The command's read options (spec 011, T020; contracts/cli-and-report.md): they only lower or turn off, never widen.
 */

function research(...options: string[]) {
  const parsed = parseCommand(["research", "https://shop.example.test/", ...options]);
  if (parsed.command !== "research") throw new Error(`parsed ${parsed.command}`);
  return parsed.args;
}

describe("meyar research's read options", () => {
  it("leaves both caps to the visit when none is given", () => {
    expect(research()).toMatchObject({ readPostsPerPage: null, readPostsPerVisit: null });
  });

  it("lowers a cap", () => {
    expect(research("--read-posts", "5", "--read-posts-per-visit", "50")).toMatchObject({
      readPostsPerPage: 5,
      readPostsPerVisit: 50,
    });
  });

  it("turns reads off with --no-read-posts", () => {
    expect(research("--no-read-posts")).toMatchObject({
      readPostsPerPage: 0,
      readPostsPerVisit: 0,
    });
  });

  it.each([
    [["--read-posts", "21"]],
    [["--read-posts-per-visit", "201"]],
    [["--read-posts", "-1"]],
    [["--read-posts", "all"]],
    [["--no-read-posts", "--read-posts", "5"]],
  ])("refuses %j rather than lowering it", (options) => {
    expect(parseCommand(["research", "https://shop.example.test/", ...options]).command).toBe(
      "error",
    );
  });

  it("is refused by the confirmation and by other commands", () => {
    for (const command of [
      ["research", "confirm", "https://shop.example.test/", "--no-read-posts"],
      ["run", "--no-read-posts"],
    ]) {
      expect(parseCommand(command).command).toBe("error");
    }
  });
});

describe("the first message", () => {
  const base = {
    host: "shop.example.test",
    pages: 25,
    minutes: 6,
    pauseSeconds: 2,
    confirmedOn: "2026-12-14",
    validUntil: "2027-03-14",
    folder: "/tmp/meyar-research",
    keepPictures: false,
  };

  it("says whether read requests are allowed, and how many a page", () => {
    const allowed = firstMessage({ ...base, readsPerPage: 20 });
    expect(allowed.en).toContain(
      "Read requests (POST) a page makes to show its products: allowed, up to 20 per page.",
    );
    expect(allowed.ar).toContain("POST");
    const off = firstMessage({ ...base, readsPerPage: 0 });
    expect(off.en).toContain(
      "Read requests (POST) a page makes to show its products: refused (--no-read-posts).",
    );
    expect(off.ar).toContain("--no-read-posts");
  });
});
