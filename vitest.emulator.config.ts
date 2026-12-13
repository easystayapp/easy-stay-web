import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Tests that need the Firebase emulators (Auth + Firestore with the real firestore.rules).
 * Run with `npm run test:rules`, which starts the emulators around them.
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.emulator.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
