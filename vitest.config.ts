import { defineConfig } from "vitest/config";

// The emulator proof (tests/e2e/android) needs a running Android emulator, so it only runs when
// MEYAR_ANDROID=1 is set (npm run test:android). The Simulator proof (tests/e2e/ios) needs a Mac,
// so it only runs when MEYAR_IOS=1 is set (npm run test:ios). Each set of files shares one
// device and one cart, so they run one at a time. The two flags are never set together.
const emulator = process.env.MEYAR_ANDROID === "1";
const simulator = process.env.MEYAR_IOS === "1";
if (emulator && simulator) {
  throw new Error("Set only one of MEYAR_ANDROID and MEYAR_IOS: each proof owns its own device.");
}
const device = emulator || simulator;

export default defineConfig({
  test: {
    include: [
      "packages/*/tests/**/*.test.ts",
      "fixtures/*/tests/**/*.test.ts",
      "tests/e2e/**/*.test.ts",
    ],
    exclude: [
      "**/node_modules/**",
      ...(emulator ? [] : ["tests/e2e/android/**"]),
      ...(simulator ? [] : ["tests/e2e/ios/**"]),
    ],
    fileParallelism: !device,
    passWithNoTests: true,
    // The first test of a file that copies a report folder took more than the default 5 s on the Windows runner of
    // CI (twice, in two different files, on 2026-12-08), though each takes about 0.1 s on Linux. A longer limit only
    // changes when a hang is noticed; the e2e files set their own, longer one.
    testTimeout: 30_000,
    // A hook that closes browsers takes longer than the default ten seconds on a busy Windows runner.
    hookTimeout: 60_000,
  },
});
