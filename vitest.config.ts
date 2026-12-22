import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@amble\/plugin$/u,
        replacement: path.resolve(__dirname, "tests/support/amble-plugin-sdk/index.ts"),
      },
      {
        find: /^@amble\/plugin\/server$/u,
        replacement: path.resolve(__dirname, "tests/support/amble-plugin-sdk/server.ts"),
      },
    ],
  },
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
