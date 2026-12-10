import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ChooseInput,
  chooseFolder,
  cleanScreensOf,
  type PackFacts,
} from "../src/ai/choose.js";
import { importAnswers } from "../src/ai/import.js";
import { readProposal } from "../src/ai/proposals.js";
import type { AiSettings } from "../src/ai/types.js";
import { writeWorklist } from "../src/ai/worklist.js";
import { UNTRUSTED_NOTICE } from "../src/map/inspect.js";
import type { Candidate, Exploration } from "../src/report/explore-file.js";
import type { PathRecord } from "../src/run/path.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

const STARTED = "2026-12-10T09:00:00.000Z";
const FINISHED = "2026-12-10T09:04:00.000Z";
const NOW = () => Date.parse("2026-12-10T09:00:00.000Z");

/** Distinct JPEG bytes for each photo, so a changed picture shows as a changed sha256. */
function photo(n: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 1, 2, 3]);
}

function candidate(over: Partial<Candidate> & Pick<Candidate, "id">): Candidate {
  return {
    page: 1,
    page_name: "home",
    find: { role: "definition", after: "الإجمالي" },
    order: "role",
    text: "a total",
    photo: null,
    hints: [],
    verdict: "tie",
    why: null,
    ...over,
  };
}

/** checkout.total: a tie of two, the second on a page after a contact; checkout.vat: c3 chosen, c4 rejected. */
function exploration(): Exploration {
  return {
    version: 1,
    notice: UNTRUSTED_NOTICE,
    meyar: { version: "0.9.0" },
    started: STARTED,
    finished: FINISHED,
    store: "https://shop.example.test/",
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
        address: "https://shop.example.test/",
        kind: "home",
        language: "ar",
        hints: [],
        title: "home",
        screen: "evidence/screen-1.jpg",
        wall: null,
      },
      {
        n: 2,
        address: "https://shop.example.test/checkout",
        kind: "checkout",
        language: "ar",
        hints: [],
        title: "checkout",
        screen: "evidence/screen-2.jpg",
        wall: null,
      },
    ],
    skipped: { counts: {}, first: [] },
    walks: [],
    presses: { open: 2, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
    elements: [
      {
        element: "checkout.total",
        status: "tie",
        chosen: null,
        others: [
          candidate({ id: "c1", photo: "evidence/screenshot-1.jpg" }),
          candidate({
            id: "c2",
            page: 2,
            page_name: "checkout",
            find: { css: ".total" },
            order: "css",
            photo: "evidence/screenshot-2.jpg",
          }),
        ],
      },
      {
        element: "checkout.vat",
        status: "proposed",
        chosen: candidate({
          id: "c3",
          find: { role: "definition", after: "VAT" },
          order: "after",
          photo: "evidence/screenshot-3.jpg",
          verdict: "chosen",
        }),
        others: [
          candidate({
            id: "c4",
            find: { css: ".vat" },
            order: "css",
            photo: "evidence/screenshot-4.jpg",
            verdict: "rejected",
            why: "lower_order",
          }),
        ],
      },
    ],
    slots: { product: "/product/1" },
    journeys: { proposed: [], not_proposed: [] },
    findings: [],
    stopped_by: "done",
  };
}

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

const PACK: PackFacts = {
  id: "sa-commerce",
  elements: new Map([
    ["checkout.total", { type: "money", titles: ["The total is shown"] }],
    ["checkout.vat", { type: "money", titles: ["The VAT is shown"] }],
  ]),
};

const AGENT: AiSettings = {
  enabled: true,
  interface: "agent",
  model: "claude-code",
  where: "hosted",
  baseUrl: null,
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

/** An exploration folder with its photos, explore.json and path.json. */
function explorationFolder(): string {
  const dir = tempDir("meyar-import-explore-");
  fs.mkdirSync(path.join(dir, "evidence"));
  for (const n of [1, 2, 3, 4]) {
    fs.writeFileSync(path.join(dir, "evidence", `screenshot-${n}.jpg`), photo(n));
  }
  fs.writeFileSync(path.join(dir, "explore.json"), `${JSON.stringify(exploration(), null, 2)}\n`);
  fs.writeFileSync(path.join(dir, "path.json"), `${JSON.stringify(pathRecord(), null, 2)}\n`);
  return dir;
}

/** Plans the exploration as the agent route does, and writes its worklist into the folder. */
async function prepare(folder: string): Promise<void> {
  const input: ChooseInput = {
    folder,
    pack: PACK,
    settings: AGENT,
    client: null,
    projectDir: tempDir("meyar-import-plan-"),
    cleanScreens: cleanScreensOf(pathRecord().screens),
    layerVersion: "0.1.0",
    now: NOW,
  };
  const planned = await chooseFolder(input);
  if (planned.kind !== "planned") throw new Error("the plan should list the photos");
  await writeWorklist(folder, planned.worklist);
}

function answers(folder: string, entries: readonly { file: string; answer: unknown }[]): void {
  fs.mkdirSync(path.join(folder, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(folder, "ai", "answers.json"),
    `${JSON.stringify({ version: "1.0", answers: entries }, null, 2)}\n`,
  );
}

function importFor(folder: string, projectDir: string, over: { settings?: AiSettings } = {}) {
  return importAnswers({
    reportDir: folder,
    settings: over.settings ?? AGENT,
    layerVersion: "0.1.0",
    dismissed: [],
    projectDir,
    cleanScreens: cleanScreensOf(pathRecord().screens),
    now: NOW,
  });
}

describe("meyar ai import on an exploration folder: the same checks as a report's", () => {
  it("imports the answers and writes the opinion as a map-element proposal", async () => {
    const folder = explorationFolder();
    const projectDir = tempDir("meyar-import-project-");
    await prepare(folder);
    answers(folder, [
      { file: "evidence/screenshot-1.jpg", answer: { answer: "yes" } },
      { file: "evidence/screenshot-3.jpg", answer: { answer: "no" } },
      { file: "evidence/screenshot-4.jpg", answer: { answer: "no" } },
    ]);

    const outcome = await importFor(folder, projectDir);

    expect(outcome.kind).toBe("exploration");
    if (outcome.kind !== "exploration") return;
    expect(outcome.exit).toBe(0);
    expect(outcome.read).toBe(3);
    expect(outcome.answersUnusable).toBe(0);
    expect(outcome.written).toEqual(["meyar-proposals/map-element-checkout-total-1.yaml"]);
    expect(outcome.model).toMatchObject({ name: "claude-code", interface: "agent" });

    const proposal = await readProposal(projectDir, "map-element-checkout-total-1");
    expect(proposal?.proposed_by).toMatchObject({ interface: "agent", model: "claude-code" });
    expect(proposal?.payload).toMatchObject({
      element: "checkout.total",
      code_choice: null,
      answers: [{ candidate: "c1", answer: "yes" }],
    });
  });

  it("drops an answer for a photo whose bytes changed since the worklist was made", async () => {
    const folder = explorationFolder();
    const projectDir = tempDir("meyar-import-project-");
    await prepare(folder);
    fs.writeFileSync(path.join(folder, "evidence", "screenshot-1.jpg"), photo(99));
    answers(folder, [{ file: "evidence/screenshot-1.jpg", answer: { answer: "yes" } }]);

    const outcome = await importFor(folder, projectDir);

    expect(outcome.kind === "exploration" && outcome.drops.changedPicture).toBe(1);
    expect(outcome.kind === "exploration" && outcome.written).toEqual([]);
    expect(outcome.kind === "exploration" && outcome.exit).toBe(3);
  });

  it("drops a name not on the list, a photo after a contact, and a repeat (the first answer wins)", async () => {
    const folder = explorationFolder();
    const projectDir = tempDir("meyar-import-project-");
    await prepare(folder);
    answers(folder, [
      { file: "evidence/screenshot-2.jpg", answer: { answer: "yes" } },
      { file: "evidence/screenshot-9.jpg", answer: { answer: "yes" } },
      { file: "evidence/screenshot-1.jpg", answer: { answer: "yes" } },
      { file: "evidence/screenshot-1.jpg", answer: { answer: "no" } },
    ]);

    const outcome = await importFor(folder, projectDir);

    expect(outcome.kind).toBe("exploration");
    if (outcome.kind !== "exploration") return;
    expect(outcome.drops).toEqual({
      notOnList: 2,
      forLeftOutPictures: 1,
      duplicate: 1,
      changedPicture: 0,
    });
    expect(outcome.written).toEqual(["meyar-proposals/map-element-checkout-total-1.yaml"]);
  });

  it("counts an answer that is not one of the three words as unusable, and writes nothing", async () => {
    const folder = explorationFolder();
    const projectDir = tempDir("meyar-import-project-");
    await prepare(folder);
    answers(folder, [{ file: "evidence/screenshot-1.jpg", answer: { answer: "maybe" } }]);

    const outcome = await importFor(folder, projectDir);

    expect(outcome.kind).toBe("exploration");
    if (outcome.kind !== "exploration") return;
    expect(outcome.answersUnusable).toBe(1);
    expect(outcome.exit).toBe(3);
    expect(outcome.written).toEqual([]);
  });

  it("refuses a worklist whose instructions were changed", async () => {
    const folder = explorationFolder();
    await prepare(folder);
    const file = path.join(folder, "ai", "worklist.json");
    const worklist = JSON.parse(fs.readFileSync(file, "utf8")) as {
      instructions: { sha256: string };
    };
    worklist.instructions.sha256 = "0".repeat(64);
    fs.writeFileSync(file, JSON.stringify(worklist));
    answers(folder, [{ file: "evidence/screenshot-1.jpg", answer: { answer: "yes" } }]);

    const outcome = await importFor(folder, tempDir("meyar-import-project-"));

    expect(outcome).toEqual({
      kind: "stopped",
      why: "instructions_changed",
      message: "the instructions changed since the worklist was made: run meyar ai choose again",
    });
  });

  it("refuses a model other than the one the worklist was made for", async () => {
    const folder = explorationFolder();
    await prepare(folder);
    answers(folder, [{ file: "evidence/screenshot-1.jpg", answer: { answer: "yes" } }]);

    const outcome = await importFor(folder, tempDir("meyar-import-project-"), {
      settings: { ...AGENT, model: "another-model" },
    });

    expect(outcome.kind === "stopped" && outcome.why).toBe("model_mismatch");
  });

  it("says to run meyar ai choose when there is no worklist, and when there are no answers", async () => {
    const folder = explorationFolder();
    const noWorklist = await importFor(folder, tempDir("meyar-import-project-"));
    expect(noWorklist).toEqual({
      kind: "stopped",
      why: "no_worklist",
      message: "no ai/worklist.json: run meyar ai choose first",
    });

    await prepare(folder);
    const noAnswers = await importFor(folder, tempDir("meyar-import-project-"));
    expect(noAnswers).toEqual({
      kind: "stopped",
      why: "no_answers",
      message: "no ai/answers.json: ask your agent to write it",
    });
  });

  it("refuses an exploration file that cannot be read", async () => {
    const folder = explorationFolder();
    await prepare(folder);
    fs.writeFileSync(path.join(folder, "explore.json"), "{}");
    answers(folder, [{ file: "evidence/screenshot-1.jpg", answer: { answer: "yes" } }]);

    const outcome = await importFor(folder, tempDir("meyar-import-project-"));

    expect(outcome.kind === "stopped" && outcome.why).toBe("not_an_exploration");
  });
});
