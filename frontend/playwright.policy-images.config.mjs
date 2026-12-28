import { defineConfig } from '@playwright/test';
import config from './playwright.analytics.config.mjs';
export default defineConfig({ ...config, testMatch: 'policy-images.spec.mjs', timeout: 90000, outputDir: './test-results/policy-images' });
