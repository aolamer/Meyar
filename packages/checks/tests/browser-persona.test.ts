import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  mismatches,
  type PersonaRecord,
  personaContextOptions,
  personaLaunchArgs,
  type ReadBack,
  recordOf,
  verifyPersona,
  type WebPersona,
} from "../src/browser/persona.js";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import { createSiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import { html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;
const SETTLE_MS = 500;
const PHONE = { width: 360, height: 640, scale: 2 };

function sessionOptions(
  startUrl: string,
  overrides: Partial<BrowserSessionOptions> = {},
): BrowserSessionOptions {
  return {
    scope: createSiteScope(new URL(startUrl).origin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: SETTLE_MS,
    ...overrides,
  };
}

function persona(overrides: Partial<WebPersona> = {}): WebPersona {
  return {
    id: "test-persona",
    screen: PHONE,
    language: "ar",
    textSize: "normal",
    defaultFontPx: 16,
    darkMode: false,
    ...overrides,
  };
}

function readingOf(overrides: Partial<ReadBack> = {}): ReadBack {
  return {
    width: 360,
    height: 640,
    scale: 2,
    language: "ar-SA",
    dark: false,
    mediumPx: 16,
    ...overrides,
  };
}

/** The default text size the page reads for the `medium` keyword, measured by the test itself. */
async function mediumPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("p");
    probe.setAttribute("style", "font-size: medium");
    document.body.append(probe);
    const px = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return px;
  });
}

describe("browser persona: launch and context options", () => {
  it("passes no launch argument without a persona or at the normal text size", () => {
    expect(personaLaunchArgs(undefined)).toBeUndefined();
    expect(personaLaunchArgs(persona({ textSize: "normal" }))).toBeUndefined();
  });

  it("sets the default font size at launch for the other text sizes", () => {
    expect(personaLaunchArgs(persona({ textSize: "small", defaultFontPx: 14 }))).toEqual([
      "--blink-settings=defaultFontSize=14",
    ]);
    expect(personaLaunchArgs(persona({ textSize: "large", defaultFontPx: 18 }))).toEqual([
      "--blink-settings=defaultFontSize=18",
    ]);
    expect(personaLaunchArgs(persona({ textSize: "largest", defaultFontPx: 21 }))).toEqual([
      "--blink-settings=defaultFontSize=21",
    ]);
  });

  it("maps the screen, the language and the dark mode into the context", () => {
    expect(personaContextOptions(persona({ language: "ar", darkMode: true }))).toEqual({
      viewport: { width: 360, height: 640 },
      deviceScaleFactor: 2,
      locale: "ar-SA",
      colorScheme: "dark",
    });
    expect(
      personaContextOptions(
        persona({
          language: "en",
          darkMode: false,
          screen: { width: 800, height: 1280, scale: 1 },
        }),
      ),
    ).toEqual({
      viewport: { width: 800, height: 1280 },
      deviceScaleFactor: 1,
      locale: "en-US",
      colorScheme: "light",
    });
  });
});

describe("browser persona: mismatches", () => {
  const asked = persona({ language: "ar", darkMode: true, textSize: "large", defaultFontPx: 18 });

  it("passes when every condition reads back exactly", () => {
    expect(mismatches(asked, readingOf({ dark: true, mediumPx: 18 }))).toEqual([]);
  });

  it("names the viewport when the width, the height or the scale differs", () => {
    for (const read of [
      readingOf({ dark: true, mediumPx: 18, width: 361 }),
      readingOf({ dark: true, mediumPx: 18, height: 641 }),
      readingOf({ dark: true, mediumPx: 18, scale: 1 }),
    ]) {
      const found = mismatches(asked, read);
      expect(found.map((entry) => entry.condition)).toEqual(["viewport"]);
    }
  });

  it("names the language only when it does not start with the asked language", () => {
    expect(
      mismatches(asked, readingOf({ dark: true, mediumPx: 18, language: "fr" })).map(
        (e) => e.condition,
      ),
    ).toEqual(["language"]);
    expect(mismatches(persona({ language: "ar" }), readingOf({ language: "ar-SA" }))).toEqual([]);
    expect(mismatches(persona({ language: "en" }), readingOf({ language: "en-GB" }))).toEqual([]);
    expect(mismatches(persona({ language: "en" }), readingOf({ language: "EN-us" }))).toEqual([]);
  });

  it("names the dark mode when the media query differs", () => {
    const found = mismatches(asked, readingOf({ dark: false, mediumPx: 18 }));
    expect(found.map((entry) => entry.condition)).toEqual(["dark_mode"]);
  });

  it("names the text size with the pixels asked and read", () => {
    const found = mismatches(asked, readingOf({ dark: true, mediumPx: 16 }));
    expect(found).toEqual([{ condition: "text_size", asked: "18px", read: "16px" }]);
  });

  it("lists every mismatching condition in order when several differ", () => {
    const found = mismatches(
      asked,
      readingOf({ width: 2560, language: "fr", dark: false, mediumPx: 21 }),
    );
    expect(found.map((entry) => entry.condition)).toEqual([
      "viewport",
      "language",
      "dark_mode",
      "text_size",
    ]);
  });
});

describe("browser persona: verifyPersona refuses before any page is visited", () => {
  /** A page that answers the read-back with the given value, or fails. */
  function pageReading(read: ReadBack | Error): Page {
    return {
      evaluate: async () => {
        if (read instanceof Error) throw read;
        return read;
      },
    } as unknown as Page;
  }

  it("returns the record when every condition reads back", async () => {
    const asked = persona({ darkMode: true, textSize: "largest", defaultFontPx: 21 });
    const record = await verifyPersona(pageReading(readingOf({ dark: true, mediumPx: 21 })), asked);
    expect(record.textSizePixels).toBe(21);
    expect(record.verified).toEqual(["viewport", "language", "dark_mode", "text_size"]);
  });

  it("refuses with a RunError that names the persona, the condition, what was asked and what was read", async () => {
    const asked = persona({ id: "wide-largest", textSize: "largest", defaultFontPx: 21 });
    const failure = verifyPersona(pageReading(readingOf({ mediumPx: 16 })), asked);
    await expect(failure).rejects.toBeInstanceOf(RunError);
    await expect(failure).rejects.toMatchObject({ code: "prerequisite_missing" });
    await expect(failure).rejects.toThrow(
      "The persona wide-largest could not be set and read back: text_size asked 21px, read 16px. No journey was started.",
    );
  });

  it("names every condition that differs, separated by semicolons", async () => {
    const failure = verifyPersona(
      pageReading(readingOf({ width: 390, language: "fr", dark: true })),
      persona(),
    );
    await expect(failure).rejects.toThrow(
      /viewport asked 360x640@2, read 390x640@2; language asked ar, read fr; dark_mode asked light, read dark\./u,
    );
  });

  it("refuses, as a RunError, when the conditions cannot be read at all", async () => {
    const failure = verifyPersona(pageReading(new Error("page crashed")), persona({ id: "p1" }));
    await expect(failure).rejects.toBeInstanceOf(RunError);
    await expect(failure).rejects.toThrow(
      "The persona p1 could not be read back from the browser. No journey was started.",
    );
  });
});

describe("browser persona: the record", () => {
  it.each([
    ["small", 14],
    ["normal", 16],
    ["large", 18],
    ["largest", 21],
  ] as const)("records the %s text size read back as %i pixels", (textSize, px) => {
    const record: PersonaRecord = recordOf(
      persona({ textSize, defaultFontPx: px, darkMode: true }),
      readingOf({ dark: true, mediumPx: px }),
    );
    expect(record.textSize).toBe(textSize);
    expect(record.textSizePixels).toBe(px);
    expect(record.darkMode).toBe(true);
    expect(record.verified).toEqual(["viewport", "language", "dark_mode", "text_size"]);
    if (textSize === "normal") {
      expect(record.applied).toEqual(["viewport", "language", "dark_mode"]);
    } else {
      expect(record.applied).toEqual(["viewport", "language", "dark_mode", "text_size"]);
    }
  });

  it("states the pixels the page read, rounded, not the pixels asked", () => {
    const asked = persona({ textSize: "large", defaultFontPx: 18 });
    expect(recordOf(asked, readingOf({ mediumPx: 15.6 })).textSizePixels).toBe(16);
  });

  it("records nothing read and nothing verified when no page was opened", () => {
    const record = recordOf(persona({ textSize: "largest", defaultFontPx: 21 }), null);
    expect(record.textSizePixels).toBeNull();
    expect(record.applied).toEqual([]);
    expect(record.verified).toEqual([]);
    expect(record.id).toBe("test-persona");
    expect(record.screen).toEqual(PHONE);
  });
});

describe("browser persona: a real session", () => {
  it("opens without a persona at the phone size with a 16 pixel medium text", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(site.origin);
      expect(session.page.viewportSize()).toEqual({ width: 390, height: 844 });
      expect(await mediumPixels(session.page)).toBe(16);
      expect(session.persona).toBeNull();
    } finally {
      await session.close();
      await site.close();
    }
  });

  for (const [textSize, px] of [
    ["small", 14],
    ["normal", 16],
    ["large", 18],
    ["largest", 21],
  ] as const) {
    it(`sets the ${textSize} text size to ${px} pixels and reads it back`, {
      timeout: TIMEOUT,
    }, async () => {
      const site = await startSite((_req, res) => html(res, "<p>home</p>"));
      const session = await createBrowserSession({
        ...sessionOptions(site.origin),
        persona: persona({ textSize, defaultFontPx: px }),
      });
      try {
        await session.goto(site.origin);
        expect(await mediumPixels(session.page)).toBe(px);
        expect(session.persona?.textSizePixels).toBe(px);
        if (textSize === "normal") {
          expect(session.persona?.applied).not.toContain("text_size");
          expect(session.persona?.verified).toContain("text_size");
        } else {
          expect(session.persona?.applied).toContain("text_size");
        }
      } finally {
        await session.close();
        await site.close();
      }
    });
  }

  it("sets a 360 by 640 scale 2 Arabic dark screen and reads it back on the page", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession({
      ...sessionOptions(site.origin),
      persona: persona({ language: "ar", darkMode: true, screen: PHONE }),
    });
    try {
      await session.goto(site.origin);
      const inside = await session.page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
        ratio: window.devicePixelRatio,
        language: navigator.language,
        dark: matchMedia("(prefers-color-scheme: dark)").matches,
      }));
      expect(inside).toEqual({
        width: 360,
        height: 640,
        ratio: 2,
        language: expect.stringMatching(/^ar/u),
        dark: true,
      });
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("sets an English light screen and reads it back on the page", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession({
      ...sessionOptions(site.origin),
      persona: persona({ language: "en", darkMode: false, screen: PHONE }),
    });
    try {
      await session.goto(site.origin);
      const inside = await session.page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
        ratio: window.devicePixelRatio,
        language: navigator.language,
        dark: matchMedia("(prefers-color-scheme: dark)").matches,
      }));
      expect(inside).toEqual({
        width: 360,
        height: 640,
        ratio: 2,
        language: expect.stringMatching(/^en/u),
        dark: false,
      });
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("keeps a fixed pixel size and enlarges only the keyword size under largest", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) =>
      html(res, `<p id="fixed" style="font-size: 16px">ثابت</p>`),
    );
    const session = await createBrowserSession({
      ...sessionOptions(site.origin),
      persona: persona({ textSize: "largest", defaultFontPx: 21 }),
    });
    try {
      await session.goto(site.origin);
      const fixed = await session.page.evaluate(() => {
        const el = document.getElementById("fixed");
        return el === null ? Number.NaN : parseFloat(getComputedStyle(el).fontSize);
      });
      expect(fixed).toBe(16);
      expect(await mediumPixels(session.page)).toBe(21);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("uses no page zoom under largest", { timeout: TIMEOUT }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession({
      ...sessionOptions(site.origin),
      persona: persona({ textSize: "largest", defaultFontPx: 21 }),
    });
    try {
      await session.goto(site.origin);
      const zoom = await session.page.evaluate(() => ({
        scale: window.visualViewport?.scale ?? Number.NaN,
        style: document.documentElement.style.zoom,
      }));
      expect(zoom.scale).toBe(1);
      expect(zoom.style).toBe("");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("accepts an extreme but settable screen of 2560 wide at scale 3.5", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession({
      ...sessionOptions(site.origin),
      persona: persona({ screen: { width: 2560, height: 1440, scale: 3.5 } }),
    });
    try {
      await session.goto(site.origin);
      expect(session.persona?.verified).toEqual(["viewport", "language", "dark_mode", "text_size"]);
      expect(session.persona?.screen).toEqual({ width: 2560, height: 1440, scale: 3.5 });
    } finally {
      await session.close();
      await site.close();
    }
  });
});
