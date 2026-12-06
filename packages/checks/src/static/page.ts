import { type DefaultTreeAdapterMap, parse } from "parse5";
import { containsAny, foldText } from "../text/fold.js";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

/** What a link says about itself: the words a shopper reads, and where it goes. */
export interface StaticLink {
  readonly text: string;
  readonly href: string;
}

/** What the static layer knows about one served page. */
export interface StaticPage {
  /** `lang` of the html element, lower case, or null. */
  readonly lang: string | null;
  /** `dir` of the html element, or null. */
  readonly dir: "rtl" | "ltr" | null;
  readonly links: readonly StaticLink[];
  /** Characters of text a visitor would read, without scripts, styles and comments. */
  readonly textLength: number;
  readonly scripts: number;
}

/** A page that is only a place for scripts to fill: nothing to read before they run. */
const EMPTY_SHELL_TEXT = 40;
/** Links are collected up to this many: a page with more is a list, not a footer. */
const MAX_LINKS = 2000;
const MAX_LINK_TEXT = 300;

const SKIPPED = new Set(["script", "style", "template", "noscript", "head"]);

function isElement(node: Node): node is Element {
  return "tagName" in node && "attrs" in node;
}

function attribute(element: Element, name: string): string | null {
  return element.attrs.find((attr) => attr.name === name)?.value ?? null;
}

function textOf(node: Node): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if (isElement(node)) {
    if (SKIPPED.has(node.tagName)) return "";
    return node.childNodes.map(textOf).join(" ");
  }
  if ("childNodes" in node) return node.childNodes.map(textOf).join(" ");
  return "";
}

/**
 * Reads served HTML. Nothing in it runs: the markup is parsed to a tree and walked, so script, style,
 * comments and hostile markup are text at most. A link carries what a shopper could read of it: its
 * visible words, its title and its aria-label.
 */
export function readStaticPage(html: string): StaticPage {
  const document = parse(html);
  const links: StaticLink[] = [];
  let lang: string | null = null;
  let dir: "rtl" | "ltr" | null = null;
  let scripts = 0;
  let textLength = 0;

  const walk = (node: Node): void => {
    if ("childNodes" in node) {
      if (isElement(node)) {
        if (node.tagName === "html") {
          lang = attribute(node, "lang")?.trim().toLowerCase() || null;
          const direction = attribute(node, "dir")?.trim().toLowerCase();
          dir = direction === "rtl" || direction === "ltr" ? direction : null;
        }
        if (node.tagName === "script") scripts += 1;
        if (node.tagName === "a" && links.length < MAX_LINKS) {
          const href = attribute(node, "href");
          if (href !== null) {
            const words = [textOf(node), attribute(node, "title"), attribute(node, "aria-label")]
              .filter((part): part is string => part !== null)
              .join(" ")
              .replace(/\s+/gu, " ")
              .trim()
              .slice(0, MAX_LINK_TEXT);
            links.push({ text: words, href: href.trim() });
          }
        }
      }
      for (const child of node.childNodes) walk(child);
    }
  };
  walk(document);

  const body = document.childNodes
    .flatMap((child) => (isElement(child) ? child.childNodes : []))
    .find((child) => isElement(child) && child.tagName === "body");
  if (body !== undefined) textLength = textOf(body).replace(/\s+/gu, " ").trim().length;
  return { lang, dir, links, textLength, scripts };
}

/** True when the page has next to nothing to read and scripts that would fill it in. */
export function isEmptyShell(page: StaticPage): boolean {
  return page.textLength < EMPTY_SHELL_TEXT && page.scripts > 0;
}

/**
 * True when some link carries any of the words. A link is judged by its own words; only a link with
 * none (an icon) is judged by the path of its address, so a product whose address happens to hold
 * the word never counts. `none` words rule a link out.
 */
export function hasLinkLike(
  page: StaticPage,
  any: readonly string[],
  none: readonly string[] | undefined,
): boolean {
  return page.links.some((link) => {
    const wording = link.text === "" ? safePath(link.href) : link.text;
    if (!containsAny(wording, any)) return false;
    return none === undefined || !containsAny(wording, none);
  });
}

function safePath(href: string): string {
  try {
    return decodeURIComponent(new URL(href, "http://x.invalid").pathname).replace(/[-_/]+/gu, " ");
  } catch {
    return foldText(href);
  }
}
