// A placeholder until the real page is written. The page loads only its own style and script, so it can
// make no request anywhere else.
export const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Meyar dashboard</title>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<main id="app"></main>
<script type="module" src="/app.js"></script>
</body>
</html>
`;

export const APP_CSS = `body { margin: 0; font-family: system-ui, sans-serif; }
`;
