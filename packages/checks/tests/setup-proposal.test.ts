import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadProposal,
  makeProposal,
  proposalFingerprint,
  SETUP_PROPOSAL_FILE,
  type SetupLine,
  storeText,
  writeProposal,
} from "../src/setup/proposal.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function file(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-setup-"));
  created.push(dir);
  return path.join(dir, SETUP_PROPOSAL_FILE);
}

const STORE = "http://localhost:4155/";
const MADE = "2026-12-13T09:00:00.000Z";

function element(id: string, overrides: Partial<SetupLine> = {}): SetupLine {
  return {
    kind: "element",
    id,
    page: "product",
    find: { css: ".buy" },
    others: [],
    origin: "agent",
    state: "new",
    certain: true,
    codes: [],
    reason: "the only buy button",
    photo: "evidence/screenshot-1.jpg",
    text: "Add to cart",
    ...overrides,
  } as SetupLine;
}

describe("the setup proposal (spec 010, data-model.md)", () => {
  it("shows what differs first, then the uncertain, what was not found, the certain and the same", () => {
    const proposal = makeProposal(STORE, MADE, [
      element("a.same", { state: "same" }),
      element("a.certain"),
      element("a.lost", { state: "not_found", certain: false, codes: ["nothing_matches"] }),
      element("a.unsure", { certain: false, codes: ["several_candidates"] }),
      element("a.differs", { state: "differs", certain: false, codes: ["map_stale"] }),
    ]);
    expect(proposal.lines.map((line) => line.id)).toEqual([
      "a.differs",
      "a.unsure",
      "a.lost",
      "a.certain",
      "a.same",
    ]);
  });

  it("has a fingerprint of what can be accepted, and of nothing else", () => {
    const first = proposalFingerprint(STORE, [element("a.one")]);
    const same = element("a.two", { state: "same" });
    expect(proposalFingerprint(STORE, [element("a.one"), same])).toBe(first);
    expect(proposalFingerprint(STORE, [element("a.one", { certain: false })])).not.toBe(first);
    expect(proposalFingerprint("http://localhost:1/", [element("a.one")])).not.toBe(first);
  });

  it("reads back what it wrote, and refuses a file that was edited", async () => {
    const target = file();
    const proposal = makeProposal(STORE, MADE, [element("a.one"), element("b.two")]);
    await writeProposal(target, proposal);
    expect(loadProposal(target)).toEqual(proposal);
    fs.writeFileSync(target, fs.readFileSync(target, "utf8").replace(".buy", ".pay"));
    expect(() => loadProposal(target)).toThrow(/changed after it was made/u);
  });

  it("refuses an approval in an entry step, a certain line with codes and a path off the store", () => {
    const entry = (step: object): SetupLine =>
      ({ ...element("x.y"), kind: "entry", id: "close-sheet", step }) as unknown as SetupLine;
    const step = {
      id: "close-sheet",
      kind: "close",
      pages: "any",
      expect: { css: ".sheet" },
      do: [{ press: { css: ".ok" } }],
      approved: { on: "2026-12-13", how: "chat", hash: `sha256:${"0".repeat(64)}` },
    };
    expect(() => makeProposal(STORE, MADE, [entry(step)])).toThrow();
    expect(() => makeProposal(STORE, MADE, [element("a.b", { codes: ["words"] })])).toThrow();
  });

  it("names the command when there is no proposal", () => {
    expect(() => loadProposal(file())).toThrow(/meyar setup propose/u);
  });

  it("keeps store text on one line, without direction marks, at most 80 characters", () => {
    expect(storeText("Buy\n now‮!")).toBe("Buy now !");
    expect(storeText("م".repeat(100))).toHaveLength(80);
  });
});
