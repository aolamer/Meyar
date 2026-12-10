import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { type ProposalFile, readProposal, writeProposal } from "../src/ai/proposals.js";
import { AGENT_NOTHING_SENT } from "../src/ai/text.js";
import type { ProposalsArgs } from "../src/cli/args.js";
import type { Io } from "../src/cli/io.js";
import { runProposals } from "../src/cli/proposals.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function projectDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-element-"));
  created.push(dir);
  return dir;
}

const ID = "map-element-checkout-total-1";
const FIND = { role: "definition", after: "الإجمالي" };

/** A model's opinion on which candidate is an element, as `meyar ai choose` writes it. */
function opinion(over: Partial<ProposalFile> = {}): ProposalFile {
  return {
    kind: "map-element",
    id: ID,
    proposed_by: {
      model: "claude-code",
      interface: "agent",
      on: "2026-12-10",
      from: { report: "meyar-explore", pictures: ["evidence/screenshot-1.jpg"] },
    },
    reason: "one candidate answered yes; 0 answered no, 0 unsure, 1 without a usable answer",
    needs_map_entry: [],
    payload: {
      element: "checkout.total",
      page: "checkout",
      find: FIND,
      code_choice: null,
      answers: [{ candidate: "c1", photo_sha256: "abc", answer: "yes" }],
    },
    ...over,
  };
}

function args(dir: string, over: Partial<ProposalsArgs> = {}): ProposalsArgs {
  return {
    action: "accept",
    id: ID,
    scenarios: "meyar.scenarios.yaml",
    map: "meyar.map.json",
    config: null,
    dir,
    ...over,
  };
}

async function accept(dir: string, over: Partial<ProposalsArgs> = {}) {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await runProposals(args(dir, over), io);
  return { code, out, err };
}

function writeMap(dir: string, map: object): string {
  const file = path.join(dir, "meyar.map.json");
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
  return file;
}

describe("the map-element kind: who may write it", () => {
  it("an agent may write a map-element proposal", async () => {
    const dir = projectDir();
    await writeProposal(dir, opinion());
    expect((await readProposal(dir, ID))?.proposed_by.interface).toBe("agent");
  });

  it("no other kind may come from the agent route", async () => {
    const dir = projectDir();
    await expect(writeProposal(dir, opinion({ kind: "journey" }))).rejects.toThrow(
      "Only a map-element proposal may come from the agent route",
    );
    fs.mkdirSync(path.join(dir, "meyar-proposals"));
    fs.writeFileSync(
      path.join(dir, "meyar-proposals", "cart-check.yaml"),
      stringify({
        kind: "journey",
        id: "cart-check",
        proposed_by: {
          model: "claude-code",
          interface: "agent",
          on: "2026-12-10",
          from: { report: null, pictures: [] },
        },
        reason: "a journey an agent should not have written",
        needs_map_entry: [],
        payload: {},
      }),
    );
    expect(await readProposal(dir, "cart-check")).toBeNull();
  });
});

describe("meyar proposals accept on a map-element proposal", () => {
  it("writes the element into the map as map accept would, keeping the old map", async () => {
    const dir = projectDir();
    const file = writeMap(dir, {
      version: 1,
      store: "https://shop.example.test/",
      elements: { "layout.page": { page: "product", find: { role: "main" } } },
    });
    const before = fs.readFileSync(file, "utf8");
    await writeProposal(dir, opinion());

    const result = await accept(dir);

    expect(result.code).toBe(0);
    expect(result.out).toContain("Accepted checkout.total into meyar.map.json");
    expect(result.out).toContain("proposed by claude-code (agent) on 2026-12-10");
    const map = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(map).toEqual({
      version: 1,
      store: "https://shop.example.test/",
      elements: {
        "layout.page": { page: "product", find: { role: "main" } },
        "checkout.total": { page: "checkout", find: FIND },
      },
    });
    expect(fs.readFileSync(path.join(dir, "meyar.map.previous.json"), "utf8")).toBe(before);
  });

  it("is listed as accepted once the map holds its element as proposed, and as proposed before", async () => {
    const dir = projectDir();
    writeMap(dir, { version: 1, elements: {} });
    await writeProposal(dir, opinion());
    const listed = async () => (await accept(dir, { action: "list", id: null })).out;

    expect(await listed()).toContain(`${ID}  map-element  proposed`);
    expect((await accept(dir)).code).toBe(0);
    expect(await listed()).toContain(`${ID}  map-element  accepted`);
    // A different find for the element is not this proposal: it is proposed again.
    writeMap(dir, {
      version: 1,
      elements: { "checkout.total": { page: "checkout", find: { css: ".other-total" } } },
    });
    expect(await listed()).toContain(`${ID}  map-element  proposed`);
  });

  it("says, when the opinion came by the agent route, that Meyar cannot check what was read", async () => {
    const dir = projectDir();
    await writeProposal(dir, opinion());
    const shown = await accept(dir, { action: "show" });
    expect(shown.out).toContain(AGENT_NOTHING_SENT.en);

    const other = projectDir();
    await writeProposal(
      other,
      opinion({
        proposed_by: {
          model: "a-model",
          interface: "chat",
          on: "2026-12-10",
          from: { report: "meyar-explore", pictures: ["evidence/screenshot-1.jpg"] },
        },
      }),
    );
    expect((await accept(other, { action: "show" })).out).not.toContain(AGENT_NOTHING_SENT.en);
  });

  it("creates the map when there is none", async () => {
    const dir = projectDir();
    await writeProposal(dir, opinion());

    const result = await accept(dir);

    expect(result.code).toBe(0);
    const map = JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(map).toEqual({
      version: 1,
      elements: { "checkout.total": { page: "checkout", find: FIND } },
    });
    expect(fs.existsSync(path.join(dir, "meyar.map.previous.json"))).toBe(false);
  });

  it("writes nothing when the map already has the element as proposed", async () => {
    const dir = projectDir();
    const file = writeMap(dir, {
      version: 1,
      elements: { "checkout.total": { page: "checkout", find: FIND } },
    });
    const before = fs.readFileSync(file, "utf8");
    await writeProposal(dir, opinion());

    const result = await accept(dir);

    expect(result.code).toBe(0);
    expect(result.out).toContain("already in meyar.map.json as proposed. Nothing was written.");
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });

  it("replaces a different element, since it is named", async () => {
    const dir = projectDir();
    const file = writeMap(dir, {
      version: 1,
      elements: { "checkout.total": { page: "checkout", find: { css: ".total" } } },
    });
    await writeProposal(dir, opinion());

    const result = await accept(dir);

    expect(result.code).toBe(0);
    const map = JSON.parse(fs.readFileSync(file, "utf8")) as {
      elements: Record<string, unknown>;
    };
    expect(map.elements["checkout.total"]).toEqual({ page: "checkout", find: FIND });
  });

  it("never changes an absent entry, and writes nothing", async () => {
    const dir = projectDir();
    const absent = { page: "checkout", state: "absent", confirmed: "2026-12-05" };
    const file = writeMap(dir, { version: 1, elements: { "checkout.total": absent } });
    const before = fs.readFileSync(file, "utf8");
    await writeProposal(dir, opinion());

    const result = await accept(dir);

    expect(result.code).toBe(2);
    expect(result.err).toContain("is marked absent in meyar.map.json");
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });

  it("refuses a proposal whose payload is not an element", async () => {
    const dir = projectDir();
    await writeProposal(
      dir,
      opinion({ payload: { element: "Checkout Total", page: "checkout", find: FIND } }),
    );

    const result = await accept(dir);

    expect(result.code).toBe(2);
    expect(result.err).toBe("Not added: the proposal is not valid.\n");
    expect(fs.existsSync(path.join(dir, "meyar.map.json"))).toBe(false);
  });
});
