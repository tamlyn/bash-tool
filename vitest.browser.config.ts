import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.browser.test.ts"],
    browser: {
      provider: "playwright",
      enabled: true,
      name: "chromium",
      headless: true,
    },
  },
});
