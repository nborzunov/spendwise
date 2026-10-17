import { defineConfig, devices } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:3100";
const webOrigin = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: webOrigin,
    trace: "on-first-retry",
    serviceWorkers: "block",
  },
  webServer: [
    {
      command: "deno task --cwd packages/api start",
      url: `${apiOrigin}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        PORT: "3100",
        E2E_MAILER: "1",
        SESSION_SECRET: "e2e-session-secret",
        NODE_ENV: "test",
        DATABASE_URL:
          process.env.DATABASE_URL ??
          process.env.TEST_DATABASE_URL ??
          "postgresql://finance:finance@localhost:5434/finance",
        OPERATOR_EMAIL: "nico@example.com",
        OPERATOR_BOOKS: operatorBooksJson(),
        BOT_TOKEN: "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw",
        BOT_CREDENTIAL: "bot-credential-test",
      },
    },
    {
      command:
        "npm run build --workspace=@finance-tracker/web && npm run preview --workspace=@finance-tracker/web -- --host 127.0.0.1 --port 4173 --strictPort",
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        API_ORIGIN: apiOrigin,
      },
    },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

function operatorBooksJson(): string {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-04`;
  return JSON.stringify({
    expenseCategories: [{ name: "food", defaultLimit: 300 }],
    expenses: [{ categoryName: "food", amount: 80, date, description: "lidl" }],
  });
}
