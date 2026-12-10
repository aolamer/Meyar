import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readDirection } from "../src/android/direction.js";
import { adaptSnapshot, type TreeContext } from "../src/ios/tree.js";

/**
 * `arabic.direction` on iOS reads the order of the side-by-side items of a container (research.md section 9), with the
 * same reader as Android (`src/android/direction.ts`). The input is the demo's recorded right-to-left Arabic screen,
 * read as the helper sent it, and the same screen with its frames mirrored, which is a left-to-right one.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const RECORDED = path.join(
  ROOT,
  "fixtures",
  "demo-ios-app",
  "recorded",
  "xcode-27.2",
  "13-snapshot-depth-and-time",
  "snapshot.json",
);
const APP = "dev.meyar.demo.store";
/** The context the snapshot is read against: the recorded screen, scale 3, the app in front. */
const CONTEXT: TreeContext = { id: 1, takenAt: 0, scale: 3, bundleId: APP, foreground: true };

interface Helper {
  elements: {
    order: number;
    identifier: string;
    frame: { x: number; y: number; width: number; height: number };
  }[];
  truncated: boolean;
}

/** The recorded snapshot as the helper sent it, parsed and not changed. */
function recorded(): Helper {
  return JSON.parse(readFileSync(RECORDED, "utf8")) as Helper;
}

/** The same screen with every frame mirrored across the screen's width (x' = width - x - w): a left-to-right screen. */
function mirrored(snapshot: Helper): Helper {
  const width = snapshot.elements[0]?.frame.width ?? 0;
  return {
    ...snapshot,
    elements: snapshot.elements.map((element) => ({
      ...element,
      frame: { ...element.frame, x: width - element.frame.x - element.frame.width },
    })),
  };
}

/** The order of the container the screen's own identifier names (the order summary). */
function containerOrder(nodes: readonly { order: number; resourceId: string }[]): number {
  const found = nodes.find((node) => node.resourceId === "order_summary");
  if (found === undefined) throw new Error("the recorded screen has no order_summary");
  return found.order;
}

describe("arabic.direction on iOS reads the recorded screens with the Android reader", () => {
  it("reads the recorded right-to-left Arabic screen as right to left (1)", () => {
    const snapshot = adaptSnapshot(recorded() as unknown, CONTEXT);
    expect(readDirection(snapshot.nodes, containerOrder(snapshot.nodes))).toBe(1);
  });

  it("reads the same screen mirrored, so its rows run left to right, as left to right (0)", () => {
    const snapshot = adaptSnapshot(mirrored(recorded()) as unknown, CONTEXT);
    expect(readDirection(snapshot.nodes, containerOrder(snapshot.nodes))).toBe(0);
  });
});
