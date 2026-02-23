import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: ["e2e/**/*.spec.ts", "perf/**/*.spec.ts"],
  fullyParallel: false,
  retries: 1,
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry"
  },
  webServer: {
    command: "npm run web:dev -- --host localhost",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 60_000
  },
  projects: [
    {
      name: "chromium",
      use: { viewport: { width: 1440, height: 900 } }
    }
  ]
});
