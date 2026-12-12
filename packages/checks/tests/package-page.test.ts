import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * What npm shows on the package's page: the README, the license and the keywords of the folder that is published.
 * 0.2.1 and 0.3.1 were published with none of them, because the README and the license live at the repository's root
 * and `packages/checks` is what is packed, and nothing looked at the package the way npm does. This file does.
 */

const PACKAGE = path.join(import.meta.dirname, "..");
const ROOT = path.resolve(PACKAGE, "..", "..");
const SCRIPT = path.join(PACKAGE, "scripts", "copy-assets.mjs");
const windows = process.platform === "win32";

interface Manifest {
  readonly version: string;
  readonly description?: string;
  readonly keywords?: readonly string[];
  readonly homepage?: string;
  readonly bugs?: { readonly url?: string };
  readonly author?: string;
  readonly license?: string;
  readonly repository: { readonly url: string };
  readonly scripts: Record<string, string>;
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(PACKAGE, "package.json"), "utf8"),
) as Manifest;
const GITHUB = "https://github.com/aolamer/Meyar";
const PAGE = `${GITHUB}/blob/v${manifest.version}/`;
const RAW = `https://raw.githubusercontent.com/aolamer/Meyar/v${manifest.version}/`;

/** The text outside fenced code blocks: a fence holds commands, never a link. */
function prose(text: string): string {
  return text.split(/^[ \t]*```[\s\S]*?^[ \t]*```[ \t]*$/mu).join("\n");
}

/** Every address a README points at, found on its own terms and not with the script's patterns. */
function addresses(text: string): string[] {
  const found: string[] = [];
  const body = prose(text);
  for (const match of body.matchAll(/\]\(([^)\s]+)[^)]*\)/gu)) found.push(match[1] as string);
  for (const match of body.matchAll(/(?:src|srcset|href)="([^"]+)"/gu))
    found.push(match[1] as string);
  return found;
}

const isRelative = (address: string): boolean => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/iu.test(address);

let packed: string[];
let readme: string;

beforeAll(() => {
  // Only the README and the license are written: the other copies are read by other test files at the same time.
  execFileSync(process.execPath, [SCRIPT, "docs"], { cwd: PACKAGE, stdio: "pipe" });
  // `--ignore-scripts`: what `prepack` builds is not what is being checked, only which files would be packed.
  const output = execFileSync(
    windows ? "npm.cmd" : "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts"],
    { cwd: PACKAGE, encoding: "utf8", shell: windows, stdio: ["ignore", "pipe", "pipe"] },
  );
  const listed = JSON.parse(output) as { files: { path: string }[] }[];
  packed = (listed[0]?.files ?? []).map((file) => file.path.replaceAll("\\", "/"));
  readme = fs.readFileSync(path.join(PACKAGE, "README.md"), "utf8");
});

describe("the package's page on npm", () => {
  it("packs a README and the license at the package's top, where npm reads them", () => {
    expect(packed).toContain("README.md");
    expect(packed).toContain("LICENSE");
    expect(packed).toContain("package.json");
  });

  it("writes them in the step that runs before every pack and every publish", () => {
    expect(manifest.scripts.prepack).toMatch(/^node scripts\/copy-assets\.mjs && /u);
    const copy = fs.readFileSync(SCRIPT, "utf8");
    expect(copy).toContain('import { writePackageDocs } from "./package-docs.mjs";');
    // With no argument, which is how `prepack` runs it, the two files are written.
    expect(copy).toContain(
      'if (only.size === 0 || only.has("docs")) writePackageDocs(repository, pack);',
    );
  });

  it("carries the repository's README, not a placeholder", () => {
    const source = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(readme.length).toBeGreaterThan(5000);
    expect(readme.split("\n")[0]).toBe(source.split("\n")[0]);
    // Same lines, and only lines that hold a link differ.
    const ours = readme.split("\n");
    const theirs = source.split("\n");
    expect(ours.length).toBe(theirs.length);
    const changed = ours.filter((line, index) => line !== theirs[index]);
    expect(changed.length).toBeGreaterThan(10);
    for (const line of changed) {
      expect(line.includes(PAGE) || line.includes(RAW), line).toBe(true);
    }
    // The commands a reader copies are untouched.
    expect(readme).toContain("npm install --save-dev @aolamer/meyar");
  });

  it("leaves no link or picture that npm would read from the package's folder", () => {
    const source = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    // The repository's README does have such links: this is what the step is for.
    expect(addresses(source).filter(isRelative).length).toBeGreaterThan(20);
    expect(addresses(readme).filter(isRelative)).toEqual([]);
  });

  it("points each link at a file of this repository, at the tag of the version", () => {
    const ours = addresses(readme).filter(
      (address) => address.startsWith(PAGE) || address.startsWith(RAW),
    );
    expect(ours.length).toBeGreaterThan(20);
    for (const address of ours) {
      const base = address.startsWith(PAGE) ? PAGE : RAW;
      const file = (address.slice(base.length).split("#")[0] as string).replace(/\/$/u, "");
      expect(fs.existsSync(path.join(ROOT, file)), address).toBe(true);
    }
    // A picture is read from the raw file (a page on GitHub is not a picture), a link opens the page.
    expect(readme).toContain(`src="${RAW}docs/media/how-it-works.svg"`);
    expect(readme).toContain(`](${PAGE}docs/research.md)`);
    // No other tag or branch is named: the text is the one this version was published with.
    const refs = new Set(
      addresses(readme)
        .map((address) => /aolamer\/Meyar\/(?:blob\/)?([^/]+)\//u.exec(address)?.[1])
        .filter((ref) => ref !== undefined),
    );
    expect([...refs]).toEqual([`v${manifest.version}`]);
  });

  it("carries the license byte for byte", () => {
    expect(
      fs
        .readFileSync(path.join(PACKAGE, "LICENSE"))
        .equals(fs.readFileSync(path.join(ROOT, "LICENSE"))),
    ).toBe(true);
    expect(manifest.license).toBe("MIT");
    expect(fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8")).toMatch(/^MIT License/u);
  });

  it("does not commit the two copies", () => {
    const ignored = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n");
    expect(ignored).toContain("packages/checks/README.md");
    expect(ignored).toContain("packages/checks/LICENSE");
  });

  it("names what a search on npm finds it by, and where its source and its issues are", () => {
    const keywords = manifest.keywords ?? [];
    expect(keywords.length).toBeGreaterThanOrEqual(8);
    expect(new Set(keywords).size).toBe(keywords.length);
    for (const keyword of keywords) expect(keyword).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
    for (const needed of ["qa", "testing", "arabic", "rtl", "e-commerce", "playwright", "mcp"]) {
      expect(keywords, needed).toContain(needed);
    }
    expect(manifest.description?.length ?? 0).toBeGreaterThan(40);
    expect(manifest.homepage).toBe(`${GITHUB}#readme`);
    expect(manifest.bugs?.url).toBe(`${GITHUB}/issues`);
    expect(manifest.repository.url).toBe(`git+${GITHUB}.git`);
    // The author is the license's holder; no person's name or address is published.
    expect(manifest.author).toBe("Meyar contributors");
    expect(fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8")).toContain(
      `Copyright (c) 2026 ${manifest.author}`,
    );
  });
});

describe("the README's links, made absolute", () => {
  interface Docs {
    packageReadme(text: string, where: { repository: string; ref: string }): string;
  }
  let docs: Docs;

  beforeAll(async () => {
    docs = (await import(
      pathToFileURL(path.join(PACKAGE, "scripts", "package-docs.mjs")).href
    )) as Docs;
  });

  const at = { repository: "https://github.com/o/r", ref: "v1.2.3" };

  it("turns a relative link into the file's page and a picture into the raw file", () => {
    expect(docs.packageReadme("See [`a`](docs/a.md#part) and [b](./b/).", at)).toBe(
      "See [`a`](https://github.com/o/r/blob/v1.2.3/docs/a.md#part) and [b](https://github.com/o/r/blob/v1.2.3/b/).",
    );
    expect(docs.packageReadme('![shot](media/a.png "A title")', at)).toBe(
      '![shot](https://raw.githubusercontent.com/o/r/v1.2.3/media/a.png "A title")',
    );
    expect(
      docs.packageReadme('<img src="m/a.svg"> <source srcset="m/b.svg"> <a href="docs/x.md">', at),
    ).toBe(
      '<img src="https://raw.githubusercontent.com/o/r/v1.2.3/m/a.svg"> <source srcset="https://raw.githubusercontent.com/o/r/v1.2.3/m/b.svg"> <a href="https://github.com/o/r/blob/v1.2.3/docs/x.md">',
    );
  });

  it("leaves alone a link that already says where it goes", () => {
    const text =
      'A [site](https://example.test/a), a [place](#here), a [letter](mailto:a@example.test), <img src="https://example.test/a.png">.';
    expect(docs.packageReadme(text, at)).toBe(text);
  });

  it("leaves a fenced code block as it is", () => {
    const text =
      "Before [a](a.md).\n\n```sh\necho '[not a link](x.md)' src=\"y.png\"\n```\n\nAfter [b](b.md).\n";
    const out = docs.packageReadme(text, at);
    expect(out).toContain("echo '[not a link](x.md)' src=\"y.png\"");
    expect(out).toContain("[a](https://github.com/o/r/blob/v1.2.3/a.md)");
    expect(out).toContain("[b](https://github.com/o/r/blob/v1.2.3/b.md)");
  });

  it("stops on a link that leaves the repository, which no address on GitHub could stand for", () => {
    expect(() => docs.packageReadme("[up](../other/a.md)", at)).toThrow(/outside the repository/u);
    expect(() => docs.packageReadme("[root](/etc/a.md)", at)).toThrow(/outside the repository/u);
  });
});
