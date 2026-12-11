import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  test: {
    // The store, the engine helpers and the persistence layer are all
    // DOM-free by design, so `node` is the right default and keeps the
    // suite fast. A test that genuinely needs a document opts in with
    // `// @vitest-environment happy-dom` at the top of the file.
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/editor/**", "src/store/**", "src/persistence/**"],
    },
  },
});
