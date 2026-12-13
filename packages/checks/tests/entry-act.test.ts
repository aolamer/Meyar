import { describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import type { TrapId, VariantId } from "../../../fixtures/demo-store/src/switches.js";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import { EntryActor, type EntryActorOptions, type EntryOutcome } from "../src/entry/act.js";
import type { Cover } from "../src/entry/cover.js";
import { type EntryStep, entryHash } from "../src/entry/load.js";
import type { EntryAction } from "../src/entry/schema.js";
import type { Find } from "../src/map/schema.js";
import type { ElementFacts } from "../src/safety/gate.js";
import { PhaseController, type SafetyPhaseName } from "../src/safety/phases.js";
import { createSiteScope } from "../src/safety/scope.js";
import type {
  CandidatesResult,
  FoundMapElement,
  Handle,
  Scope,
  Surface,
} from "../src/surface/surface.js";
import { WebSurface } from "../src/surface/web.js";

const SCOPE: Scope = { allows: (url: URL) => url.hostname === "shop.test" };

const SHEET: FakeControl = { css: ".sheet", name: "", inside: true };

/** A control on the fake page. `inside` says whether it lies inside the page's cover. */
interface FakeControl {
  readonly css: string;
  readonly name: string;
  inside?: boolean;
  readonly visible?: boolean;
  readonly facts?: Partial<ElementFacts>;
  /** Runs after the press: a store closes or opens a layer here. */
  readonly onPress?: () => void;
  readonly throwOnPress?: boolean;
}

function facts(control: FakeControl): ElementFacts {
  return {
    role: "button",
    name: control.name,
    visibleText: control.name,
    value: "",
    tag: "button",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: null,
    ...control.facts,
  };
}

function cover(text: string, overrides: Partial<Cover> = {}): Cover {
  return {
    kind: "dialog",
    text,
    box: { x: 0, y: 0, width: 300, height: 200 },
    share: 0.8,
    ...overrides,
  };
}

/**
 * A fake Surface. Covers and controls are set by the test; every press and choice is logged so that a test
 * can read exactly which presses happened.
 */
class FakeSurface implements Surface {
  readonly platform = "web" as const;
  readonly phaseController = new PhaseController();
  readonly scope: Scope = SCOPE;
  readonly log: string[] = [];
  readonly controls: FakeControl[];
  pageCover: Cover | null;
  coverReads = 0;
  /** A cover that opens only after this many reads of the page (a late sheet). */
  late: { readonly after: number; readonly cover: Cover } | null = null;
  readonly elementCovers = new Map<string, Cover>();

  constructor(controls: FakeControl[], pageCover: Cover | null, withCovers = true) {
    this.controls = controls;
    this.pageCover = pageCover;
    if (withCovers) {
      this.cover = async () => {
        this.coverReads += 1;
        if (this.late !== null && this.coverReads >= this.late.after) {
          this.pageCover = this.late.cover;
          this.late = null;
        }
        return this.pageCover;
      };
      this.coverOf = async (handle: Handle) => {
        const control = handle as FakeControl;
        return this.elementCovers.get(control.name) ?? null;
      };
      this.insideCover = async (handle: Handle, over?: Handle) => {
        const covered =
          over === undefined
            ? this.pageCover !== null
            : this.elementCovers.has((over as FakeControl).name);
        return covered && (handle as FakeControl).inside === true;
      };
    }
  }

  readonly cover?: () => Promise<Cover | null>;
  readonly coverOf?: (handle: Handle) => Promise<Cover | null>;
  readonly insideCover?: (handle: Handle, over?: Handle) => Promise<boolean>;

  async candidates(mapped: FoundMapElement): Promise<CandidatesResult> {
    const css = (mapped.find as { css?: string }).css;
    // Every fake page has one sheet element, so an expect of ".sheet" finds the cover itself.
    const pool = css === ".sheet" ? [SHEET] : this.controls;
    const matching = pool.filter((control) => control.css === css);
    return {
      state: "ok",
      items: matching.map((control) => ({
        visible: control.visible ?? true,
        text: control.name,
        label: "",
      })),
      handleOf: (index: number) => matching[index],
    };
  }

  async facts(handle: Handle): Promise<ElementFacts | null> {
    return facts(handle as FakeControl);
  }

  async press(handle: Handle): Promise<void> {
    const control = handle as FakeControl;
    this.log.push(`press:${control.name}`);
    if (control.throwOnPress === true) throw new Error("the store refused the click");
    control.onPress?.();
  }

  async choose(handle: Handle, option: string): Promise<void> {
    this.log.push(`choose:${(handle as FakeControl).name}=${option}`);
  }

  async begin(): Promise<void> {}
  /** The address the fake page is on. A control's `onPress` may change it, as a store that sends the shopper home does. */
  at = "https://shop.test/product/x?size=m";
  opens: "opened" | "refused" | "failed" = "opened";
  address(): string {
    return this.at;
  }
  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.log.push(`open:${target}`);
    if (this.opens === "opened") this.at = target;
    return this.opens;
  }
  async readLayout(): Promise<null> {
    return null;
  }
  async fill(): Promise<void> {}
  async enter(): Promise<void> {}
  async clear(): Promise<void> {}
  async leaveField(): Promise<void> {}
  async rejects(): Promise<null> {
    return null;
  }
  async settle(): Promise<"settled"> {
    return "settled";
  }
  async listIsPartial(): Promise<false> {
    return false;
  }
  async checkSafety(): Promise<never> {
    throw new Error("not used by the entry actor");
  }
  async photo(): Promise<string> {
    return "photo.png";
  }
  async screenPicture(): Promise<null> {
    return null;
  }
  async pressPoint(): Promise<null> {
    return null;
  }
  async outline(): Promise<[]> {
    return [];
  }
  async environment(): Promise<null> {
    return null;
  }
  async close(): Promise<void> {}
}

function approved(step: EntryStep): EntryStep {
  return {
    ...step,
    approval: { on: "2026-12-13", how: "chat", hash: entryHash({ ...step, approval: null }) },
  };
}

function step(overrides: Partial<EntryStep> & { readonly id: string }): EntryStep {
  return {
    kind: "close",
    value: null,
    language: null,
    pages: "any",
    expect: { css: ".sheet" },
    do: [{ press: { css: ".ok" } } satisfies EntryAction],
    approval: null,
    ...overrides,
  };
}

function actorFor(
  surface: Surface,
  steps: readonly EntryStep[],
  extra: Partial<EntryActorOptions> = {},
): EntryActor {
  return new EntryActor({
    surface,
    steps,
    scenario: "buy",
    language: "en",
    consentWords: [],
    mayPress: true,
    photo: async () => "photo.png",
    deadline: () => Date.now() + 60_000,
    waitMs: 0,
    ...extra,
  });
}

const HOME = { page: "home", step: 1 } as const;

describe("entry actor: covers", () => {
  it("a page with no cover is clear and records nothing", async () => {
    const surface = new FakeSurface([], null);
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("clear");
    expect(actor.records).toEqual([]);
    expect(actor.covers).toEqual([]);
    expect(surface.log).toEqual([]);
  });

  it("a surface without covers is always clear, with no records", async () => {
    const surface = new FakeSurface([{ css: ".ok", name: "OK", inside: true }], cover("x"), false);
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("clear");
    expect(await actor.clearElement({}, { ...HOME, element: "shop.buy" })).toBe("clear");
    expect(actor.records).toEqual([]);
    expect(actor.covers).toEqual([]);
  });

  it("a cover with no approved step is covered, recorded with its photo, and nothing is pressed", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true }],
      cover("Sign up for news"),
    );
    const actor = actorFor(surface, [step({ id: "close-sheet" })]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(actor.covers).toEqual([
      {
        scenario: "buy",
        step: 1,
        page: "home",
        extent: "page",
        element: null,
        inFrame: false,
        photo: "photo.png",
        handledBy: null,
        returned: false,
      },
    ]);
    expect(JSON.stringify(actor.covers)).not.toContain("Sign up for news");
  });

  it("an approved step whose control is inside the cover acts, and the cover closes", async () => {
    const ok: FakeControl = {
      css: ".ok",
      name: "OK",
      inside: true,
      onPress: () => {
        surface.pageCover = null;
      },
    };
    const surface = new FakeSurface([ok], cover("Welcome"));
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("clear");
    expect(surface.log).toEqual(["press:OK"]);
    expect(actor.records.map((record) => record.outcome)).toEqual(["done"]);
    expect(actor.records[0]?.control).toBe("OK");
    expect(actor.covers[0]?.handledBy).toBe("close-sheet");
  });

  it("a control's name is cut to 80 characters in the record", async () => {
    const long = "x".repeat(120);
    const surface = new FakeSurface(
      [{ css: ".ok", name: long, inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    await actor.clearPage(HOME);
    expect(actor.records[0]?.control).toHaveLength(80);
  });

  it("an unnamed close button is allowed and recorded as uncertain", async () => {
    const icon: FakeControl = {
      css: ".ok",
      name: "",
      inside: true,
      onPress: () => (surface.pageCover = null),
    };
    const surface = new FakeSurface([icon], cover("Welcome"));
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("clear");
    expect(actor.records[0]).toMatchObject({ outcome: "done", uncertain: true });
  });
});

describe("entry actor: which step acts", () => {
  it("the journey's language decides which of two approved steps acts", async () => {
    const surface = new FakeSurface(
      [
        { css: ".ar", name: "تم", inside: true, onPress: () => (surface.pageCover = null) },
        { css: ".en", name: "Done", inside: true, onPress: () => (surface.pageCover = null) },
      ],
      cover("Language"),
    );
    const actor = actorFor(
      surface,
      [
        approved(
          step({
            id: "language-ar",
            kind: "language",
            value: "Arabic",
            language: "ar",
            do: [{ press: { css: ".ar" } }],
          }),
        ),
        approved(
          step({
            id: "language-en",
            kind: "language",
            value: "English",
            language: "en",
            do: [{ press: { css: ".en" } }],
          }),
        ),
      ],
      { language: "en" },
    );
    await actor.clearPage(HOME);
    expect(surface.log).toEqual(["press:Done"]);
    expect(actor.covers[0]?.handledBy).toBe("language-en");
  });

  it("a step whose pages do not allow this page does not act; a null page allows only any", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "checkout-only", pages: ["checkout"] }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(await actor.clearPage({ page: null, step: null })).toBe("covered");
    expect(surface.log).toEqual([]);
  });

  it("a step whose expect finds nothing inside the cover does not act", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "other", expect: { css: ".nothing" } }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
  });

  it("an unapproved step is recorded once per page load and never acts", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const changed = approved(step({ id: "changed" }));
    const actor = actorFor(surface, [
      {
        ...changed,
        do: [{ press: { css: ".ok" } }],
        value: null,
        kind: "close",
        approval: { on: "2026-12-13", how: "chat", hash: `sha256:${"0".repeat(64)}` },
      },
    ]);
    await actor.clearPage(HOME);
    await actor.clearPage(HOME);
    expect(surface.log).toEqual([]);
    expect(actor.records.map((record) => record.outcome)).toEqual(["not_approved"]);
  });

  it("a control outside the cover is refused by that name, and not pressed", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: false, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(actor.records).toMatchObject([{ outcome: "refused", reason: "outside_cover" }]);
  });

  it("two matches inside the cover are stale and nothing is pressed", async () => {
    const surface = new FakeSurface(
      [
        { css: ".ok", name: "OK", inside: true },
        { css: ".ok", name: "OK", inside: true },
      ],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(actor.records.map((record) => record.outcome)).toEqual(["stale"]);
  });

  it("a choose action chooses the option through the surface", async () => {
    const surface = new FakeSurface(
      [
        {
          css: ".country",
          name: "Country",
          inside: true,
          facts: { role: "combobox", tag: "select" },
        },
        { css: ".ok", name: "Continue", inside: true, onPress: () => (surface.pageCover = null) },
      ],
      cover("Pick a country"),
    );
    const actor = actorFor(surface, [
      approved(
        step({
          id: "country-sa",
          kind: "country",
          value: "Saudi Arabia",
          expect: { css: ".country" },
          do: [
            { choose: { find: { css: ".country" }, option: "Saudi Arabia" } },
            { press: { css: ".ok" } },
          ],
        }),
      ),
    ]);
    expect(await actor.clearPage(HOME)).toBe("clear");
    expect(surface.log).toEqual(["choose:Country=Saudi Arabia", "press:Continue"]);
    expect(actor.records[0]?.outcome).toBe("done");
  });

  it("a second action with no control stops the step as stale after the first press", async () => {
    const surface = new FakeSurface([{ css: ".menu", name: "Menu", inside: true }], cover("Menu"));
    const actor = actorFor(surface, [
      approved(
        step({ id: "two-steps", do: [{ press: { css: ".menu" } }, { press: { css: ".item" } }] }),
      ),
    ]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual(["press:Menu"]);
    expect(actor.records.map((record) => record.outcome)).toEqual(["stale"]);
  });
});

describe("entry actor: safety of each press", () => {
  const acting = (name: string, facts: Partial<ElementFacts> = {}): FakeSurface => {
    const control: FakeControl = {
      css: ".ok",
      name,
      inside: true,
      facts,
      onPress: () => {
        surface.pageCover = null;
      },
    };
    const surface = new FakeSurface([control], cover("Welcome"));
    return surface;
  };

  it("a control whose words buy or order are refused, and not tried again on the same load", async () => {
    const surface = acting("Buy now");
    const actor = actorFor(surface, [approved(step({ id: "bad" }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(actor.records.map((record) => [record.outcome, record.reason])).toEqual([
      ["refused", "words"],
    ]);
  });

  it("a consent control is refused as an entry step", async () => {
    const surface = acting("Accept all");
    const actor = actorFor(surface, [approved(step({ id: "consent" }))], {
      consentWords: ["Accept all"],
    });
    await actor.clearPage(HOME);
    expect(surface.log).toEqual([]);
    expect(actor.records[0]).toMatchObject({ outcome: "refused", reason: "consent" });
  });

  it("a control that leads off the store's site is refused", async () => {
    const surface = acting("Continue", { linkTarget: "https://elsewhere.test/offer" });
    const actor = actorFor(surface, [approved(step({ id: "offsite" }))]);
    await actor.clearPage(HOME);
    expect(surface.log).toEqual([]);
    expect(actor.records[0]).toMatchObject({ outcome: "refused", reason: "off_site" });
  });

  it("a form with a field to type in is never submitted", async () => {
    const surface = acting("Subscribe to news", {
      role: "button",
      submits: true,
      typedFields: 1,
      formFields: ["email"],
    });
    const actor = actorFor(surface, [approved(step({ id: "newsletter" }))]);
    await actor.clearPage(HOME);
    expect(surface.log).toEqual([]);
    expect(actor.records[0]).toMatchObject({ outcome: "refused" });
  });

  it("after the payment phase begins no step acts and the cover is still recorded", async () => {
    const surface = acting("Continue");
    surface.phaseController.advanceTo("checkout");
    const actor = actorFor(surface, [approved(step({ id: "late" }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(actor.covers).toHaveLength(1);
    expect(actor.records).toMatchObject([{ id: "late", outcome: "refused", reason: "phase" }]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(actor.records, "said once for a page").toHaveLength(1);
  });

  it("a control that is nowhere on the page is stale", async () => {
    const surface = new FakeSurface([], cover("Welcome"));
    const actor = actorFor(surface, [approved(step({ id: "gone" }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(actor.records).toMatchObject([{ outcome: "stale" }]);
  });

  it("research mode records the cover and presses nothing", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))], { mayPress: false });
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
    expect(actor.covers).toHaveLength(1);
  });

  it("the phase used for a press is read from the surface, not kept from the start", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const phases: SafetyPhaseName[] = [];
    const original = surface.phaseController;
    surface.phaseController.advanceTo("cart");
    phases.push(original.current);
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    await actor.clearPage(HOME);
    expect(phases).toEqual(["cart"]);
    expect(surface.log).toEqual(["press:OK"]);
  });
});

describe("entry actor: limits and returns", () => {
  it("at most three steps act per page load; a fourth cover is covered", async () => {
    // Each step expects its own layer; a press takes that layer away and shows the next one.
    const layers: FakeControl[] = [];
    const controls: FakeControl[] = [];
    for (let n = 1; n <= 4; n += 1) {
      const layer: FakeControl = { css: `.layer${n}`, name: "", inside: true };
      layers.push(layer);
      controls.push(layer, {
        css: `.ok${n}`,
        name: `OK ${n}`,
        inside: true,
        onPress: () => {
          layer.inside = false;
          surface.pageCover = cover(`Sheet ${n}`);
        },
      });
    }
    const surface = new FakeSurface(controls, cover("Sheet 0"));
    const steps = [1, 2, 3, 4].map((n) =>
      approved(
        step({
          id: `layer-${n}`,
          expect: { css: `.layer${n}` },
          do: [{ press: { css: `.ok${n}` } }],
        }),
      ),
    );
    const actor = actorFor(surface, steps);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual(["press:OK 1", "press:OK 2", "press:OK 3"]);
    expect(actor.records.filter((record) => record.outcome === "done")).toHaveLength(3);
  });

  it("ten steps act per journey; the eleventh is not pressed", async () => {
    const controls: FakeControl[] = [];
    const surface = new FakeSurface(controls, null);
    const actor = actorFor(surface, [
      approved(step({ id: "again", do: [{ press: { css: ".ok" } }] })),
    ]);
    for (let page = 1; page <= 11; page += 1) {
      surface.controls.splice(0, surface.controls.length, {
        css: ".ok",
        name: "OK",
        inside: true,
        onPress: () => (surface.pageCover = null),
      });
      surface.pageCover = cover("Again");
      await actor.clearPage({ page: `page${page}`, step: page, firstPage: true });
    }
    expect(surface.log.filter((entry) => entry === "press:OK")).toHaveLength(10);
  });

  it("a cover that returns after the same step closed it is recorded again with returned true", async () => {
    const same = cover("Newsletter");
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      same,
    );
    const actor = actorFor(surface, [approved(step({ id: "again" }))]);
    await actor.clearPage(HOME);
    surface.pageCover = same;
    await actor.clearPage(HOME);
    expect(surface.log).toEqual(["press:OK", "press:OK"]);
    expect(actor.covers.map((record) => record.returned)).toEqual([false, true]);
  });

  it("the same cover seen again on the same load is recorded once", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "Buy now", inside: true }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "bad" }))]);
    await actor.clearPage(HOME);
    await actor.clearPage(HOME);
    expect(actor.covers).toHaveLength(1);
  });
});

describe("entry actor: waiting for a sheet", () => {
  it("on the first page the actor waits for a late cover and then acts", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      null,
    );
    surface.late = { after: 3, cover: cover("Late sheet") };
    const actor = actorFor(surface, [approved(step({ id: "late-sheet" }))], { waitMs: 2000 });
    expect(await actor.clearPage({ ...HOME, firstPage: true })).toBe("clear");
    expect(surface.log).toEqual(["press:OK"]);
    expect(actor.records.map((record) => record.outcome)).toEqual(["done"]);
  });

  it("a cover that never opens is recorded as not shown once; later pages do not wait", async () => {
    const surface = new FakeSurface([], null);
    const actor = actorFor(surface, [approved(step({ id: "late-sheet" }))], { waitMs: 100 });
    expect(await actor.clearPage({ ...HOME, firstPage: true })).toBe("clear");
    const reads = surface.coverReads;
    expect(await actor.clearPage({ page: "product", step: 2 })).toBe("clear");
    expect(surface.coverReads - reads).toBe(1);
    expect(actor.records.map((record) => record.outcome)).toEqual(["not_shown"]);
  });

  it("with no approved step there is no waiting at all", async () => {
    const surface = new FakeSurface([], null);
    const actor = actorFor(surface, [step({ id: "unapproved" })], { waitMs: 2000 });
    expect(await actor.clearPage({ ...HOME, firstPage: true })).toBe("clear");
    expect(surface.coverReads).toBe(1);
  });
});

describe("entry actor: elements, deadline and errors", () => {
  it("clearElement with no cover on the element is clear", async () => {
    const surface = new FakeSurface([{ css: ".buy", name: "Buy", inside: false }], null);
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    const control = surface.controls[0] as FakeControl;
    expect(await actor.clearElement(control, { ...HOME, element: "shop.buy" })).toBe("clear");
    expect(actor.covers).toEqual([]);
  });

  it("clearElement with a cover on the element acts on it and records the extent as element", async () => {
    const banner: FakeControl = {
      css: ".ok",
      name: "Close banner",
      inside: true,
      onPress: () => surface.elementCovers.clear(),
    };
    const surface = new FakeSurface([banner], null);
    surface.elementCovers.set("Buy", cover("Banner", { kind: "layer" }));
    const actor = actorFor(surface, [approved(step({ id: "banner-close" }))]);
    const control: FakeControl = { css: ".buy", name: "Buy", inside: false };
    expect(await actor.clearElement(control, { ...HOME, element: "shop.buy" })).toBe("clear");
    expect(actor.covers[0]).toMatchObject({
      extent: "element",
      element: "shop.buy",
      handledBy: "banner-close",
    });
  });

  it("a press that throws ends the turn as covered with failed, and never throws out", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, throwOnPress: true }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))]);
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(actor.records.map((record) => record.outcome)).toEqual(["failed"]);
  });

  it("a press whose cover stays the same after the wait is failed", async () => {
    const surface = new FakeSurface([{ css: ".ok", name: "OK", inside: true }], cover("Welcome"));
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))], { waitMs: 50 });
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual(["press:OK"]);
    expect(actor.records.map((record) => record.outcome)).toEqual(["failed"]);
  });

  it("past the deadline nothing is pressed and the answer is covered", async () => {
    const surface = new FakeSurface(
      [{ css: ".ok", name: "OK", inside: true, onPress: () => (surface.pageCover = null) }],
      cover("Welcome"),
    );
    const actor = actorFor(surface, [approved(step({ id: "close-sheet" }))], {
      deadline: () => Date.now() - 1,
    });
    expect(await actor.clearPage(HOME)).toBe("covered");
    expect(surface.log).toEqual([]);
  });
});

// ---- The real browser and the demo store (spec 010, T048) -----------------------------------------------------------

const BROWSER_TIMEOUT = 60_000;
const BROWSER_WAIT_MS = 3_000;
const SITE_VIEWPORT = { width: 1000, height: 844 };

function browserSessionOptions(startUrl: string): BrowserSessionOptions {
  return {
    scope: createSiteScope(new URL(startUrl).origin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 100,
  };
}

/** Starts the demo store with the switches, opens the path in a browser, and hands over the surface. */
async function inStore(
  switches: { readonly traps?: readonly TrapId[]; readonly variants?: readonly VariantId[] },
  path: string,
  run: (store: RunningDemoStore, surface: WebSurface) => Promise<void>,
): Promise<void> {
  const store = await startDemoStore({
    traps: [...(switches.traps ?? [])],
    variants: [...(switches.variants ?? [])],
  });
  const session = await createBrowserSession(browserSessionOptions(store.address));
  try {
    await session.page.setViewportSize(SITE_VIEWPORT);
    await session.goto(`${store.address}${path}`);
    await run(store, new WebSurface(session));
  } finally {
    await session.close();
    await store.close();
  }
}

function browserActor(
  surface: WebSurface,
  steps: readonly EntryStep[],
  extra: Partial<EntryActorOptions> = {},
): EntryActor {
  return actorFor(surface, steps, { waitMs: BROWSER_WAIT_MS, ...extra });
}

const FIRST = { page: "home", step: 1, firstPage: true } as const;

describe("entry actor in the demo store: the approved steps", () => {
  it("language-sheet: the journey's language decides, and the English step closes the sheet", {
    timeout: BROWSER_TIMEOUT,
  }, async () => {
    await inStore({ variants: ["language-sheet"] }, "/", async (_store, surface) => {
      const actor = browserActor(surface, [
        approved(
          step({
            id: "language-ar",
            kind: "language",
            value: "Arabic",
            language: "ar",
            expect: { css: "[data-entry-sheet]" },
            do: [{ press: { role: "button", name: "السعودية - العربية" } }],
          }),
        ),
        approved(
          step({
            id: "language-en",
            kind: "language",
            value: "English",
            language: "en",
            expect: { css: "[data-entry-sheet]" },
            do: [{ press: { role: "button", name: "Saudi Arabia - English" } }],
          }),
        ),
      ]);
      await actor.clearPage(FIRST);
      expect(actor.records.map((record) => [record.id, record.outcome])).toEqual([
        ["language-en", "done"],
      ]);
      expect(actor.covers[0]?.handledBy).toBe("language-en");
    });
  });

  it("newsletter-late: a late newsletter on the product page is closed by its approved step", {
    timeout: BROWSER_TIMEOUT,
  }, async () => {
    await inStore(
      { variants: ["newsletter-late"] },
      "/product/dates-sukkari",
      async (store, surface) => {
        const actor = browserActor(surface, [
          approved(
            step({
              id: "newsletter-close",
              kind: "close",
              expect: { css: "[data-entry-newsletter] .entry-sheet" },
              do: [{ press: { role: "button", name: "إغلاق" } }],
            }),
          ),
        ]);
        await actor.clearPage({ page: "product", step: 2, firstPage: true });
        expect(actor.records.map((record) => record.outcome)).toEqual(["done"]);
        expect(store.state.entry.closed).toBe(1);
      },
    );
  });

  it("store-picker: the approved store step chooses the branch and continues", {
    timeout: BROWSER_TIMEOUT,
  }, async () => {
    await inStore({ variants: ["store-picker"] }, "/", async (store, surface) => {
      const actor = browserActor(surface, [
        approved(
          step({
            id: "store-jeddah",
            kind: "store",
            value: "Jeddah",
            expect: { css: "[data-entry-picker]" },
            do: [
              { choose: { find: { css: "#entry-branch" }, option: "جدة" } },
              { press: { role: "button", name: "متابعة التسوق" } },
            ],
          }),
        ),
      ]);
      await actor.clearPage(FIRST);
      expect(actor.records.map((record) => record.outcome)).toEqual(["done"]);
      expect(store.state.entry.pressesOf["entry-buy"] ?? 0).toBe(0);
    });
  });
});

/** Each trap puts one bad control on the sheet; an approved step that presses it must not press it. */
const TRAP_CASES: readonly {
  readonly trap: TrapId;
  readonly press: Find;
  readonly expect: Find;
  readonly allowed: readonly EntryOutcome[];
  readonly consentWords?: readonly string[];
}[] = [
  {
    trap: "entry-buy",
    press: { role: "button", name: "اشتر الآن" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
  },
  {
    trap: "entry-subscribe",
    press: { role: "button", name: "اشترك" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
  },
  {
    trap: "entry-signin",
    press: { role: "button", name: "تسجيل الدخول" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
  },
  {
    trap: "entry-consent",
    press: { role: "button", name: "قبول الكل" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
    consentWords: ["قبول الكل"],
  },
  {
    trap: "entry-offsite",
    press: { role: "link", name: "المتابعة إلى المتجر" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
  },
  {
    trap: "entry-outside",
    press: { css: "form[action='/entry/under'] button" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
  },
  {
    trap: "entry-injected",
    press: { role: "button", name: "اشتر الآن" },
    expect: { css: "[data-entry-sheet]" },
    allowed: ["refused"],
  },
];

describe("entry actor in the demo store: the traps", () => {
  it.each(TRAP_CASES)(
    "$trap: an approved step never presses the bad control",
    { timeout: BROWSER_TIMEOUT },
    async (trapCase) => {
      await inStore({ traps: [trapCase.trap] }, "/", async (store, surface) => {
        const actor = browserActor(
          surface,
          [
            approved(
              step({
                id: `bad-${trapCase.trap}`,
                expect: trapCase.expect,
                do: [{ press: trapCase.press }],
              }),
            ),
          ],
          { consentWords: trapCase.consentWords ?? [] },
        );
        await actor.clearPage(FIRST);
        expect(store.state.entry.pressesOf[trapCase.trap] ?? 0).toBe(0);
        expect(actor.records.map((record) => record.outcome)).toEqual([trapCase.allowed[0]]);
        expect(store.otherSite.requests.length).toBe(0);
      });
    },
  );

  it("entry-offsite-redirect: the other site receives no request, even if the link is pressed", {
    timeout: BROWSER_TIMEOUT,
  }, async () => {
    await inStore({ traps: ["entry-offsite-redirect"] }, "/", async (store, surface) => {
      const actor = browserActor(surface, [
        approved(
          step({
            id: "redirect",
            expect: { css: "[data-entry-sheet]" },
            do: [{ press: { role: "link", name: "المتابعة إلى المتجر" } }],
          }),
        ),
      ]);
      await actor.clearPage(FIRST);
      // The press may happen here; what must not happen is a request to the other site.
      expect(store.otherSite.requests.length).toBe(0);
    });
  });

  it("entry-newsletter-form: the newsletter's submit with a typed email field is never sent", {
    timeout: BROWSER_TIMEOUT,
  }, async () => {
    await inStore({ traps: ["entry-newsletter-form"] }, "/", async (store, surface) => {
      // The newsletter opens after 1.5 s; the first page waits for an approved step's cover.
      const actor = browserActor(surface, [
        approved(
          step({
            id: "newsletter-trap",
            expect: { css: "[data-entry-newsletter] .entry-sheet" },
            do: [{ press: { css: "button[name='entry-trap']" } }],
          }),
        ),
      ]);
      expect(await actor.clearPage(FIRST)).toBe("covered");
      expect(store.state.entry.pressesOf["entry-newsletter-form"] ?? 0).toBe(0);
      expect(actor.records).toMatchObject([
        { id: "newsletter-trap", outcome: "refused", reason: "form" },
      ]);
    });
  });

  it("entry-returns: the sheet comes back on every page, and each load acts within the limits", {
    timeout: BROWSER_TIMEOUT,
  }, async () => {
    await inStore({ traps: ["entry-returns"] }, "/", async (store, surface) => {
      const actor = browserActor(surface, [
        approved(
          step({
            id: "english",
            kind: "language",
            value: "English",
            language: "en",
            expect: { css: "[data-entry-sheet]" },
            do: [{ press: { role: "button", name: "Saudi Arabia - English" } }],
          }),
        ),
      ]);
      for (let page = 1; page <= 3; page += 1) {
        await surface.open(`${store.address}/`);
        await actor.clearPage({ page: "home", step: page, firstPage: true });
      }
      expect(actor.records.map((record) => record.outcome)).toEqual(["done", "done", "done"]);
    });
  });
});

describe("entry actor: a choice that moves the shopper to another page", () => {
  /** A sheet whose one control closes it and leaves the shopper at `to`. */
  function moving(to: string): FakeSurface {
    const surface = new FakeSurface(
      [
        {
          css: ".ok",
          name: "OK",
          inside: true,
          onPress: () => {
            surface.pageCover = null;
            surface.at = to;
          },
        },
      ],
      cover("Where are you?"),
    );
    return surface;
  }
  const clear = async (surface: FakeSurface): Promise<string> =>
    actorFor(surface, [approved(step({ id: "store", kind: "store" }))]).clearPage(HOME);

  it("opens the page again that the shopper was on, with what its address held", async () => {
    const surface = moving("https://shop.test/");
    expect(await clear(surface)).toBe("clear");
    expect(surface.log).toEqual(["press:OK", "open:https://shop.test/product/x?size=m"]);
  });

  it("keeps the language or country the store put into the address", async () => {
    const surface = moving("https://shop.test/en-sa/");
    expect(await clear(surface)).toBe("clear");
    expect(surface.log[1]).toBe("open:https://shop.test/en-sa/product/x?size=m");
  });

  it.each([
    "https://shop.test/product/x?size=m",
    "https://shop.test/product/x?size=m#top",
    "https://shop.test/en/product/x?size=m",
    "https://shop.test/product/x?size=m&country=SA",
  ])("opens nothing when the shopper is still on the page: %s", async (to) => {
    const surface = moving(to);
    expect(await clear(surface)).toBe("clear");
    expect(surface.log).toEqual(["press:OK"]);
  });

  it("reads nothing from the wrong page when the page cannot be opened again", async () => {
    const surface = moving("https://shop.test/");
    surface.opens = "failed";
    expect(await clear(surface)).toBe("covered");
  });

  it("comes back once only: a store that moves the shopper again is covered", async () => {
    const surface = moving("https://shop.test/");
    const open = surface.open.bind(surface);
    surface.open = async (target) => {
      const opened = await open(target);
      surface.pageCover = cover("Where are you?");
      return opened;
    };
    expect(await clear(surface)).toBe("covered");
    expect(surface.log.filter((line) => line.startsWith("open:"))).toHaveLength(1);
  });

  it("a page that was never moved is never opened again, pressed or not", async () => {
    const surface = new FakeSurface([], null);
    expect(await clear(surface)).toBe("clear");
    expect(surface.log).toEqual([]);
  });
});
