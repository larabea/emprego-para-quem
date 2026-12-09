import { defineConfig, devices } from '@playwright/test';

// CHROME_PATH permite usar um Chrome/Chromium já instalado (sem baixar navegadores).
const executablePath = process.env.CHROME_PATH || undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { launchOptions: { executablePath }, acceptDownloads: true, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } }, grepInvert: /@celular/ },
    { name: 'celular', use: { ...devices['Pixel 7'] }, grep: /@celular/ },
  ],
  webServer: [
    { command: 'node scripts/servir.mjs .e2e/site-fixture 4321', port: 4321, reuseExistingServer: true },
    { command: 'node scripts/servir.mjs .e2e/site-vazio 4322', port: 4322, reuseExistingServer: true },
  ],
});
