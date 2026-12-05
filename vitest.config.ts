import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/*/tests/**/*.test.ts",
      "fixtures/*/tests/**/*.test.ts",
      "tests/e2e/**/*.test.ts",
    ],
    passWithNoTests: true,
  },
});
