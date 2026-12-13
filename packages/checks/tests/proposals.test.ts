import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import type { ProjectView } from "../src/ai/project-view.js";
import {
  acceptProposal,
  type DraftContext,
  dropProposal,
  journeyProposal,
  listProposals,
  PROPOSALS_DIR,
  type ProposalFile,
  type ProposedBy,
  readProposal,
  writeProposal,
} from "../src/ai/proposals.js";
import { draftsOf, suggestSchema } from "../src/ai/schema.js";
import { approvalStatus, loadScenarios } from "../src/run/scenario.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-proposals-"));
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

const OPEN = { verb: "open", target: "product", page: "" };

function draft(rest: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: "cart-check", reason: "Check the cart", steps: [OPEN, ...rest], ...extra };
}

function fixtureProposal(v: ProjectView = view(), id = "cart-check"): ProposalFile {
  const result = journeyProposal(
    draft(
      [
        { verb: "add_to_cart", target: "", page: "" },
        { verb: "checkout", target: "", page: "" },
      ],
      { id },
    ),
    ctx(v),
  );
  if (!result.ok) throw new Error(`fixture refused: ${result.why}`);
  return result.proposal;
}

function filesUnder(root: string, rel = ""): string[] {
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((entry) => {
    const next = rel === "" ? entry.name : `${rel}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(root, next) : [next];
  });
}

describe("journeyProposal: a draft is checked, and only its id, reason and steps are read", () => {
  it.each(["sign_in", "place_order"])("never takes %s from a model (spec 010, O-S1)", (verb) => {
    const steps = [
      { verb: "checkout", target: "", page: "" },
      { verb, target: verb === "sign_in" ? "test_account" : "card", page: "" },
    ];
    expect(journeyProposal(draft(steps), ctx()).ok).toBe(false);
  });

  it("builds a journey proposal, and copies no key of the draft but its id, reason and steps", () => {
    const result = journeyProposal(
      draft(
        [
          { verb: "add_to_cart", target: "", page: "" },
          { verb: "checkout", target: "", page: "" },
        ],
        {
          approved: { on: "2026-12-07", hash: `sha256:${HEX}` },
          hash: "x",
          needs_map_entry: ["pages.evil"],
        },
      ),
      ctx(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.kind).toBe("journey");
    expect(result.proposal.id).toBe("cart-check");
    expect(result.proposal.proposed_by).toEqual(PROPOSED_BY);
    expect(result.proposal.needs_map_entry).toEqual([]);
    expect(result.proposal.payload).toEqual({
      id: "cart-check",
      title: "Check the cart",
      steps: [
        { open: "/product/x", page: "product" },
        { add_to_cart: true, page: "cart" },
        { checkout: true, page: "checkout" },
      ],
    });
  });

  it("refuses a verb that pays, places an order, submits or logs in, and counts it", () => {
    for (const verb of ["pay", "place_order", "submit_payment", "login", "type_card"]) {
      expect(journeyProposal(draft([{ verb, target: "", page: "" }]), ctx()), verb).toEqual({
        ok: false,
        why: "bad_verb",
      });
    }
    // The verb is refused even as the first step, where the open check would otherwise say so.
    expect(
      journeyProposal(
        { id: "cart-check", reason: "x", steps: [{ verb: "pay", target: "", page: "" }] },
        ctx(),
      ),
    ).toEqual({ ok: false, why: "bad_verb" });
  });

  it("refuses a verb the view does not list, even when the engine runs it", () => {
    const v = view({ verbs: ["open"] });
    expect(journeyProposal(draft([{ verb: "add_to_cart", target: "", page: "" }]), ctx(v))).toEqual(
      {
        ok: false,
        why: "bad_verb",
      },
    );
  });

  it("refuses search terms that carry a card number, a one-time code or a password", () => {
    const hostile = [
      "4111 1111 1111 1111",
      "123456",
      "my password",
      "cvv",
      "كلمة المرور",
      "رمز التحقق",
      "PIN 1234",
      "my passcode",
    ];
    for (const target of hostile) {
      expect(journeyProposal(draft([{ verb: "search", target, page: "" }]), ctx()), target).toEqual(
        {
          ok: false,
          why: "bad_text",
        },
      );
    }
  });

  it("accepts an ordinary search term, cleaned and kept as the project's words", () => {
    const result = journeyProposal(
      draft([{ verb: "search", target: "running   shoes", page: "" }]),
      ctx(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.payload.steps).toEqual([
      { open: "/product/x", page: "product" },
      { search: "running shoes", page: "search" },
    ]);
  });

  it("refuses an open target that is an address, a traversal or anything but a slot name", () => {
    const hostile = [
      "https://evil.example/x",
      "//evil.example",
      "/etc/passwd",
      "../x",
      "a.b",
      "cart%2f",
      "Product",
    ];
    for (const target of hostile) {
      const d = { id: "cart-check", reason: "x", steps: [{ verb: "open", target, page: "" }] };
      expect(journeyProposal(d, ctx()), target).toEqual({
        ok: false,
        why: "bad_text",
      });
    }
  });

  it("refuses a sort, a contact part or a cart step with a value it does not take", () => {
    expect(journeyProposal(draft([{ verb: "sort", target: "price_up", page: "" }]), ctx())).toEqual(
      {
        ok: false,
        why: "bad_step",
      },
    );
    expect(
      journeyProposal(draft([{ verb: "fill_contact", target: "card", page: "" }]), ctx()),
    ).toEqual({
      ok: false,
      why: "bad_step",
    });
    expect(journeyProposal(draft([{ verb: "add_to_cart", target: "x", page: "" }]), ctx())).toEqual(
      {
        ok: false,
        why: "bad_step",
      },
    );
    const sorted = journeyProposal(draft([{ verb: "sort", target: "price_asc", page: "" }]), ctx());
    expect(sorted.ok && sorted.proposal.payload.steps).toEqual([
      { open: "/product/x", page: "product" },
      { sort: "price_asc", page: "search" },
    ]);
    const phone = journeyProposal(
      draft([{ verb: "fill_contact", target: "phone", page: "" }]),
      ctx(),
    );
    expect(phone.ok && phone.proposal.payload.steps).toEqual([
      { open: "/product/x", page: "product" },
      { fill_contact: "phone", page: "checkout" },
    ]);
  });

  it("refuses a journey that does not begin with open, and a page name that is not one word", () => {
    expect(
      journeyProposal(
        { id: "cart-check", reason: "x", steps: [{ verb: "search", target: "shoes", page: "" }] },
        ctx(),
      ),
    ).toEqual({ ok: false, why: "bad_step" });
    expect(
      journeyProposal(draft([{ verb: "checkout", target: "", page: "Cart Page" }]), ctx()),
    ).toEqual({
      ok: false,
      why: "bad_step",
    });
  });

  it("counts the steps: none is too many, twelve is the most, thirteen is refused", () => {
    const twelve = [
      OPEN,
      ...Array.from({ length: 11 }, () => ({ verb: "sort", target: "price_asc", page: "" })),
    ];
    expect(journeyProposal({ id: "cart-check", reason: "x", steps: twelve }, ctx()).ok).toBe(true);
    const thirteen = [...twelve, { verb: "sort", target: "price_asc", page: "" }];
    expect(journeyProposal({ id: "cart-check", reason: "x", steps: thirteen }, ctx())).toEqual({
      ok: false,
      why: "too_many_steps",
    });
    expect(journeyProposal({ id: "cart-check", reason: "x", steps: [] }, ctx())).toEqual({
      ok: false,
      why: "bad_step",
    });
    expect(journeyProposal({ id: "cart-check", reason: "x", steps: "open" }, ctx())).toEqual({
      ok: false,
      why: "bad_step",
    });
    expect(journeyProposal({ id: "cart-check", reason: "x", steps: ["open"] }, ctx())).toEqual({
      ok: false,
      why: "bad_step",
    });
  });

  it("refuses an id that is not lower-case words joined by hyphens, or is too long", () => {
    for (const id of ["", "Cart", "cart/x", "../x", "cart_x", "a".repeat(61)]) {
      expect(journeyProposal(draft([], { id }), ctx()), id).toEqual({ ok: false, why: "bad_id" });
    }
    expect(journeyProposal(draft([], { id: "a".repeat(60) }), ctx()).ok).toBe(true);
  });

  it("refuses an id the view or the existing proposals already hold", () => {
    expect(journeyProposal(draft([]), ctx(view({ journeyIds: ["cart-check"] })))).toEqual({
      ok: false,
      why: "already_exists",
    });
    expect(journeyProposal(draft([]), ctx(view(), ["cart-check"]))).toEqual({
      ok: false,
      why: "already_exists",
    });
  });

  it("refuses a reason that is empty once cleaned", () => {
    expect(journeyProposal(draft([], { reason: "   ​‮  " }), ctx())).toEqual({
      ok: false,
      why: "no_reason",
    });
    expect(journeyProposal(draft([], { reason: 42 }), ctx())).toEqual({
      ok: false,
      why: "no_reason",
    });
  });

  it("refuses a draft that is not an object", () => {
    expect(journeyProposal(null, ctx())).toEqual({ ok: false, why: "not_a_journey" });
    expect(journeyProposal("cart", ctx())).toEqual({ ok: false, why: "not_a_journey" });
  });

  it("cleans the reason, folds its line breaks, and cuts the title at 120 characters", () => {
    const result = journeyProposal(draft([], { reason: "Check‮ the\ncart: {x}" }), ctx());
    expect(result.ok && result.proposal.reason).toBe("Check the cart: {x}");
    const long = journeyProposal(draft([], { reason: "word ".repeat(40) }), ctx());
    expect(long.ok && long.proposal.payload.title).toEqual(expect.any(String));
    expect(long.ok && String(long.proposal.payload.title).length).toBe(120);
  });

  it("computes needs_map_entry from the map, and a needs_map_entry key in the draft changes nothing", () => {
    const v = view({ slots: {}, pages: ["product"] });
    const plain = journeyProposal(draft([{ verb: "checkout", target: "", page: "" }]), ctx(v));
    const withKey = journeyProposal(
      draft([{ verb: "checkout", target: "", page: "" }], { needs_map_entry: [] }),
      ctx(v),
    );
    expect(plain.ok && plain.proposal.needs_map_entry).toEqual(["pages.checkout", "slots.product"]);
    expect(withKey).toEqual(plain);
    expect(plain.ok && plain.proposal.payload.steps).toEqual([
      { open: "{product}", page: "product" },
      { checkout: true, page: "checkout" },
    ]);
  });

  it("holds a slot path that starts with // as a placeholder, never as a path", () => {
    const v = view({ slots: { product: "//evil.example/x" } });
    const result = journeyProposal(draft([]), ctx(v));
    expect(result.ok && result.proposal.payload.steps).toEqual([
      { open: "{product}", page: "product" },
    ]);
    expect(result.ok && result.proposal.needs_map_entry).toEqual(["slots.product"]);
  });
});

describe("writeProposal and readProposal", () => {
  it.each([
    ["journey", "meyar scenarios approve <id>"],
    ["persona", "meyar personas approve <id>"],
    ["check", "meyar rules approve regress.<id>"],
  ] as const)(
    "the header of a %s proposal names the command that approves that kind: %s",
    async (kind, command) => {
      const dir = project();
      const written = await writeProposal(dir, { ...fixtureProposal(), kind });
      const header = fs.readFileSync(path.join(dir, written), "utf8").split("\n")[0] ?? "";
      expect(header).toBe(
        `# A proposal made with a model's help. It is NOT approved and nothing runs it. To use it: meyar proposals accept <id>, then ${command}.`,
      );
    },
  );

  it("writes meyar-proposals/<id>.yaml with a header that says it is not approved, and reads it back", async () => {
    const dir = project();
    const proposal = fixtureProposal();
    const written = await writeProposal(dir, proposal);
    expect(written).toBe(`${PROPOSALS_DIR}/cart-check.yaml`);
    const text = fs.readFileSync(path.join(dir, written), "utf8");
    expect(text.startsWith("# A proposal made with a model's help. It is NOT approved")).toBe(true);
    const back = await readProposal(dir, "cart-check");
    expect(back).toEqual(proposal);
    expect(Object.keys(back ?? {})).toEqual([
      "kind",
      "id",
      "proposed_by",
      "reason",
      "needs_map_entry",
      "payload",
    ]);
  });

  it("replaces an existing file of the same id", async () => {
    const dir = project();
    await writeProposal(dir, fixtureProposal());
    await writeProposal(dir, { ...fixtureProposal(), reason: "A second reason" });
    expect((await readProposal(dir, "cart-check"))?.reason).toBe("A second reason");
  });

  it("re-checks the id before it writes, and writes nothing for a bad one", async () => {
    const dir = project();
    for (const id of ["a/b", "../x", "Cart", "a".repeat(61), ""]) {
      await expect(writeProposal(dir, { ...fixtureProposal(), id }), id).rejects.toThrow();
    }
    expect(fs.existsSync(path.join(dir, PROPOSALS_DIR))).toBe(false);
  });

  it("keeps a hostile reason as one cleaned string and adds no key to the file", async () => {
    const dir = project();
    const hostile = "a: {\n- injected: true\n!!js/function x\n<script>alert(1)</script>‮\u0007";
    const result = journeyProposal(draft([], { reason: hostile }), ctx());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    await writeProposal(dir, result.proposal);
    const back = await readProposal(dir, "cart-check");
    expect(back?.reason).toBe(result.proposal.reason);
    expect(back?.reason).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    expect(back?.reason).toContain("<script>");
    expect(Object.keys(back?.payload ?? {})).toEqual(["id", "title", "steps"]);
  });

  it("reads nothing for a bad id, a missing file or a broken file", async () => {
    const dir = project();
    await writeProposal(dir, fixtureProposal());
    expect(await readProposal(dir, "../cart-check")).toBeNull();
    expect(await readProposal(dir, "missing")).toBeNull();
    fs.writeFileSync(path.join(dir, PROPOSALS_DIR, "broken.yaml"), "kind: nope\n");
    expect(await readProposal(dir, "broken")).toBeNull();
  });
});

describe("the hostile runs leave one kind of file behind", () => {
  it("a run over hostile drafts and bad ids writes only meyar-proposals/*.yaml", async () => {
    const dir = project();
    const drafts: unknown[] = [
      null,
      "text",
      [],
      { id: "../escape", reason: "x", steps: [OPEN] },
      { id: "ok-one", reason: "x", steps: [{ verb: "open", target: "/etc/passwd", page: "" }] },
      draft([{ verb: "pay", target: "", page: "" }]),
      draft([{ verb: "search", target: "4111 1111 1111 1111", page: "" }]),
      draft([], { id: "cart-check", approved: { on: "2026-12-07", hash: `sha256:${HEX}` } }),
    ];
    for (const d of drafts) {
      const result = journeyProposal(d, ctx());
      if (result.ok) await writeProposal(dir, result.proposal);
    }
    for (const id of ["../escape", "a/b"]) {
      await writeProposal(dir, { ...fixtureProposal(), id }).catch(() => undefined);
    }
    const after = filesUnder(dir);
    expect(after).toEqual([`${PROPOSALS_DIR}/cart-check.yaml`]);
  });

  it("a draft with an approved key or a getter that throws is read only for its three keys", () => {
    const d: Record<string, unknown> = { id: "cart-check", reason: "x", steps: [OPEN] };
    Object.defineProperty(d, "approved", {
      enumerable: true,
      get() {
        throw new Error("must not be read");
      },
    });
    const result = journeyProposal(d, ctx());
    expect(result.ok).toBe(true);
  });
});

describe("listProposals, readProposal and dropProposal", () => {
  it("lists the proposals sorted by id, marks an invalid file, and ignores other files", async () => {
    const dir = project();
    expect(await listProposals(dir)).toEqual([]);
    await writeProposal(dir, fixtureProposal(view({ slots: {} }), "a-cart"));
    await writeProposal(dir, fixtureProposal(view(), "b-cart"));
    fs.writeFileSync(path.join(dir, PROPOSALS_DIR, "c-broken.yaml"), "kind: nope\n");
    fs.writeFileSync(path.join(dir, PROPOSALS_DIR, "notes.txt"), "not a proposal");
    fs.writeFileSync(
      path.join(dir, PROPOSALS_DIR, "f-name.yaml"),
      stringify({ ...fixtureProposal(), id: "g-other" }),
    );
    expect(await listProposals(dir)).toEqual([
      { id: "a-cart", kind: "journey", needsMapEntry: ["slots.product"], valid: true },
      { id: "b-cart", kind: "journey", needsMapEntry: [], valid: true },
      { id: "c-broken", kind: null, needsMapEntry: [], valid: false },
      { id: "f-name", kind: null, needsMapEntry: [], valid: false },
    ]);
  });

  it("drops one proposal file, and refuses an id that points outside the folder", async () => {
    const dir = project();
    await writeProposal(dir, fixtureProposal());
    fs.writeFileSync(path.join(dir, "x.yaml"), "keep");
    expect(await dropProposal(dir, "../x")).toBe(false);
    expect(fs.readFileSync(path.join(dir, "x.yaml"), "utf8")).toBe("keep");
    expect(await dropProposal(dir, "cart-check")).toBe(true);
    expect(await dropProposal(dir, "cart-check")).toBe(false);
    expect(await readProposal(dir, "cart-check")).toBeNull();
  });
});

describe("acceptProposal: the only way a proposal reaches the scenarios file", () => {
  function scenariosFile(dir: string): string {
    return path.join(dir, "meyar.scenarios.yaml");
  }

  it("appends one unapproved journey to a new scenarios file with version 1", async () => {
    const dir = project();
    await writeProposal(dir, fixtureProposal());
    const result = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result).toEqual({ ok: true, id: "cart-check", file: scenariosFile(dir) });
    const text = fs.readFileSync(scenariosFile(dir), "utf8");
    expect(text).toMatch(/^version: 1\n/u);
    expect(text).not.toContain("approved");
    const [scenario] = loadScenarios(scenariosFile(dir));
    expect(scenario ? approvalStatus(scenario) : null).toBe("unapproved");
  });

  it("refuses to accept while a slot is missing from the map, and writes nothing", async () => {
    const dir = project();
    await writeProposal(dir, fixtureProposal(view({ slots: {} })));
    const refused = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view({ slots: {} }),
    });
    expect(refused).toEqual({ ok: false, why: "needs_map_entry", names: ["slots.product"] });
    expect(fs.existsSync(scenariosFile(dir))).toBe(false);
    const accepted = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view({ slots: { product: "/product/x" } }),
    });
    expect(accepted.ok).toBe(true);
    expect(fs.readFileSync(scenariosFile(dir), "utf8")).toContain("/product/x");
    expect(fs.readFileSync(scenariosFile(dir), "utf8")).not.toContain("{product}");
  });

  it("refuses an id already in the view or in the scenarios file, and leaves the file byte-identical", async () => {
    const dir = project();
    const existing = [
      "version: 1",
      "scenarios:",
      "  - id: cart-check",
      "    title: Already here",
      "    steps:",
      "      - open: /cart",
      "        page: cart",
      "",
    ].join("\n");
    fs.writeFileSync(scenariosFile(dir), existing);
    await writeProposal(dir, fixtureProposal(view(), "cart-check"));
    const result = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view({ journeyIds: ["cart-check"] }),
    });
    expect(result).toEqual({ ok: false, why: "already_in_scenarios" });
    expect(fs.readFileSync(scenariosFile(dir), "utf8")).toBe(existing);
  });

  it("keeps the comments and the first journey of an existing file byte for byte", async () => {
    const dir = project();
    const existing = [
      "# My journeys. Keep this comment.",
      "version: 1",
      "scenarios:",
      "  # The first one, written by hand.",
      "  - id: first-journey",
      "    title: First journey",
      "    steps:",
      "      - open: /cart",
      "        page: cart",
      "",
    ].join("\n");
    fs.writeFileSync(scenariosFile(dir), existing);
    await writeProposal(dir, fixtureProposal());
    const result = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result.ok).toBe(true);
    expect(fs.readFileSync(scenariosFile(dir), "utf8").startsWith(existing)).toBe(true);
    expect(loadScenarios(scenariosFile(dir)).map((s) => s.id)).toEqual([
      "first-journey",
      "cart-check",
    ]);
  });

  it("drops an approved key a hand-edited payload carries, so the journey is unapproved", async () => {
    const dir = project();
    const proposal = fixtureProposal();
    await writeProposal(dir, {
      ...proposal,
      payload: { ...proposal.payload, approved: { on: "2026-12-07", hash: `sha256:${HEX}` } },
    });
    const result = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result.ok).toBe(true);
    const text = fs.readFileSync(scenariosFile(dir), "utf8");
    expect(text).not.toContain("approved");
    const [scenario] = loadScenarios(scenariosFile(dir));
    expect(scenario ? approvalStatus(scenario) : null).toBe("unapproved");
  });

  it.each([
    ["an address of another site", { open: "https://evil.example/x", page: "product" }],
    ["an address with no scheme", { open: "//evil.example/x", page: "product" }],
    ["a path with a space", { open: "/a b", page: "product" }],
    ["a path with a backslash", { open: "/a\\b", page: "product" }],
    ["a card number to search", { search: "4111 1111 1111 1111", page: "search" }],
    ["a password word to search", { search: "my password", page: "search" }],
  ])("refuses a hand-edited payload with %s, and writes nothing", async (_name, step) => {
    const dir = project();
    const proposal = fixtureProposal();
    const before = fs.existsSync(scenariosFile(dir))
      ? fs.readFileSync(scenariosFile(dir), "utf8")
      : null;
    await writeProposal(dir, { ...proposal, payload: { ...proposal.payload, steps: [step] } });
    const result = await acceptProposal({
      projectDir: dir,
      id: "cart-check",
      scenariosFile: scenariosFile(dir),
      view: view(),
    });
    expect(result).toEqual({ ok: false, why: "invalid" });
    const after = fs.existsSync(scenariosFile(dir))
      ? fs.readFileSync(scenariosFile(dir), "utf8")
      : null;
    expect(after).toBe(before);
  });

  it("refuses a missing proposal, a kind it cannot build yet, and a payload that does not parse", async () => {
    const dir = project();
    const input = { projectDir: dir, scenariosFile: scenariosFile(dir), view: view() };
    expect(await acceptProposal({ ...input, id: "nope" })).toEqual({ ok: false, why: "not_found" });
    expect(await acceptProposal({ ...input, id: "../x" })).toEqual({ ok: false, why: "not_found" });

    const proposal = fixtureProposal();
    await writeProposal(dir, { ...proposal, kind: "check" });
    expect(await acceptProposal({ ...input, id: "cart-check" })).toEqual({
      ok: false,
      why: "unsupported_kind",
    });

    await writeProposal(dir, {
      ...proposal,
      payload: { ...proposal.payload, steps: [{ open: "/cart", page: "cart" }, "pay"] },
    });
    expect(await acceptProposal({ ...input, id: "cart-check" })).toEqual({
      ok: false,
      why: "invalid",
    });
    expect(fs.existsSync(scenariosFile(dir))).toBe(false);
  });
});

describe("the module keeps the rules it is built on", () => {
  it("does not fingerprint, approve or read the clock", () => {
    const source = fs.readFileSync(new URL("../src/ai/proposals.ts", import.meta.url), "utf8");
    expect(source).not.toContain("scenarioHash");
    expect(source).not.toContain("approved:");
    expect(source).not.toContain("Date.now");
  });
});

describe("suggestSchema and draftsOf", () => {
  const verbs = ["open", "search", "sort"];

  it("is a closed object of journeys, each with id, reason and steps, and steps with the given verbs", () => {
    const schema = suggestSchema(verbs);
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["journeys", "personas"]);
    const journeys = (schema.properties as Record<string, Record<string, unknown>>)?.journeys;
    const item = journeys?.items as Record<string, unknown>;
    expect(item.required).toEqual(["id", "reason", "steps"]);
    expect(item.additionalProperties).toBe(false);
    const step = (item.properties as Record<string, Record<string, unknown>>).steps
      ?.items as Record<string, unknown>;
    expect(step.required).toEqual(["verb", "target", "page"]);
    expect(step.additionalProperties).toBe(false);
    expect((step.properties as Record<string, Record<string, unknown>>).verb?.enum).toEqual(verbs);
  });

  it("returns no drafts unless the answer is an object with a journeys list, and caps them at five", () => {
    expect(draftsOf(null)).toEqual([]);
    expect(draftsOf(undefined)).toEqual([]);
    expect(draftsOf([])).toEqual([]);
    expect(draftsOf({})).toEqual([]);
    expect(draftsOf({ journeys: "x" })).toEqual([]);
    const nine = Array.from({ length: 9 }, (_, i) => ({ id: `j-${i}` }));
    expect(draftsOf({ journeys: nine })).toEqual(nine.slice(0, 5));
  });
});
