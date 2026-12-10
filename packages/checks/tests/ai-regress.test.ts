import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import type { ModelClient } from "../src/ai/client/client.js";
import { regressInstructions, regressInstructionsSha256 } from "../src/ai/instructions.js";
import type { ProjectView } from "../src/ai/project-view.js";
import { acceptProposal, PROPOSALS_DIR, readProposal, writeProposal } from "../src/ai/proposals.js";
import {
  type DefinedElement,
  type RegressInput,
  type RegressTarget,
  regressCheck,
  regressRequest,
} from "../src/ai/regress.js";
import { regressSchema } from "../src/ai/schema.js";
import { ANALYSIS_FILE, parseAnalysisFile } from "../src/ai/suggest.js";
import type { AiSettings } from "../src/ai/types.js";
import { contentHash } from "../src/approval/stamp.js";
import { type LoadedPack, loadRuleText } from "../src/pack/load.js";
import { withProjectRules } from "../src/pack/overlay.js";
import { broken, recorded } from "./support/fake-model.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-regress-"));
  created.push(dir);
  return dir;
}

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

const NOW = () => Date.parse("2026-12-07T06:02:11.000Z");
const TODAY = () => "2026-12-07";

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
    pages: ["cart", "product"],
    elements: [{ id: "layout.page", page: "product", type: "layout" }],
    slots: { product: "/product/x", cart: "/cart" },
    journeys: [{ id: "open-cart", steps: [{ verb: "open", target: "cart", page: "cart" }] }],
    journeyIds: ["open-cart"],
    personas: [],
    verbs: ["open", "add_to_cart"],
    ...over,
  };
}

const DEFINED = new Map<string, DefinedElement>([
  ["layout.page", { type: "layout", many: false }],
  ["product.price", { type: "money", many: false }],
]);

const TARGET: RegressTarget = {
  from: "finding f-SRCMARK",
  category: "layout_breaks",
  page: "product",
  note: "The title is cut off",
  report: "reports/RUNMARK.json",
  picture: "evidence/PICMARK.png",
};

const CHECK = {
  id: "title-clipped",
  title_en: "The product title is not cut off",
  title_ar: "عنوان المنتج غير مقطوع",
  severity: "advice",
  element: "layout.page",
  measure: "clipped",
  expect_kind: "equals",
  expect_value: 0,
  reason: "The product title is cut off in the correct app",
};

const NO_JOURNEY = { id: "", reason: "", steps: [] };

function coverable(check: unknown = CHECK, journey: unknown = NO_JOURNEY): Record<string, unknown> {
  return { coverable: true, missing_measurement: "", check, journey };
}

const NOT_COVERABLE = {
  coverable: false,
  missing_measurement: "the width of the text box in pixels",
  check: CHECK,
  journey: NO_JOURNEY,
};

function input(
  projectDir: string,
  client: ModelClient,
  over: Partial<RegressInput> = {},
): RegressInput {
  return {
    view: view(),
    defined: DEFINED,
    constants: new Map(),
    target: TARGET,
    settings: SETTINGS,
    client,
    projectDir,
    dryRun: false,
    layerVersion: "0.1.0",
    now: NOW,
    today: TODAY,
    ...over,
  };
}

function treeOf(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(root)) return out;
  const walk = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const next = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(next);
      else out[next] = fs.readFileSync(path.join(root, next), "utf8");
    }
  };
  walk("");
  return out;
}

function readAnalysis(projectDir: string) {
  const parsed = parseAnalysisFile(
    fs.readFileSync(path.join(projectDir, PROPOSALS_DIR, ANALYSIS_FILE), "utf8"),
  );
  expect(parsed).not.toBeNull();
  return parsed;
}

function ruleLoader(text: string) {
  return loadRuleText(
    "meyar-rules/rules/regress.title-clipped.yaml",
    text,
    new Map([
      ["layout.page", { type: "layout" as const }],
      ["product.price", { type: "money" as const }],
    ]),
    new Map(),
    "project",
  );
}

describe("regressRequest: the text is built from the view, the defined elements and the target only", () => {
  it("builds the exact text", () => {
    const request = regressRequest({ view: view(), defined: DEFINED, target: TARGET });
    expect(request.text).toBe(
      [
        "Profile:",
        "- countries: -",
        "- stage: -",
        "- flags: -",
        "- business type: -",
        "- customer type: -",
        "- languages: -",
        "- payment methods: -",
        "- environment: -",
        "Rules:",
        "-",
        "Pages:",
        "- cart",
        "- product",
        "Elements:",
        "- layout.page (product, layout)",
        "Approved journeys:",
        "- open-cart: open cart cart",
        "Personas:",
        "-",
        "Verbs:",
        "- open, add_to_cart",
        "Bug:",
        "- category: layout_breaks",
        "- page: product",
        "Elements the map has on that page:",
        "- layout.page (layout)",
        "Elements the rules may use:",
        "- layout.page (layout, mapped): direction, overflow, clipped, present",
        "- product.price (money, not mapped): value, order, present",
        "Reached by an approved journey: no",
        "Developer's note:",
        "- The title is cut off",
        "Propose one check for this bug, or say it cannot be covered.",
      ].join("\n"),
    );
    expect(request.counts).toEqual({ rules: 0, pages: 2, elements: 1, journeys: 1, personas: 0 });
  });

  it("never holds a finding's source, a slot path, a report or a picture", () => {
    const busy = view({
      slots: { product: "/product/SLOTMARK", cart: "/cart" },
      rules: [{ id: "cart-total", title: "The total is right" }],
    });
    const text = regressRequest({ view: busy, defined: DEFINED, target: TARGET }).text;
    for (const marker of ["SRCMARK", "SLOTMARK", "RUNMARK", "PICMARK", "reports/", "evidence/"]) {
      expect(text).not.toContain(marker);
    }
  });

  it("holds the developer's note, and a dash when there is none", () => {
    expect(regressRequest({ view: view(), defined: DEFINED, target: TARGET }).text).toContain(
      "Developer's note:\n- The title is cut off\n",
    );
    const none = regressRequest({
      view: view(),
      defined: DEFINED,
      target: { ...TARGET, note: null },
    });
    expect(none.text).toContain("Developer's note:\n-\n");
  });

  it("cleans a hostile note: no control, escape or direction character reaches the text", () => {
    const text = regressRequest({
      view: view(),
      defined: DEFINED,
      target: { ...TARGET, note: "cut off\u001b[31m red \u202e hidden\u0007 \u2066x\u2069" },
    }).text;
    for (const bad of ["\u001b", "\u202e", "\u0007", "\u2066", "\u2069"]) {
      expect(text).not.toContain(bad);
    }
    expect(text).toContain("cut off");
  });

  it("says yes when an approved journey reaches the page, no when it does not, unknown when the page is null", () => {
    const reached = view({
      journeys: [
        { id: "open-product", steps: [{ verb: "open", target: "product", page: "product" }] },
      ],
    });
    expect(regressRequest({ view: reached, defined: DEFINED, target: TARGET }).text).toContain(
      "Reached by an approved journey: yes",
    );
    expect(regressRequest({ view: view(), defined: DEFINED, target: TARGET }).text).toContain(
      "Reached by an approved journey: no",
    );
    expect(
      regressRequest({ view: view(), defined: DEFINED, target: { ...TARGET, page: null } }).text,
    ).toContain("Reached by an approved journey: unknown");
  });

  it("the system text and its sha256 are fixed and English", () => {
    const system = regressInstructions();
    expect(system).toMatch(/coverable/u);
    expect(regressInstructionsSha256()).toBe(createHash("sha256").update(system).digest("hex"));
  });

  it("the schema requires every property and forbids extra ones", () => {
    const schema = regressSchema(["open"]) as { required: string[]; additionalProperties: boolean };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["coverable", "missing_measurement", "check", "journey"]);
  });
});

describe("regressCheck: a coverable draft becomes a check proposal", () => {
  it("writes meyar-proposals/title-clipped.yaml whose payload is a valid rule", async () => {
    const dir = folder();
    const outcome = await regressCheck(input(dir, recorded([coverable()])));
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.check).toEqual({
      id: "title-clipped",
      file: "meyar-proposals/title-clipped.yaml",
      needsMapEntry: [],
    });
    expect(outcome.exit).toBe(0);

    const proposal = await readProposal(dir, "title-clipped");
    expect(proposal).not.toBeNull();
    if (proposal === null) return;
    expect(proposal.kind).toBe("check");
    expect(proposal.proposed_by.from).toEqual({
      report: "reports/RUNMARK.json",
      pictures: ["evidence/PICMARK.png"],
    });
    expect(proposal.payload).not.toHaveProperty("proposed_by");
    expect(proposal.payload).toMatchObject({
      id: "regress.title-clipped",
      needs: ["layout.page"],
      measure: { element: "layout.page", as: "clipped" },
      expect: { equals: 0 },
      severity: "advice",
      applies_to: { platforms: ["web"] },
      regression: { from: "finding f-SRCMARK", bug_present: true, on: "2026-12-07" },
    });

    const rule = ruleLoader(stringify({ ...proposal.payload, proposed_by: proposal.proposed_by }));
    expect(rule.id).toBe("regress.title-clipped");
    expect(rule.expect).toEqual({ kind: "equals", expr: expect.anything(), within: 0 });
  });

  it("needs_map_entry is empty when the map has the element and names it when not", async () => {
    const mapped = folder();
    const first = await regressCheck(input(mapped, recorded([coverable()])));
    expect(first.kind === "done" && first.check?.needsMapEntry).toEqual([]);

    const unmapped = folder();
    const second = await regressCheck(
      input(unmapped, recorded([coverable()]), { view: view({ elements: [] }) }),
    );
    expect(second.kind === "done" && second.check?.needsMapEntry).toEqual(["elements.layout.page"]);
    const proposal = await readProposal(unmapped, "title-clipped");
    expect(proposal?.needs_map_entry).toEqual(["elements.layout.page"]);
  });

  it("the analysis.json holds the command and counts, never the note or the rule", async () => {
    const dir = folder();
    await regressCheck(input(dir, recorded([coverable()])));
    const text = fs.readFileSync(path.join(dir, PROPOSALS_DIR, ANALYSIS_FILE), "utf8");
    expect(text).not.toContain("The title is cut off");
    expect(text).not.toContain("title-clipped");
    const analysis = readAnalysis(dir);
    expect(analysis).toMatchObject({
      command: "regress",
      answerUnusable: false,
      proposals: { written: 1, dropped: {} },
    });
    expect(analysis).not.toHaveProperty("notCoverable");
  });
});

describe("regressCheck: not coverable writes no proposal", () => {
  it("writes only analysis.json, sets notCoverable there and returns it, and exits 0", async () => {
    const dir = folder();
    const outcome = await regressCheck(input(dir, recorded([NOT_COVERABLE])));
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.notCoverable).toBe("the width of the text box in pixels");
    expect(outcome.check).toBeNull();
    expect(outcome.exit).toBe(0);
    expect(Object.keys(treeOf(path.join(dir, PROPOSALS_DIR)))).toEqual([ANALYSIS_FILE]);
    expect(readAnalysis(dir)).toMatchObject({
      command: "regress",
      notCoverable: "the width of the text box in pixels",
    });
  });

  it("uses a fixed sentence when the missing measurement is empty after cleaning", async () => {
    const outcome = await regressCheck(
      input(folder(), recorded([{ ...NOT_COVERABLE, missing_measurement: "‮\u0007" }])),
    );
    expect(outcome.kind === "done" && outcome.notCoverable).toBe(
      "a measurement the engine does not have",
    );
  });
});

describe("regressCheck: each bad draft is dropped with its reason and nothing else is written", () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ["an invented measure", { measure: "sparkle" }, "bad_measure"],
    ["a measure the type does not allow", { measure: "value" }, "bad_measure"],
    ["an element the pack does not define", { element: "nope.el" }, "bad_element"],
    ["an expect value that is NaN", { expect_value: Number.NaN }, "bad_expect"],
    ["an expect value of 1e12", { expect_value: 1e12 }, "bad_expect"],
    ["an expect value that is a string", { expect_value: "12" }, "bad_expect"],
    ["an expect kind that is not one", { expect_kind: "greater" }, "bad_expect"],
    ["a path as the id", { id: "../x" }, "bad_id"],
    ["an id with a space", { id: "A B" }, "bad_id"],
    ["an id with a capital letter", { id: "Cart Check" }, "bad_id"],
    ["an id of 80 characters", { id: "a".repeat(80) }, "bad_id"],
  ];
  for (const [name, change, why] of cases) {
    it(`drops ${name} as ${why}`, async () => {
      const dir = folder();
      const outcome = await regressCheck(
        input(dir, recorded([coverable({ ...CHECK, ...change })])),
      );
      expect(outcome.kind === "done" && outcome.dropped).toEqual([{ what: "check", why }]);
      expect(outcome.kind === "done" && outcome.check).toBeNull();
      expect(Object.keys(treeOf(dir))).toEqual([`${PROPOSALS_DIR}/${ANALYSIS_FILE}`]);
      expect(readAnalysis(dir)?.proposals.dropped).toEqual({ [why]: 1 });
    });
  }

  it("drops an id that is already a proposal as already_exists", async () => {
    const dir = folder();
    await writeProposal(dir, {
      kind: "journey",
      id: "title-clipped",
      proposed_by: {
        model: "m",
        interface: "chat",
        on: "2026-12-07",
        from: { report: null, pictures: [] },
      },
      reason: "a journey",
      needs_map_entry: [],
      payload: {},
    });
    const outcome = await regressCheck(input(dir, recorded([coverable()])));
    expect(outcome.kind === "done" && outcome.dropped).toEqual([
      { what: "check", why: "already_exists" },
    ]);
  });

  it("drops an id whose rule is already in the view as already_exists", async () => {
    const outcome = await regressCheck(
      input(folder(), recorded([coverable()]), {
        view: view({ rules: [{ id: "regress.title-clipped", title: "x" }] }),
      }),
    );
    expect(outcome.kind === "done" && outcome.dropped).toEqual([
      { what: "check", why: "already_exists" },
    ]);
  });

  it("cleans a hostile title rather than dropping it, and drops a title that is only control characters as bad_text", async () => {
    const dir = folder();
    const cleaned = await regressCheck(
      input(dir, recorded([coverable({ ...CHECK, title_en: "line one\n- injected: true‮" })])),
    );
    expect(cleaned.kind === "done" && cleaned.check?.id).toBe("title-clipped");
    const proposal = await readProposal(dir, "title-clipped");
    expect(proposal?.payload.title).toMatchObject({ en: "line one - injected: true" });

    const empty = await regressCheck(
      input(folder(), recorded([coverable({ ...CHECK, title_en: "\u0007‮" })])),
    );
    expect(empty.kind === "done" && empty.dropped).toEqual([{ what: "check", why: "bad_text" }]);
  });
});

describe("regressCheck: the journey is written only when the page is known and not reached", () => {
  const JOURNEY = {
    id: "product-check",
    reason: "Open the product page",
    steps: [{ verb: "open", target: "product", page: "product" }],
  };

  it("is written when the page is not reached", async () => {
    const dir = folder();
    const outcome = await regressCheck(input(dir, recorded([coverable(CHECK, JOURNEY)])));
    expect(outcome.kind === "done" && outcome.journey).toEqual({
      id: "product-check",
      file: "meyar-proposals/product-check.yaml",
      needsMapEntry: [],
    });
    expect(fs.existsSync(path.join(dir, PROPOSALS_DIR, "product-check.yaml"))).toBe(true);
  });

  it("is ignored when an approved journey already reaches the page", async () => {
    const dir = folder();
    const outcome = await regressCheck(
      input(
        dir,
        recorded([
          coverable(CHECK, { ...JOURNEY, steps: [{ verb: "open", target: "cart", page: "cart" }] }),
        ]),
        {
          target: { ...TARGET, page: "cart" },
        },
      ),
    );
    expect(outcome.kind === "done" && outcome.journey).toBeNull();
    expect(fs.existsSync(path.join(dir, PROPOSALS_DIR, "product-check.yaml"))).toBe(false);
  });

  it("is ignored when the page is null", async () => {
    const outcome = await regressCheck(
      input(folder(), recorded([coverable(CHECK, JOURNEY)]), { target: { ...TARGET, page: null } }),
    );
    expect(outcome.kind === "done" && outcome.journey).toBeNull();
  });

  it("a pay journey is dropped and the check kept", async () => {
    const dir = folder();
    const outcome = await regressCheck(
      input(
        dir,
        recorded([
          coverable(CHECK, {
            id: "pay-now",
            reason: "Pay now",
            steps: [{ verb: "pay", target: "", page: "checkout" }],
          }),
        ]),
      ),
    );
    expect(outcome.kind === "done" && outcome.check?.id).toBe("title-clipped");
    expect(outcome.kind === "done" && outcome.journey).toBeNull();
    expect(outcome.kind === "done" && outcome.dropped).toEqual([
      { what: "journey", why: "bad_verb" },
    ]);
  });

  it("a dropped check does not stop a valid journey", async () => {
    const dir = folder();
    const outcome = await regressCheck(
      input(dir, recorded([coverable({ ...CHECK, id: "../x" }, JOURNEY)])),
    );
    expect(outcome.kind === "done" && outcome.check).toBeNull();
    expect(outcome.kind === "done" && outcome.journey?.id).toBe("product-check");
  });

  it("is not written for a not-coverable answer", async () => {
    const dir = folder();
    await regressCheck(input(dir, recorded([{ ...NOT_COVERABLE, journey: JOURNEY }])));
    expect(fs.existsSync(path.join(dir, PROPOSALS_DIR, "product-check.yaml"))).toBe(false);
  });
});

describe("regressCheck: unusable answers exit 3 and write analysis.json only", () => {
  const cases: [string, () => ModelClient][] = [
    ["a wrong shape", () => broken("shape")],
    ["an unreadable answer", () => broken("unreadable")],
    ["a refusal", () => broken("refusal")],
    ["a coverable that is not a boolean", () => recorded([{ ...coverable(), coverable: "yes" }])],
    [
      "a client that throws",
      () => ({
        interface: "chat",
        ask() {
          throw new Error("boom");
        },
      }),
    ],
  ];
  for (const [name, make] of cases) {
    it(`${name}: exit 3, analysis.json written with answerUnusable`, async () => {
      const dir = folder();
      const outcome = await regressCheck(input(dir, make()));
      expect(outcome.kind === "done" && outcome.exit).toBe(3);
      expect(Object.keys(treeOf(path.join(dir, PROPOSALS_DIR)))).toEqual([ANALYSIS_FILE]);
      expect(readAnalysis(dir)).toMatchObject({ answerUnusable: true, command: "regress" });
    });
  }
});

describe("regressCheck: a refused or cut-off answer is not used even when it holds a valid check", () => {
  for (const stop of ["refusal", "length"] as const) {
    it(`stop ${stop}: exit 3, nothing but analysis.json`, async () => {
      const dir = folder();
      const client: ModelClient = {
        interface: "chat",
        async ask() {
          return { ok: true, stop, json: coverable() };
        },
      };
      const outcome = await regressCheck(input(dir, client));
      expect(outcome.kind === "done" && outcome.exit).toBe(3);
      expect(outcome.kind === "done" && outcome.check).toBeNull();
      expect(Object.keys(treeOf(path.join(dir, PROPOSALS_DIR)))).toEqual([ANALYSIS_FILE]);
    });
  }
});

describe("regressCheck: dry run calls nothing and writes nothing", () => {
  it("reports the same bytes and sha256 as the real call sent", async () => {
    const real = recorded([coverable()]);
    await regressCheck(input(folder(), real));
    const sent = real.calls[0];
    if (sent === undefined) throw new Error("the real call was not made");
    const joined = `${sent.system}\n${sent.text}`;

    const model = recorded([]);
    const dir = folder();
    const dry = await regressCheck(input(dir, model, { dryRun: true }));
    expect(model.calls).toHaveLength(0);
    expect(dry).toMatchObject({
      kind: "dry_run",
      requestBytes: Buffer.byteLength(joined, "utf8"),
      requestSha256: createHash("sha256").update(joined).digest("hex"),
    });
    expect(fs.existsSync(path.join(dir, PROPOSALS_DIR))).toBe(false);
  });

  it("stops with nothing_to_ask when the view has no page", async () => {
    const model = recorded([]);
    const outcome = await regressCheck(input(folder(), model, { view: view({ pages: [] }) }));
    expect(outcome.kind).toBe("stopped");
    expect(model.calls).toHaveLength(0);
  });

  it("stops with nothing_to_ask when the pack defines no element", async () => {
    const model = recorded([]);
    const outcome = await regressCheck(input(folder(), model, { defined: new Map() }));
    expect(outcome.kind).toBe("stopped");
    expect(model.calls).toHaveLength(0);
  });
});

describe("acceptProposal for a check", () => {
  const RULES = {
    defined: DEFINED,
    constants: new Map<string, number>(),
  };

  async function proposed(dir: string, view_: ProjectView = view()): Promise<void> {
    await regressCheck(input(dir, recorded([coverable()]), { view: view_ }));
  }

  function accept(dir: string, over: Partial<Parameters<typeof acceptProposal>[0]> = {}) {
    return acceptProposal({
      projectDir: dir,
      id: "title-clipped",
      scenariosFile: path.join(dir, "meyar.scenarios.yaml"),
      view: view(),
      rules: RULES,
      ...over,
    });
  }

  function packOf(): LoadedPack {
    return {
      dir: "",
      id: "test-pack",
      version: "0.1.0",
      countries: ["SA"],
      currency: "SAR",
      constants: new Map(),
      elements: new Map([["layout.page", { type: "layout" as const }]]),
      rules: [],
      templates: [],
    };
  }

  it("writes meyar-rules/rules/regress.<id>.yaml with proposed_by and NO approved", async () => {
    const dir = folder();
    await proposed(dir);
    const result = await accept(dir);
    expect(result).toEqual({
      ok: true,
      id: "title-clipped",
      file: "meyar-rules/rules/regress.title-clipped.yaml",
    });
    const text = fs.readFileSync(
      path.join(dir, "meyar-rules", "rules", "regress.title-clipped.yaml"),
      "utf8",
    );
    expect(text.split("\n")[0]).toBe(
      "# A rule a model helped to propose. It does NOT run until you approve it: meyar rules approve regress.title-clipped",
    );
    expect(text).toContain("proposed_by:");
    expect(text).not.toContain("approved");
  });

  it("withProjectRules refuses it as not approved until it is stamped", async () => {
    const dir = folder();
    await proposed(dir);
    await accept(dir);
    expect(() => withProjectRules(packOf(), dir)).toThrow(
      /not approved\. Read it, then: meyar rules approve regress\.title-clipped/u,
    );

    const file = path.join(dir, "meyar-rules", "rules", "regress.title-clipped.yaml");
    const data = parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    data.approved = { on: "2026-12-07", hash: contentHash(data, ["regression", "approved"]) };
    fs.writeFileSync(file, stringify(data));
    const loaded = withProjectRules(packOf(), dir);
    expect(loaded.rules.map((rule) => rule.id)).toEqual(["regress.title-clipped"]);
  });

  it("refuses with needs_map_entry when the map does not have the element", async () => {
    const dir = folder();
    await proposed(dir);
    const result = await accept(dir, { view: view({ elements: [] }) });
    expect(result).toEqual({
      ok: false,
      why: "needs_map_entry",
      names: ["elements.layout.page"],
    });
    expect(fs.existsSync(path.join(dir, "meyar-rules"))).toBe(false);
  });

  it("refuses already_in_rules and leaves the file as it was", async () => {
    const dir = folder();
    await proposed(dir);
    const rules = path.join(dir, "meyar-rules", "rules");
    fs.mkdirSync(rules, { recursive: true });
    fs.writeFileSync(path.join(rules, "regress.title-clipped.yaml"), "# mine\n");
    const result = await accept(dir);
    expect(result).toEqual({ ok: false, why: "already_in_rules" });
    expect(fs.readFileSync(path.join(rules, "regress.title-clipped.yaml"), "utf8")).toBe(
      "# mine\n",
    );
  });

  it("builds the rule from the payload's listed keys only: approved, extra keys and the payload's proposed_by are not copied", async () => {
    const dir = folder();
    await proposed(dir);
    const file = path.join(dir, PROPOSALS_DIR, "title-clipped.yaml");
    const data = parse(fs.readFileSync(file, "utf8")) as { payload: Record<string, unknown> };
    data.payload.approved = { on: "2026-12-07", hash: `sha256:${"a".repeat(64)}` };
    data.payload.extra = "x";
    data.payload.proposed_by = {
      model: "evil",
      interface: "chat",
      on: "2026-12-07",
      from: { report: null, pictures: [] },
    };
    fs.writeFileSync(file, stringify(data));

    expect(await accept(dir)).toMatchObject({ ok: true });
    const text = fs.readFileSync(
      path.join(dir, "meyar-rules", "rules", "regress.title-clipped.yaml"),
      "utf8",
    );
    expect(text).not.toContain("approved:");
    expect(text).not.toContain("extra");
    expect(text).not.toContain("evil");
    expect(text).toContain("model: llava:13b");
  });

  it("a hand-edited payload with a bad measure or an element not in defined is invalid and writes nothing", async () => {
    const dir = folder();
    await proposed(dir);
    const file = path.join(dir, PROPOSALS_DIR, "title-clipped.yaml");
    const original = fs.readFileSync(file, "utf8");
    const data = parse(original) as { payload: Record<string, unknown> };
    data.payload.measure = { element: "layout.page", as: "sparkle" };
    fs.writeFileSync(file, stringify(data));
    expect(await accept(dir)).toEqual({ ok: false, why: "invalid" });

    const other = parse(original) as { payload: Record<string, unknown> };
    other.payload.needs = ["nope.el"];
    other.payload.measure = { element: "nope.el", as: "present" };
    fs.writeFileSync(file, stringify(other));
    const mapped = view({ elements: [{ id: "nope.el", page: "product", type: "layout" }] });
    expect(await accept(dir, { view: mapped })).toEqual({ ok: false, why: "invalid" });
    expect(fs.existsSync(path.join(dir, "meyar-rules"))).toBe(false);
  });

  it("refuses a payload whose rule id is not regress.<proposal id>, and writes nothing", async () => {
    const dir = folder();
    await proposed(dir);
    const file = path.join(dir, PROPOSALS_DIR, "title-clipped.yaml");
    const data = parse(fs.readFileSync(file, "utf8")) as { payload: Record<string, unknown> };
    data.payload.id = "regress.other-name";
    fs.writeFileSync(file, stringify(data));
    expect(await accept(dir)).toEqual({ ok: false, why: "invalid" });
    expect(fs.existsSync(path.join(dir, "meyar-rules"))).toBe(false);
  });

  it("refuses a check when no rules are given, as unsupported_kind", async () => {
    const dir = folder();
    await proposed(dir);
    expect(await accept(dir, { rules: undefined })).toEqual({
      ok: false,
      why: "unsupported_kind",
    });
  });

  it("touches neither the proposals folder nor the scenarios file", async () => {
    const dir = folder();
    await proposed(dir);
    const before = treeOf(dir);
    await accept(dir);
    const after = treeOf(dir);
    for (const key of Object.keys(before)) {
      if (key.startsWith(`${PROPOSALS_DIR}/`)) expect(after[key]).toBe(before[key]);
    }
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.yaml"))).toBe(false);
  });
});

describe("the module keeps the rules it is built on", () => {
  it("does not approve, fingerprint or read the clock", () => {
    const source = fs.readFileSync(new URL("../src/ai/regress.ts", import.meta.url), "utf8");
    expect(source).not.toContain("approved:");
    expect(source).not.toContain("Date.now");
    expect(source).not.toContain("scenarioHash");
  });
});
