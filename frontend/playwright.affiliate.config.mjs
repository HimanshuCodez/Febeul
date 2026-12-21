import { defineConfig } from '@playwright/test';
import base from './playwright.analytics.config.mjs';

export default defineConfig({
  ...base,
  testMatch: 'affiliate-tracking.spec.mjs',
  outputDir: './test-results/affiliate-tracking',
  webServer: base.webServer[0],
});
