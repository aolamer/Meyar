import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LINK_LIMIT, readLinks } from "../src/browser/links.js";
import { html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser.close();
});

async function withPage(
  body: string,
  run: (page: Page, origin: string) => Promise<void>,
): Promise<void> {
  const site = await startSite((_req, res) => html(res, body));
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(site.origin);
    await run(page, site.origin);
  } finally {
    await context.close();
    await site.close();
  }
}

const SIZED = "display:inline-block;width:12px;height:12px";

describe("readLinks", () => {
  it("keeps only the visible links, in document order", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<a href="/one">واحد</a>
       <a href="/hidden-display" style="display:none">مخفي</a>
       <div hidden><a href="/hidden-attribute">مخفي بالسمة</a></div>
       <a href="/hidden-visibility" style="visibility:hidden">مخفي بالرؤية</a>
       <div style="display:none"><a href="/inside-hidden">داخل مخفي</a></div>
       <a href="/two" style="${SIZED}"></a>
       <a href="/three">ثلاثة</a>`,
      async (page, origin) => {
        const links = await readLinks(page);
        expect(links.map((link) => link.address)).toEqual([
          `${origin}/one`,
          `${origin}/two`,
          `${origin}/three`,
        ]);
        expect(links.map((link) => link.name)).toEqual(["واحد", "", "ثلاثة"]);
      },
    );
  });

  it("resolves relative links against the base address and skips links that are not pages", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<base href="/base/">
       <a href="x/page">رابط نسبي</a>
       <a href="/root-link">جذر</a>
       <a href="javascript:void(0)">إضافة</a>
       <a href="data:text/html,x">بيانات</a>
       <a href="vbscript:x">نص برمجي</a>
       <a href="mailto:shop@example.com">بريد</a>
       <a href="tel:+966500000000">اتصل</a>
       <a href="">فارغ</a>
       <a href="   ">مسافات</a>`,
      async (page, origin) => {
        const links = await readLinks(page);
        expect(links).toEqual([
          { address: `${origin}/base/x/page`, name: "رابط نسبي" },
          { address: `${origin}/root-link`, name: "جذر" },
        ]);
      },
    );
  });

  it("names a link by its text, then its aria-label, then its title, cleaned and cut to 80", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<a href="/a">   مرحبا
         بك   </a>
       <a href="/b" aria-label="بحث" style="${SIZED}"></a>
       <a href="/c" title="عنوان الرابط" style="${SIZED}"></a>
       <a href="/d">${"ب".repeat(100)}</a>`,
      async (page) => {
        const links = await readLinks(page);
        expect(links.map((link) => link.name)).toEqual([
          "مرحبا بك",
          "بحث",
          "عنوان الرابط",
          "ب".repeat(80),
        ]);
      },
    );
  });

  it("returns at most 500 links, the first 500 in document order", {
    timeout: TIMEOUT,
  }, async () => {
    const count = LINK_LIMIT + 100;
    const body = Array.from(
      { length: count },
      (_unused, index) => `<a href="/p/${index + 1}">رابط ${index + 1}</a>`,
    ).join("\n");
    await withPage(body, async (page, origin) => {
      const links = await readLinks(page);
      expect(links).toHaveLength(500);
      expect(links[0]?.address).toBe(`${origin}/p/1`);
      expect(links[499]?.address).toBe(`${origin}/p/500`);
      expect(links[499]?.name).toBe("رابط 500");
    });
  });
});
