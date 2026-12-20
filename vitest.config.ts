import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.tsx"],
    pool: "threads",
    maxWorkers: 2,
    testTimeout: 20000,
  },
});
