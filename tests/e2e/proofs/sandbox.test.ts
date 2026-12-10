import { chromium } from "playwright";
import { describe, expect, it } from "vitest";

// Set where the sandbox must work, for example in the container image.
const required = process.env.MEYAR_REQUIRE_SANDBOX === "1";

describe("browser sandbox", () => {
  it("starts Chromium with its sandbox, or fails for a reason that names the sandbox", async () => {
    const launched = await chromium.launch({ chromiumSandbox: true }).then(
      (browser) => ({ browser, error: undefined }),
      (error: unknown) => ({ browser: undefined, error: String(error) }),
    );
    if (!launched.browser) {
      expect(launched.error).toMatch(/sandbox/i);
      expect(required, `sandbox required but unavailable: ${launched.error}`).toBe(false);
      console.warn("This machine cannot start the browser sandbox.");
      return;
    }
    try {
      const page = await launched.browser.newPage();
      await page.setContent("<p>sandboxed</p>");
      expect(await page.textContent("p")).toBe("sandboxed");
    } finally {
      await launched.browser.close();
    }
  });
});
