import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svelteTesting } from "@testing-library/svelte/vite";

export default defineConfig({
  resolve: {
    alias: {
      "@finance-tracker/domain": fileURLToPath(new URL("../domain/src/index.ts", import.meta.url)),
    },
  },
  plugins: [svelte(), svelteTesting()],
  test: {
    // Default to node so shell.test.ts (which builds/previews via Vite) stays in node.
    // Component and store tests opt into jsdom with a `// @vitest-environment jsdom` docblock.
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.ts"],
  },
});
