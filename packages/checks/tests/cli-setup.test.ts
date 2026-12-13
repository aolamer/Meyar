import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import {
  makeProposal,
  SETUP_FOLDER,
  SETUP_PROPOSAL_FILE,
  type SetupLine,
  type SetupProposal,
  writeProposal,
} from "../src/setup/proposal.js";

/*
 * `meyar setup propose | accept | status` (spec 010, contracts/cli.md "meyar setup", FR-017 to
 * FR-022, FR-027): what each prints, what it writes, and what a refusal leaves alone. The proposing
 * stand-in is passed through the command's deps.
 */

const PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const STORE = "http://127.0.0.1:4100";
const MADE = "2026-12-13T09:00:00.000Z";
const NO_FINGERPRINT = `sha256:${"0".repeat(64)}`;

const created: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  for (const server of servers.splice(0)) await new Promise((done) => server.close(done));
});

function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-setup-cli-"));
  created.push(dir);
  return dir;
}

/** The names and contents of every file under the folder: a refusal leaves them as they were. */
function snapshot(dir: string): string {
  const entries: string[] = [];
  const walk = (folder: string): void => {
    for (const name of fs.readdirSync(folder).sort()) {
      const full = path.join(folder, name);
      if (fs.statSync(full).isDirectory()) {
        entries.push(`${path.relative(dir, full)}/`);
        walk(full);
      } else {
        entries.push(`${path.relative(dir, full)} ${fs.readFileSync(full, "utf8")}`);
      }
    }
  };
  walk(dir);
  return entries.join("\n");
}

/** The characters a terminal would act on: controls other than the line end, and bidi overrides. */
function rawControls(text: string): string[] {
  return [...text].filter(
    (ch) => ch !== "\n" && (/\p{Cc}/u.test(ch) || /[\u202a-\u202e]/u.test(ch)),
  );
}

function element(id: string, overrides: Record<string, unknown> = {}): SetupLine {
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
    photo: null,
    text: "Add to cart",
    ...overrides,
  } as SetupLine;
}

function proposalOf(lines: readonly SetupLine[] = [element("checkout.vat")]): SetupProposal {
  return makeProposal(STORE, MADE, lines);
}

/** A folder holding a proposal file, as `setup propose` leaves it. */
async function folderWithProposal(proposal = proposalOf()): Promise<string> {
  const dir = scratch();
  await writeProposal(path.join(dir, SETUP_PROPOSAL_FILE), proposal);
  return dir;
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly prompts: string[];
}

async function cli(
  args: string[],
  cwd: string,
  options: { interactive?: boolean; answers?: string[]; deps?: MainDeps } = {},
): Promise<Run> {
  let out = "";
  let err = "";
  const prompts: string[] = [];
  const answers = [...(options.answers ?? [])];
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    ask: async (prompt) => {
      prompts.push(prompt);
      return answers.length === 0 ? null : (answers.shift() ?? null);
    },
  };
  const deps: MainDeps = { interactive: options.interactive ?? false, ...options.deps };
  const before = process.cwd();
  process.chdir(cwd);
  try {
    const code = await main(args, io, deps);
    return { code, out, err, prompts };
  } finally {
    process.chdir(before);
  }
}

/** A stand-in for proposeSetup: it opens nothing, returns the proposal given, and counts calls. */
function stubPropose(proposal: SetupProposal): {
  calls: () => number;
  propose: MainDeps["setupPropose"];
} {
  let count = 0;
  return {
    calls: () => count,
    propose: async () => {
      count += 1;
      return proposal;
    },
  };
}

describe("meyar setup accept", () => {
  it("is refused with --yes, which does not exist here", () => {
    expect(parseCommand(["setup", "accept", "--yes"]).command).toBe("error");
  });

  it("refuses when there is no proposal, and writes nothing", async () => {
    const dir = scratch();
    const before = snapshot(dir);
    const run = await cli(["setup", "accept", "--chat", NO_FINGERPRINT], dir);
    expect(run.code).toBe(2);
    expect(run.err).toContain("meyar setup propose");
    expect(snapshot(dir)).toBe(before);
  });

  it("refuses a stale fingerprint in the chat, and writes nothing", async () => {
    const dir = await folderWithProposal();
    const before = snapshot(dir);
    const run = await cli(["setup", "accept", "--chat", NO_FINGERPRINT], dir);
    expect(run.code).toBe(2);
    expect(run.err).toContain("changed after it was shown");
    expect(snapshot(dir)).toBe(before);
  });

  it("writes the map from a yes given in the chat, and says how", async () => {
    const proposal = proposalOf();
    const dir = await folderWithProposal(proposal);
    const run = await cli(["setup", "accept", "--chat", proposal.fingerprint], dir);
    expect(run.code).toBe(0);
    expect(run.prompts).toEqual([]);
    const map = JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8"));
    expect(map.elements["checkout.vat"]).toEqual({ page: "product", find: { css: ".buy" } });
    expect(map.accepted.how).toBe("chat");
    expect(run.out).toContain("meyar scenarios propose");
  });

  it("refuses without a terminal and without --chat, and writes nothing", async () => {
    const dir = await folderWithProposal();
    const before = snapshot(dir);
    const run = await cli(["setup", "accept"], dir, { interactive: false });
    expect(run.code).toBe(2);
    expect(run.err).toContain("--chat");
    expect(snapshot(dir)).toBe(before);
  });

  it("asks once in a terminal; a no, an empty answer or no input writes nothing", async () => {
    const dir = await folderWithProposal();
    const before = snapshot(dir);
    for (const answers of [["no"], [""], []]) {
      const run = await cli(["setup", "accept"], dir, { interactive: true, answers });
      expect(run.prompts).toHaveLength(1);
      expect(run.prompts[0]).toContain("(yes/no)");
      expect(run.code).toBe(0);
      expect(snapshot(dir)).toBe(before);
    }
  });

  it("writes the map when the terminal answer is yes, and says how", async () => {
    const dir = await folderWithProposal();
    const run = await cli(["setup", "accept"], dir, { interactive: true, answers: ["yes"] });
    expect(run.prompts).toHaveLength(1);
    expect(run.code).toBe(0);
    const map = JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.json"), "utf8"));
    expect(map.accepted.how).toBe("terminal");
  });

  it("refuses a name that is not in the list, and writes nothing", async () => {
    const proposal = proposalOf();
    const dir = await folderWithProposal(proposal);
    const before = snapshot(dir);
    const run = await cli(["setup", "accept", "nothing.here", "--chat", proposal.fingerprint], dir);
    expect(run.code).toBe(2);
    expect(snapshot(dir)).toBe(before);
  });

  it("refuses a name that is also excepted, and writes nothing", async () => {
    const proposal = proposalOf();
    const dir = await folderWithProposal(proposal);
    const before = snapshot(dir);
    const run = await cli(
      [
        "setup",
        "accept",
        "checkout.vat",
        "--except",
        "checkout.vat",
        "--chat",
        proposal.fingerprint,
      ],
      dir,
    );
    expect(run.code).toBe(2);
    expect(snapshot(dir)).toBe(before);
  });

  it("exits 2 with the reason when nothing can be accepted, and writes nothing", async () => {
    const proposal = proposalOf([
      element("checkout.vat", { state: "not_found", certain: false, codes: ["nothing_matches"] }),
    ]);
    const dir = await folderWithProposal(proposal);
    const before = snapshot(dir);
    const run = await cli(["setup", "accept", "--chat", proposal.fingerprint], dir);
    expect(run.code).toBe(2);
    expect(run.err + run.out).toContain("checkout.vat");
    expect(snapshot(dir)).toBe(before);
  });

  it("names the lines it will write before it asks", async () => {
    const dir = await folderWithProposal();
    const run = await cli(["setup", "accept"], dir, { interactive: true, answers: ["no"] });
    expect(run.out).toContain("checkout.vat");
    expect(run.out).toContain("will be written");
  });
});

describe("meyar setup propose", () => {
  it("writes the proposal and the page; --json prints only the JSON", async () => {
    const proposal = proposalOf();
    const stub = stubPropose(proposal);
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.map.json"),
      JSON.stringify({ version: 1, elements: {} }),
    );
    const run = await cli(["setup", "propose", STORE, "--pack", PACK, "--json"], dir, {
      deps: { setupPropose: stub.propose },
    });
    expect(run.code).toBe(0);
    expect(stub.calls()).toBe(1);
    expect(JSON.parse(run.out).fingerprint).toBe(proposal.fingerprint);
    expect(fs.existsSync(path.join(dir, SETUP_PROPOSAL_FILE))).toBe(true);
    expect(fs.existsSync(path.join(dir, SETUP_FOLDER, "setup.html"))).toBe(true);
  });

  it("prints the list in the terminal with the fingerprint and the next command", async () => {
    const proposal = proposalOf();
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.map.json"),
      JSON.stringify({ version: 1, elements: {} }),
    );
    const run = await cli(["setup", "propose", STORE, "--pack", PACK], dir, {
      deps: { setupPropose: stubPropose(proposal).propose },
    });
    expect(run.code).toBe(0);
    expect(run.out).toContain(proposal.fingerprint);
    expect(run.out).toContain("meyar setup accept");
    expect(run.out).toContain('Element "checkout.vat"');
  });

  it("refuses with nothing to check, before any page is opened, and writes nothing", async () => {
    const stub = stubPropose(proposalOf());
    const dir = scratch();
    const before = snapshot(dir);
    const run = await cli(["setup", "propose", STORE, "--pack", PACK], dir, {
      deps: { setupPropose: stub.propose },
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain("meyar explore");
    expect(stub.calls()).toBe(0);
    expect(snapshot(dir)).toBe(before);
  });

  it("refuses a research project before any page is opened", async () => {
    const stub = stubPropose(proposalOf());
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      "version: 1\nmode: research\ncountries: [SA]\n",
    );
    const run = await cli(["setup", "propose", STORE, "--pack", PACK], dir, {
      deps: { setupPropose: stub.propose },
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain("research");
    expect(stub.calls()).toBe(0);
    expect(fs.existsSync(path.join(dir, SETUP_PROPOSAL_FILE))).toBe(false);
  });

  it("keeps store text with control characters off the terminal", async () => {
    const proposal = proposalOf([element("checkout.vat", { text: "BUY\u001b[31m NOW\u0007‮" })]);
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.map.json"),
      JSON.stringify({ version: 1, elements: {} }),
    );
    const run = await cli(["setup", "propose", STORE, "--pack", PACK], dir, {
      deps: { setupPropose: stubPropose(proposal).propose },
    });
    expect(run.out).toContain("BUY");
    expect(rawControls(run.out)).toEqual([]);
  });

  it("runs the real check against a small local page", async () => {
    const server = http.createServer((_request, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(
        '<html lang="en"><head><title>Shop</title></head>' +
          "<body><h1>Shop</h1><button>Add to cart</button></body></html>",
      );
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const { port } = server.address() as AddressInfo;
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.picks.yaml"),
      "version: 1\nelements: {}\nslots:\n  home:\n    path: /\n" +
        '    reason: "The start page of the shop."\nentry: []\n',
    );
    const run = await cli(
      [
        "setup",
        "propose",
        `http://127.0.0.1:${port}`,
        "--pack",
        PACK,
        "--from",
        "meyar.picks.yaml",
        "--no-sandbox",
        "--json",
      ],
      dir,
    );
    expect(run.code).toBe(0);
    const printed = JSON.parse(run.out);
    expect(printed.lines.map((line: { kind: string }) => line.kind)).toContain("page");
    expect(fs.existsSync(path.join(dir, SETUP_PROPOSAL_FILE))).toBe(true);
    expect(fs.existsSync(path.join(dir, SETUP_FOLDER, "setup.html"))).toBe(true);
  });
});

describe("meyar setup status", () => {
  it("names meyar init first in an empty folder", async () => {
    const dir = scratch();
    const run = await cli(["setup", "status"], dir);
    expect(run.code).toBe(0);
    expect(run.out).toContain("meyar init");
  });

  it("names meyar setup accept when a list waits", async () => {
    const dir = await folderWithProposal();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      "version: 1\nmode: builder\ncountries: [SA]\n",
    );
    const run = await cli(["setup", "status"], dir);
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(run.out).toContain("meyar setup accept");
  });

  it("stops naming accept once the list was accepted, and a second accept is no error", async () => {
    const dir = await folderWithProposal();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      "version: 1\nmode: builder\ncountries: [SA]\n",
    );
    const first = await cli(["setup", "accept"], dir, { interactive: true, answers: ["yes"] });
    expect(first.code).toBe(0);
    const before = snapshot(dir);
    const status = await cli(["setup", "status"], dir);
    expect(status.out).toContain("Next: meyar scenarios propose");
    const again = await cli(["setup", "accept"], dir, { interactive: true, answers: ["yes"] });
    expect(again.code).toBe(0);
    expect(again.prompts).toEqual([]);
    expect(again.out).toContain("already in your map");
    expect(snapshot(dir)).toBe(before);
  });

  it("does not send a working map written by hand back to the setup", async () => {
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      "version: 1\nmode: builder\ncountries: [SA]\n",
    );
    fs.writeFileSync(
      path.join(dir, "meyar.map.json"),
      JSON.stringify({
        version: 1,
        elements: { "checkout.vat": { page: "checkout", find: { css: ".vat" } } },
      }),
    );
    const run = await cli(["setup", "status"], dir);
    expect(run.err).toBe("");
    expect(run.out).toContain("Next: meyar scenarios propose");
  });

  it("--json prints one object", async () => {
    const dir = await folderWithProposal();
    const run = await cli(["setup", "status", "--json"], dir);
    expect(run.code).toBe(0);
    expect(typeof JSON.parse(run.out)).toBe("object");
  });
});

describe("meyar setup options", () => {
  it("refuses an option a setup command does not act on", () => {
    expect(parseCommand(["setup", "status", "--from", "f.yaml"]).command).toBe("error");
    expect(parseCommand(["setup", "accept", "--out", "o"]).command).toBe("error");
    expect(parseCommand(["run", "http://127.0.0.1:1", "--chat", "x"]).command).toBe("error");
    expect(parseCommand(["run", "http://127.0.0.1:1", "--except", "x"]).command).toBe("error");
  });

  it("takes the key of an entry step, whose id may hold a hyphen", () => {
    const parsed = parseCommand([
      "setup",
      "accept",
      "entry:close-offer",
      "--except",
      "entry:pick-city",
    ]);
    expect(parsed).toMatchObject({
      command: "setup",
      args: { keys: ["entry:close-offer"], except: ["entry:pick-city"] },
    });
  });

  it("takes one address for propose", () => {
    expect(parseCommand(["setup", "propose"]).command).toBe("error");
    expect(parseCommand(["setup", "propose", STORE, "--from", "p.yaml"]).command).toBe("setup");
  });
});
