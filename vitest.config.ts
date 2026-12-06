import { defineConfig } from "vitest/config";

// The emulator proof (tests/e2e/android) needs a running Android emulator, so it only runs when
// MEYAR_ANDROID=1 is set (npm run test:android). Its files share one emulator and one cart, so
// they run one at a time.
const emulator = process.env.MEYAR_ANDROID === "1";

export default defineConfig({
  test: {
    include: [
      "packages/*/tests/**/*.test.ts",
      "fixtures/*/tests/**/*.test.ts",
      "tests/e2e/**/*.test.ts",
    ],
    exclude: emulator ? ["**/node_modules/**"] : ["**/node_modules/**", "tests/e2e/android/**"],
    fileParallelism: !emulator,
    passWithNoTests: true,
  },
});
