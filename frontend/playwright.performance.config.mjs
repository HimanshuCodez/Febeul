import { defineConfig } from '@playwright/test';
import base from './playwright.analytics.config.mjs';
export default defineConfig({ ...base, testMatch: ['performance.spec.mjs', 'checkout.spec.mjs', 'auth-turnstile.spec.mjs', 'hero.spec.mjs', 'home-product-coupons.spec.mjs', 'affiliate-tracking.spec.mjs', 'membership-coupons.spec.mjs', 'scroll-restoration.spec.mjs'], timeout: 60000, outputDir: './test-results/performance' });
