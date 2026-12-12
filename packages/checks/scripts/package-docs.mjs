// The package's page on npm shows the README and the license of the folder that is published, and this folder had
// neither: they live at the repository's root. 0.2.1 and 0.3.1 went to npm with an empty page for that reason. This
// writes both into the package before it is packed; the copies are not committed.
//
// The README is the repository's own, with one change. Its links and pictures are relative to the repository's root
// (`docs/explore.md`), and npm would read them from this folder, where they do not exist. So each one becomes an
// address on GitHub at the tag of the version being packed, which is the text that version was published with.
import fs from "node:fs";
import path from "node:path";

// A link that already says where it goes: a scheme (`https:`, `mailto:`), `//host`, or a place in the same page.
const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/iu;
// A fenced code block, whose text is never a link.
const FENCE = /(^[ \t]*```[\s\S]*?^[ \t]*```[ \t]*$)/mu;

function absolute(link, base) {
  if (ABSOLUTE.test(link)) return link;
  if (link.startsWith("/") || link.startsWith("..")) {
    throw new Error(`the README links outside the repository's root: ${link}`);
  }
  return `${base}/${link.replace(/^\.\//u, "")}`;
}

/**
 * The README as the package carries it. `repository` is `https://github.com/<owner>/<name>` and `ref` a tag or a branch.
 * A link opens the file's page (`/blob/<ref>/`); a picture is read from the raw file, since a page is not a picture.
 */
export function packageReadme(text, { repository, ref }) {
  const page = `${repository}/blob/${ref}`;
  const raw = `${repository.replace("https://github.com/", "https://raw.githubusercontent.com/")}/${ref}`;
  return text
    .split(FENCE)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(
              /(!?)\[([^\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/gu,
              (_match, bang, label, link, title) =>
                `${bang}[${label}](${absolute(link, bang ? raw : page)}${title})`,
            )
            .replace(
              /\b(src|srcset|href)="([^"]+)"/gu,
              (_match, attribute, link) =>
                `${attribute}="${absolute(link, attribute === "href" ? page : raw)}"`,
            ),
    )
    .join("");
}

function writeIfChanged(file, content) {
  // Tests pack this folder while others read it: a file that is already right is left alone.
  if (fs.existsSync(file) && fs.readFileSync(file).equals(Buffer.from(content))) return;
  fs.writeFileSync(file, content);
}

/** Writes README.md and LICENSE into the package from the repository's root. Does nothing outside the repository. */
export function writePackageDocs(repositoryDir, packDir) {
  const readme = path.join(repositoryDir, "README.md");
  const license = path.join(repositoryDir, "LICENSE");
  // Inside a published package there is no repository above it, and the two files are already here.
  if (path.resolve(repositoryDir, "packages", "checks") !== path.resolve(packDir)) return;
  if (!fs.existsSync(readme) || !fs.existsSync(license)) return;
  const manifest = JSON.parse(fs.readFileSync(path.join(packDir, "package.json"), "utf8"));
  const repository = String(manifest.repository?.url ?? "")
    .replace(/^git\+/u, "")
    .replace(/\.git$/u, "");
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/u.test(repository)) {
    throw new Error(
      `package.json's repository is not a GitHub address: ${manifest.repository?.url}`,
    );
  }
  writeIfChanged(
    path.join(packDir, "README.md"),
    packageReadme(fs.readFileSync(readme, "utf8"), { repository, ref: `v${manifest.version}` }),
  );
  writeIfChanged(path.join(packDir, "LICENSE"), fs.readFileSync(license));
}
