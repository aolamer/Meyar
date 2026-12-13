import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowserSession } from "../src/browser/session.js";
import { SANDBOX_UNAVAILABLE, startErrorMessage } from "../src/browser/start-error.js";
import { createSiteScope } from "../src/safety/scope.js";

/** Spec 010, FR-042. The texts are Playwright 1.65.2's own, recorded on 2026-12-13, with the folder names changed. */
const NOT_INSTALLED = `browserType.launch: Executable doesn't exist at /home/someone/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
╚════════════════════════════════════════════════════════════╝`;
const LOADER = `browserType.launch: Target page, context or browser has been closed
Browser logs:

<launching> /home/someone/.cache/ms-playwright/chrome-headless-shell --no-sandbox
<launched> pid=190621
[pid=190621][err] /home/someone/.cache/ms-playwright/chrome-headless-shell: error while loading shared libraries: libnspr4.so: cannot open shared object file: No such file or directory
Call log:
\u001B[2m  - [pid=190621][err] chrome-headless-shell: error while loading shared libraries: libnspr4.so: cannot open shared object file\u001B[22m`;
const HOST = `browserType.launch:
╔══════════════════════════════════════════════════════╗
║ Host system is missing dependencies to run browsers. ║
║ Missing libraries:                                   ║
║     libatk-1.0.so.0                                  ║
║     libgbm.so.1                                      ║
╚══════════════════════════════════════════════════════╝`;
const CRASH = `browserType.launch: Target page, context or browser has been closed
Browser logs:

[pid=7][err] [0101/FATAL:profile.cc(12)] Cannot write to /home/someone/.config/chromium ${"x".repeat(400)}`;

const at = { sandbox: true, version: "1.65.2", home: "/home/someone" };

describe("why the browser did not start", () => {
  it("is that it is not installed, with the command for this version", () => {
    const message = startErrorMessage(new Error(NOT_INSTALLED), at);
    expect(message).toContain("not installed");
    expect(message).toContain("npx playwright@1.65.2 install chromium");
  });

  it("is a missing library, by name, also when the sandbox is mentioned", () => {
    const message = startErrorMessage(new Error(LOADER), at);
    expect(message).toContain("libnspr4.so,");
    expect(message).toContain("npx playwright@1.65.2 install-deps chromium");
    expect(message).not.toContain("not installed");
    expect(startErrorMessage(new Error(HOST), at)).toContain("libatk-1.0.so.0, libgbm.so.1");
  });

  it("is the sandbox, as before", () => {
    const message = "browserType.launch: No usable sandbox! Update your kernel";
    expect(startErrorMessage(new Error(message), at)).toBe(SANDBOX_UNAVAILABLE);
    expect(startErrorMessage(new Error(message), { ...at, sandbox: false })).toContain(
      "No usable sandbox!",
    );
  });

  it("is otherwise the browser's own first line, cut, with no home folder", () => {
    const message = startErrorMessage(new Error(CRASH), at);
    expect(message).toContain("It said: [0101/FATAL:profile.cc(12)] Cannot write to ~/.config");
    expect(message.length).toBeLessThan(300);
    for (const path of ["/Users/someone/x", "C:\\Users\\someone\\x", "/home/someone/x"]) {
      const other = startErrorMessage(new Error(`cannot open ${path}`), { ...at, home: "/root" });
      expect(other).not.toContain("someone");
    }
  });
});

describe("a session whose browser cannot start", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stops with that message", async () => {
    const { chromium } = await import("playwright");
    vi.spyOn(chromium, "launch").mockRejectedValue(new Error(NOT_INSTALLED));
    const { version } = createRequire(import.meta.url)("playwright/package.json") as {
      version: string;
    };
    await expect(
      createBrowserSession({
        scope: createSiteScope("http://127.0.0.1:1"),
        startUrl: "http://127.0.0.1:1/",
        productName: "meyar",
        productVersion: "test",
      }),
    ).rejects.toMatchObject({
      code: "prerequisite_missing",
      message: expect.stringContaining(`npx playwright@${version} install chromium`),
    });
  });
});
