import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { approvalStatus, loadScenarios, StepSchema } from "../src/run/scenario.js";
import {
  checkAgainstProject,
  checkDraft,
  reviewNotes,
  reviewOf,
  STEP_EXAMPLES,
} from "../src/scenarios/draft.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-draft-"));
  created.push(dir);
  return dir;
}

function write(dir: string, name: string, text: string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

async function cli(args: string[]) {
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
  const code = await main(args, io);
  return { code, out, err };
}

/** Runs the command in a project folder, as a developer does from the folder of the project. */
async function inDir(dir: string, args: string[]) {
  const before = process.cwd();
  process.chdir(dir);
  try {
    return await cli(args);
  } finally {
    process.chdir(before);
  }
}

const MAP = {
  version: 1,
  slots: { product: "/product/a" },
  elements: {
    "product.add_to_cart": { page: "product", find: { role: "button", name: "Add to cart" } },
    "cart.checkout": { page: "cart", find: { role: "link", name: "Checkout" } },
    "own.favourite": { page: "product", find: { role: "button", name: "Save for later" } },
    "own.buy_now": { page: "product", find: { role: "button", name: "Buy now" } },
    "own.favourites": { page: "wishlist", find: { css: ".favourites li" } },
  },
};

const OWN_ELEMENTS = `version: 1
elements:
  own.favourite:
    type: action
  own.buy_now:
    type: action
  own.favourites:
    type: layout
`;

/** A project folder: the config, the map and the project's own elements, and any scenarios file given. */
function project(scenarios: string | null = null): string {
  const dir = scratch();
  write(dir, "meyar.config.yaml", "version: 1\nmode: builder\ncountries: [SA]\nlanguages: [en]\n");
  write(dir, "meyar.map.json", JSON.stringify(MAP));
  write(dir, "meyar-rules/elements.yaml", OWN_ELEMENTS);
  if (scenarios !== null) write(dir, "meyar.scenarios.yaml", scenarios);
  return dir;
}

const GOOD_DRAFT = `version: 1
scenarios:
  - id: saved-then-added
    title: Saved for later, then added
    steps:
      - open: /
        page: home
      - press: own.favourite
        page: product
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
      - checkout
cannot:
  - part: Sign in before paying
    why: sign_in
`;

const HAND_WRITTEN = `version: 1
scenarios:
  - id: main-journey
    title: Add a product and open the checkout
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
      - checkout
`;

/** A draft with one journey whose steps are given, on the web. */
function draftWith(steps: string, id = "my-journey"): string {
  return `version: 1
scenarios:
  - id: ${id}
    title: A journey
    steps:
${steps}
`;
}

describe("meyar scenarios propose --from: the rules, through the command", () => {
  it("writes the proposal, prints each journey, the parts no journey can do, and the approve command", async () => {
    const dir = project();
    write(dir, "draft.yaml", GOOD_DRAFT);
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(
      /saved-then-added {2}open \/ → press own\.favourite → open \/product\/a/u,
    );
    expect(result.out).toMatch(
      /step 2 {2}press own\.favourite\n {4}own\.favourite {2}"Save for later"/u,
    );
    expect(result.out).toMatch(/step 4 {2}add to cart/u);
    expect(result.out).toMatch(/No journey can do:\n {2}Sign in before paying: /u);
    expect(result.out).toMatch(/meyar scenarios approve --from meyar\.scenarios\.proposed\.yaml/u);
    const proposal = loadScenarios(path.join(dir, "meyar.scenarios.proposed.yaml"));
    expect(proposal.map((scenario) => scenario.id)).toEqual(["saved-then-added"]);
    expect(proposal.every((scenario) => approvalStatus(scenario) === "unapproved")).toBe(true);
  });

  it("says that an element the map lacks is to be proposed, with the command that finds it", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      draftWith(`      - open: /
        page: home
      - open_item: { list: catalogue.items, place: 1 }
        page: product
      - add_to_cart: true
        page: product`),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(
      /not in the map: catalogue\.items \(step 2\)\. Propose it: meyar explore <address>/u,
    );
  });

  it("never writes the proposal over the approved journeys or over the draft", () => {
    const refusalOf = (...args: string[]): string => {
      const parsed = parseCommand(["scenarios", "propose", ...args]);
      return "message" in parsed ? String(parsed.message) : "accepted";
    };
    expect(refusalOf("--from", "draft.yaml", "--out", "./meyar.scenarios.yaml")).toMatch(
      /--out and --scenarios cannot be the same file/u,
    );
    expect(refusalOf("--out", "meyar.scenarios.yaml")).toMatch(
      /--out and --scenarios cannot be the same file/u,
    );
    expect(refusalOf("--from", "draft.yaml", "--out", "draft.yaml")).toMatch(
      /--from and --out cannot be the same file/u,
    );
    expect(refusalOf("--from", "meyar.scenarios.proposed.yaml")).toMatch(
      /--from and --out cannot be the same file/u,
    );
    expect(refusalOf("--from", "draft.yaml")).toBe("accepted");
  });

  it("says a control mapped by its role alone is known only on the page, and names an app's own command", () => {
    const steps = [{ verb: "open_cart", page: "cart", target: null, variant: null }] as const;
    const map = {
      version: 1,
      slots: {},
      elements: { "cart.open": { page: "cart", find: { role: "button" } } },
    } as unknown as Parameters<typeof reviewOf>[1];
    const journey = { id: "cart", title: "Cart", steps };
    const web = reviewOf({ ...journey, platform: "web" }, map, new Set(["cart"]), false);
    expect(web.steps[0]?.controls).toEqual([
      {
        element: "cart.open",
        state: "mapped",
        words: "known only on the page, by its role button",
      },
    ]);
    const app = reviewOf({ ...journey, platform: "android" }, map, new Set(["cart"]), false);
    expect(reviewNotes(app).join("\n")).toMatch(/Propose it: meyar explore --platform android$/u);
  });

  it("refuses a page that is named only once, as a note and not an error", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      draftWith(`      - open: /product/a
        page: brand_new_page
      - add_to_cart: true
        page: product`),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(
      /page brand_new_page is used by no element, rule or earlier journey/u,
    );
  });

  it("refuses an approval at three levels, names each line, and writes nothing", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      `version: 1
approved: true
scenarios:
  - id: a-journey
    title: One
    approval: yes
    steps:
      - open: /
        page: home
      - checkout
      - press: own.favourite
        hash: sha256:abc
`,
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/draft\.yaml:2: A draft cannot hold an approval \(approved\)/u);
    expect(result.err).toMatch(/draft\.yaml:6: A draft cannot hold an approval \(approval\)/u);
    expect(result.err).toMatch(/draft\.yaml:12: A draft cannot hold an approval \(hash\)/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });

  it("refuses an unknown step, with the closest steps and the steps of the platform", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      draftWith(`      - open: /
        page: home
      - pres: own.favourite\n        page: product`),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/unknown step "pres"\. Closest steps: press\./u);
    expect(result.err).toMatch(/The steps of the web: .*add_to_cart/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });

  it("refuses a step the platform does not have, in the words of its platform", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      `version: 1
scenarios:
  - id: app-journey
    title: An app journey
    platform: android
    steps:
      - open_item: { list: catalogue.items, place: 1 }
        page: list
`,
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(
      /Journey app-journey uses open_item, which is not available on Android/u,
    );
  });

  it("refuses an element that neither the pack nor the project defines, with the closest names", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      draftWith(`      - open: /
        page: home
      - press: own.favouritte\n        page: product`),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(
      /names own\.favouritte, which neither the pack nor your project defines/u,
    );
    expect(result.err).toMatch(/Closest names: own\.favourite, own\.favourites\./u);
    expect(result.err).toMatch(/declare it in meyar-rules\/elements\.yaml/u);
  });

  it("refuses a press whose mapped words the safety rules refuse for that step", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      draftWith(`      - open: /
        page: home
      - press: own.buy_now\n        page: product`),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(
      /presses own\.buy_now, whose words "Buy now" the safety rules refuse/u,
    );
    expect(result.err).toMatch(/Leave the step out, or name the part under cannot/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });

  it("refuses an id the scenarios file already has, and asks for another", async () => {
    const dir = project(HAND_WRITTEN);
    write(
      dir,
      "draft.yaml",
      draftWith(
        `      - open: /
        page: home
      - checkout`,
        "main-journey",
      ),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(
      /main-journey is already in meyar\.scenarios\.yaml: give this journey another id/u,
    );
    expect(fs.readFileSync(path.join(dir, "meyar.scenarios.yaml"), "utf8")).toBe(HAND_WRITTEN);
  });

  it("refuses an id given twice in the draft", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      `version: 1
scenarios:
  - id: twice
    title: One
    steps:
      - open: /
        page: home
      - checkout
  - id: twice
    title: Two
    steps:
      - open: /
        page: home
      - checkout
`,
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/twice appears twice in the draft/u);
  });

  it("refuses an id that is a journey of another platform", async () => {
    const dir = project(`version: 1
scenarios:
  - id: shared-id
    title: An app journey
    platform: android
    steps:
      - open: /
        page: home
      - checkout
`);
    write(
      dir,
      "draft.yaml",
      draftWith(
        `      - open: /
        page: home
      - checkout`,
        "shared-id",
      ),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/shared-id is a journey of another platform/u);
  });

  it("refuses a file that is not YAML or JSON, with its name", async () => {
    const dir = project();
    write(dir, "draft.yaml", "scenarios: [\n");
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/draft\.yaml/u);
  });

  it("prints a coupon journey's code as (code) in --json, and never in an error", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      draftWith(`      - open: /
        page: home
      - add_to_cart: true
        page: cart
      - open_cart: true
        page: cart
      - apply_coupon: WELCOME-2026
        page: cart
      - checkout`),
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml", "--json"]);
    expect(result.code).toBe(0);
    expect(result.out).not.toContain("WELCOME-2026");
    const object = JSON.parse(result.out) as { journeys: { journey: string }[] };
    expect(object.journeys[0]?.journey).toContain("apply coupon (code)");
    write(
      dir,
      "bad.yaml",
      draftWith(`      - open: /
        page: home
      - apply_coupon: WELCOME-2026\n        page: cart\n      - pres: x`),
    );
    const refused = await inDir(dir, ["scenarios", "propose", "--from", "bad.yaml"]);
    expect(refused.code).toBe(2);
    expect(refused.err).not.toContain("WELCOME-2026");
  });

  it("writes nothing when the draft is refused, even when another journey is fine", async () => {
    const dir = project();
    write(
      dir,
      "draft.yaml",
      `version: 1
scenarios:
  - id: fine
    title: Fine
    steps:
      - open: /
        page: home
      - checkout
  - id: broken
    title: Broken
    steps:
      - open: /
        page: home
      - pres: x
`,
    );
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });

  it("keeps the other journeys of an existing proposal file and replaces the one with the same id", async () => {
    const dir = project();
    write(
      dir,
      "meyar.scenarios.proposed.yaml",
      `version: 1
scenarios:
  - id: other
    title: Kept
    steps:
      - open: /
        page: home
      - checkout
  - id: saved-then-added
    title: Old
    steps:
      - open: /
        page: home
      - checkout
`,
    );
    write(dir, "draft.yaml", GOOD_DRAFT);
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(0);
    const ids = loadScenarios(path.join(dir, "meyar.scenarios.proposed.yaml")).map((s) => s.id);
    expect(ids).toEqual(["other", "saved-then-added"]);
    expect(fs.readFileSync(path.join(dir, "meyar.scenarios.proposed.yaml"), "utf8")).toContain(
      "Saved for later, then added",
    );
  });

  it("stops when the proposal file cannot be read, and leaves it as it is", async () => {
    const dir = project();
    const broken = "version: 1\nscenarios: [\n";
    write(dir, "meyar.scenarios.proposed.yaml", broken);
    write(dir, "draft.yaml", GOOD_DRAFT);
    const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(fs.readFileSync(path.join(dir, "meyar.scenarios.proposed.yaml"), "utf8")).toBe(broken);
  });

  it("gives the approved journey that approvalStatus calls approved", async () => {
    const dir = project();
    write(dir, "draft.yaml", GOOD_DRAFT);
    expect((await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"])).code).toBe(0);
    const approve = await inDir(dir, [
      "scenarios",
      "approve",
      "--from",
      "meyar.scenarios.proposed.yaml",
      "--yes",
    ]);
    expect(approve.code).toBe(0);
    const approved = loadScenarios(path.join(dir, "meyar.scenarios.yaml"));
    expect(approved.map((scenario) => approvalStatus(scenario))).toEqual(["approved"]);
  });

  it("shows every step and the words of every control before a journey is approved", async () => {
    const dir = project();
    write(dir, "draft.yaml", GOOD_DRAFT);
    await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    const result = await inDir(dir, [
      "scenarios",
      "approve",
      "saved-then-added",
      "--from",
      "meyar.scenarios.proposed.yaml",
    ]);
    expect(result.out).toMatch(/step 2 {2}press own\.favourite/u);
    expect(result.out).toMatch(/own\.favourite {2}"Save for later"/u);
    expect(result.out).toMatch(/step 4 {2}add to cart/u);
    // The map has elements on the product page, so it is not a page that nothing uses.
    expect(result.out).not.toMatch(/page product is used by no/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.yaml"))).toBe(true);
  });

  it("says so, and still approves, when the map cannot be read", async () => {
    const dir = project();
    write(dir, "draft.yaml", GOOD_DRAFT);
    await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    fs.rmSync(path.join(dir, "meyar.map.json"));
    const result = await inDir(dir, [
      "scenarios",
      "approve",
      "saved-then-added",
      "--from",
      "meyar.scenarios.proposed.yaml",
    ]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/the map cannot be read, so its words are not shown/u);
    expect(result.out).toMatch(/Approved: saved-then-added/u);
  });
});

describe("the ten examples of the journeys contract, as drafts", () => {
  const EXAMPLES = [
    `      - open: /
        page: home
      - search: coffee
        page: results
      - open_item: { list: catalogue.items, place: 1 }
        page: product
      - add_to_cart: true
        page: product
      - checkout`,
    `      - open: /product/a
        page: product
      - open_item: { list: own.recommendations, place: 1 }
        page: product
      - add_to_cart: true
        page: product`,
    `      - open: /
        page: home
      - open_item: { list: own.banners, place: 1 }
        page: product
      - add_to_cart: true
        page: product`,
    `      - open: /category/shirts
        page: category
      - choose: { element: own.filter, option: Red }
        page: category
      - open_item: { list: catalogue.items, place: 2 }
        page: product
      - choose: { element: own.size, option: M }
        page: product
      - add_to_cart: true
        page: product`,
    `      - open: /
        page: home
      - add_to_cart: true
        page: cart
      - open_cart: true
        page: cart
      - apply_coupon: WELCOME10
        page: cart
      - checkout`,
    `      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
      - set_quantity: 3
        page: cart`,
    `      - open: /
        page: home
      - add_to_cart: true
        page: product
      - open_cart: true
        page: cart
      - remove_from_cart: true
        page: cart`,
    `      - open: /
        page: home
      - add_to_cart: true
        page: product
      - switch_language: en
        page: product
      - open_cart: true
        page: cart`,
    `      - open: /product/a?utm_campaign=spring
        page: product
      - open_item: { list: catalogue.items, place: 1 }
        page: product
      - add_to_cart: true
        page: product`,
    `      - open: /
        page: home
      - press: own.favourite
        page: product
      - open: /wishlist
        page: wishlist
      - open_item: { list: own.favourites, place: 1 }
        page: product
      - add_to_cart: true
        page: product`,
  ];

  EXAMPLES.forEach((steps, index) => {
    it(`example ${index + 1} is accepted as a draft`, () => {
      const check = checkDraft(`example-${index + 1}.yaml`, draftWith(steps), "web");
      expect(check.problems).toEqual([]);
      expect(check.draft.journeys).toHaveLength(1);
    });
  });
});

describe("a name of the map in place of its value (spec 010, T133)", () => {
  it("is refused for open, with the address that the map gives the name", async () => {
    for (const target of ["product", '"{product}"']) {
      const dir = project();
      write(dir, "draft.yaml", draftWith(`      - open: ${target}\n        page: product`));
      const result = await inDir(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
      expect(result.code).toBe(2);
      expect(result.err).toMatch(
        /draft\.yaml:6: step 1 \(open\) opens \{?product\}?, which is no address/u,
      );
      expect(result.err).toContain("product is a name in the map: write /product/a.");
    }
  });

  it("is refused for search only when nobody would search for it", () => {
    const problemsOf = (words: string) => {
      const text = draftWith(
        `      - open: /search\n        page: search\n      - search: "${words}"\n        page: results`,
      );
      const { draft } = checkDraft("d.yaml", text, "web");
      return checkAgainstProject(draft, {
        scenariosName: "meyar.scenarios.yaml",
        elements: new Set(["search.input"]),
        map: { version: 1, elements: {}, slots: { product: "/product/a", search_term: "coffee" } },
        existingOurs: () => new Set(),
        existingTheirs: () => new Set(),
      } as unknown as Parameters<typeof checkAgainstProject>[1]).map((problem) => problem.message);
    };
    expect(problemsOf("search_term")[0]).toContain(
      "search_term is a name in the map: write coffee.",
    );
    expect(problemsOf("{search_term}")[0]).toContain("write the words the shopper types");
    expect(problemsOf("product")).toEqual([]);
    expect(problemsOf("coffee beans")).toEqual([]);
  });
});

describe("a step written in the wrong shape (spec 010, T133)", () => {
  it.each(Object.entries(STEP_EXAMPLES))(
    "the example of %s is a step Meyar takes",
    (verb, text) => {
      const parsed = StepSchema.safeParse(parse(text));
      expect(parsed.success, text).toBe(true);
      expect(text).toContain(verb);
    },
  );

  it("is refused with its line and the verb's own shape", () => {
    const { problems } = checkDraft("d.yaml", draftWith("      - open: /product/a"), "web");
    expect(problems).toHaveLength(1);
    expect(problems[0]?.line).toBe(6);
    expect(problems[0]?.message).toContain(`Write open like this: - ${STEP_EXAMPLES.open}`);
  });
});

describe("a web draft that opens no page first (spec 010, T133)", () => {
  const steps = "      - search: coffee\n        page: results";

  it("is refused with the step's line and what to write, since a browser starts on no page", () => {
    const { problems } = checkDraft("draft.yaml", draftWith(steps), "web");
    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toMatch(
      /the first step opens a page of the store.*such as open: \/ with page: home/u,
    );
    expect(problems[0]?.line).toBe(6);
  });

  it("is accepted with an open step before it", () => {
    const opened = draftWith(`      - open: /\n        page: home\n${steps}`);
    expect(checkDraft("draft.yaml", opened, "web").problems).toEqual([]);
  });
});

describe("meyar scenarios propose --from: the arguments", () => {
  it("accepts --from with propose, and --json only with it", () => {
    const accepted = parseCommand(["scenarios", "propose", "--from", "d.yaml", "--json"]);
    expect(accepted.command).toBe("scenarios");
    expect(parseCommand(["scenarios", "propose", "--json"]).command).toBe("error");
  });

  it("refuses a draft and a scenarios file that are the same file", () => {
    const same = parseCommand([
      "scenarios",
      "propose",
      "--from",
      "m.yaml",
      "--scenarios",
      "m.yaml",
    ]);
    expect(same.command).toBe("error");
  });

  it("refuses --from with status, and --yes with propose", () => {
    expect(parseCommand(["scenarios", "status", "--from", "d.yaml"]).command).toBe("error");
    expect(parseCommand(["scenarios", "propose", "--from", "d.yaml", "--yes"]).command).toBe(
      "error",
    );
  });
});

const COUPON_SCENARIOS = `version: 1
scenarios:
  - id: coupon-journey
    title: A coupon lowers the total
    steps:
      - open: /
        page: home
      - add_to_cart: true
        page: cart
      - apply_coupon: WELCOME-2026
        page: cart
`;

describe("a coupon code is never given to a machine", () => {
  it("scenarios status --json shows (code) for the coupon, and the terminal keeps the words", async () => {
    const dir = project(COUPON_SCENARIOS);
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    const machine = await cli(["scenarios", "status", "--scenarios", scenarios, "--json"]);
    expect(machine.code).toBe(0);
    expect(machine.out).not.toContain("WELCOME-2026");
    const rows = JSON.parse(machine.out) as { journey: string }[];
    expect(rows[0]?.journey).toContain("apply coupon (code)");
    const terminal = await cli(["scenarios", "status", "--scenarios", scenarios]);
    expect(terminal.out).toContain("apply coupon WELCOME-2026");
  });
});
