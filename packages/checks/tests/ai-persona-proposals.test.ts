import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { ModelClient } from "../src/ai/client/client.js";
import { suggestInstructions } from "../src/ai/instructions.js";
import type { ProjectView } from "../src/ai/project-view.js";
import {
  acceptProposal,
  type DraftContext,
  listProposals,
  PROPOSALS_DIR,
  type ProposalFile,
  type ProposedBy,
  personaProposal,
  readProposal,
  writeProposal,
} from "../src/ai/proposals.js";
import { MAX_SUGGESTED_PERSONAS, personaDraftsOf, suggestSchema } from "../src/ai/schema.js";
import { type SuggestInput, suggestJourneys } from "../src/ai/suggest.js";
import type { AiSettings } from "../src/ai/types.js";
import { approvePersonas } from "../src/personas/approve.js";
import { loadPersonas, requireApprovedPersona } from "../src/personas/load.js";
import { PERSONAS_FILE } from "../src/personas/schema.js";
import { SCREEN_PRESETS } from "../src/personas/screens.js";
import { broken, recorded } from "./support/fake-model.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-persona-proposals-"));
  created.push(dir);
  return dir;
}

const HEX = "0".repeat(64);

const PROPOSED_BY: ProposedBy = {
  model: "test-model",
  interface: "messages",
  on: "2026-12-07",
  from: { report: null, pictures: [] },
};

const SETTINGS: AiSettings = {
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

function view(over: Partial<ProjectView> = {}): ProjectView {
  return {
    platform: "web",
    profile: {
      countries: [],
      stage: null,
      flags: [],
      businessType: null,
      customerType: null,
      languages: [],
      paymentMethods: [],
      environment: null,
    },
    rules: [],
    pages: ["cart", "product", "search", "checkout"],
    elements: [],
    slots: { product: "/product/x", cart: "/cart" },
    journeys: [],
    journeyIds: [],
    personas: [],
    verbs: ["open", "search", "sort", "add_to_cart", "checkout", "fill_contact"],
    ...over,
  };
}

function ctx(v: ProjectView = view(), existing: string[] = []): DraftContext {
  return { view: v, proposedBy: PROPOSED_BY, existingProposalIds: new Set(existing) };
}

const PERSONA_KEYS = ["id", "title", "screen", "language", "text_size", "dark_mode"];

/** A persona draft in the shape the model's answer has: the six fields and a reason. */
function persona(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "small-phone-large-text",
    title: "Smallest phone, largest text",
    screen: "phone-small",
    language: "ar",
    text_size: "largest",
    dark_mode: false,
    reason: "Shows the cart on the smallest screen with the largest text",
    ...over,
  };
}

function fixture(
  draft: Record<string, unknown> = persona(),
  v: ProjectView = view(),
): ProposalFile {
  const result = personaProposal(draft, ctx(v));
  if (!result.ok) throw new Error(`fixture refused: ${result.why}`);
  return result.proposal;
}

function scenariosFile(dir: string): string {
  return path.join(dir, "meyar.scenarios.yaml");
}

function personasFile(dir: string): string {
  return path.join(dir, PERSONAS_FILE);
}

/** Every file under a folder, relative to it, so a test can say exactly what was written. */
function filesUnder(root: string, rel = ""): string[] {
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((entry) => {
    const next = rel === "" ? entry.name : `${rel}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(root, next) : [next];
  });
}

const OPEN_PRODUCT = { verb: "open", target: "product", page: "" };
const JOURNEY = {
  id: "cart-check",
  reason: "Check the cart total",
  steps: [
    OPEN_PRODUCT,
    { verb: "add_to_cart", target: "", page: "" },
    { verb: "checkout", target: "", page: "" },
  ],
};

function suggestInput(
  projectDir: string,
  client: ModelClient,
  over: Partial<SuggestInput> = {},
): SuggestInput {
  return {
    view: view(),
    settings: SETTINGS,
    client,
    projectDir,
    dryRun: false,
    layerVersion: "0.1.0",
    now: () => Date.parse("2026-12-07T06:02:11.000Z"),
    today: () => "2026-12-07",
    ...over,
  };
}

const CONTROL_OR_BIDI = /[\p{Cc}‪-‮⁦-⁩]/u;

describe("personaProposal: a persona draft is checked, and only its six fields and reason are read", () => {
  it("builds a persona proposal whose payload is exactly the six fields", () => {
    const result = personaProposal(persona(), ctx());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.kind).toBe("persona");
    expect(result.proposal.id).toBe("small-phone-large-text");
    expect(result.proposal.proposed_by).toEqual(PROPOSED_BY);
    expect(result.proposal.needs_map_entry).toEqual([]);
    expect(Object.keys(result.proposal.payload).sort()).toEqual([...PERSONA_KEYS].sort());
    expect(result.proposal.payload).toEqual({
      id: "small-phone-large-text",
      title: "Smallest phone, largest text",
      screen: "phone-small",
      language: "ar",
      text_size: "largest",
      dark_mode: false,
    });
    expect(result.proposal.reason).toBe(
      "Shows the cart on the smallest screen with the largest text",
    );
  });

  it("refuses a draft that is not an object as a bad persona", () => {
    expect(personaProposal(null, ctx())).toEqual({ ok: false, why: "bad_persona" });
    expect(personaProposal("phone", ctx())).toEqual({ ok: false, why: "bad_persona" });
    expect(personaProposal([persona()], ctx())).toEqual({ ok: false, why: "bad_persona" });
  });

  it("refuses a screen that is not a preset name, an explicit screen, a language, a text size or a dark mode that is not closed", () => {
    const bad: Record<string, unknown>[] = [
      { screen: "phone-xl" },
      { screen: { width: 360, height: 640, scale: 2 } },
      { screen: undefined },
      { language: "fr" },
      { text_size: "huge" },
      { dark_mode: "yes" },
      { dark_mode: undefined },
    ];
    for (const over of bad) {
      expect(personaProposal(persona(over), ctx()), JSON.stringify(over)).toEqual({
        ok: false,
        why: "bad_persona",
      });
    }
  });

  it("refuses an id that is not lower-case words joined by hyphens, or is too long, as a bad id", () => {
    const bad = ["a/b", "../x", "Phone", "phone_xl", "9phone", "a".repeat(61)];
    for (const id of bad) {
      expect(personaProposal(persona({ id }), ctx()), id).toEqual({ ok: false, why: "bad_id" });
    }
  });

  it("refuses an id of the personas file or of an existing proposal as already_exists", () => {
    const v = view({ personas: [{ id: "tablet-large" }] });
    expect(personaProposal(persona({ id: "tablet-large" }), ctx(v))).toEqual({
      ok: false,
      why: "already_exists",
    });
    expect(
      personaProposal(persona({ id: "taken-already" }), ctx(view(), ["taken-already"])),
    ).toEqual({ ok: false, why: "already_exists" });
  });

  it("copies none of the keys a draft is not allowed to set", () => {
    const result = personaProposal(
      persona({
        approved: { on: "2026-12-07", hash: `sha256:${HEX}` },
        hash: `sha256:${HEX}`,
        direction: "rtl",
        needs_map_entry: ["pages.evil"],
      }),
      ctx(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.proposal.payload).sort()).toEqual([...PERSONA_KEYS].sort());
    expect(JSON.stringify(result.proposal)).not.toContain("direction");
    expect(JSON.stringify(result.proposal)).not.toContain("approved");
    expect(result.proposal.needs_map_entry).toEqual([]);
  });

  it("cleans a hostile title and refuses one that is empty after cleaning or longer than 120 characters", () => {
    const result = personaProposal(
      persona({ title: "\u001b[31mSmall\u001b[0m‮ phone\nlarge text" }),
      ctx(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const title = result.proposal.payload.title;
    expect(typeof title).toBe("string");
    expect(String(title)).not.toMatch(CONTROL_OR_BIDI);
    expect(String(title)).toContain("phone");

    expect(personaProposal(persona({ title: "\u001b‮\n\t" }), ctx())).toEqual({
      ok: false,
      why: "bad_text",
    });
    expect(personaProposal(persona({ title: "x".repeat(121) }), ctx())).toEqual({
      ok: false,
      why: "bad_text",
    });
    expect(personaProposal(persona({ title: 7 }), ctx())).toEqual({
      ok: false,
      why: "bad_text",
    });
  });

  it("gives a hostile reason as one cleaned string, and refuses an empty one as no reason", () => {
    const result = personaProposal(
      persona({ reason: "Checks\u001b[2J the cart\n‮on a small phone" }),
      ctx(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(typeof result.proposal.reason).toBe("string");
    expect(result.proposal.reason).not.toMatch(CONTROL_OR_BIDI);
    expect(result.proposal.reason).toContain("the cart");
    expect(Object.keys(result.proposal.payload)).not.toContain("reason");

    expect(personaProposal(persona({ reason: "   " }), ctx())).toEqual({
      ok: false,
      why: "no_reason",
    });
    expect(personaProposal(persona({ reason: undefined }), ctx())).toEqual({
      ok: false,
      why: "no_reason",
    });
  });

  it("checks the id first, then the reason and title, then the fields", () => {
    expect(personaProposal(persona({ id: "BAD/ID", reason: "" }), ctx())).toEqual({
      ok: false,
      why: "bad_id",
    });
    expect(personaProposal(persona({ reason: "", screen: "phone-xl" }), ctx())).toEqual({
      ok: false,
      why: "no_reason",
    });
    expect(personaProposal(persona({ screen: "phone-xl", title: "" }), ctx())).toEqual({
      ok: false,
      why: "bad_text",
    });
  });
});

describe("writeProposal and listProposals with a persona", () => {
  it("writes a persona proposal to the proposals folder and reads it back as kind persona", async () => {
    const dir = folder();
    const proposal = fixture();
    expect(await writeProposal(dir, proposal)).toBe(`${PROPOSALS_DIR}/small-phone-large-text.yaml`);
    const back = await readProposal(dir, "small-phone-large-text");
    expect(back?.kind).toBe("persona");
    expect(back?.payload).toEqual(proposal.payload);
    const listed = await listProposals(dir);
    expect(listed).toEqual([
      expect.objectContaining({ id: "small-phone-large-text", kind: "persona", valid: true }),
    ]);
  });

  it("refuses to write a persona proposal whose id is not a proposal id", async () => {
    const dir = folder();
    await expect(writeProposal(dir, { ...fixture(), id: "a/b" })).rejects.toThrow();
    await expect(writeProposal(dir, { ...fixture(), id: "../x" })).rejects.toThrow();
    await expect(writeProposal(dir, { ...fixture(), id: "a".repeat(61) })).rejects.toThrow();
    expect(filesUnder(dir)).toEqual([]);
  });
});

describe("acceptProposal for a persona: the personas file gets it unapproved", () => {
  it("creates the personas file with version 1 when it is absent", async () => {
    const dir = folder();
    await writeProposal(dir, fixture());
    const result = await acceptProposal({
      projectDir: dir,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result).toEqual({ ok: true, id: "small-phone-large-text", file: PERSONAS_FILE });
    const parsed = parse(fs.readFileSync(personasFile(dir), "utf8")) as Record<string, unknown>;
    expect(parsed.version).toBe(1);
    expect(parsed.personas).toEqual([
      {
        id: "small-phone-large-text",
        title: "Smallest phone, largest text",
        screen: "phone-small",
        language: "ar",
        text_size: "largest",
        dark_mode: false,
      },
    ]);
    expect(fs.existsSync(scenariosFile(dir))).toBe(false);
  });

  it("appends to an existing file and keeps its comment and its first persona byte for byte", async () => {
    const dir = folder();
    const original = [
      "# My personas. Keep this comment.",
      "version: 1",
      "personas:",
      "  - id: first-one",
      "    title: First",
      "    screen: phone",
      "    language: en",
      "    text_size: normal",
      "    dark_mode: true",
      "",
    ].join("\n");
    fs.writeFileSync(personasFile(dir), original);
    await writeProposal(dir, fixture());
    const result = await acceptProposal({
      projectDir: dir,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result.ok).toBe(true);
    const text = fs.readFileSync(personasFile(dir), "utf8");
    expect(text).toContain("# My personas. Keep this comment.");
    expect(text).toContain(
      "  - id: first-one\n    title: First\n    screen: phone\n    language: en\n    text_size: normal\n    dark_mode: true\n",
    );
    const parsed = parse(text) as { personas: { id: string }[] };
    expect(parsed.personas.map((item) => item.id)).toEqual(["first-one", "small-phone-large-text"]);
  });

  it("refuses an id already in the personas file or in the view, and writes nothing", async () => {
    const dir = folder();
    const original =
      "version: 1\npersonas:\n  - id: first-one\n    title: First\n    screen: phone\n    language: en\n    text_size: normal\n    dark_mode: true\n";
    fs.writeFileSync(personasFile(dir), original);
    await writeProposal(dir, fixture({ ...persona(), id: "first-one" }));
    expect(
      await acceptProposal({
        projectDir: dir,
        id: "first-one",
        scenariosFile: scenariosFile(dir),
        view: view(),
      }),
    ).toEqual({ ok: false, why: "already_in_personas" });
    expect(fs.readFileSync(personasFile(dir), "utf8")).toBe(original);

    await writeProposal(dir, fixture());
    expect(
      await acceptProposal({
        projectDir: dir,
        id: "small-phone-large-text",
        scenariosFile: scenariosFile(dir),
        view: view({ personas: [{ id: "small-phone-large-text" }] }),
      }),
    ).toEqual({ ok: false, why: "already_in_personas" });
  });

  it("drops an approved key that was edited into the payload by hand", async () => {
    const dir = folder();
    const proposal = fixture();
    await writeProposal(dir, {
      ...proposal,
      payload: { ...proposal.payload, approved: { on: "2026-12-07", hash: `sha256:${HEX}` } },
    });
    const result = await acceptProposal({
      projectDir: dir,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result.ok).toBe(true);
    const text = fs.readFileSync(personasFile(dir), "utf8");
    expect(text).not.toContain("approved");
    expect(text).not.toContain(HEX);
    const personas = loadPersonas(personasFile(dir));
    expect(personas.map((item) => item.approval)).toEqual([null]);
  });

  it("refuses a payload whose id is not the proposal's id, and writes nothing", async () => {
    const dir = folder();
    const proposal = fixture();
    await writeProposal(dir, { ...proposal, payload: { ...proposal.payload, id: "another-name" } });
    const result = await acceptProposal({
      projectDir: dir,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result).toEqual({ ok: false, why: "invalid" });
    expect(fs.existsSync(personasFile(dir))).toBe(false);
  });

  it("cleans a title edited by hand again, and refuses one that is empty after cleaning", async () => {
    const dir = folder();
    const proposal = fixture();
    await writeProposal(dir, {
      ...proposal,
      payload: { ...proposal.payload, title: "Small \u001b[31m phone \u202e" },
    });
    const accepted = await acceptProposal({
      projectDir: dir,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(accepted.ok).toBe(true);
    const text = fs.readFileSync(personasFile(dir), "utf8");
    expect(text).not.toContain("\u001b");
    expect(text).not.toContain("\u202e");

    const other = folder();
    await writeProposal(other, {
      ...proposal,
      payload: { ...proposal.payload, title: "\u001b\u202e" },
    });
    const refused = await acceptProposal({
      projectDir: other,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(other),
      view: view(),
    });
    expect(refused).toEqual({ ok: false, why: "invalid" });
    expect(fs.existsSync(personasFile(other))).toBe(false);
  });

  it("refuses a hand-edited payload that the personas code would not take, as invalid, and writes nothing", async () => {
    const dir = folder();
    const proposal = fixture();
    await writeProposal(dir, {
      ...proposal,
      payload: { ...proposal.payload, screen: { width: 360, height: 640, scale: 2 } },
    });
    expect(
      await acceptProposal({
        projectDir: dir,
        id: "small-phone-large-text",
        scenariosFile: scenariosFile(dir),
        view: view(),
      }),
    ).toEqual({ ok: false, why: "invalid" });
    expect(fs.existsSync(personasFile(dir))).toBe(false);
  });

  it("is refused by requireApprovedPersona until a reviewer approves it, then accepted", async () => {
    const dir = folder();
    await writeProposal(dir, fixture());
    await acceptProposal({
      projectDir: dir,
      id: "small-phone-large-text",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    const file = personasFile(dir);
    expect(() =>
      requireApprovedPersona(loadPersonas(file), "small-phone-large-text", file),
    ).toThrow(/not approved/u);

    await approvePersonas(file, ["small-phone-large-text"], "2026-12-07");
    const persona = requireApprovedPersona(loadPersonas(file), "small-phone-large-text", file);
    expect(persona.id).toBe("small-phone-large-text");
    expect(persona.approval?.on).toBe("2026-12-07");
  });
});

describe("the schema, the answer and the instructions", () => {
  it("requires personas next to journeys, and its persona screen is exactly the preset names", () => {
    const schema = suggestSchema(["open"]);
    expect(schema.required).toEqual(["journeys", "personas"]);
    const personas = (schema.properties as Record<string, Record<string, unknown>>).personas;
    expect(personas?.type).toBe("array");
    const item = personas?.items as Record<string, unknown>;
    expect(item.additionalProperties).toBe(false);
    expect(item.required).toEqual([
      "id",
      "title",
      "screen",
      "language",
      "text_size",
      "dark_mode",
      "reason",
    ]);
    const props = item.properties as Record<string, Record<string, unknown>>;
    expect(props.screen?.enum).toEqual(Object.keys(SCREEN_PRESETS));
    expect(props.language?.enum).toEqual(["ar", "en"]);
    expect(props.text_size?.enum).toEqual(["small", "normal", "large", "largest"]);
    expect(props.dark_mode?.type).toBe("boolean");
  });

  it("returns at most three persona drafts, none for an answer without a personas list, and never throws", () => {
    expect(personaDraftsOf(null)).toEqual([]);
    expect(personaDraftsOf({ journeys: [JOURNEY] })).toEqual([]);
    expect(personaDraftsOf({ personas: "x" })).toEqual([]);
    const four = Array.from({ length: 4 }, (_, i) => persona({ id: `p-${i}` }));
    expect(MAX_SUGGESTED_PERSONAS).toBe(3);
    expect(personaDraftsOf({ personas: four })).toEqual(four.slice(0, 3));
    const hostile = {
      get personas(): unknown {
        throw new Error("a getter that throws");
      },
    };
    expect(personaDraftsOf(hostile)).toEqual([]);
  });

  it("tells the model that a persona is a set of test conditions, not a person, and at most three", () => {
    const text = suggestInstructions();
    expect(text).toContain("test conditions");
    expect(text).toContain("not a person");
    expect(text).toContain("at most three");
  });
});

describe("suggestJourneys with persona drafts", () => {
  const GOOD = persona();
  const BAD = persona({ id: "huge-phone", screen: "phone-xl", title: "Huge phone" });

  it("writes one journey and one valid persona, counts the bad persona, and names no persona in analysis.json", async () => {
    const dir = folder();
    const client = recorded([{ journeys: [JOURNEY], personas: [GOOD, BAD] }]);
    const outcome = await suggestJourneys(suggestInput(dir, client));
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.written.sort()).toEqual([
      `${PROPOSALS_DIR}/cart-check.yaml`,
      `${PROPOSALS_DIR}/small-phone-large-text.yaml`,
    ]);
    expect(outcome.dropped).toEqual([{ id: "huge-phone", why: "bad_persona" }]);
    expect(outcome.exit).toBe(0);

    const analysis = fs.readFileSync(path.join(dir, PROPOSALS_DIR, "analysis.json"), "utf8");
    expect(JSON.parse(analysis).proposals).toEqual({
      written: 2,
      dropped: { bad_persona: 1 },
    });
    expect(analysis).not.toContain(GOOD.title as string);
    expect(analysis).not.toContain(GOOD.reason as string);
    expect(analysis).not.toContain("Huge phone");
    expect(analysis).not.toContain("phone-xl");

    const back = await readProposal(dir, "small-phone-large-text");
    expect(back?.kind).toBe("persona");
  });

  it("still uses an old answer that has only journeys", async () => {
    const dir = folder();
    const outcome = await suggestJourneys(suggestInput(dir, recorded([{ journeys: [JOURNEY] }])));
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.written).toEqual([`${PROPOSALS_DIR}/cart-check.yaml`]);
    expect(outcome.exit).toBe(0);
  });

  it("uses an answer with only personas, and refuses an answer with neither list", async () => {
    const dir = folder();
    const outcome = await suggestJourneys(suggestInput(dir, recorded([{ personas: [GOOD] }])));
    expect(outcome.kind === "done" && outcome.written).toEqual([
      `${PROPOSALS_DIR}/small-phone-large-text.yaml`,
    ]);

    const other = folder();
    const unusable = await suggestJourneys(suggestInput(other, broken("shape")));
    expect(unusable.kind === "done" && unusable.exit).toBe(3);
  });

  it("judges a persona id taken earlier in the same call as existing", async () => {
    const dir = folder();
    const twice = await suggestJourneys(
      suggestInput(
        dir,
        recorded([{ journeys: [], personas: [GOOD, { ...GOOD, title: "Again" }] }]),
      ),
    );
    expect(twice.kind === "done" && twice.written).toEqual([
      `${PROPOSALS_DIR}/small-phone-large-text.yaml`,
    ]);
    expect(twice.kind === "done" && twice.dropped).toEqual([
      { id: "small-phone-large-text", why: "already_exists" },
    ]);
  });

  it("leaves only proposal files in the tree after hostile persona drafts, and the personas file after accept", async () => {
    const dir = folder();
    const hostile = [
      persona({ id: "bad/one", title: "\u001b[31m" }),
      persona({ id: "good-two", approved: { on: "2026-12-07", hash: `sha256:${HEX}` } }),
      persona({ id: "good-three", screen: { width: 1, height: 1, scale: 1 } }),
    ];
    const outcome = await suggestJourneys(
      suggestInput(dir, recorded([{ journeys: [], personas: hostile }])),
    );
    expect(outcome.kind).toBe("done");
    for (const rel of filesUnder(dir)) {
      expect(rel.startsWith(`${PROPOSALS_DIR}/`), rel).toBe(true);
      expect(rel.endsWith(".yaml") || rel.endsWith("analysis.json"), rel).toBe(true);
    }

    await acceptProposal({
      projectDir: dir,
      id: "good-two",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    const after = filesUnder(dir).sort();
    expect(after).toEqual(
      [`${PROPOSALS_DIR}/analysis.json`, `${PROPOSALS_DIR}/good-two.yaml`, PERSONAS_FILE].sort(),
    );
  });
});

describe("the persona proposal is judged by the same code a run uses", () => {
  it("accepts a valid persona from every preset name", () => {
    for (const screen of Object.keys(SCREEN_PRESETS)) {
      const result = personaProposal(persona({ id: `screen-${screen}`, screen }), ctx());
      expect(result.ok, screen).toBe(true);
    }
  });
});
