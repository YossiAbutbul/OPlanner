import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Test runner config separate from vite.config.ts so the dev build stays
// unchanged. jsdom env is required for any component / DOM-touching tests.
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify("0.0.0-test"),
  },
  test: {
    environment: "jsdom",
    globals: true,
    // Node 26 has its own localStorage, undefined without a file to keep it
    // in, and it hides jsdom's. Turn it off so tests get the browser one.
    execArgv: ["--no-experimental-webstorage"],
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}", "server/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/main.tsx",
        "src/vite-env.d.ts",
      ],
    },
  },
});
