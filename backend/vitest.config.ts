import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Run in Node — we're testing a backend, not a browser
    environment: "node",

    // better-sqlite3 is a native C++ addon. Vitest's default "threads" pool
    // shares memory across workers which can cause native module crashes.
    // "forks" runs each worker in a separate process, which is safer.
    pool: "forks",
  },
});
