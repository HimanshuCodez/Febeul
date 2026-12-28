import { defineConfig } from '@playwright/test';
import base from './playwright.analytics.config.mjs';
export default defineConfig({ ...base, testMatch: 'scroll-restoration.spec.mjs', timeout: 90000, outputDir: './test-results/scroll-restoration', webServer: base.webServer[0] });
