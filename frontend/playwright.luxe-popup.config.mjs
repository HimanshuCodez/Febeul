import { defineConfig } from '@playwright/test';
import config from './playwright.analytics.config.mjs';

export default defineConfig({
  ...config,
  testMatch: ['luxe-popup.spec.mjs', 'home-gift-offer.spec.mjs'],
  outputDir: './test-results/luxe-popup',
  webServer: config.webServer.map(server => ({ ...server, env: { ...server.env, VITE_FRONTEND_URL: 'http://127.0.0.1:5177' } })),
});
