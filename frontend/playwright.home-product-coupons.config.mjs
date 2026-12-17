import { defineConfig } from '@playwright/test';
import config from './playwright.analytics.config.mjs';

export default defineConfig({
  ...config,
  testMatch: 'home-product-coupons.spec.mjs',
  outputDir: './test-results/home-product-coupons',
  webServer: config.webServer[0],
});
