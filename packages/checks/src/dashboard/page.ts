/*
 * The page of the dashboard: its HTML shell and its style, as strings the server answers from memory (contracts/dashboard.md
 * section 2). There is no inline script or style, because the content policy allows only the server's own files.
 * The page loads no font, script or image from any other address: the fonts are the ones the machine has.
 */

export const INDEX_HTML = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Meyar dashboard</title>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<div id="app"><noscript><p>This page needs JavaScript to draw the map. It makes no request outside this machine. / تحتاج هذه الصفحة إلى جافاسكربت لرسم الخريطة، ولا ترسل أي طلب خارج هذا الجهاز.</p></noscript></div>
<script type="module" src="/app.js"></script>
</body>
</html>
`;

export const APP_CSS = `
:root {
  --ink: #14202b;
  --muted: #4d5b68;
  --paper: #e9edf1;
  --surface: #ffffff;
  --line: #c3cdd6;
  --focus: #1f6feb;
  --ai: #3b4cca;
  --ai-wash: #f1f3ff;
  --pass: #176b3a;
  --fail: #b3261e;
  --na: #4d5b68;
  --cannot: #7a4f00;
  --stale: #5b3fa0;
  --sans: "Segoe UI", "Noto Sans Arabic", "Noto Naskh Arabic", Tahoma, system-ui, sans-serif;
  --mono: ui-monospace, "Cascadia Mono", "SFMono-Regular", Menlo, Consolas, monospace;
}

* { box-sizing: border-box; }

html { font-size: 16px; }

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--sans);
  line-height: 1.55;
}

button { font: inherit; color: inherit; cursor: pointer; }
code { font-family: var(--mono); font-size: 0.85em; direction: ltr; unicode-bidi: isolate; }
h1, h2, h3, h4, h5 { margin: 0; line-height: 1.3; }
h2 { font-size: 1.25rem; margin-block-end: 0.5rem; }
h3 { font-size: 1.05rem; }
h4 { font-size: 1rem; margin-block-end: 0.4rem; }
h5 { font-size: 0.95rem; }
p { margin: 0.3rem 0; }
ul { margin: 0; padding: 0; list-style: none; }
img { max-width: 100%; }

:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }

.visually-hidden {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap;
}

/* The bar at the top: the one dark thing on the page, so the work below is what the eye finds. */
.top {
  display: flex; flex-wrap: wrap; gap: 0.75rem 1.5rem; align-items: center; justify-content: space-between;
  padding: 0.75rem 1.25rem; background: var(--ink); color: #fff;
}
.brand h1 { font-size: 1.2rem; }
.brand p { margin: 0; color: #c9d4de; font-size: 0.85rem; }
.controls { display: flex; gap: 0.5rem; flex-wrap: wrap; }

button.plain {
  background: transparent; border: 1px solid currentColor; border-radius: 4px; padding: 0.3rem 0.7rem;
}
.top button.plain { color: #fff; }
button.plain[aria-pressed="true"] { background: var(--ink); color: #fff; }
.top button.plain[aria-pressed="true"] { background: #fff; color: var(--ink); }

main { max-width: 1280px; margin: 0 auto; padding: 1rem 1.25rem 3rem; display: grid; gap: 1.75rem; }

section > h2 { padding-block-end: 0.3rem; border-block-end: 2px solid var(--ink); }

.quiet { color: var(--muted); font-size: 0.92rem; }
.problem { color: var(--fail); font-weight: 600; }
.partial { font-weight: 600; color: #7a4f00; }

.notice {
  margin: 0.5rem 0; padding: 0.5rem 0.75rem; background: #fff7e0; border-inline-start: 4px solid #b58100; font-size: 0.92rem;
}

/* Runs */
.run-list { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-block-start: 0.6rem; }
.run {
  display: grid; gap: 0.15rem; text-align: start; min-width: 14rem; padding: 0.55rem 0.8rem;
  background: var(--surface); border: 1px solid var(--line); border-radius: 6px;
}
.run[aria-pressed="true"] { border: 2px solid var(--ink); padding: calc(0.55rem - 1px) calc(0.8rem - 1px); }
.run-name { font-weight: 600; }
.run-meta { color: var(--muted); font-size: 0.85rem; }
.swatch {
  display: inline-block; width: 0.8rem; height: 0.8rem; border-radius: 50%; margin-inline-end: 0.4rem; vertical-align: middle;
}
.counts { display: flex; flex-wrap: wrap; gap: 0.5rem; font-size: 0.85rem; font-variant-numeric: tabular-nums; }

/* The five results: a colour, a shape and a word, so none depends on seeing colour. */
.status { font-weight: 600; white-space: nowrap; }
.status-pass, .count.status-pass { color: var(--pass); }
.status-fail, .count.status-fail { color: var(--fail); }
.status-not_applicable, .count.status-not_applicable { color: var(--na); }
.status-could_not_test, .count.status-could_not_test { color: var(--cannot); }
.status-map_stale, .count.status-map_stale { color: var(--stale); }
.glyph { display: inline-block; min-width: 1em; text-align: center; font-weight: 700; }

/* The map: a drafting sheet with a dot grid, the cards laid out as stops, a line for each run between them. */
.map {
  position: relative; margin-block-start: 0.6rem; padding: 1.25rem;
  background-color: #f6f8fa;
  background-image: radial-gradient(#b8c4cf 1px, transparent 1.5px);
  background-size: 20px 20px;
  border: 1px solid var(--line); border-radius: 6px; overflow: hidden;
}
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 15rem)); gap: 2.25rem 2rem; }
.lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.legend { display: flex; flex-wrap: wrap; gap: 0.4rem 1.25rem; margin-block: 0.5rem; font-size: 0.92rem; }

.card {
  display: grid; gap: 0.35rem; align-content: start; text-align: start; padding: 0.5rem;
  background: var(--surface); border: 1px solid var(--line); border-radius: 6px;
}
.card[aria-pressed="true"] { outline: 3px solid var(--ink); outline-offset: 1px; }
.thumb {
  display: block; aspect-ratio: 3 / 4; overflow: hidden; background: #dde3e9; border-radius: 3px;
}
.thumb img { width: 100%; height: 100%; object-fit: cover; object-position: top; display: block; }
.no-picture { display: grid; place-items: center; height: 100%; color: var(--muted); font-size: 0.85rem; }
.card-name { font-weight: 600; overflow-wrap: anywhere; }
.card-badges { display: flex; flex-wrap: wrap; gap: 0.4rem; font-size: 0.82rem; min-height: 1.3rem; }
.ai-badge {
  color: var(--ai); border: 1px dashed var(--ai); background: var(--ai-wash); border-radius: 3px; padding: 0 0.3rem; font-weight: 600;
}

/* The card's detail: the picture on one side, the code's results and the AI's opinion on the other, never mixed. */
.detail-grid { display: grid; gap: 1.25rem; grid-template-columns: minmax(0, 1fr); margin-block-start: 0.5rem; }
@media (min-width: 900px) { .detail-grid { grid-template-columns: minmax(0, 24rem) minmax(0, 1fr); } }
.tabs { display: flex; gap: 0.4rem; margin-block-end: 0.5rem; }
.shot { position: relative; background: #dde3e9; border: 1px solid var(--line); }
.shot img { display: block; width: 100%; height: auto; }
.overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.page-name { font-size: 1.15rem; }
.run-label { display: flex; align-items: center; gap: 0.2rem; font-weight: 600; margin-block: 0.7rem 0.3rem; }

.code-block { padding-block-end: 0.5rem; }
.ai-block {
  margin-block-start: 1rem; padding: 0.75rem 0.9rem; background: var(--ai-wash); border: 2px dashed var(--ai); border-radius: 6px;
}
.ai-block h4 { color: var(--ai); }
.ai-label { display: flex; align-items: center; gap: 0.2rem; font-weight: 600; color: var(--ai); }
.finding { margin-block-start: 0.6rem; padding-block-start: 0.5rem; border-block-start: 1px dashed var(--ai); }

/* Tables of results */
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.92rem; background: var(--surface); }
th, td { padding: 0.4rem 0.6rem; text-align: start; vertical-align: top; border-block-end: 1px solid var(--line); }
th { color: var(--muted); font-weight: 600; font-size: 0.85rem; }
.result-cell { white-space: nowrap; width: 1%; }
.result-details { color: var(--muted); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
.one-column, .two-columns { display: grid; gap: 1.25rem; }
@media (min-width: 1000px) { .two-columns { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.filters { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-block: 0.5rem; }
.filters button.plain { color: var(--ink); border-color: var(--line); background: var(--surface); }
.filters button.plain[aria-pressed="true"] { background: var(--ink); color: #fff; border-color: var(--ink); }
.diff { margin-block-start: 1.25rem; }
.diff li { margin-block: 0.3rem; }

/* What was sent */
dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 1rem; margin: 0.4rem 0; }
dt { color: var(--muted); }
dd { margin: 0; }
.files { display: grid; gap: 0.15rem; margin-block: 0.4rem; }
`;
