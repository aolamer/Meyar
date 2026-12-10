/**
 * The walls of an Android screen: a login, a one-time code, a bot check, or a system window or in-app prompt that stops
 * the shopper. Reads the dump only; Meyar never answers a wall. The rules are `research.md` section 8 and the web's
 * `run/walls.ts`, which tries bot, then one-time code, then login, in that order. Android adds `system`.
 */

import type { Wall } from "../run/walls.js";
import { hasArea } from "./dump.js";
import { labelBefore, ownText, roleOf } from "./facts.js";
import type { Bounds, ScreenNode, Snapshot } from "./types.js";

/** Packages of the system's permission and package-install dialogs: a prompt in front of the app, not a departure. */
export const SYSTEM_WALL_PACKAGES: readonly string[] = [
  "com.google.android.permissioncontroller",
  "com.android.permissioncontroller",
  "com.android.packageinstaller",
  "com.google.android.packageinstaller",
];

const BOT_TEXT =
  /لست روبوت|تحقق من أنك|verify you are human|are you a robot|captcha|just a moment/iu;
const OTP_TEXT = /رمز التحقق|كلمة مرور لمرة واحدة|one-time (?:code|password)|verification code/iu;
const UPDATE_TEXT =
  /يجب تحديث|يرجى تحديث|تحديث التطبيق|update (?:is )?required|please update|must update|new version (?:is )?available/iu;

/** `system` when the focused window belongs to one of the system's permission dialogs; otherwise null. */
export function systemWindowWall(focusedPackage: string | null): Wall | null {
  return focusedPackage !== null && SYSTEM_WALL_PACKAGES.includes(focusedPackage) ? "system" : null;
}

function overlaps(a: Bounds, b: Bounds): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** True when the node has an area and shares some of it with the display (the root node's bounds). */
export function isVisibleOnScreen(snapshot: Snapshot, node: ScreenNode): boolean {
  const display = snapshot.nodes[0]?.bounds;
  return display !== undefined && hasArea(node.bounds) && overlaps(node.bounds, display);
}

/** The visible nodes of one package. A node of another package is never read. */
export function visibleNodesOf(snapshot: Snapshot, app: string): ScreenNode[] {
  return snapshot.nodes.filter((node) => node.package === app && isVisibleOnScreen(snapshot, node));
}

/** The resource-id's tag: the part after the last `/` or `:`, so the package name never reads as words. */
export function resourceTag(resourceId: string): string {
  return resourceId.slice(Math.max(resourceId.lastIndexOf("/"), resourceId.lastIndexOf(":")) + 1);
}

/**
 * The words a text box is judged by: the label before it, its hint, its content description and its resource-id tag
 * with separators as spaces. Its typed text is never part of them.
 */
export function fieldWords(nodes: readonly ScreenNode[], node: ScreenNode): string {
  return [
    labelBefore(nodes, node),
    node.hint,
    node.contentDesc,
    resourceTag(node.resourceId).replace(/[_-]/gu, " "),
  ].join(" ");
}

/** The texts a shopper reads on a node: its own text (never a password's) and its content description. */
function readableTexts(node: ScreenNode): string[] {
  const description = node.contentDesc.replace(/\s+/gu, " ").trim();
  return [ownText(node), description].filter((text) => text !== "");
}

/**
 * Whether the screen in front of the shopper is a wall, read from the visible nodes of the app and from the app's
 * password fields. Bot first, then one-time code, then the system or update prompt, then login.
 */
export function detectWall(snapshot: Snapshot, app: string): Wall | null {
  const nodes = snapshot.nodes;
  const visible = visibleNodesOf(snapshot, app);
  const readable = visible.flatMap(readableTexts);

  if (readable.some((text) => BOT_TEXT.test(text))) return "bot";

  const codeField = visible.some(
    (node) => roleOf(node) === "textbox" && OTP_TEXT.test(fieldWords(nodes, node)),
  );
  if (codeField || readable.some((text) => OTP_TEXT.test(text))) return "otp";

  if (readable.some((text) => UPDATE_TEXT.test(text))) return "system";

  if (visible.some((node) => node.password)) return "login";
  return null;
}
