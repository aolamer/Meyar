import { describe, expect, it } from "vitest";
import { renderReportHtml } from "../src/report/html.js";
import {
  DECIDED_BY_WORDS,
  formatDuration,
  NOT_LEGAL_ADVICE,
  REASON_WORDS,
  STATUS_WORDS,
  UI_LABELS,
  VERDICT_WORDS,
} from "../src/report/messages.js";
import type { CheckResult, ScanReport } from "../src/report/model.js";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const JPEG_DATA_URI = `data:image/jpeg;base64,${Buffer.from(JPEG).toString("base64")}`;

const HOSTILE = `<img src=x onerror=alert(1)>"'</style><script>alert(2)</script>`;

function vatFail(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    ruleId: "checkout.vat",
    group: "checkout",
    severity: "blocker",
    status: "fail",
    decidedBy: "code",
    title: { ar: "ضريبة القيمة المضافة (15%)", en: "Value added tax (15%)" },
    summary: { ar: "سطر الضريبة 10.00 ر.س", en: "The VAT line shows 10.00 SAR" },
    fix: {
      ar: "اعرض سطر ضريبة القيمة المضافة بنسبة 15%.",
      en: "Show a 15% VAT line at checkout.",
    },
    evidence: [
      {
        type: "value",
        pageUrl: "http://127.0.0.1:8080/checkout",
        label: { ar: "الضريبة", en: "VAT" },
        value: "10.00 SAR",
      },
      {
        type: "screenshot",
        pageUrl: "http://127.0.0.1:8080/checkout",
        label: { ar: "لقطة الشاشة", en: "Screenshot" },
        file: "evidence/checkout-vat.jpg",
      },
    ],
    ...overrides,
  };
}

function report(overrides: Partial<ScanReport> = {}): ScanReport {
  return {
    formatVersion: "1.0",
    complete: true,
    product: { name: "sell-ready", version: "0.1.0" },
    store: { url: "http://127.0.0.1:8080", blockedNavigations: ["https://other.example/away"] },
    pack: { id: "sa", version: "0.1.0" },
    startedAt: "2026-12-05T10:00:00Z",
    durationSeconds: 12.5,
    verdict: "not_ready",
    usage: {
      model: "claude-opus-5-5",
      requests: 7,
      inputTokens: 5000,
      cacheWriteTokens: 20000,
      cacheReadTokens: 100000,
      outputTokens: 4500,
      estimatedCostUsd: 1.25,
      limitReached: null,
    },
    results: [
      vatFail(),
      {
        ruleId: "payments.mada",
        group: "payments",
        severity: "blocker",
        status: "could_not_test",
        reason: "login_required",
        title: { ar: "مدى", en: "mada" },
        summary: { ar: "الصفحة تطلب الدخول.", en: "The page asks for a login." },
        fix: { ar: "فعّل مدى.", en: "Enable mada." },
        evidence: [],
      },
      {
        ruleId: "trust.contact",
        group: "trust",
        severity: "advice",
        status: "pass",
        decidedBy: "model",
        title: { ar: "بيانات التواصل", en: "Contact details" },
        summary: { ar: "توجد بيانات التواصل.", en: "Contact details are shown." },
        fix: { ar: "لا شيء.", en: "Nothing to do." },
        evidence: [
          {
            type: "location",
            pageUrl: "https://shop.example/contact",
            label: { ar: "الصفحة", en: "Page" },
            value: "https://shop.example/contact",
          },
        ],
      },
    ],
    paymentAttempt: {
      recordedAt: "2026-12-05T10:05:00Z",
      outcome: "declined",
      orderReference: "ORD-<7>",
      pageUrl: "https://shop.example/pay",
    },
    notLegalAdvice: NOT_LEGAL_ADVICE,
    ...overrides,
  };
}

const EVIDENCE = new Map([["evidence/checkout-vat.jpg", JPEG]]);

describe("renderReportHtml: one self-contained file", () => {
  it("starts as an HTML document, Arabic and right to left by default", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<html lang="ar" dir="rtl">');
  });

  it("carries the content security policy of the spec and nothing wider", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`,
    );
  });

  it("has no script, no external link, no external image and no external style", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html.toLowerCase()).not.toContain("<script");
    expect(html.toLowerCase()).not.toContain("<link");
    expect(html).not.toMatch(/src="(?!data:)/);
    expect(html).not.toMatch(/url\(\s*['"]?(?!data:)/);
    expect(html).not.toContain("@import");
  });

  it("inlines each screenshot as a data URI built from its bytes", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain(`src="${JPEG_DATA_URI}"`);
    expect(html).not.toContain('src="evidence/');
  });

  it("shows a note, not a broken image, for a screenshot whose bytes are missing", () => {
    const html = renderReportHtml(report(), new Map());
    expect(html).not.toContain("data:image/jpeg");
    expect(html).toContain(UI_LABELS.imageMissing.en);
  });
});

describe("renderReportHtml: language toggle without script", () => {
  it("offers Arabic and English as radio inputs with labels, and switches with CSS", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toMatch(/<input type="radio" name="language" id="lang-ar"[^>]*checked/);
    expect(html).toMatch(/<input type="radio" name="language" id="lang-en"/);
    expect(html).toContain('<label for="lang-en">');
    expect(html).toContain('#lang-en:checked ~ main [lang="ar"]');
    expect(html).toContain('#lang-ar:checked ~ main [lang="en"]');
  });
});

describe("renderReportHtml: content", () => {
  it("shows the verdict in both languages", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain(VERDICT_WORDS.not_ready.ar);
    expect(html).toContain(VERDICT_WORDS.not_ready.en);
  });

  it("shows each rule with its status, reason, decided-by wording, evidence and fix", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain(STATUS_WORDS.fail.en);
    expect(html).toContain(STATUS_WORDS.fail.ar);
    expect(html).toContain(STATUS_WORDS.could_not_test.en);
    expect(html).toContain(REASON_WORDS.login_required.meaning.en);
    expect(html).toContain(REASON_WORDS.login_required.action.ar);
    expect(html).toContain(DECIDED_BY_WORDS.code.ar);
    expect(html).toContain(DECIDED_BY_WORDS.code.en);
    expect(html).toContain(DECIDED_BY_WORDS.model.ar);
    expect(html).toContain(DECIDED_BY_WORDS.model.en);
    expect(html).toContain("The VAT line shows 10.00 SAR");
    expect(html).toContain("10.00 SAR");
    expect(html).toContain("Show a 15% VAT line at checkout.");
    expect(html).toContain("اعرض سطر ضريبة القيمة المضافة بنسبة 15%.");
  });

  it("names the rule pack and version, the usage, the cost, the duration and the notice", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain("sa");
    expect(html).toContain("0.1.0");
    expect(html).toContain("claude-opus-5-5");
    expect(html).toContain("US$1.25");
    expect(html).toContain(formatDuration(12.5).en);
    expect(html).toContain(NOT_LEGAL_ADVICE.ar);
    expect(html).toContain(NOT_LEGAL_ADVICE.en);
  });

  it("warns when the report is incomplete", () => {
    const html = renderReportHtml(report({ complete: false, verdict: "incomplete" }), EVIDENCE);
    expect(html).toContain("This report is incomplete");
  });

  it("shows blocked addresses as text, never as links", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain("https://other.example/away");
    expect(html).not.toContain('href="https://other.example/away"');
  });

  it("shows the test payment attempt with its outcome and the escaped order reference", () => {
    const html = renderReportHtml(report(), EVIDENCE);
    expect(html).toContain("The payment provider declined the card");
    expect(html).toContain("ORD-&lt;7&gt;");
  });
});

describe("renderReportHtml: hostile strings", () => {
  it("escapes tags, quotes and a closing style tag from the store and the model", () => {
    const hostile = report({
      product: { name: `<b>"x"</b>${HOSTILE}`, version: "0.1.0" },
      results: [
        vatFail({
          title: { ar: HOSTILE, en: HOSTILE },
          summary: { ar: HOSTILE, en: HOSTILE },
          evidence: [
            {
              type: "value",
              pageUrl: "http://127.0.0.1:8080/",
              label: { ar: HOSTILE, en: HOSTILE },
              value: HOSTILE,
            },
          ],
          facts: { [HOSTILE]: HOSTILE },
        }),
      ],
    });
    const html = renderReportHtml(hostile, EVIDENCE);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&quot;");
    expect(html).toContain("&#39;");
    expect(html).toContain("&lt;/style&gt;&lt;script&gt;alert(2)&lt;/script&gt;");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("</style><script");
    expect(html.toLowerCase()).not.toContain("<script");
    expect(html.match(/<\/style>/g)?.length).toBe(1);
  });

  it("escapes quotes inside attribute values such as image labels", () => {
    const html = renderReportHtml(
      report({
        results: [
          vatFail({
            evidence: [
              {
                type: "screenshot",
                pageUrl: "http://127.0.0.1:8080/",
                label: { ar: '"><script>x', en: '" onmouseover="x' },
                file: "evidence/checkout-vat.jpg",
              },
            ],
          }),
        ],
      }),
      EVIDENCE,
    );
    expect(html).not.toContain('"><script>');
    expect(html).not.toContain('" onmouseover="');
    expect(html).toContain("&quot;&gt;&lt;script&gt;x");
  });

  it.each([
    "javascript:alert(1)",
    "  JaVaScRiPt:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
  ])("does not make %j a link", (address) => {
    const html = renderReportHtml(
      report({
        results: [
          vatFail({
            evidence: [
              {
                type: "location",
                pageUrl: address,
                label: { ar: "الصفحة", en: "Page" },
                value: address,
              },
            ],
          }),
        ],
      }),
      EVIDENCE,
    );
    expect(html.toLowerCase()).not.toContain('href="javascript');
    expect(html.toLowerCase()).not.toContain('href="data:');
    expect(html.toLowerCase()).not.toContain('href="vbscript');
  });

  it("makes an http or https address a link, with its ampersands escaped", () => {
    const html = renderReportHtml(
      report({
        results: [
          vatFail({
            evidence: [
              {
                type: "location",
                pageUrl: "https://shop.example/a?b=1&c=2",
                label: { ar: "الصفحة", en: "Page" },
                value: "https://shop.example/a?b=1&c=2",
              },
            ],
          }),
        ],
      }),
      EVIDENCE,
    );
    expect(html).toContain('href="https://shop.example/a?b=1&amp;c=2"');
  });
});
