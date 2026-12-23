import { defineConfig } from '@playwright/test';
import base from './playwright.analytics.config.mjs';

export default defineConfig({
  ...base,
  testMatch: 'christmas-home.spec.mjs',
  outputDir: './test-results/christmas-home',
  webServer: base.webServer[0],
});
