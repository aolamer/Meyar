import fs from "node:fs";
import path from "node:path";
import type { Environment } from "../profile.js";

/**
 * What can be learned about a project from its own files, to give the interview good defaults.
 * Nothing leaves the machine and nothing is written; only short labels such as
 * "package.json: next" are kept as evidence, never the content of a file.
 */
export interface Detected {
  readonly framework: string | null;
  readonly devUrl: string | null;
  readonly languages: readonly string[];
  readonly countries: readonly string[];
  readonly paymentMethods: readonly string[];
  readonly gateways: readonly string[];
  /** A VAT registration number (fifteen digits, 3 first and last) appears in the project. */
  readonly vatNumberFound: boolean;
  /** The project root holds an android/ or an ios/ directory, so the project looks like it has an app. */
  readonly hasApp: boolean;
  readonly filesScanned: number;
  readonly evidence: Readonly<Record<string, readonly string[]>>;
}

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".output",
  ".turbo",
  ".cache",
  ".vercel",
  ".netlify",
  "coverage",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  "tmp",
  "reports",
]);
const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".vue",
  ".svelte",
  ".astro",
  ".html",
  ".htm",
  ".json",
  ".liquid",
  ".php",
  ".py",
  ".rb",
  ".twig",
  ".ejs",
  ".hbs",
  ".njk",
  ".css",
  ".scss",
]);
const MAX_FILES = 600;
const MAX_FILE_BYTES = 200_000;
const MAX_TOTAL_BYTES = 6_000_000;
const MAX_DEPTH = 8;

const COUNTRY_SIGNS: readonly [string, RegExp][] = [
  ["SA", /\bSAR\b|ر\.\s?س|\+966|\b00966/u],
  ["AE", /\bAED\b|\+971|\b00971/u],
  ["KW", /\bKWD\b|\+965\b/u],
  ["QA", /\bQAR\b|\+974\b/u],
  ["BH", /\bBHD\b|\+973\b/u],
  ["OM", /\bOMR\b|\+968\b/u],
  ["EG", /\bEGP\b/u],
];

const PAYMENT_SIGNS: readonly [string, RegExp][] = [
  ["mada", /\bmada\b|مدى/iu],
  ["apple-pay", /apple[\s_-]?pay|applepay|آبل باي|أبل باي/iu],
  ["stc-pay", /stc[\s_-]?pay|stcpay/iu],
  ["tabby", /\btabby\b|تابي/iu],
  ["tamara", /\btamara\b|تمارا/iu],
  ["cod", /cash[\s_-]?on[\s_-]?delivery|\bcod\b|الدفع عند الاستلام/iu],
  ["bank-transfer", /bank[\s_-]?transfer|تحويل بنكي/iu],
  ["card", /\bvisa\b|mastercard|credit[\s_-]?card|بطاقة ائتمان|بطاقة بنكية/iu],
];

const GATEWAY_SIGNS: readonly [string, RegExp][] = [
  ["moyasar", /moyasar/iu],
  ["hyperpay", /hyperpay|oppwa/iu],
  ["paytabs", /paytabs/iu],
  ["myfatoorah", /myfatoorah/iu],
  ["payfort", /payfort|amazonpaymentservices/iu],
  ["checkout-com", /checkout\.com|checkout-sdk/iu],
  ["stripe", /stripe/iu],
  ["telr", /\btelr\b/iu],
  ["tap", /tap[\s_-]?payments|company\/tap|@tap-payments/iu],
];

const VAT_NUMBER = /(?<!\d)3\d{13}3(?!\d)/u;

const FRAMEWORKS: readonly [string, string, number][] = [
  ["next", "Next.js", 3000],
  ["nuxt", "Nuxt", 3000],
  ["astro", "Astro", 4321],
  ["@remix-run/react", "Remix", 5173],
  ["@sveltejs/kit", "SvelteKit", 5173],
  ["vite", "Vite", 5173],
  ["gatsby", "Gatsby", 8000],
  ["@medusajs/medusa", "Medusa", 9000],
  ["express", "Express", 3000],
  ["vue", "Vue", 5173],
  ["react", "React", 3000],
];

interface Hits {
  readonly byField: Map<string, Set<string>>;
}

function note(hits: Hits, field: string, label: string): void {
  const set = hits.byField.get(field) ?? new Set<string>();
  if (set.size < 4) set.add(label);
  hits.byField.set(field, set);
}

function listFiles(root: string): string[] {
  const found: string[] = [];
  const queue: [string, number][] = [[root, 0]];
  while (queue.length > 0 && found.length < MAX_FILES) {
    const [dir, depth] = queue.shift() as [string, number];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".") && depth < MAX_DEPTH) {
          queue.push([full, depth + 1]);
        }
      } else if (entry.isFile() && found.length < MAX_FILES) {
        // Secrets live in .env files: they are never opened.
        if (entry.name.startsWith(".env")) continue;
        if (SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) found.push(full);
      }
    }
  }
  return found;
}

function readPackage(root: string): { deps: Set<string>; scripts: Record<string, string> } | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    return {
      deps: new Set([
        ...Object.keys(parsed.dependencies ?? {}),
        ...Object.keys(parsed.devDependencies ?? {}),
      ]),
      scripts: parsed.scripts ?? {},
    };
  } catch {
    return null;
  }
}

function portIn(script: string): number | null {
  const match = /(?:--port[ =]|-p[ ]|PORT=)(\d{2,5})\b/u.exec(script);
  return match?.[1] === undefined ? null : Number(match[1]);
}

export function detectProject(dir: string): Detected {
  const root = path.resolve(dir);
  // A plain directory check: no file is read and nothing is run.
  const isDirectory = (name: string): boolean => {
    try {
      return fs.statSync(path.join(root, name)).isDirectory();
    } catch {
      return false;
    }
  };
  const hasApp = isDirectory("android") || isDirectory("ios");
  const hits: Hits = { byField: new Map() };
  const countries = new Set<string>();
  const payments = new Set<string>();
  const gateways = new Set<string>();
  const languages = new Set<string>();
  let vatNumberFound = false;
  let framework: string | null = null;
  let devUrl: string | null = null;

  const pkg = readPackage(root);
  if (pkg !== null) {
    for (const [dependency, name, port] of FRAMEWORKS) {
      if (pkg.deps.has(dependency)) {
        framework = name;
        note(hits, "framework", `package.json: ${dependency}`);
        const script = pkg.scripts.dev ?? pkg.scripts.start ?? "";
        devUrl = `http://localhost:${portIn(script) ?? port}`;
        note(hits, "devUrl", `package.json: ${name} serves on port ${portIn(script) ?? port}`);
        break;
      }
    }
    for (const dependency of pkg.deps) {
      for (const [id, pattern] of GATEWAY_SIGNS) {
        if (pattern.test(dependency)) {
          gateways.add(id);
          note(hits, "gateways", `package.json: ${dependency}`);
        }
      }
    }
  }

  let scanned = 0;
  let bytes = 0;
  let arabicFiles = 0;
  for (const file of listFiles(root)) {
    let size: number;
    try {
      size = fs.statSync(file).size;
    } catch {
      continue;
    }
    if (size > MAX_FILE_BYTES || bytes + size > MAX_TOTAL_BYTES) continue;
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    scanned += 1;
    bytes += size;
    const label = path.relative(root, file).split(path.sep).join("/");

    for (const [country, pattern] of COUNTRY_SIGNS) {
      if (pattern.test(text)) {
        countries.add(country);
        note(hits, "countries", `${label}: ${country}`);
      }
    }
    for (const [id, pattern] of PAYMENT_SIGNS) {
      if (pattern.test(text)) {
        payments.add(id);
        note(hits, "paymentMethods", `${label}: ${id}`);
      }
    }
    for (const [id, pattern] of GATEWAY_SIGNS) {
      if (pattern.test(text)) {
        gateways.add(id);
        note(hits, "gateways", `${label}: ${id}`);
      }
    }
    if (VAT_NUMBER.test(text)) {
      vatNumberFound = true;
      note(hits, "vat", `${label}: a VAT-number pattern`);
    }
    if (/[؀-ۿ]{3,}/u.test(text) || /\bdir=["']rtl["']|\blang=["']ar\b/u.test(text)) {
      arabicFiles += 1;
      if (arabicFiles === 1) note(hits, "languages", `${label}: Arabic text`);
    }
    if (/\blang=["']en\b/u.test(text)) {
      languages.add("en");
      note(hits, "languages", `${label}: lang="en"`);
    }
    if (
      /(?:^|\/)ar\.(?:json|ya?ml|js|ts)$/u.test(label) ||
      /(?:^|\/)(?:locales?|i18n|lang)\/ar\//u.test(label)
    ) {
      arabicFiles += 2;
      note(hits, "languages", `${label}: an Arabic locale file`);
    }
    if (
      /(?:^|\/)en\.(?:json|ya?ml|js|ts)$/u.test(label) ||
      /(?:^|\/)(?:locales?|i18n|lang)\/en\//u.test(label)
    ) {
      languages.add("en");
      note(hits, "languages", `${label}: an English locale file`);
    }
  }
  if (arabicFiles > 0) languages.add("ar");
  if (languages.size === 0 && scanned > 0) languages.add("en");

  const evidence: Record<string, readonly string[]> = {};
  for (const [field, labels] of hits.byField) evidence[field] = [...labels];
  return {
    framework,
    devUrl,
    languages: [...languages].sort(),
    countries: [...countries].sort(),
    paymentMethods: [...payments].sort(),
    gateways: [...gateways].sort(),
    vatNumberFound,
    hasApp,
    filesScanned: scanned,
    evidence,
  };
}

const PREVIEW_HOSTS = [
  /(?:^|[.-])(?:preview|staging|stage|uat|dev|test|qa)(?:[.-]|$)/u,
  /\.(?:vercel\.app|netlify\.app|pages\.dev|onrender\.com|herokuapp\.com|fly\.dev|railway\.app|web\.app|github\.io|ngrok(?:-free)?\.(?:app|io|dev))$/u,
];

/** An IPv4 address written as four numbers: the only form the URL parser leaves for an address. */
const IPV4_LOOPBACK = /^127(?:\.\d{1,3}){3}$/u;

/**
 * True for a host that is this machine by its name alone: localhost, a name under .localhost, an
 * address in 127.0.0.0/8 and ::1. A name that merely starts with "127." (127.example.com) is a public
 * name and is not this machine.
 */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "[::1]" ||
    host.endsWith(".localhost") ||
    IPV4_LOOPBACK.test(host)
  );
}

/** Where an address points: this machine, a preview deployment or the live site. */
export function environmentOf(address: string): Environment {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase();
  } catch {
    return "production";
  }
  if (isLoopbackHost(host) || /\.(?:local|test|internal)$/u.test(host)) {
    return "local";
  }
  return PREVIEW_HOSTS.some((pattern) => pattern.test(host)) ? "preview" : "production";
}
