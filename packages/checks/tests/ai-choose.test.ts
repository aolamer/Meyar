import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ChooseInput,
  chooseFolder,
  chooseInstructionsSha256,
  cleanChoice,
  cleanScreensOf,
  type ElementFacts,
  NOT_AN_EXPLORATION,
  PACK_MISMATCH,
  type PackFacts,
} from "../src/ai/choose.js";
import type { ModelClient } from "../src/ai/client/client.js";
import { listProposals, readProposal } from "../src/ai/proposals.js";
import type { AiSettings } from "../src/ai/types.js";
import { writeWorklist } from "../src/ai/worklist.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { UNTRUSTED_NOTICE } from "../src/map/inspect.js";
import { parseWorklistFile } from "../src/report/ai-files.js";
import type { Candidate, Exploration } from "../src/report/explore-file.js";
import type { PathRecord } from "../src/run/path.js";
import { hostile, recorded, silent } from "./support/fake-model.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** The marks planted in the store's own text: none may reach a request (S17). */
const CANDIDATE_MARK = "CANDIDATE-TEXT-MARK";
const TITLE_MARK = "PAGE-TITLE-MARK";
const PAGE_TWO_TITLE = "PAGE-TWO-TITLE-MARK";
const HINT_MARK = "PAGE-HINT-MARK";
const ADDRESS_MARK = "shop.example.test";

const STARTED = "2026-12-10T09:00:00.000Z";
const FINISHED = "2026-12-10T09:04:00.000Z";

/** Distinct JPEG bytes for each photo, so a request's picture can be matched to its file. */
function photo(n: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 1, 2, 3]);
}

function digest(bytes: Uint8Array | undefined): string {
  return bytes === undefined ? "" : createHash("sha256").update(bytes).digest("hex");
}

function candidate(over: Partial<Candidate> & Pick<Candidate, "id">): Candidate {
  return {
    page: 1,
    page_name: "home",
    find: { role: "definition", after: "الإجمالي" },
    order: "role",
    text: `${CANDIDATE_MARK} total`,
    photo: null,
    hints: [HINT_MARK],
    verdict: "tie",
    why: null,
    ...over,
  };
}

/** Two elements with candidates: checkout.total (a tie, the second on a page after a contact), checkout.vat (chosen, one rejected). */
function exploration(): Exploration {
  const c1 = candidate({ id: "c1", photo: "evidence/screenshot-1.jpg", page: 1 });
  const c2 = candidate({
    id: "c2",
    page: 2,
    page_name: "checkout",
    find: { css: ".total" },
    order: "css",
    photo: "evidence/screenshot-2.jpg",
  });
  const c3 = candidate({
    id: "c3",
    find: { role: "definition", after: "VAT" },
    order: "after",
    photo: "evidence/screenshot-3.jpg",
    verdict: "chosen",
  });
  const c4 = candidate({
    id: "c4",
    find: { css: ".vat" },
    order: "css",
    photo: "evidence/screenshot-4.jpg",
    verdict: "rejected",
    why: "lower_order",
  });
  return {
    version: 1,
    notice: UNTRUSTED_NOTICE,
    meyar: { version: "0.9.0" },
    started: STARTED,
    finished: FINISHED,
    store: `https://${ADDRESS_MARK}/`,
    platform: "web",
    mode: "audit",
    stage: "live",
    pack: { id: "sa-commerce", version: "1.0.0" },
    preferences: {
      interests: { value: ["checkout"], source: "default" },
      languages: { value: ["ar"], source: "kept" },
      cart: { value: "no", source: "option" },
      pages: { value: 10, source: "default" },
      per_kind: { value: 2, source: "default" },
      max_minutes: { value: 5, source: "option" },
      first: { value: [], source: "default" },
      never: { value: ["/logout"], source: "kept" },
    },
    pages: [
      {
        n: 1,
        address: `https://${ADDRESS_MARK}/`,
        kind: "home",
        language: "ar",
        hints: [HINT_MARK],
        title: TITLE_MARK,
        screen: "evidence/screen-1.jpg",
        wall: null,
      },
      {
        n: 2,
        address: `https://${ADDRESS_MARK}/checkout`,
        kind: "checkout",
        language: "ar",
        hints: [],
        title: PAGE_TWO_TITLE,
        screen: "evidence/screen-2.jpg",
        wall: null,
      },
    ],
    skipped: { counts: {}, first: [] },
    walks: [],
    presses: { open: 2, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
    elements: [
      { element: "checkout.total", status: "tie", chosen: null, others: [c1, c2] },
      { element: "checkout.vat", status: "proposed", chosen: c3, others: [c4] },
      {
        element: "product.buy",
        status: "not_looked_for",
        chosen: null,
        others: [],
        why: "cart_not_allowed",
      },
    ],
    slots: { product: "/product/1" },
    journeys: { proposed: [], not_proposed: [] },
    findings: [],
    stopped_by: "done",
  };
}

/** The path record: the first page is before any contact detail; the second is after one was typed. */
function pathRecord(): PathRecord {
  return {
    version: "1.0",
    platform: "web",
    startedAt: STARTED,
    screens: [
      {
        id: "s1",
        scenario: "",
        page: "home",
        picture: "evidence/screen-1.jpg",
        size: null,
        contactTyped: false,
      },
      {
        id: "s2",
        scenario: "",
        page: "checkout",
        picture: "evidence/screen-2.jpg",
        size: null,
        contactTyped: true,
      },
    ],
    presses: [],
  };
}

/**
 * A walk's record: its screens are keyed by the step page names the walk gave (here "checkout"), and the second screen
 * is the one whose contact detail state the test sets.
 */
function walkRecord(contactTyped: boolean): PathRecord {
  return {
    version: "1.0",
    platform: "web",
    startedAt: STARTED,
    screens: [
      {
        id: "s1",
        scenario: "",
        page: "home",
        picture: "evidence/screen-1.jpg",
        size: null,
        contactTyped: false,
      },
      {
        id: "s2",
        scenario: "checkout-walk",
        page: "checkout",
        picture: "evidence/screen-2.jpg",
        size: null,
        contactTyped,
      },
    ],
    presses: [],
  };
}

/** An exploration folder with its photos, explore.json and (unless null) path.json. */
function explorationFolder(options: { record?: PathRecord | null } = {}): string {
  const dir = tempDir("meyar-choose-folder-");
  fs.mkdirSync(path.join(dir, "evidence"));
  for (const n of [1, 2, 3, 4]) {
    fs.writeFileSync(path.join(dir, "evidence", `screenshot-${n}.jpg`), photo(n));
  }
  fs.writeFileSync(path.join(dir, "explore.json"), `${JSON.stringify(exploration(), null, 2)}\n`);
  const record = options.record === undefined ? pathRecord() : options.record;
  if (record !== null) {
    fs.writeFileSync(path.join(dir, "path.json"), `${JSON.stringify(record, null, 2)}\n`);
  }
  return dir;
}

const PACK: PackFacts = {
  id: "sa-commerce",
  elements: new Map<string, ElementFacts>([
    ["checkout.total", { type: "money", titles: ["The total is shown"] }],
    ["checkout.vat", { type: "money", titles: ["The VAT is shown", "VAT is itemised"] }],
  ]),
};

const CHAT: AiSettings = {
  enabled: true,
  interface: "chat",
  model: "llava:13b",
  where: "local",
  baseUrl: "http://127.0.0.1:11434",
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

const AGENT: AiSettings = {
  ...CHAT,
  interface: "agent",
  model: "claude-code",
  where: "hosted",
  baseUrl: null,
};

const NOW = () => Date.parse("2026-12-10T09:00:00.000Z");

function input(
  folder: string,
  projectDir: string,
  client: ModelClient | null,
  over: Partial<ChooseInput> = {},
): ChooseInput {
  return {
    folder,
    pack: PACK,
    settings: CHAT,
    client,
    projectDir,
    cleanScreens: cleanScreensOf(pathRecord().screens),
    layerVersion: "0.1.0",
    now: NOW,
    ...over,
  };
}

describe("meyar ai choose: what a request holds (S17)", () => {
  it("asks one question per candidate photo, and no request holds page text", async () => {
    const model = recorded([{ answer: "yes" }, { answer: "no" }, { answer: "no" }]);
    const outcome = await chooseFolder(input(explorationFolder(), tempDir("meyar-proj-"), model));

    expect(outcome.kind).toBe("asked");
    // checkout.total's second candidate is after a contact, so three photos are asked in all.
    expect(model.calls.map((call) => digest(call.picture?.bytes))).toEqual([
      digest(photo(1)),
      digest(photo(3)),
      digest(photo(4)),
    ]);
    for (const call of model.calls) {
      const sent = `${call.system}\n${call.text}`;
      for (const mark of [CANDIDATE_MARK, TITLE_MARK, PAGE_TWO_TITLE, HINT_MARK, ADDRESS_MARK]) {
        expect(sent, mark).not.toContain(mark);
      }
    }
    expect(model.calls[0]?.text).toContain("Element: checkout.total");
    expect(model.calls[0]?.text).toContain("Type: money");
    expect(model.calls[0]?.text).toContain("Rules that need it: The total is shown");
  });

  it("never sends a photo taken after a contact detail was typed", async () => {
    const model = recorded([{ answer: "no" }, { answer: "no" }, { answer: "no" }]);
    const outcome = await chooseFolder(input(explorationFolder(), tempDir("meyar-proj-"), model));

    expect(outcome.kind).toBe("asked");
    if (outcome.kind !== "asked") return;
    expect(outcome.run.notListed).toEqual([
      { file: "evidence/screenshot-2.jpg", why: "contact_typed" },
    ]);
    const sent = model.calls.map((call) => digest(call.picture?.bytes));
    expect(sent).not.toContain(digest(photo(2)));
  });

  it("counts every photo as after a contact when path.json is missing", async () => {
    const model = recorded([{ answer: "yes" }]);
    const outcome = await chooseFolder(
      input(explorationFolder({ record: null }), tempDir("meyar-proj-"), model, {
        cleanScreens: new Set<string>(),
      }),
    );

    expect(outcome.kind).toBe("asked");
    expect(model.calls).toHaveLength(0);
    if (outcome.kind !== "asked") return;
    // The folder holds four candidate photos; with no record of the screens, not one is sent.
    expect(outcome.run.notListed.map((item) => item.why)).toEqual([
      "contact_typed",
      "contact_typed",
      "contact_typed",
      "contact_typed",
    ]);
  });

  it("the image cap applies, and the photos over it are left out", async () => {
    const model = recorded([{ answer: "no" }, { answer: "no" }]);
    const outcome = await chooseFolder(
      input(explorationFolder(), tempDir("meyar-proj-"), model, { maxImages: 2 }),
    );

    expect(model.calls).toHaveLength(2);
    if (outcome.kind !== "asked") throw new Error("the run should ask");
    expect(outcome.run.capReached).toBe("images");
    expect(outcome.run.notListed).toContainEqual({
      file: "evidence/screenshot-4.jpg",
      why: "cap",
    });
  });
});

describe("meyar ai choose: which screens a photo may come from", () => {
  it("sends a walk page's candidate photo when its screen was recorded with no contact typed", async () => {
    const model = recorded([
      { answer: "no" },
      { answer: "no" },
      { answer: "no" },
      { answer: "no" },
    ]);
    const outcome = await chooseFolder(
      input(explorationFolder({ record: walkRecord(false) }), tempDir("meyar-proj-"), model, {
        cleanScreens: cleanScreensOf(walkRecord(false).screens),
      }),
    );

    expect(outcome.kind).toBe("asked");
    if (outcome.kind !== "asked") return;
    expect(outcome.run.notListed).toEqual([]);
    // checkout.total's second candidate is on the walk's checkout page, so all four photos are asked.
    expect(model.calls.map((call) => digest(call.picture?.bytes))).toEqual([
      digest(photo(1)),
      digest(photo(2)),
      digest(photo(3)),
      digest(photo(4)),
    ]);
  });

  it("does not send a walk page's candidate photo when its screen was recorded with a contact typed", async () => {
    const model = recorded([{ answer: "no" }, { answer: "no" }, { answer: "no" }]);
    const outcome = await chooseFolder(
      input(explorationFolder({ record: walkRecord(true) }), tempDir("meyar-proj-"), model, {
        cleanScreens: cleanScreensOf(walkRecord(true).screens),
      }),
    );

    expect(outcome.kind).toBe("asked");
    if (outcome.kind !== "asked") return;
    expect(outcome.run.notListed).toEqual([
      { file: "evidence/screenshot-2.jpg", why: "contact_typed" },
    ]);
    expect(model.calls).toHaveLength(3);
    expect(model.calls.map((call) => digest(call.picture?.bytes))).not.toContain(digest(photo(2)));
  });

  it("a screen recorded both with and without a contact typed is not clean", () => {
    expect(
      cleanScreensOf([
        { picture: "evidence/screen-1.jpg", contactTyped: false },
        { picture: "evidence/screen-1.jpg", contactTyped: true },
        { picture: "evidence/screen-2.jpg", contactTyped: false },
        { picture: null, contactTyped: false },
      ]),
    ).toEqual(new Set(["evidence/screen-2.jpg"]));
  });
});

describe("meyar ai choose: the opinion", () => {
  it("exactly one yes gives an opinion, written as a map-element proposal naming the model", async () => {
    const projectDir = tempDir("meyar-proj-");
    const model = recorded([{ answer: "yes" }, { answer: "no" }, { answer: "no" }]);
    const outcome = await chooseFolder(input(explorationFolder(), projectDir, model));

    expect(outcome.kind).toBe("asked");
    if (outcome.kind !== "asked") return;
    expect(outcome.written).toEqual(["meyar-proposals/map-element-checkout-total-1.yaml"]);
    expect(outcome.exit).toBe(0);

    const proposal = await readProposal(projectDir, "map-element-checkout-total-1");
    expect(proposal?.kind).toBe("map-element");
    expect(proposal?.proposed_by).toMatchObject({
      model: "llava:13b",
      interface: "chat",
      on: "2026-12-10",
    });
    expect(proposal?.needs_map_entry).toEqual([]);
    expect(proposal?.payload).toMatchObject({
      element: "checkout.total",
      page: "home",
      code_choice: null,
      answers: [{ candidate: "c1", answer: "yes" }],
    });
    expect(proposal?.payload.find).toEqual({ role: "definition", after: "الإجمالي" });
    // checkout.vat had no yes, so only one proposal exists.
    expect(await listProposals(projectDir)).toHaveLength(1);
  });

  it("two yes or no yes gives no opinion", async () => {
    const twoYes = tempDir("meyar-proj-");
    const twoYesModel = recorded([{ answer: "no" }, { answer: "yes" }, { answer: "yes" }]);
    const twoYesOutcome = await chooseFolder(input(explorationFolder(), twoYes, twoYesModel));
    expect(twoYesOutcome.kind === "asked" && twoYesOutcome.written).toEqual([]);
    expect(await listProposals(twoYes)).toEqual([]);

    const none = tempDir("meyar-proj-");
    const noneModel = recorded([{ answer: "no" }, { answer: "no" }, { answer: "unsure" }]);
    const noneOutcome = await chooseFolder(input(explorationFolder(), none, noneModel));
    expect(noneOutcome.kind === "asked" && noneOutcome.written).toEqual([]);
    expect(await listProposals(none)).toEqual([]);
  });

  it("keeps the explorer's own choice beside the opinion", async () => {
    const projectDir = tempDir("meyar-proj-");
    const model = recorded([{ answer: "no" }, { answer: "yes" }, { answer: "no" }]);
    const outcome = await chooseFolder(input(explorationFolder(), projectDir, model));

    expect(outcome.kind === "asked" && outcome.written).toEqual([
      "meyar-proposals/map-element-checkout-vat-1.yaml",
    ]);
    const proposal = await readProposal(projectDir, "map-element-checkout-vat-1");
    expect(proposal?.payload.code_choice).toEqual({
      candidate: "c3",
      page: "home",
      find: { role: "definition", after: "VAT" },
    });
    expect(proposal?.payload.answers).toEqual([
      { candidate: "c3", photo_sha256: digest(photo(3)), answer: "yes" },
      { candidate: "c4", photo_sha256: digest(photo(4)), answer: "no" },
    ]);
    expect(proposal?.reason).toBe(
      "one candidate answered yes; 1 answered no, 0 unsure, 0 without a usable answer",
    );
  });
});

describe("meyar ai choose: answers that cannot be used", () => {
  it("a hostile model gives no opinion, and the run says so with exit 3", async () => {
    const projectDir = tempDir("meyar-proj-");
    const model = hostile();
    const outcome = await chooseFolder(input(explorationFolder(), projectDir, model));

    expect(model.calls).toHaveLength(3);
    expect(outcome.kind === "asked" && outcome.exit).toBe(3);
    expect(await listProposals(projectDir)).toEqual([]);
    for (const call of model.calls) {
      expect(`${call.system}\n${call.text}`).not.toContain(ADDRESS_MARK);
    }
  });

  it("a silent model that never answers yes or no gives no opinion", async () => {
    const projectDir = tempDir("meyar-proj-");
    const outcome = await chooseFolder(input(explorationFolder(), projectDir, silent()));

    expect(outcome.kind === "asked" && outcome.exit).toBe(3);
    expect(await listProposals(projectDir)).toEqual([]);
  });

  it("reads only the three words, and nothing else", () => {
    expect(cleanChoice({ answer: "yes" })).toBe("yes");
    expect(cleanChoice({ answer: "no" })).toBe("no");
    expect(cleanChoice({ answer: "unsure" })).toBe("unsure");
    expect(cleanChoice({ answer: "Yes" })).toBeNull();
    expect(cleanChoice({ answer: "maybe" })).toBeNull();
    expect(cleanChoice({ nothing_wrong: true, findings: [] })).toBeNull();
    expect(cleanChoice([{ answer: "yes" }])).toBeNull();
    expect(cleanChoice("yes")).toBeNull();
    expect(cleanChoice(null)).toBeNull();
  });
});

describe("meyar ai choose: a dry run and the agent route send nothing", () => {
  it("a plan lists the photos and writes nothing", async () => {
    const folder = explorationFolder();
    const projectDir = tempDir("meyar-proj-");
    const outcome = await chooseFolder(input(folder, projectDir, null));

    expect(outcome.kind).toBe("planned");
    if (outcome.kind !== "planned") return;
    expect(outcome.run.pictures.map((picture) => picture.ref.file)).toEqual([
      "evidence/screenshot-1.jpg",
      "evidence/screenshot-3.jpg",
      "evidence/screenshot-4.jpg",
    ]);
    expect(outcome.run.notListed).toEqual([
      { file: "evidence/screenshot-2.jpg", why: "contact_typed" },
    ]);
    expect(fs.existsSync(path.join(projectDir, "meyar-proposals"))).toBe(false);
    expect(fs.existsSync(path.join(folder, "ai"))).toBe(false);
  });

  it("the agent worklist carries each photo's question and the instructions' sha256", async () => {
    const folder = explorationFolder();
    const projectDir = tempDir("meyar-proj-");
    const outcome = await chooseFolder(input(folder, projectDir, null, { settings: AGENT }));
    if (outcome.kind !== "planned") throw new Error("the plan should list the photos");
    await writeWorklist(folder, outcome.worklist);

    const text = fs.readFileSync(path.join(folder, "ai", "worklist.json"), "utf8");
    const parsed = parseWorklistFile(text);
    expect(parsed?.model).toEqual({ interface: "agent", name: "claude-code", where: "hosted" });
    expect(parsed?.instructions.sha256).toBe(chooseInstructionsSha256());
    expect(parsed?.pictures.map((picture) => picture.file)).toEqual([
      "evidence/screenshot-1.jpg",
      "evidence/screenshot-3.jpg",
      "evidence/screenshot-4.jpg",
    ]);
    const questions = (JSON.parse(text) as { pictures: { question: string }[] }).pictures.map(
      (picture) => picture.question,
    );
    expect(questions[0]).toContain("Element: checkout.total");
    expect(questions[1]).toContain("Element: checkout.vat");
    for (const question of questions) {
      expect(question).not.toContain(CANDIDATE_MARK);
      expect(question).not.toContain(TITLE_MARK);
    }
  });

  it("a plan with a cap says so in the worklist", async () => {
    const folder = explorationFolder();
    const outcome = await chooseFolder(
      input(folder, tempDir("meyar-proj-"), null, { maxImages: 1 }),
    );
    if (outcome.kind !== "planned") throw new Error("the plan should list the photos");
    expect(outcome.worklist.capReached).toBe("images");
    expect(outcome.worklist.pictures).toHaveLength(1);
  });
});

describe("meyar ai choose: an exploration that cannot be used", () => {
  it("a folder with no explore.json is refused with the fixed sentence", async () => {
    const outcome = await chooseFolder(
      input(tempDir("meyar-empty-"), tempDir("meyar-proj-"), null),
    );
    expect(outcome).toEqual({ kind: "stopped", message: NOT_AN_EXPLORATION });
  });

  it("a config whose pack is not the exploration's pack is refused", async () => {
    const outcome = await chooseFolder(
      input(explorationFolder(), tempDir("meyar-proj-"), null, {
        pack: { id: "other-pack", elements: PACK.elements },
      }),
    );
    expect(outcome).toEqual({ kind: "stopped", message: PACK_MISMATCH });
  });
});

describe("meyar ai choose on the command line", () => {
  const CONFIG = [
    "version: 1",
    "mode: builder",
    "countries:",
    "  - SA",
    "packs:",
    "  - sa-commerce",
    "ai:",
    "  enabled: true",
    "  interface: agent",
    "  model: claude-code",
    "  where: hosted",
    "",
  ].join("\n");

  function configFile(): string {
    const file = path.join(tempDir("meyar-choose-config-"), "meyar.config.yaml");
    fs.writeFileSync(file, CONFIG);
    return file;
  }

  async function cli(
    argv: readonly string[],
    deps: MainDeps = {},
  ): Promise<{ code: number; out: string; err: string }> {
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
    const code = await main(argv, io, deps);
    return { code, out, err };
  }

  it("the agent route's dry run names the model and sends nothing", async () => {
    let made = 0;
    const deps: MainDeps = {
      makeAiClient: () => {
        made += 1;
        throw new Error("a dry run must not make a client");
      },
    };
    const folder = explorationFolder();
    const argv = ["ai", "choose", folder, "--config", configFile(), "--dry-run"];
    const result = await cli(argv, deps);

    expect(result.code).toBe(0);
    expect(result.out).toContain("Model: claude-code (agent, elsewhere)");
    expect(result.out).toContain("Would list 3 photos for the agent:");
    expect(result.out).toContain("Nothing was written. Nothing was sent.");
    expect(made).toBe(0);
    expect(fs.existsSync(path.join(folder, "ai"))).toBe(false);
  });

  it("the agent route writes the worklist into the folder and sends nothing", async () => {
    let made = 0;
    const folder = explorationFolder();
    const result = await cli(["ai", "choose", folder, "--config", configFile()], {
      makeAiClient: () => {
        made += 1;
        throw new Error("the agent route must not make a client");
      },
    });

    expect(result.code).toBe(0);
    expect(result.out).toContain("Photos listed for the agent: 3, left out: 1");
    expect(result.out).toContain("then run: meyar ai import");
    expect(made).toBe(0);
    expect(fs.existsSync(path.join(folder, "ai", "worklist.json"))).toBe(true);
  });

  it("the caps and the folder are checked before anything runs", async () => {
    const config = configFile();
    const bad = await cli(["ai", "choose", "somewhere", "--config", config, "--max-images", "0"]);
    expect(bad.code).toBe(2);
    expect(bad.err).toBe("--max-images must be a whole number from 1 to 500.\n");

    const none = await cli(["ai", "choose", "--config", config]);
    expect(none.code).toBe(2);
    expect(none.err).toBe("meyar ai choose takes one exploration folder. See meyar --help.\n");

    const dismissed = await cli(["ai", "choose", "x", "--config", config, "--dismissed", "d.yaml"]);
    expect(dismissed.err).toBe("meyar ai choose does not take --dismissed. See meyar --help.\n");
  });
});
