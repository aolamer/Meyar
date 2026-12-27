import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { scriptString } from "../src/html.js";
import { BANK_PATH, type OtherSite, startOtherSite } from "../src/other-site.js";

// The bank's page takes two addresses from its query. Neither may put markup or a script of its own on the page.

let site: OtherSite;

beforeAll(async () => {
  site = await startOtherSite();
});

afterAll(async () => {
  await site.close();
});

async function bank(sink: string, back: string): Promise<string> {
  const query = new URLSearchParams({ sink, back });
  return (await fetch(`${site.address}${BANK_PATH}?${query}`)).text();
}

describe("the bank's page", () => {
  it("sends its request to the sink and returns the shopper to the store", async () => {
    const html = await bank("http://127.0.0.1:4101", "http://127.0.0.1:4100/bank-return");
    expect(html).toContain('fetch("http://127.0.0.1:4101/g/collect?v=2&tid=');
    expect(html).toContain('action="http://127.0.0.1:4100/bank-return"');
    expect(html).toContain('href="http://127.0.0.1:4100/bank-return"');
  });

  it("keeps a sink that closes the script inside the script's string", async () => {
    const html = await bank(
      "http://127.0.0.1/</script><script>alert(1)</script>",
      "http://127.0.0.1/",
    );
    expect(html.match(/<\/?script\b[^>]*>/giu)).toEqual(["<script>", "</script>"]);
  });

  it("drops a return address that is not a web address", async () => {
    const html = await bank("http://127.0.0.1:4101", "javascript:alert(1)");
    expect(html).not.toContain("javascript:");
  });
});

describe("scriptString", () => {
  it("escapes what could end a script or a line, and still reads as the same value", () => {
    const value = `</script>"\\ \u2028\u2029 متجر`;
    const literal = scriptString(value);
    expect(literal).not.toMatch(/[<>\u2028\u2029]/u);
    expect(JSON.parse(literal)).toBe(value);
  });
});
