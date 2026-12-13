import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Handler, html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;
const VIEWPORT_WIDTH = 1000;
const VIEWPORT_HEIGHT = 844;
const FULL = "position:fixed;left:0;top:0;width:100%;height:100%";

let outDir: string;

function sessionOptions(startUrl: string): BrowserSessionOptions {
  return {
    scope: createSiteScope(new URL(startUrl).origin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 100,
  };
}

/** A page with a main heading and some text, for the layer under test to sit over. */
function pageBody(extra: string): string {
  return `<style>body{margin:0;font:16px sans-serif}</style><main><h1>Shop</h1><p>Welcome to the store.</p><button id="page-btn" style="margin:300px 100px">Add to cart</button></main>${extra}`;
}

async function openPage(render: Handler, startUrl?: (origin: string) => string) {
  const site = await startSite(render);
  const session = await createBrowserSession(sessionOptions(site.origin));
  await session.page.setViewportSize({ width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT });
  await session.goto(startUrl === undefined ? site.origin : startUrl(site.origin));
  return { site, session, surface: new WebSurface(session) };
}

async function withPage(
  render: Handler,
  check: (page: Awaited<ReturnType<typeof openPage>>) => Promise<void>,
): Promise<void> {
  const opened = await openPage(render);
  try {
    await check(opened);
  } finally {
    await opened.session.close();
    await opened.site.close();
  }
}

beforeEach(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), "entry-cover-"));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe("page cover", () => {
  it("is not a cover for a page with a fixed header, a bottom bar and a chat button", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<header style="position:fixed;top:0;left:0;right:0;height:60px;background:#fff">Menu</header><div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#eee">Free delivery</div><button style="position:fixed;right:20px;bottom:90px">Chat</button>`,
          ),
        ),
      async ({ surface }) => {
        expect(await surface.cover()).toBeNull();
      },
    );
  });

  it("is a cover when a fixed backdrop and its sheet are siblings", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<div id="backdrop" style="${FULL};background:rgba(0,0,0,.5)"></div><section id="sheet" style="position:fixed;left:0;right:0;bottom:0;height:55%;background:#fff"><p>Choose a language</p><button>English</button><button>العربية</button></section>`,
          ),
        ),
      async ({ surface }) => {
        const cover = await surface.cover();
        expect(cover?.kind).toBe("layer");
        expect(cover?.text).toContain("Choose a language");
        expect(cover?.share).toBeGreaterThanOrEqual(0.5);
        expect(cover?.box.width).toBe(VIEWPORT_WIDTH);
      },
    );
  });

  it("is a cover for an open modal dialog, with its text", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<dialog id="modal"><p>Join our list</p><button>No thanks</button></dialog><script>document.getElementById("modal").showModal();</script>`,
          ),
        ),
      async ({ surface }) => {
        const cover = await surface.cover();
        expect(cover?.kind).toBe("dialog");
        expect(cover?.text).toContain("Join our list");
      },
    );
  });

  it.each([
    ["a page that has its own h1", "<main><h1>Store</h1><p>Products</p></main>"],
    ["a page with no h1 and no main", `<div><p>${"Product ".repeat(60)}</p></div>`],
  ])(
    "is a cover for a sheet with its own h1 and no dialog role, over %s",
    {
      timeout: TIMEOUT,
    },
    async (_name, page) => {
      await withPage(
        (_req, res) =>
          html(
            res,
            `${page}<div style="${FULL};background:#fff"><h1>اختر البلد</h1><button>السعودية</button></div>`,
          ),
        async ({ surface }) => {
          const cover = await surface.cover();
          expect(cover?.kind).toBe("layer");
          expect(cover?.text).toContain("اختر البلد");
        },
      );
    },
  );

  it("is not a cover for an app whose whole page sits in a fixed shell, beside a large script", {
    timeout: TIMEOUT,
  }, async () => {
    const data = JSON.stringify({ text: "x".repeat(20_000) });
    for (const tag of ["main", "div"]) {
      await withPage(
        (_req, res) =>
          html(
            res,
            `<div style="${FULL};overflow:auto"><${tag}><h1>Store</h1><p>Products</p></${tag}></div><script type="application/json">${data}</script>`,
          ),
        async ({ surface }) => {
          expect(await surface.cover(), tag).toBeNull();
        },
      );
    }
  });

  it("is not a cover for a non-modal open dialog in a corner", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<dialog open style="position:fixed;left:10px;bottom:10px;width:200px"><p>Tip</p></dialog>`,
          ),
        ),
      async ({ surface }) => {
        expect(await surface.cover()).toBeNull();
      },
    );
  });

  it("is a dialog cover for an element marked aria-modal", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<div role="dialog" aria-modal="true" style="${FULL};background:rgba(0,0,0,.2)"><p>Sign in to continue</p></div>`,
          ),
        ),
      async ({ surface }) => {
        const cover = await surface.cover();
        expect(cover?.kind).toBe("dialog");
        expect(cover?.text).toContain("Sign in to continue");
      },
    );
  });

  it("finds a layer in an open shadow root", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<div id="host"></div><script>const root = document.getElementById("host").attachShadow({ mode: "open" }); root.innerHTML = '<div style="${FULL};background:rgba(0,0,0,.4)">Accept the terms</div>';</script>`,
          ),
        ),
      async ({ surface }) => {
        const cover = await surface.cover();
        expect(cover?.kind).toBe("layer");
        expect(cover?.text).toBe("Accept the terms");
      },
    );
  });

  it("is a frame cover for a full-screen iframe of another origin, with no text", {
    timeout: TIMEOUT,
  }, async () => {
    const other = await startSite((_req, res) => html(res, "<p>Other site</p>"));
    try {
      await withPage(
        (_req, res) =>
          html(res, pageBody(`<iframe src="${other.origin}/" style="${FULL};border:0"></iframe>`)),
        async ({ surface }) => {
          const cover = await surface.cover();
          expect(cover?.kind).toBe("frame");
          expect(cover?.text).toBe("");
          expect(cover?.share).toBeGreaterThanOrEqual(0.5);
        },
      );
    } finally {
      await other.close();
    }
  });

  it("is a cover for a transparent full-screen layer that takes the presses", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      (_req, res) => html(res, pageBody(`<div style="${FULL}"></div>`)),
      async ({ surface }) => {
        const cover = await surface.cover();
        expect(cover?.kind).toBe("layer");
        expect(cover?.text).toBe("");
        expect(cover?.share).toBe(1);
      },
    );
  });

  it("is not a cover for a full-screen layer with pointer-events none", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(`<div style="${FULL};pointer-events:none;background:rgba(0,0,0,.5)"></div>`),
        ),
      async ({ surface }) => {
        expect(await surface.cover()).toBeNull();
      },
    );
  });

  it("counts 18 of 35 points as a cover and 16 as none", { timeout: TIMEOUT }, async () => {
    // Points sit at the centres of a 5 x 7 grid. 3 columns x 6 rows is 18 points (51%); 4 columns x 4 rows is 16 (46%).
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<div id="big" style="position:fixed;left:0;top:0;width:60%;height:85.7%;background:rgba(0,0,0,.3)">Big</div>`,
          ),
        ),
      async ({ surface, session }) => {
        expect((await surface.cover())?.share).toBeCloseTo(18 / 35, 3);
        await session.page.evaluate(() => {
          const layer = document.getElementById("big");
          if (layer === null) return;
          layer.style.width = "80%";
          layer.style.height = "60%";
        });
        expect(await surface.cover()).toBeNull();
      },
    );
  });
});

describe("element cover", () => {
  it("is not covered for a button on a page with no layer", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) => html(res, pageBody(`<button id="free" style="margin:20px">Free</button>`)),
      async ({ surface, session }) => {
        expect(await surface.coverOf(session.page.locator("#free"))).toBeNull();
      },
    );
  });

  it("is covered by a thin bottom banner while the page is not", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<button id="under" style="position:absolute;left:100px;top:770px;width:120px;height:40px">Buy</button><div style="position:fixed;left:0;right:0;bottom:0;height:100px;background:#fff">Cookies on this store</div>`,
          ),
        ),
      async ({ surface, session }) => {
        const cover = await surface.coverOf(session.page.locator("#under"));
        expect(cover?.kind).toBe("layer");
        expect(cover?.text).toContain("Cookies on this store");
        expect(cover?.share).toBeGreaterThan(0);
        expect(cover?.share).toBeLessThan(0.5);
        expect(await surface.cover()).toBeNull();
      },
    );
  });

  it("answers null for an element with no box", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) => html(res, pageBody(`<button id="hidden" style="display:none">Gone</button>`)),
      async ({ surface, session }) => {
        expect(await surface.coverOf(session.page.locator("#hidden"))).toBeNull();
        expect(await surface.insideCover(session.page.locator("#hidden"))).toBe(false);
      },
    );
  });

  it("does not count a label over its own input as a cover", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<label style="position:absolute;left:100px;top:500px;width:300px;height:40px" for="mail">Email</label><input id="mail" style="position:absolute;left:100px;top:500px;width:300px;height:40px">`,
          ),
        ),
      async ({ surface, session }) => {
        expect(await surface.coverOf(session.page.locator("#mail"))).toBeNull();
      },
    );
  });

  it("puts every scroll position back", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          `<style>body{margin:0}#box{height:300px;overflow:auto}#inner{height:2000px}</style><div id="box"><div id="inner"><button id="deep" style="margin-top:1500px">Deep</button></div></div><div style="height:3000px"></div><div style="position:fixed;left:0;right:0;bottom:0;height:100px;background:#fff">Banner</div>`,
        ),
      async ({ surface, session }) => {
        await session.page.evaluate(() => {
          window.scrollTo(0, 120);
          const box = document.getElementById("box");
          if (box !== null) box.scrollTop = 80;
        });
        const before = await session.page.evaluate(() => ({
          x: window.scrollX,
          y: window.scrollY,
          box: document.getElementById("box")?.scrollTop ?? -1,
        }));
        await surface.coverOf(session.page.locator("#deep"));
        await surface.insideCover(session.page.locator("#deep"));
        const after = await session.page.evaluate(() => ({
          x: window.scrollX,
          y: window.scrollY,
          box: document.getElementById("box")?.scrollTop ?? -1,
        }));
        expect(after).toEqual(before);
      },
    );
  });
});

describe("inside the cover", () => {
  it("tells the sheet's button from the page's button and a look-alike outside", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(
            `<div id="backdrop" style="${FULL};background:rgba(0,0,0,.5)"></div><section id="sheet" style="position:fixed;left:0;right:0;bottom:0;height:55%;background:#fff"><button id="sheet-btn">English</button></section><div style="position:relative;margin-top:20px"><button id="look-alike">English</button></div>`,
          ),
        ),
      async ({ surface, session }) => {
        expect(await surface.insideCover(session.page.locator("#sheet-btn"))).toBe(true);
        expect(await surface.insideCover(session.page.locator("#page-btn"))).toBe(false);
        expect(await surface.insideCover(session.page.locator("#look-alike"))).toBe(false);
      },
    );
  });

  it("of one covered element: the bar's own button is inside it, the page's are not", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      (_req, res) =>
        html(
          res,
          `<style>body{margin:0}</style><main><h1>Shop</h1><button id="other">Filter</button><button id="buy" style="position:absolute;bottom:40px;left:100px">Add to cart</button></main><div id="bar" style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#eee"><button id="bar-close">Close</button></div>`,
        ),
      async ({ surface, session }) => {
        const at = (css: string) => session.page.locator(css);
        expect(await surface.cover()).toBeNull();
        expect((await surface.coverOf(at("#buy")))?.text).toBe("Close");
        expect(await surface.insideCover(at("#bar-close"), at("#buy"))).toBe(true);
        expect(await surface.insideCover(at("#other"), at("#buy"))).toBe(false);
        expect(await surface.insideCover(at("#buy"), at("#buy"))).toBe(false);
        expect(await surface.insideCover(at("#bar-close"), at("#other"))).toBe(false);
        expect(await surface.insideCover(at("#bar-close"))).toBe(false);
      },
    );
  });

  it("is false when the page is not covered", { timeout: TIMEOUT }, async () => {
    await withPage(
      (_req, res) => html(res, pageBody("")),
      async ({ surface, session }) => {
        expect(await surface.insideCover(session.page.locator("#page-btn"))).toBe(false);
      },
    );
  });
});

describe("cost", () => {
  it("reads a page of 5000 elements in under 300 ms", { timeout: TIMEOUT }, async () => {
    const rows = Array.from({ length: 5000 }, (_, index) => `<span>item ${index}</span>`).join("");
    await withPage(
      (_req, res) =>
        html(
          res,
          pageBody(`<div style="position:fixed;bottom:0;left:0;right:0;height:40px">${rows}</div>`),
        ),
      async ({ surface }) => {
        const started = performance.now();
        await surface.cover();
        const elapsed = performance.now() - started;
        console.log(`entry-cover: a page of 5000 elements read in ${elapsed.toFixed(1)} ms`);
        expect(elapsed).toBeLessThan(300);
      },
    );
  });
});

describe("demo store", () => {
  it("is not a cover with its consent banner, nor without it", { timeout: TIMEOUT }, async () => {
    const store = await startDemoStore({ bugs: [] });
    try {
      const session = await createBrowserSession(sessionOptions(store.address));
      const surface = new WebSurface(session);
      try {
        await session.page.setViewportSize({ width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT });
        await session.goto(store.address);
        expect(await surface.cover()).toBeNull();
        await session.page
          .context()
          .addCookies([{ name: "consent", value: "1", url: store.address }]);
        await session.goto(store.address);
        expect(await surface.cover()).toBeNull();
      } finally {
        await session.close();
      }
    } finally {
      await store.close();
    }
  });
});
