import { defineConfig } from '@playwright/test';
import config from './playwright.checkout.config.mjs';
export default defineConfig({ ...config, testMatch: 'cart-suggestions.spec.mjs', outputDir: './test-results/cart-suggestions' });
