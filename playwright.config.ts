import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './apps',
  testMatch: '**/e2e/**/*.spec.ts',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5174',
    channel: 'chrome',
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run build -w @aftersale/api && npm run start -w @aftersale/api',
      url: 'http://127.0.0.1:3000/api/v1/health',
      reuseExistingServer: true,
      timeout: 180_000,
      env: {
        STOREFRONT_ONLINE_SALES_ENABLED: 'true',
        PAYMENT_DRIVER: 'mock',
      },
    },
    {
      command: 'npm run dev -w @aftersale/admin -- --port 5174 --strictPort',
      url: 'http://127.0.0.1:5174/login',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'npm run dev -w @aftersale/h5 -- --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
