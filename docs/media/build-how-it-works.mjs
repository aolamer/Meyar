// Builds docs/media/how-it-works.svg, the animation at the top of the README.
//
//   node docs/media/build-how-it-works.mjs
//
// One timeline of T seconds drives every element, and every number and command in it is what Meyar printed
// against the demo store (see packages/checks/tests/docs.test.ts, which checks them). GitHub shows an SVG
// inside <img> with its CSS animation but without scripts or web fonts, so the file uses system fonts only.
import fs from "node:fs";
import path from "node:path";

const W = 960;
const H = 540;
const T = 29.4;

const C = {
  paper: "#EDF0F2",
  ink: "#15212B",
  muted: "#5E6E7B",
  line: "#C9D3DA",
  blue: "#2B6CB0",
  pass: "#17795B",
  fail: "#C23A2B",
  shop: "#FAF6EE",
  shopInk: "#2A1D14",
  shopBrown: "#4A2A1A",
  shopLine: "#E6DCCB",
  shopTint: "#EADFC9",
};

const MONO = 'ui-monospace,"SF Mono","Cascadia Code",Menlo,Consolas,"DejaVu Sans Mono",monospace';
const SANS = '"Segoe UI","Helvetica Neue",Arial,"Noto Sans Arabic",Tahoma,"DejaVu Sans",sans-serif';
const ARABIC = '"Segoe UI","Noto Sans Arabic","Geeza Pro",Tahoma,"DejaVu Sans",sans-serif';

// When each scene starts, in seconds.
const S = { init: 0, map: 3.6, journeys: 8.0, run: 12.6, finding: 18.6, fix: 22.8, end: 28.4 };
// The frame shown to someone who asks for reduced motion: the finding, with the gap on the scale.
const STILL = 22.2;

// ---------------------------------------------------------------------------------------------------------
// The timeline: every animated element gets its own keyframes over the same T seconds.

let counter = 0;
const css = [];
const pct = (t) => `${((t / T) * 100).toFixed(4)}%`;

/** frames: [seconds, {css property: value}, optional timing function for the step that starts here] */
function anim(frames) {
  const id = `a${++counter}`;
  const sorted = [...frames].sort((a, b) => a[0] - b[0]);
  if (sorted[0][0] > 0) sorted.unshift([0, sorted[0][1]]);
  if (sorted[sorted.length - 1][0] < T) sorted.push([T, sorted[sorted.length - 1][1]]);
  // Frames never share a time (the later one would silently win), and none passes the end of the loop.
  const steps = [];
  let last = -1;
  for (const [t, props, ease] of sorted) {
    const at = Math.max(t, last + 0.001);
    if (at > T) continue;
    last = at;
    const body = Object.entries(props)
      .map(([k, v]) => `${k}:${v}`)
      .join(";");
    steps.push(`${pct(at)}{${body}${ease ? `;animation-timing-function:${ease}` : ""}}`);
  }
  css.push(
    `.${id}{animation:k${counter} ${T}s linear infinite}@keyframes k${counter}{${steps.join("")}}`,
  );
  return id;
}

const FADE = 0.3;
const EASE = "cubic-bezier(.4,0,.2,1)";

/** Visible from t0 to t1 (seconds); a time of 0 or T means "from the start" or "to the end". */
function visible(t0, t1, fade = FADE) {
  const frames = [];
  if (t0 <= 0) frames.push([0, { opacity: 1 }]);
  else frames.push([0, { opacity: 0 }], [t0, { opacity: 0 }], [t0 + fade, { opacity: 1 }]);
  if (t1 >= T) frames.push([T, { opacity: 1 }]);
  else frames.push([t1, { opacity: 1 }], [t1 + fade, { opacity: 0 }], [T, { opacity: 0 }]);
  return anim(frames);
}

/** A group that appears at t and stays until the end of its scene. */
const appear = (t, body, fade = 0.18) =>
  `<g class="${anim([
    [0, { opacity: 0 }],
    [t, { opacity: 0 }],
    [t + fade, { opacity: 1 }],
    [T, { opacity: 1 }],
  ])}">${body}</g>`;

/** A scene: everything in it fades in at t0 and out at t1. */
const scene = (t0, t1, body) => `<g class="${visible(t0, t1)}">${body}</g>`;

// ---------------------------------------------------------------------------------------------------------
// Text

const esc = (s) => s.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
const chars = (s) => [...s].length;

/** A line of monospace text with a fixed width, so it lays out the same in every monospace font. */
function mono(x, y, spans, { size = 14, anchor = "start" } = {}) {
  const list = typeof spans === "string" ? [[spans]] : spans;
  const total = list.reduce((n, [text]) => n + chars(text), 0);
  const inner = list
    .map(([text, fill = C.ink, weight = 400]) => {
      const attrs = `${fill === C.ink ? "" : ` fill="${fill}"`}${weight === 400 ? "" : ` font-weight="${weight}"`}`;
      return `<tspan${attrs}>${esc(text)}</tspan>`;
    })
    .join("");
  return `<text class="m" x="${x}" y="${y}" font-size="${size}" fill="${C.ink}" text-anchor="${anchor}" textLength="${(total * size * 0.6).toFixed(1)}" lengthAdjust="spacing" xml:space="preserve">${inner}</text>`;
}

/** A line typed out from t0 over dur seconds: a paper-coloured cover slides off it, and a cursor rides its edge. */
function typed(x, y, text, t0, dur, { size = 14, prompt = true } = {}) {
  const line = prompt ? `$ ${text}` : text;
  const width = chars(line) * size * 0.6;
  const at = (px) => ({ transform: `translateX(${px}px)` });
  const slide = anim([
    [0, at(0)],
    [t0, at(0), `steps(${chars(line)},end)`],
    [t0 + dur, at(width)],
    [T, at(width)],
  ]);
  const cursor = anim([
    [0, { opacity: 0 }],
    [t0, { opacity: 0 }],
    [t0 + 0.01, { opacity: 1 }],
    [t0 + dur + 0.9, { opacity: 1 }],
    [t0 + dur + 1.0, { opacity: 0 }],
    [T, { opacity: 0 }],
  ]);
  return `${mono(x, y, [[line, C.ink]], { size })}<g class="${slide}"><rect x="${x}" y="${y - size}" width="${width + 8}" height="${size * 1.5}" fill="${C.paper}"/><rect class="${cursor}" x="${x - 1}" y="${y - size + 1}" width="${size * 0.55}" height="${size * 1.25}" fill="${C.ink}"/></g>`;
}

const sans = (
  x,
  y,
  text,
  { size = 15, fill = C.ink, weight = 400, anchor = "start", cls = "s" } = {},
) =>
  `<text class="${cls}" x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(text)}</text>`;

const ar = (x, y, text, opts = {}) =>
  sans(x, y, text, { ...opts, cls: "ar", fill: opts.fill ?? C.shopInk });

// Small marks drawn as paths, so they do not depend on a font having the glyph.
const tick = (x, y, fill) =>
  `<path d="M${x} ${y - 5}l3.4 3.8 7.2-8.4" fill="none" stroke="${fill}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
const cross = (x, y, fill) =>
  `<path d="M${x} ${y - 9}l9 9m0-9l-9 9" fill="none" stroke="${fill}" stroke-width="2.2" stroke-linecap="round"/>`;
const dash = (x, y, fill) =>
  `<path d="M${x} ${y - 4}h9" fill="none" stroke="${fill}" stroke-width="2.2" stroke-linecap="round"/>`;

// ---------------------------------------------------------------------------------------------------------
// The phone: the demo store's own pages, shrunk (see fixtures/demo-store).

const PHONE = { x: 44, y: 56, w: 252, h: 400, bezel: 8 };
const SCREEN = {
  x: PHONE.x + PHONE.bezel,
  y: PHONE.y + PHONE.bezel,
  w: PHONE.w - 16,
  h: PHONE.h - 16,
};
const R = SCREEN.w - 16; // the right edge of text inside the screen
const topBar = `<rect width="${SCREEN.w}" height="38" fill="${C.shopBrown}"/>${ar(R, 24, "متجر النور", { size: 14, weight: 700, anchor: "end", fill: C.shop })}${ar(14, 24, "السلة (1)", { size: 10, fill: C.shopLine })}`;

const row = (y, label, amount, { bold = false, labelSize = 10.5 } = {}) =>
  `${ar(R, y, label, { size: labelSize, anchor: "end", weight: bold ? 700 : 400 })}${ar(14, y, amount, { size: 11, weight: 700 })}<path d="M12 ${y + 10}H${SCREEN.w - 12}" stroke="${C.shopLine}"/>`;

const ROWS = { items: 124, shipping: 156, vat: 188, total: 220 };
const vatBad = ar(14, ROWS.vat, "12.45 ر.س", { size: 11, weight: 700 });
const vatGood = ar(14, ROWS.vat, "10.83 ر.س", { size: 11, weight: 700, fill: C.pass });

const chip = (x, w, label) =>
  `<rect x="${x}" y="272" width="${w}" height="20" rx="5" fill="#fff" stroke="${C.shopLine}"/>${ar(x + w / 2, 286, label, { size: 10, anchor: "middle" })}`;

const checkoutPage = () => `<g class="${anim([
  [0, { opacity: 1 }],
  [S.run + 0.3, { opacity: 1 }],
  [S.run + 0.6, { opacity: 0 }],
  [S.run + 2.5, { opacity: 0 }],
  [S.run + 2.8, { opacity: 1 }],
  [T, { opacity: 1 }],
])}">
  ${topBar}
  ${ar(R, 66, "إتمام الشراء", { size: 18, weight: 700, anchor: "end" })}
  ${ar(R, 94, "ملخص الطلب", { size: 12, weight: 700, anchor: "end" })}
  ${row(ROWS.items, "تمر سكري - 1 كيلو × 1", "58.00 ر.س")}
  ${row(ROWS.shipping, "الشحن", "25.00 ر.س")}
  ${row(ROWS.vat, "ضريبة القيمة المضافة (15%) مشمولة", "", { labelSize: 8.5 })}
  <g class="${anim([
    [0, { opacity: 1 }],
    [S.fix + 2.2, { opacity: 1 }],
    [S.fix + 2.5, { opacity: 0 }],
    [S.end, { opacity: 0 }],
    [S.end + 0.5, { opacity: 1 }],
    [T, { opacity: 1 }],
  ])}">${vatBad}</g>
  <g class="${anim([
    [0, { opacity: 0 }],
    [S.fix + 2.2, { opacity: 0 }],
    [S.fix + 2.5, { opacity: 1 }],
    [S.end, { opacity: 1 }],
    [S.end + 0.5, { opacity: 0 }],
    [T, { opacity: 0 }],
  ])}">${vatGood}</g>
  ${row(ROWS.total, "الإجمالي", "83.00 ر.س", { bold: true })}
  ${ar(R, 262, "طرق الدفع المقبولة", { size: 12, weight: 700, anchor: "end" })}
  ${chip(R - 44, 44, "مدى")}${chip(R - 112, 62, "Apple Pay")}${chip(R - 158, 40, "تابي")}
  ${ar(R, 326, "عنوان التوصيل", { size: 12, weight: 700, anchor: "end" })}
  ${ar(R, 346, "الاسم الكامل", { size: 10, anchor: "end" })}
  <rect x="12" y="352" width="${SCREEN.w - 24}" height="26" rx="6" fill="#fff" stroke="${C.shopLine}"/>
</g>`;

const productPage = () => `<g class="${visible(S.run + 0.3, S.run + 1.3, 0.25)}">
  ${topBar}
  <rect x="12" y="50" width="${SCREEN.w - 24}" height="130" rx="10" fill="${C.shopTint}"/>
  <ellipse cx="86" cy="118" rx="22" ry="30" fill="#7A4A2B"/><ellipse cx="124" cy="126" rx="20" ry="28" fill="#8C5A36"/><ellipse cx="160" cy="116" rx="21" ry="29" fill="#6E4226"/>
  ${ar(R, 206, "تمر سكري - 1 كيلو", { size: 15, weight: 700, anchor: "end" })}
  ${ar(R, 228, "58.00 ر.س", { size: 12, weight: 700, anchor: "end" })}
  <rect x="12" y="250" width="${SCREEN.w - 24}" height="34" rx="8" fill="${C.shopBrown}"/>
  ${ar(SCREEN.w / 2, 272, "أضف إلى السلة", { size: 13, weight: 700, anchor: "middle", fill: C.shop })}
</g>`;

const cartPage = () => `<g class="${visible(S.run + 1.3, S.run + 2.3, 0.25)}">
  ${topBar}
  ${ar(R, 66, "السلة", { size: 18, weight: 700, anchor: "end" })}
  ${row(104, "تمر سكري - 1 كيلو × 1", "58.00 ر.س")}
  <rect x="12" y="150" width="${SCREEN.w - 24}" height="34" rx="8" fill="${C.shopBrown}"/>
  ${ar(SCREEN.w / 2, 172, "إتمام الشراء", { size: 13, weight: 700, anchor: "middle", fill: C.shop })}
</g>`;

/** A ring that spreads from a point once, where Meyar clicks. */
const press = (cx, cy, t) =>
  `<g transform="translate(${cx} ${cy})"><circle r="16" fill="none" stroke="#fff" stroke-width="3" class="${anim(
    [
      [0, { opacity: 0, transform: "scale(.2)" }],
      [t, { opacity: 0, transform: "scale(.2)" }],
      [t + 0.05, { opacity: 0.95, transform: "scale(.3)" }, "ease-out"],
      [t + 0.55, { opacity: 0, transform: "scale(1.15)" }],
      [T, { opacity: 0, transform: "scale(1.15)" }],
    ],
  )}"/></g>`;

/** An outline round something in the phone, drawn on, with the id of the map entry it belongs to. */
function outline(rect, label, t0, t1, colour, tagAt = "above") {
  const { x, y, w, h } = rect;
  const length = 2 * (w + h);
  const draw = anim([
    [0, { "stroke-dashoffset": length, opacity: 0 }],
    [t0, { "stroke-dashoffset": length, opacity: 0 }],
    [t0 + 0.01, { "stroke-dashoffset": length, opacity: 1 }, "ease-out"],
    [t0 + 0.5, { "stroke-dashoffset": 0, opacity: 1 }],
    [t1, { "stroke-dashoffset": 0, opacity: 1 }],
    [t1 + FADE, { "stroke-dashoffset": 0, opacity: 0 }],
    [T, { "stroke-dashoffset": 0, opacity: 0 }],
  ]);
  const tagWidth = chars(label) * 5.7 + 10;
  const tagY = tagAt === "above" ? y - 8 : y + h - 6;
  const tagX = tagAt === "above" ? x + 6 : x + w - tagWidth - 4;
  const tag = label
    ? `<g class="${visible(t0 + 0.35, t1, 0.15)}"><rect x="${tagX}" y="${tagY}" width="${tagWidth}" height="14" rx="3" fill="${colour}"/><text class="m" x="${tagX + 5}" y="${tagY + 10.2}" font-size="9.5" fill="#fff" textLength="${(chars(label) * 5.7).toFixed(1)}" lengthAdjust="spacing">${label}</text></g>`
    : "";
  return `<rect class="${draw}" x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${colour}" fill-opacity=".08" stroke="${colour}" stroke-width="2" stroke-dasharray="${length}"/>${tag}`;
}

const VAT_BOX = { x: 6, y: 172, w: SCREEN.w - 12, h: 22 };
const TOTAL_BOX = { x: 6, y: 204, w: SCREEN.w - 12, h: 22 };
const MADA_BOX = { x: R - 50, y: 268, w: 52, h: 28 };

/** A white flash over the screen: the photo being taken. */
const flash = (times) =>
  `<rect width="${SCREEN.w}" height="${SCREEN.h}" fill="#fff" class="${anim([
    [0, { opacity: 0 }],
    ...times.flatMap((t) => [
      [t, { opacity: 0 }],
      [t + 0.05, { opacity: 0.55 }],
      [t + 0.3, { opacity: 0 }],
    ]),
    [T, { opacity: 0 }],
  ])}"/>`;

const phone = () => `
<rect x="${PHONE.x}" y="${PHONE.y}" width="${PHONE.w}" height="${PHONE.h}" rx="34" fill="${C.ink}"/>
<g transform="translate(${SCREEN.x} ${SCREEN.y})" clip-path="url(#screen)">
  <rect width="${SCREEN.w}" height="${SCREEN.h}" fill="${C.shop}"/>
  ${checkoutPage()}${productPage()}${cartPage()}
  ${outline(VAT_BOX, "checkout.vat", S.map + 1.4, S.map + 4.2, C.blue)}
  ${outline(TOTAL_BOX, "checkout.total", S.map + 2.0, S.map + 4.2, C.blue)}
  ${outline(MADA_BOX, "payments.mada", S.map + 2.6, S.map + 4.2, C.blue, "below")}
  ${outline(VAT_BOX, "", S.finding + 0.4, S.fix + 2.3, C.fail)}
  ${outline(VAT_BOX, "", S.fix + 2.3, S.end, C.pass)}
  ${flash([S.map + 1.9, S.map + 2.5, S.map + 3.1])}
  ${press(SCREEN.w / 2, 267, S.run + 0.9)}
  ${press(SCREEN.w / 2, 167, S.run + 1.9)}
</g>`;

// ---------------------------------------------------------------------------------------------------------
// The scenes on the right

const X0 = 340;
const caption = (t0, t1, text) =>
  `<g class="${visible(t0, t1)}">${sans(X0, 92, text, { size: 25, weight: 600 })}</g>`;

const sceneInit = () => {
  const t = S.init;
  return (
    typed(X0, 136, "npx meyar init", t + 0.3, 0.8) +
    appear(t + 1.2, mono(X0, 172, "Which countries do you sell to? [SA]: SA")) +
    appear(t + 1.55, mono(X0, 196, "Which languages does the store speak? [ar en]: ar en")) +
    appear(t + 1.9, mono(X0, 220, "Is the business registered for VAT? [no]: yes")) +
    appear(
      t + 2.2,
      sans(X0, 250, "At most eight questions; most answers are detected from your code.", {
        size: 15,
        fill: C.muted,
      }),
    ) +
    appear(
      t + 2.5,
      `${tick(X0, 280, C.pass)}${mono(X0 + 22, 280, [["Wrote meyar.config.yaml.", C.pass, 700]])}`,
    )
  );
};

const sceneMap = () => {
  const t = S.map;
  return (
    typed(X0, 136, "npx meyar map check http://127.0.0.1:4155 --pack sa-commerce", t + 0.3, 1.0, {
      size: 13.5,
    }) +
    appear(
      t + 1.6,
      mono(X0, 176, [["ok", C.pass, 700], ["  checkout.vat    page checkout  reads 12.45 SAR"]]),
    ) +
    appear(
      t + 2.2,
      mono(X0, 200, [["ok", C.pass, 700], ["  checkout.total  page checkout  reads 83.00 SAR"]]),
    ) +
    appear(t + 2.8, mono(X0, 224, [["ok", C.pass, 700], ["  payments.mada   page checkout"]])) +
    appear(
      t + 3.3,
      sans(X0, 262, "Each element is photographed with an outline round it.", {
        size: 15,
        fill: C.muted,
      }),
    ) +
    appear(
      t + 3.3,
      sans(X0, 284, "A wrong entry shows as map stale, never as a pass.", {
        size: 15,
        fill: C.muted,
      }),
    )
  );
};

const sceneJourneys = () => {
  const t = S.journeys;
  return (
    typed(X0, 136, "npx meyar scenarios propose", t + 0.3, 0.8) +
    appear(t + 1.1, mono(X0, 172, [["proposed", C.muted], ["  product-to-checkout"]])) +
    appear(
      t + 1.1,
      mono(X0, 194, [["          open /product/dates-sukkari → add to cart → checkout", C.muted]]),
    ) +
    appear(t + 1.4, mono(X0, 218, [["+ 5 more", C.muted]])) +
    typed(X0, 262, "npx meyar scenarios approve", t + 1.8, 0.8) +
    appear(
      t + 2.8,
      mono(X0, 290, [["Approve product-to-checkout? (yes/no) [no]: "], ["yes", C.ink, 700]]),
    ) +
    appear(
      t + 3.2,
      `${tick(X0, 318, C.pass)}${mono(X0 + 22, 318, [["Approved: product-to-checkout", C.pass, 700]])}`,
    )
  );
};

const RULES = [
  ["arabic.clipped", "pass"],
  ["arabic.direction", "pass"],
  ["arabic.overflow", "pass"],
  ["catalogue.sort", "pass"],
  ["checkout.additional-number", "pass"],
  ["checkout.building-number", "pass"],
  ["checkout.phone", "pass"],
  ["checkout.postal-code", "pass"],
  ["checkout.prices-include-vat", "pass"],
  ["checkout.totals", "pass"],
  ["checkout.vat-shown", "n/a"],
  ["checkout.vat", "fail"],
  ["payments.mada", "pass"],
  ["search.spelling", "pass"],
  ["trust.returns", "pass"],
];

const sceneRun = () => {
  const t = S.run;
  const rows = RULES.map(([id, result], i) => {
    const column = i < 8 ? 0 : 1;
    const x = X0 + column * 290;
    const y = 176 + (column === 0 ? i : i - 8) * 24;
    const colour = result === "pass" ? C.pass : result === "fail" ? C.fail : C.muted;
    const mark =
      result === "pass"
        ? tick(x, y, colour)
        : result === "fail"
          ? cross(x, y, colour)
          : dash(x, y, colour);
    const label = mono(
      x + 22,
      y,
      [[id, result === "fail" ? C.fail : C.ink, result === "fail" ? 700 : 400]],
      { size: 13.5 },
    );
    return appear(t + 2.7 + i * 0.12, mark + label, 0.12);
  }).join("");
  return (
    typed(X0, 136, "npx meyar run http://127.0.0.1:4155", t + 0.2, 0.7) +
    rows +
    appear(
      t + 4.5,
      mono(X0, 384, "13 passed, 1 failed, 1 not applicable,") +
        mono(X0, 408, "0 could not test, 0 map stale · score 91"),
      0.2,
    )
  );
};

// The scale: 10.00 to 13.00 SAR, where the expected and the measured VAT are marks on it.
const SCALE = { x0: 360, x1: 900, from: 10, to: 13, y: 372 };
const at = (value) =>
  SCALE.x0 + ((value - SCALE.from) / (SCALE.to - SCALE.from)) * (SCALE.x1 - SCALE.x0);
const EXPECTED = 10.83;
const MEASURED = 12.45;

function scale() {
  const t = S.finding;
  const ticks = [];
  for (let v = SCALE.from; v <= SCALE.to + 1e-9; v += 0.25) {
    const major = Math.abs(v - Math.round(v)) < 1e-9;
    const x = at(v).toFixed(1);
    ticks.push(
      `<path d="M${x} ${SCALE.y}v${major ? 14 : 7}" stroke="${C.muted}" stroke-width="${major ? 1.6 : 1}"/>`,
    );
    if (major)
      ticks.push(
        mono(x, SCALE.y + 34, String(Math.round(v)), { size: 13, anchor: "middle" }).replace(
          'fill="#15212B"',
          `fill="${C.muted}"`,
        ),
      );
  }
  const rule = `<path d="M${SCALE.x0} ${SCALE.y}H${SCALE.x1}" stroke="${C.ink}" stroke-width="2" class="${anim(
    [
      [0, { transform: "scaleX(0)" }],
      [t + 0.5, { transform: "scaleX(0)" }, EASE],
      [t + 1.1, { transform: "scaleX(1)" }],
      [T, { transform: "scaleX(1)" }],
    ],
  )}" style="transform-origin:${SCALE.x0}px ${SCALE.y}px"/>`;
  const xe = at(EXPECTED);
  const xm = at(MEASURED);
  const expected = `<g class="${visible(t + 1.1, S.end)}">
    <rect x="${xe - 9}" y="${SCALE.y - 30}" width="18" height="30" fill="${C.ink}" opacity=".12"/>
    <path d="M${xe} ${SCALE.y - 40}V${SCALE.y + 36}" stroke="${C.ink}" stroke-width="2.5"/>
    <g class="${anim([
      [0, { opacity: 1 }],
      [S.fix + 2.0, { opacity: 1 }],
      [S.fix + 2.3, { opacity: 0 }],
      [T, { opacity: 0 }],
    ])}">${sans(xe, SCALE.y - 48, EXPECTED.toFixed(2), { size: 24, weight: 700, anchor: "middle" })}</g>
    ${mono(xe, SCALE.y + 66, "expected: 83.00 × 15 ÷ 115", { size: 13, anchor: "middle" })}
  </g>`;
  // The measured mark: it slides onto the expected one when the code is fixed.
  const slide = anim([
    [0, { transform: "translateX(0px)" }],
    [S.fix + 1.3, { transform: "translateX(0px)" }, EASE],
    [S.fix + 2.3, { transform: `translateX(${xe - xm}px)` }],
    [S.end, { transform: `translateX(${xe - xm}px)` }],
    [S.end + 0.5, { transform: "translateX(0px)" }],
    [T, { transform: "translateX(0px)" }],
  ]);
  const stroke = anim([
    [0, { stroke: C.fail }],
    [S.fix + 2.0, { stroke: C.fail }],
    [S.fix + 2.4, { stroke: C.pass }],
    [S.end, { stroke: C.pass }],
    [S.end + 0.5, { stroke: C.fail }],
    [T, { stroke: C.fail }],
  ]);
  // The number is born on the phone and flies to the scale.
  const from = { x: SCREEN.x + 14 + 17, y: SCREEN.y + ROWS.vat };
  const to = { x: xm, y: SCALE.y - 48 };
  const fly = anim([
    [0, { opacity: 0, transform: `translate(${from.x}px,${from.y}px) scale(.4)` }],
    [t + 1.7, { opacity: 0, transform: `translate(${from.x}px,${from.y}px) scale(.4)` }],
    [
      t + 1.8,
      { opacity: 1, transform: `translate(${from.x}px,${from.y}px) scale(.4)` },
      "cubic-bezier(.5,0,.2,1)",
    ],
    [t + 2.9, { opacity: 1, transform: `translate(${to.x}px,${to.y}px) scale(1)` }],
    [S.fix + 1.9, { opacity: 1, transform: `translate(${to.x}px,${to.y}px) scale(1)` }],
    [S.fix + 2.3, { opacity: 0, transform: `translate(${to.x}px,${to.y}px) scale(1)` }],
    [T, { opacity: 0, transform: `translate(${to.x}px,${to.y}px) scale(1)` }],
  ]);
  const landed = anim([
    [0, { opacity: 0 }],
    [S.fix + 2.0, { opacity: 0 }],
    [S.fix + 2.4, { opacity: 1 }],
    [S.end, { opacity: 1 }],
    [S.end + 0.5, { opacity: 0 }],
    [T, { opacity: 0 }],
  ]);
  const bracket = anim([
    [0, { opacity: 0 }],
    [t + 3.0, { opacity: 0 }],
    [t + 3.4, { opacity: 1 }],
    [S.fix + 1.3, { opacity: 1 }],
    [S.fix + 1.7, { opacity: 0 }],
    [T, { opacity: 0 }],
  ]);
  const measured = `<g class="${visible(t + 1.1, S.end)}"><g class="${slide}">
    <path class="${stroke}" d="M${xm} ${SCALE.y - 40}V${SCALE.y + 36}" stroke-width="3"/>
    <text class="s ${fly}" x="0" y="0" font-size="30" font-weight="700" fill="${C.fail}" text-anchor="middle">${MEASURED.toFixed(2)}</text>
    <text class="s ${landed}" x="${xm}" y="${SCALE.y - 48}" font-size="30" font-weight="700" fill="${C.pass}" text-anchor="middle">${EXPECTED.toFixed(2)}</text>
    <g class="${anim([
      [0, { opacity: 1 }],
      [S.fix + 1.3, { opacity: 1 }],
      [S.fix + 1.7, { opacity: 0 }],
      [S.end, { opacity: 0 }],
      [S.end + 0.5, { opacity: 1 }],
      [T, { opacity: 1 }],
    ])}">${mono(xm, SCALE.y + 66, "measured on the page", { size: 13, anchor: "middle" }).replace('fill="#15212B"', `fill="${C.fail}"`)}</g>
  </g>
  <g class="${bracket}">
    <path d="M${xe} ${SCALE.y - 76}V${SCALE.y - 84}H${xm}V${SCALE.y - 76}" fill="none" stroke="${C.fail}" stroke-width="1.6"/>
    ${sans((xe + xm) / 2, SCALE.y - 94, `${(MEASURED - EXPECTED).toFixed(2)} too high`, { size: 15, weight: 700, fill: C.fail, anchor: "middle" })}
  </g></g>`;
  return `<g class="${visible(t + 0.3, S.end)}">${rule}${ticks.join("")}</g>${expected}${measured}`;
}

const sceneFinding = () => {
  const t = S.finding;
  return (
    appear(
      t + 0.2,
      mono(X0, 140, [
        ["FAIL", C.fail, 700],
        ["  checkout.vat [blocker]", C.ink, 700],
      ]),
    ) +
    appear(t + 0.2, mono(X0, 162, [["VAT is 15% and equals the total × 15 ÷ 115"]])) +
    appear(
      t + 0.5,
      mono(X0, 186, [["measured 12.45 SAR, expected 10.83 SAR (within 0.05)", C.muted]]),
    )
  );
};

const sceneFix = () => {
  const t = S.fix;
  return (
    appear(
      t + 0.3,
      sans(X0, 140, "Copy the prompt from report.html into your coding agent.", {
        size: 16,
        fill: C.muted,
      }),
    ) +
    typed(X0, 176, "npx meyar run http://127.0.0.1:4155", t + 3.2, 0.7) +
    appear(
      t + 4.4,
      mono(X0, 206, [
        ["PASS", C.pass, 700],
        ["  checkout.vat [blocker]", C.ink, 700],
      ]),
      0.15,
    ) +
    appear(
      t + 4.7,
      mono(X0, 236, "14 passed, 0 failed, 1 not applicable,") +
        mono(X0, 260, "0 could not test, 0 map stale · score 100"),
      0.2,
    )
  );
};

// ---------------------------------------------------------------------------------------------------------
// The track along the bottom: a ruler with the five steps on it.

const STEPS = [
  ["Profile", S.init, S.map],
  ["Map", S.map, S.journeys],
  ["Journeys", S.journeys, S.run],
  ["Run", S.run, S.fix],
  ["Fix", S.fix, S.end],
];
const centre = (i) => 40 + 176 * i + 88;

function track() {
  const ticks = [];
  for (let i = 0; i <= 80; i++) {
    const major = i % 16 === 0;
    ticks.push(
      `<path d="M${40 + i * 11} 496v${major ? 12 : 6}" stroke="${C.muted}" stroke-width="${major ? 1.6 : 1}"/>`,
    );
  }
  const labels = STEPS.map(([name, a, b], i) => {
    const active = anim([
      [0, { fill: a <= 0 ? C.ink : C.muted }],
      ...(a > 0
        ? [
            [a, { fill: C.muted }],
            [a + 0.2, { fill: C.ink }],
          ]
        : []),
      [b, { fill: C.ink }],
      [b + 0.2, { fill: C.muted }],
      ...(a <= 0
        ? [
            [S.end + 0.2, { fill: C.muted }],
            [T - 0.3, { fill: C.muted }],
            [T, { fill: C.ink }],
          ]
        : []),
    ]);
    return `<text class="s ${active}" x="${centre(i)}" y="528" font-size="15" font-weight="600" text-anchor="middle" fill="${C.muted}">${name}</text>`;
  }).join("");
  const stops = STEPS.map(([, a], i) => [a, centre(i)]);
  const marker = anim([
    [0, { transform: `translateX(${centre(0)}px)` }],
    ...stops.slice(1).flatMap(([t, x], i) => [
      [t - 0.1, { transform: `translateX(${stops[i][1]}px)` }, EASE],
      [t + 0.5, { transform: `translateX(${x}px)` }],
    ]),
    [S.end, { transform: `translateX(${centre(4)}px)` }, EASE],
    [S.end + 0.6, { transform: `translateX(${centre(0)}px)` }],
    [T, { transform: `translateX(${centre(0)}px)` }],
  ]);
  return `<path d="M40 496H920" stroke="${C.muted}" stroke-width="1.6"/>${ticks.join("")}<path class="${marker}" d="M0 494l-7-11h14z" fill="${C.blue}"/>${labels}`;
}

// ---------------------------------------------------------------------------------------------------------

const captions = [
  [S.init, S.map, "Tell it about your project"],
  [S.map, S.journeys, "Map where the VAT line and the buttons are"],
  [S.journeys, S.run, "Approve the journeys it may walk"],
  [S.run, S.finding, "Run it: fixed rules read the page"],
  [S.finding, S.fix, "A finding is a measurement"],
  [S.fix, S.end, "Your coding agent fixes it. Run again."],
]
  .map(([a, b, text]) =>
    a <= 0
      ? `<g class="${anim([
          [0, { opacity: 1 }],
          [b, { opacity: 1 }],
          [b + FADE, { opacity: 0 }],
          [S.end + 0.1, { opacity: 0 }],
          [T, { opacity: 1 }],
        ])}">${sans(X0, 92, text, { size: 25, weight: 600 })}</g>`
      : caption(a, b, text),
  )
  .join("");

const body = [
  `<rect width="${W}" height="${H}" rx="18" fill="${C.paper}"/>`,
  sans(40, 40, "Meyar", { size: 22, weight: 700 }),
  ar(118, 40, "معيار", { size: 22, weight: 700, fill: C.ink }),
  phone(),
  captions,
  scene(S.init, S.map, sceneInit()),
  scene(S.map, S.journeys, sceneMap()),
  scene(S.journeys, S.run, sceneJourneys()),
  scene(S.run, S.finding, sceneRun()),
  scene(S.finding, S.fix, sceneFinding()),
  scene(S.fix, S.end, sceneFix()),
  scale(),
  track(),
].join("\n");

/** The file: the animated one, or the still one that shows the finding for anyone who asked for reduced motion. */
function build({ still }) {
  const rule = still
    ? `*{animation-delay:-${STILL}s!important;animation-play-state:paused!important}`
    : `@media (prefers-reduced-motion:reduce){*{animation-delay:-${STILL}s!important;animation-play-state:paused!important}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">
<title id="t">How to use Meyar</title>
<desc id="d">A phone shows the checkout page of a demo store. Meyar is set up with npx meyar init, shown where the VAT line is with npx meyar map check, and given journeys to walk with npx meyar scenarios approve. npx meyar run reads the page: 13 rules pass and checkout.vat fails, because the page shows 12.45 SAR where 10.83 SAR was expected. The coding agent fixes it, and a second run passes with a score of 100.</desc>
<defs><clipPath id="screen"><rect width="${SCREEN.w}" height="${SCREEN.h}" rx="26"/></clipPath></defs>
<style>
.m{font-family:${MONO}}
.s{font-family:${SANS}}
.ar{font-family:${ARABIC}}
${css.join("\n")}
${rule}
</style>
${body}
</svg>
`;
}

const FILES = [
  [path.join(import.meta.dirname, "how-it-works.svg"), build({ still: false })],
  [path.join(import.meta.dirname, "how-it-works-still.svg"), build({ still: true })],
];

if (process.argv.includes("--check")) {
  // Used by the tests: the committed files are what this script makes.
  const stale = FILES.filter(
    ([file, text]) => !fs.existsSync(file) || fs.readFileSync(file, "utf8") !== text,
  );
  for (const [file] of stale)
    console.error(
      `${path.relative(process.cwd(), file)} is out of date: run node docs/media/build-how-it-works.mjs`,
    );
  process.exit(stale.length === 0 ? 0 : 1);
}

for (const [file, text] of FILES) {
  fs.writeFileSync(file, text);
  console.log(
    `Wrote ${path.relative(process.cwd(), file)} (${(text.length / 1024).toFixed(0)} KB)`,
  );
}
