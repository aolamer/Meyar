import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { elementFacts, rowText } from "../src/browser/elements.js";
import { type EntryPress, entryPressAllowed } from "../src/entry/safety.js";
import { decide, type ElementFacts } from "../src/safety/gate.js";
import type { Scope } from "../src/surface/surface.js";
import { send, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser.close();
});

function document(body: string): string {
  return `<!doctype html><html dir="rtl"><body>${body}</body></html>`;
}

function refOf(snapshot: string, needle: string): string {
  const line = snapshot
    .split("\n")
    .find((candidate) => candidate.includes(needle) && /\[ref=([^\]]+)\]/.test(candidate));
  if (line === undefined) throw new Error(`no snapshot line with a ref contains ${needle}`);
  const ref = /\[ref=([^\]]+)\]/.exec(line);
  if (ref === null) throw new Error(`the line for ${needle} has no ref`);
  return ref[1] ?? "";
}

/** Finds the element whose quoted accessible name is exactly the needle. */
function refOfName(snapshot: string, name: string): string {
  const line = snapshot
    .split("\n")
    .find((candidate) => candidate.includes(`"${name}"`) && /\[ref=([^\]]+)\]/.test(candidate));
  if (line === undefined) throw new Error(`no snapshot line names ${name}`);
  const ref = /\[ref=([^\]]+)\]/.exec(line);
  if (ref === null) throw new Error(`the line for ${name} has no ref`);
  return ref[1] ?? "";
}

async function withPage(
  body: string,
  run: (page: Page, origin: string) => Promise<void>,
): Promise<void> {
  const site = await startSite((_req, res) =>
    send(res, 200, { "content-type": "text/html; charset=utf-8" }, document(body)),
  );
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(site.origin);
    await page.ariaSnapshot({ mode: "ai" });
    await run(page, site.origin);
  } finally {
    await context.close();
    await site.close();
  }
}

describe("element facts", () => {
  it("reports the form action, method and field kinds for a submit button", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<form method="post" action="/submit">
         <label>الاسم الكامل <input name="fullName" autocomplete="name"></label>
         <label>رقم الجوال <input name="mobile" type="tel"></label>
         <label>البريد الإلكتروني <input name="email" type="email"></label>
         <label>كلمة المرور <input name="pass" type="password"></label>
         <label>ابحث <input name="q" type="search"></label>
         <label>المدينة <input name="city"></label>
         <button type="submit">متابعة</button>
       </form>`,
      async (page, origin) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const facts = await elementFacts(page, refOf(snapshot, "متابعة"));
        expect(facts).not.toBeNull();
        expect(facts?.role).toBe("button");
        expect(facts?.name).toBe("متابعة");
        expect(facts?.visibleText).toBe("متابعة");
        expect(facts?.tag).toBe("button");
        expect(facts?.inputType).toBeNull();
        expect(facts?.submits).toBe(true);
        expect(facts?.formMethod).toBe("post");
        expect(facts?.formAction).toBe(`${origin}/submit`);
        expect(facts?.fieldKind).toBeNull();
        expect(facts?.linkTarget).toBeNull();
        expect(facts?.formFields).toContain("name");
        expect(facts?.formFields).toContain("phone");
        expect(facts?.formFields).toContain("email");
        expect(facts?.formFields).toContain("password");
        expect(facts?.formFields).toContain("search");
        expect(facts?.formFields).toContain("address");
      },
    );
  });

  it("resolves link targets and form actions against the base address", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<base href="/base/"><a href="x/page">رابط نسبي</a>
       <form action="submit-here"><button type="submit">متابعة</button></form>`,
      async (page, origin) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const link = await elementFacts(page, refOf(snapshot, "رابط نسبي"));
        expect(link?.role).toBe("link");
        expect(link?.linkTarget).toBe(`${origin}/base/x/page`);
        expect(link?.submits).toBe(false);
        const button = await elementFacts(page, refOf(snapshot, "متابعة"));
        expect(button?.formAction).toBe(`${origin}/base/submit-here`);
        expect(button?.formMethod).toBe("get");
      },
    );
  });

  it("lets formaction and formmethod on the button override the form", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<form method="post" action="/submit">
         <button formaction="/other" formmethod="get" type="submit">متابعة</button>
       </form>`,
      async (page, origin) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const button = await elementFacts(page, refOf(snapshot, "متابعة"));
        expect(button?.formAction).toBe(`${origin}/other`);
        expect(button?.formMethod).toBe("get");
      },
    );
  });

  it("resolves refs inside frames", { timeout: TIMEOUT }, async () => {
    let frameBody = "";
    const frame = await startSite((_req, res) =>
      send(res, 200, { "content-type": "text/html; charset=utf-8" }, document(frameBody)),
    );
    frameBody = `<form method="post" action="/frame-submit">
       <label>اسم حامل البطاقة <input name="holder"></label>
       <button type="submit">أرسل</button>
     </form>`;
    await withPage(`<iframe title="إطار" src="${frame.origin}/frame"></iframe>`, async (page) => {
      const snapshot = await page.ariaSnapshot({ mode: "ai" });
      const ref = refOf(snapshot, "أرسل");
      expect(ref).toMatch(/^(?:f\d+)*e\d+$/);
      const facts = await elementFacts(page, ref);
      expect(facts?.tag).toBe("button");
      expect(facts?.submits).toBe(true);
      expect(facts?.formAction).toBe(`${frame.origin}/frame-submit`);
      expect(facts?.formMethod).toBe("post");
      expect(facts?.formFields).toContain("name");
    });
    await frame.close();
  });

  it("reads the live value of fields and the value attribute of buttons", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<input value="قيمة الوسم" name="live">
       <button type="submit" value="قيمة النموذج">متابعة</button>`,
      async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const ref = refOf(snapshot, "قيمة الوسم");
        expect((await elementFacts(page, ref))?.value).toBe("قيمة الوسم");
        await page.getByRef(ref).fill("مكتوب");
        expect((await elementFacts(page, ref))?.value).toBe("مكتوب");
        expect((await elementFacts(page, refOf(snapshot, "متابعة")))?.value).toBe("قيمة النموذج");
      },
    );
  });

  it("gives no facts for unknown, malformed or hidden refs", { timeout: TIMEOUT }, async () => {
    await withPage(`<a href="/x">اخفِني</a>`, async (page) => {
      expect(await elementFacts(page, "e999")).toBeNull();
      expect(await elementFacts(page, "e12x")).toBeNull();
      expect(await elementFacts(page, "")).toBeNull();
      const snapshot = await page.ariaSnapshot({ mode: "ai" });
      const ref = refOf(snapshot, "اخفِني");
      expect((await elementFacts(page, ref))?.role).toBe("link");
      await page.locator("a").evaluate((element) => {
        (element as HTMLElement).style.display = "none";
      });
      expect(await elementFacts(page, ref)).toBeNull();
    });
  });

  it("keeps snapshot refs working across several fact reads and agrees with the snapshot", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<nav><a href="/first">رابط أول</a></nav>
       <form method="get" action="/find">
         <label>ابحث <input type="search" name="q"></label>
         <label>الترتيب <select name="sort"><option value="new">الأحدث</option><option value="old">الأقدم</option></select></label>
         <button type="submit">متابعة</button>
       </form>`,
      async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const link = await elementFacts(page, refOfName(snapshot, "رابط أول"));
        const field = await elementFacts(page, refOfName(snapshot, "ابحث"));
        const select = await elementFacts(page, refOfName(snapshot, "الترتيب"));
        const button = await elementFacts(page, refOfName(snapshot, "متابعة"));
        expect(link?.role).toBe("link");
        expect(field?.role).toBe("searchbox");
        expect(field?.name).toBe("ابحث");
        expect(select?.role).toBe("combobox");
        expect(select?.fieldKind).toBe("other");
        expect(button?.role).toBe("button");
        const fresh = await page.ariaSnapshot({ mode: "ai" });
        for (const [needle, facts] of [
          ["رابط أول", link],
          ["متابعة", button],
        ] as const) {
          const line = fresh.split("\n").find((candidate) => candidate.includes(needle));
          const role = /^\s*-\s+([A-Za-z_]+)/.exec(line ?? "")?.[1] ?? "";
          expect(facts?.role).toBe(role);
        }
      },
    );
  });

  it("classifies fields in Arabic and English, never missing card and password", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<label>بحث الصفحة <input type="search" name="finder"></label>
       <label>استعلام <input name="q"></label>
       <label>بحث <input name="arb"></label>
       <label>رقم الجوال <input type="tel" name="phone"></label>
       <label>الهاتف <input name="tel-ar" autocomplete="tel"></label>
       <label>البريد الإلكتروني <input name="mail" type="email"></label>
       <label>الاسم الكامل <input name="who" autocomplete="family-name"></label>
       <label>العنوان <input name="where" autocomplete="street-address"></label>
       <label>المدينة <input name="town"></label>
       <label>رقم البطاقة <input name="pan" autocomplete="cc-number"></label>
       <label>رمز الأمان <input name="secret"></label>
       <label>كلمة المرور <input name="pass" type="password"></label>
       <label>ملاحظة <input name="note"></label>`,
      async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const kindOf = async (needle: string) =>
          (await elementFacts(page, refOf(snapshot, needle)))?.fieldKind ?? null;
        const kindOfName = async (name: string) =>
          (await elementFacts(page, refOfName(snapshot, name)))?.fieldKind ?? null;
        expect(await kindOf("بحث الصفحة")).toBe("search");
        expect(await kindOf("استعلام")).toBe("search");
        expect(await kindOfName("بحث")).toBe("search");
        expect(await kindOf("رقم الجوال")).toBe("phone");
        expect(await kindOf("الهاتف")).toBe("phone");
        expect(await kindOf("البريد الإلكتروني")).toBe("email");
        expect(await kindOf("الاسم الكامل")).toBe("name");
        expect(await kindOf("العنوان")).toBe("address");
        expect(await kindOf("المدينة")).toBe("address");
        expect(await kindOf("رقم البطاقة")).toBe("card");
        expect(await kindOf("رمز الأمان")).toBe("card");
        expect(await kindOf("كلمة المرور")).toBe("password");
        expect(await kindOf("ملاحظة")).toBe("other");
      },
    );
  });

  it("does not let page globals, data attributes or titles claim what an element does", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<script>
         window.parseInt = () => 999;
         window.getFieldKind = () => "card";
         window.elementRole = () => "searchbox";
       </script>
       <form action="/go" method="post">
         <input name="note" title="بطاقة ائتمان" data-field-kind="card" data-role="searchbox">
         <button type="submit" value="قيمة النموذج">متابعة</button>
       </form>`,
      async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const field = await elementFacts(page, refOf(snapshot, "بطاقة ائتمان"));
        expect(field?.fieldKind).toBe("other");
        expect(field?.role).toBe("textbox");
        const button = await elementFacts(page, refOf(snapshot, "متابعة"));
        expect(button?.value).toBe("قيمة النموذج");
        expect(button?.visibleText).toBe("متابعة");
      },
    );
  });
});

describe("row text", () => {
  it("reads the row of a dt and a dd as label plus amount", { timeout: TIMEOUT }, async () => {
    await withPage(`<div><dt>label</dt><dd>10.83 ر.س</dd></div>`, async (page) => {
      const snapshot = await page.ariaSnapshot({ mode: "ai" });
      expect(await rowText(page, refOf(snapshot, "label"))).toBe("label 10.83 ر.س");
      expect(await rowText(page, refOf(snapshot, "10.83"))).toBe("label 10.83 ر.س");
    });
  });

  it("collapses whitespace and reads Arabic-Indic digits", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<div><dt>  الإجمالي   هنا </dt><dd>١٢٣٫٤٥ ريال</dd></div>
       <div>الإجمالي 120.00 ر.س</div>`,
      async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        expect(await rowText(page, refOf(snapshot, "الإجمالي هنا"))).toBe(
          "الإجمالي هنا ١٢٣٫٤٥ ريال",
        );
        expect(await rowText(page, refOf(snapshot, "120.00"))).toBe("الإجمالي 120.00 ر.س");
      },
    );
  });

  it("returns the element's own text when the ancestor is too long or holds two priced numbers", {
    timeout: TIMEOUT,
  }, async () => {
    const longText = "كلمة ".repeat(60);
    await withPage(
      `<div>${longText} 12 ر.س <a href="/p">طويل</a></div>
       <div><a href="/q">مزدوج</a> 10 ر.س و20 ر.س</div>`,
      async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        expect(await rowText(page, refOfName(snapshot, "طويل"))).toBe("طويل");
        expect(await rowText(page, refOfName(snapshot, "مزدوج"))).toBe("مزدوج");
      },
    );
  });

  it("gives null for refs it cannot resolve", { timeout: TIMEOUT }, async () => {
    await withPage(`<div>سطر</div>`, async (page) => {
      expect(await rowText(page, "e999")).toBeNull();
      expect(await rowText(page, "e1z")).toBeNull();
    });
  });
});

describe("typed fields of a form", () => {
  /** A country picker: a hidden token, a select and a submit button named by a word that is allowed. */
  const COUNTRY = `<form method="post" action="/country">
    <input type="hidden" name="token" value="t1">
    <select name="country"><option>السعودية</option><option>الإمارات</option></select>
    <button type="submit">متابعة</button>
  </form>`;

  async function entryFor(body: string, origin: string, page: Page, label: string) {
    const snapshot = await page.ariaSnapshot({ mode: "ai" });
    const facts = await elementFacts(page, refOf(snapshot, label));
    const scope: Scope = { allows: (url) => url.origin === origin };
    return { facts, scope, body };
  }

  function countryPress(facts: ElementFacts, scope: Scope): EntryPress {
    return {
      step: { kind: "country" },
      action: "press",
      option: null,
      facts,
      insideCover: true,
      consentWords: [],
      coverText: "",
      phase: "browse",
      scope,
    };
  }

  it("counts no typed field in a country form, allows the entry press, and leaves decide as it was", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(COUNTRY, async (page, origin) => {
      const { facts, scope } = await entryFor(COUNTRY, origin, page, "متابعة");
      expect(facts?.typedFields).toBe(0);
      expect(facts?.formFields).toContain("address");
      expect(entryPressAllowed(countryPress(facts as ElementFacts, scope))).toEqual({
        allowed: true,
        uncertain: false,
      });
      expect(decide({ tool: "click", element: facts as ElementFacts }, "browse", scope)).toEqual({
        allowed: false,
        reason: "unsafe_to_continue",
      });
    });
  });

  it("counts an email field and refuses the same press as a form", {
    timeout: TIMEOUT,
  }, async () => {
    const body = COUNTRY.replace("<select", '<input type="email" name="mail"><select');
    await withPage(body, async (page, origin) => {
      const { facts, scope } = await entryFor(body, origin, page, "متابعة");
      expect(facts?.typedFields).toBe(1);
      expect(entryPressAllowed(countryPress(facts as ElementFacts, scope))).toEqual({
        allowed: false,
        reason: "form",
      });
    });
  });

  it("counts a text field hidden by CSS and a password field", { timeout: TIMEOUT }, async () => {
    const hidden = COUNTRY.replace(
      "<select",
      '<input type="text" name="x" style="display:none"><select',
    );
    await withPage(hidden, async (page) => {
      const { facts } = await entryFor(hidden, "", page, "متابعة");
      expect(facts?.typedFields).toBe(1);
    });
    const password = COUNTRY.replace("<select", '<input type="password" name="p"><select');
    await withPage(password, async (page) => {
      const { facts } = await entryFor(password, "", page, "متابعة");
      expect(facts?.typedFields).toBe(1);
    });
  });

  it("counts textareas, contenteditable, unknown and other typed input types, and fields tied by the form attribute", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<form id="f" method="post" action="/country">
      <input type="hidden" name="t" value="1"><input type="radio" name="r"><input type="checkbox" name="c">
      <input type="reset"><input type="button" value="b"><input type="image" src="data:,">
      <select name="country"><option>السعودية</option></select>
      <button type="submit">متابعة</button>
    </form>`;
    await withPage(body, async (page) => {
      const { facts } = await entryFor(body, "", page, "متابعة");
      expect(facts?.typedFields).toBe(0);
    });
    const counted = body.replace(
      "<select",
      '<textarea name="t"></textarea><div contenteditable="true"></div><input type="file" name="f">' +
        '<input type="date" name="d"><input type="range" name="g"><input type="weird" name="w">' +
        '<input form="f" type="text" name="outside"><select',
    );
    await withPage(counted, async (page) => {
      const { facts } = await entryFor(counted, "", page, "متابعة");
      expect(facts?.typedFields).toBe(7);
    });
  });
});
