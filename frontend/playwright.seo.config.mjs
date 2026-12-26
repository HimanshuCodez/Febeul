import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: './tests/browser', testMatch: 'seo.spec.mjs', workers: 1, timeout: 45000,
  outputDir: './test-results/seo',
  use: { headless: true, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure' },
  webServer: { command: 'node scripts/preview-seo.mjs --dir .security-build/seo-production --port 5177', url: 'http://127.0.0.1:5177', reuseExistingServer: false, env: { SEO_CATALOG_FIXTURE: fileURLToPath(new URL('./tests/fixtures/seo-catalog.json', import.meta.url)) } },
});
