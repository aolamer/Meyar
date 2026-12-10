import { describe, expect, it } from "vitest";
import {
  centre,
  DUMP_LIMITS,
  DumpError,
  descendants,
  hasArea,
  nodeText,
  parseDump,
} from "../src/android/dump.js";
import { readRecorded } from "./support/recorded.js";

/** The XML part of a recorded dump: the text up to and including the last `</hierarchy>`. `Adb.dump()` does the same. */
function xmlPart(text: string): string {
  const end = text.lastIndexOf("</hierarchy>");
  return text.slice(0, end + "</hierarchy>".length);
}

function kindOf(xml: string): string {
  try {
    parseDump(xml, 1, 0);
  } catch (error) {
    if (error instanceof DumpError) return error.kind;
    throw error;
  }
  return "ok";
}

const DEFAULTS: Readonly<Record<string, string>> = {
  index: "0",
  text: "",
  "resource-id": "",
  class: "android.widget.FrameLayout",
  package: "dev.meyar.demo.store",
  "content-desc": "",
  checkable: "false",
  checked: "false",
  clickable: "false",
  enabled: "true",
  focusable: "false",
  focused: "false",
  scrollable: "false",
  "long-clickable": "false",
  password: "false",
  selected: "false",
  bounds: "[0,0][10,10]",
  "drawing-order": "0",
  hint: "",
};

const DECLARATION = "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>";

/** The attributes of a node: the defaults, with `overrides` replacing the named ones. */
function attrs(overrides: Readonly<Record<string, string>> = {}): string {
  return Object.entries({ ...DEFAULTS, ...overrides })
    .map(([key, value]) => `${key}="${value}"`)
    .join(" ");
}

function document(body: string): string {
  return `${DECLARATION}<hierarchy rotation="0">${body}</hierarchy>`;
}

function leaf(overrides: Readonly<Record<string, string>> = {}): string {
  return `<node ${attrs(overrides)}/>`;
}

function open(overrides: Readonly<Record<string, string>> = {}): string {
  return `<node ${attrs(overrides)}>`;
}

function nested(levels: number): string {
  return open().repeat(levels) + "</node>".repeat(levels);
}

describe("parseDump on recorded emulator dumps", () => {
  const tags = parseDump(xmlPart(readRecorded("03-tags/dump.txt")), 1, 1234);

  it("keeps the id and the time it was given", () => {
    expect(tags.id).toBe(1);
    expect(tags.takenAt).toBe(1234);
  });

  it("reads the active package from the root window", () => {
    expect(tags.activePackage).toBe("dev.meyar.demo.store");
  });

  it("numbers the nodes consecutively in document order, and every child points back to its parent", () => {
    tags.nodes.forEach((node, index) => {
      expect(node.order).toBe(index);
      for (const child of node.children) {
        expect(tags.nodes[child]?.parent).toBe(node.order);
      }
    });
  });

  it("finds the tagged nodes with their text, class and flags", () => {
    const byId = (id: string) => tags.nodes.find((node) => node.resourceId === id);

    expect(nodeText(byId("row_first") ?? fail("row_first missing"))).toBe("الأول");

    const field = byId("field_mobile") ?? fail("field_mobile missing");
    expect(field.className).toBe("android.widget.EditText");
    expect(field.clickable).toBe(true);

    const ok = byId("btn_ok") ?? fail("btn_ok missing");
    expect(ok.clickable).toBe(true);
    expect(ok.text).toBe("");
    expect(ok.bounds).toEqual({ left: 831, top: 358, right: 1038, bottom: 484 });
    const labels = descendants(tags.nodes, ok.order).map((order) => tags.nodes[order]);
    expect(
      labels.some((n) => n?.className === "android.widget.TextView" && nodeText(n) === "موافق"),
    ).toBe(true);

    expect(nodeText(byId("ping_result") ?? fail("ping_result missing"))).toBe("-");
  });

  it("parses the right-to-left and left-to-right dumps", () => {
    for (const file of ["08-direction/rtl-dump.txt", "08-direction/ltr-dump.txt"]) {
      const snapshot = parseDump(xmlPart(readRecorded(file)), 2, 0);
      expect(snapshot.activePackage).toBe("dev.meyar.demo.store");
      expect(snapshot.nodes.length).toBeGreaterThan(0);
    }
  });

  it("parses the large Settings dump without error", () => {
    const snapshot = parseDump(xmlPart(readRecorded("13-crash/crash-dump.txt")), 3, 0);
    expect(snapshot.activePackage).toBe("com.android.settings");
    expect(snapshot.nodes.length).toBeGreaterThan(50);
  });

  it("parses the file dump", () => {
    const snapshot = parseDump(xmlPart(readRecorded("01-dump/file-dump.xml")), 4, 0);
    expect(snapshot.activePackage).toBe("com.google.android.apps.nexuslauncher");
  });

  it("parses the tty dump of the launcher, with the success line removed, to one node", () => {
    const snapshot = parseDump(xmlPart(readRecorded("01-dump/dump-tty.txt")), 5, 0);
    expect(snapshot.nodes).toHaveLength(1);
    expect(snapshot.activePackage).toBe("com.google.android.apps.nexuslauncher");
  });
});

describe("parseDump on the markup of one document", () => {
  it("reads an empty hierarchy as an empty snapshot", () => {
    const snapshot = parseDump(`${DECLARATION}<hierarchy rotation="0"/>`, 9, 0);
    expect(snapshot.nodes).toEqual([]);
    expect(snapshot.activePackage).toBeNull();
  });

  it("reads a missing attribute as its default", () => {
    const snapshot = parseDump(document('<node bounds="[1,2][3,4]"/>'), 1, 0);
    const [node] = snapshot.nodes;
    expect(node?.text).toBe("");
    expect(node?.resourceId).toBe("");
    expect(node?.className).toBe("");
    expect(node?.clickable).toBe(false);
    expect(node?.enabled).toBe(false);
    expect(node?.drawingOrder).toBe(0);
    expect(node?.bounds).toEqual({ left: 1, top: 2, right: 3, bottom: 4 });
  });

  it("reads only the exact text true as a flag", () => {
    const snapshot = parseDump(document(leaf({ clickable: "True", enabled: "true" })), 1, 0);
    expect(snapshot.nodes[0]?.clickable).toBe(false);
    expect(snapshot.nodes[0]?.enabled).toBe(true);
  });

  it("keeps the first of two duplicate attributes", () => {
    const snapshot = parseDump(document(`<node text="first" text="second" ${attrs()}/>`), 1, 0);
    expect(snapshot.nodes[0]?.text).toBe("first");
  });

  it("decodes the named and numeric references in one pass", () => {
    const snapshot = parseDump(
      document(
        leaf({ text: "&amp; &lt; &gt; &quot; &apos; &#1575; &#x627;", "content-desc": "&amp;lt;" }),
      ),
      1,
      0,
    );
    const node = snapshot.nodes[0];
    expect(node?.text).toBe("& < > \" ' ا ا");
    expect(node?.contentDesc).toBe("&lt;");
  });

  it("replaces a huge numeric reference, a surrogate and zero with U+FFFD", () => {
    const snapshot = parseDump(
      document(leaf({ text: "&#x110000;&#xD800;&#0;&#99999999999999999999;" })),
      1,
      0,
    );
    expect(snapshot.nodes[0]?.text).toBe("����");
  });

  it("leaves an unknown named entity as the literal text", () => {
    const snapshot = parseDump(document(leaf({ text: "&foo;" })), 1, 0);
    expect(snapshot.nodes[0]?.text).toBe("&foo;");
  });

  it("cuts an attribute value to 10000 characters", () => {
    const snapshot = parseDump(document(leaf({ text: "a".repeat(12000) })), 1, 0);
    expect(snapshot.nodes[0]?.text).toHaveLength(10000);
  });

  it("reads the bounds and the integers of a node", () => {
    const snapshot = parseDump(
      document(leaf({ bounds: "[-5,0][100,200]", "drawing-order": "7" })),
      1,
      0,
    );
    expect(snapshot.nodes[0]?.bounds).toEqual({ left: -5, top: 0, right: 100, bottom: 200 });
    expect(snapshot.nodes[0]?.drawingOrder).toBe(7);
  });

  it("gives depth and parents for nested nodes", () => {
    const snapshot = parseDump(document(`${open()}${leaf()}${leaf()}</node>${leaf()}`), 1, 0);
    expect(snapshot.nodes.map((n) => [n.depth, n.parent, n.children])).toEqual([
      [0, null, [1, 2]],
      [1, 0, []],
      [1, 0, []],
      [0, null, []],
    ]);
  });

  it("accepts the XML declaration only at the start", () => {
    expect(kindOf(`${DECLARATION}<hierarchy rotation="0"/>`)).toBe("ok");
    expect(kindOf(`<hierarchy rotation="0"/>${DECLARATION}`)).toBe("malformed");
  });

  it("allows whitespace after the closing tag", () => {
    expect(kindOf(`${DECLARATION}<hierarchy rotation="0"/>\n\n  `)).toBe("ok");
  });
});

describe("parseDump refuses hostile and broken input", () => {
  it("refuses a dump of 5 MB plus one byte as oversize", () => {
    const xml = "x".repeat(DUMP_LIMITS.maxBytes + 1);
    expect(kindOf(xml)).toBe("oversize");
  });

  it("accepts a nesting of exactly 200 and refuses 201 as too deep", () => {
    expect(kindOf(document(nested(200)))).toBe("ok");
    expect(kindOf(document(nested(201)))).toBe("too_deep");
  });

  it("accepts exactly 5000 nodes and refuses 5001 as too many", () => {
    const five000 = document(leaf().repeat(5000));
    expect(kindOf(five000)).toBe("ok");
    expect(kindOf(document(leaf().repeat(5001)))).toBe("too_many_nodes");
  });

  it("refuses a DOCTYPE, an entity declaration, a comment and CDATA as malformed", () => {
    const bomb = `<!DOCTYPE hierarchy [<!ENTITY a "aaaa">]>${document(leaf())}`;
    expect(kindOf(bomb)).toBe("malformed");
    expect(kindOf(`<!ENTITY a "x">${document(leaf())}`)).toBe("malformed");
    expect(kindOf(document(`<!-- note -->${leaf()}`))).toBe("malformed");
    expect(kindOf(document(`<![CDATA[x]]>${leaf()}`))).toBe("malformed");
  });

  it("refuses a truncated dump at several places as malformed", () => {
    const whole = document(`${open()}${leaf()}</node>`);
    const cuts = [
      whole.indexOf("<node"),
      whole.indexOf("<node") + 40,
      whole.indexOf("/>"),
      whole.indexOf("</node>"),
      whole.length - 5,
    ];
    for (const at of cuts) {
      expect(kindOf(whole.slice(0, at))).toBe("malformed");
    }
  });

  it("refuses the null-root message and the empty string as no root", () => {
    expect(kindOf("ERROR: null root node returned by UiTestAutomationBridge.")).toBe("no_root");
    expect(kindOf("")).toBe("no_root");
  });

  it("refuses a bad bounds value as malformed", () => {
    expect(kindOf(document(leaf({ bounds: "[1,2,3,4]" })))).toBe("malformed");
    expect(kindOf(document(leaf({ bounds: "[1,2][3,x]" })))).toBe("malformed");
  });

  it("refuses a stray closing node as malformed", () => {
    expect(kindOf(document("</node>"))).toBe("malformed");
  });

  it("refuses another element name as malformed", () => {
    expect(kindOf(document(`<view ${attrs()}/>`))).toBe("malformed");
  });

  it("refuses text between tags as malformed", () => {
    expect(kindOf(document(`hello ${leaf()}`))).toBe("malformed");
    expect(kindOf(document(`${leaf()}hello`))).toBe("malformed");
  });

  it("refuses an unclosed node as malformed", () => {
    expect(kindOf(document(`${open()}`))).toBe("malformed");
  });

  it("parses a 5000-node document well under two seconds", () => {
    const xml = document(leaf().repeat(5000));
    const started = performance.now();
    const snapshot = parseDump(xml, 1, 0);
    const elapsed = performance.now() - started;
    expect(snapshot.nodes).toHaveLength(5000);
    expect(elapsed).toBeLessThan(2000);
  });
});

describe("helpers", () => {
  it("collapses the whitespace of a node text", () => {
    const snapshot = parseDump(document(leaf({ text: "  a \n\t b   c  " })), 1, 0);
    expect(nodeText(snapshot.nodes[0] ?? fail("no node"))).toBe("a b c");
  });

  it("returns the descendants of a node in document order", () => {
    const snapshot = parseDump(
      document(`${open()}${leaf()}${open()}${leaf()}</node></node>${leaf()}`),
      1,
      0,
    );
    expect(descendants(snapshot.nodes, 0)).toEqual([1, 2, 3]);
    expect(descendants(snapshot.nodes, 2)).toEqual([3]);
    expect(descendants(snapshot.nodes, 1)).toEqual([]);
    expect(descendants(snapshot.nodes, 99)).toEqual([]);
  });

  it("finds the integer centre and the area of a rectangle", () => {
    const bounds = { left: 831, top: 358, right: 1038, bottom: 484 };
    expect(centre(bounds)).toEqual({ x: 934, y: 421 });
    expect(hasArea(bounds)).toBe(true);
    expect(hasArea({ left: 5, top: 5, right: 5, bottom: 9 })).toBe(false);
    expect(hasArea({ left: 0, top: 0, right: 0, bottom: 0 })).toBe(false);
  });
});

function fail(message: string): never {
  throw new Error(message);
}
