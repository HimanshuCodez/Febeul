import { defineConfig } from '@playwright/test';
import config from './playwright.analytics.config.mjs';
export default defineConfig({ ...config, testMatch: 'notifications.spec.mjs', outputDir: './test-results/notifications' });
