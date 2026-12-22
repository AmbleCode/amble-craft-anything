import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    maxWorkers: 1,
    fileParallelism: false,
    // Cold starts (first transform, antivirus scans, a cargo build running alongside) exceed the
    // 5 s default; the tests themselves are not slowed down or relaxed.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
