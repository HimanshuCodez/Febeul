import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import cmsModel from '../models/cmsModel.js';
import { getCmsContent } from '../controllers/cmsController.js';

test('homepage startup reads only the public configuration names and strips unrelated settings', async () => {
  let query;
  const stub = mock.method(cmsModel, 'find', filter => { query = filter; return { lean: async () => [
    { name: 'settings', content: { maintenanceMode: false, privateValue: 'never-publish' } },
    { name: 'typographySettings', content: { primaryFont: 'Arial', privateValue: 'never-publish' } },
    { name: 'hero_carousel', content: { slides: [{ desktop: 'https://images.example/banner.jpg' }], intervalSeconds: 9 } },
    { name: 'email_template', content: { privateValue: 'never-publish' } },
  ] }; });
  try {
    const response = { set() {}, json(data) { this.data = data; }, status(code) { this.code = code; return this; } };
    await getCmsContent({ params: { name: 'storefront_bootstrap' } }, response);
    assert.deepEqual(query.name.$in, ['settings', 'typographySettings', 'themeSettings', 'hero_carousel']);
    assert.equal(response.data.success, true);
    assert.ok(!JSON.stringify(response.data).includes('never-publish'));
    assert.equal(response.data.content.hero_carousel.intervalSeconds, 9);
  } finally { stub.mock.restore(); }
});
