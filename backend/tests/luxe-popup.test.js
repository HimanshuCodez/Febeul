import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import cmsRouter from '../routes/cmsRoute.js';
import cmsModel from '../models/cmsModel.js';
import userModel from '../models/userModel.js';
import { adminTokenFor } from './helpers/auth.js';
import { DEFAULT_LUXE_POPUP, luxePopupFontUrl, resolveLuxePopup, validateLuxePopup } from '../../shared/luxePopup.js';
import { findSearchPages } from '../../admin/src/search/pages.js';

// Disposable database; no production server or dotenv configuration.
process.env.JWT_SECRET = 'local-luxe-popup-test';
process.env.ADMIN_EMAIL = 'admin@popup.test';
process.env.ADMIN_PASSWORD = 'local-popup-test';
let database, server, base, editor, restricted, customer;
const adminToken = () => adminTokenFor(process.env.ADMIN_EMAIL + process.env.ADMIN_PASSWORD);
const copy = () => structuredClone(DEFAULT_LUXE_POPUP);
const save = (content, token = adminToken()) => fetch(base, { method: 'POST', headers: { token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'luxePopup', content }) });
before(async () => {
  database = await MongoMemoryServer.create();
  await mongoose.connect(database.getUri(), { dbName: 'luxe-popup-tests' });
  editor = await userModel.create({ email: 'editor@popup.test', role: 'staff', permissions: ['/cms'] });
  restricted = await userModel.create({ email: 'restricted@popup.test', role: 'staff', permissions: ['/coupons'] });
  customer = await userModel.create({ email: 'shopper@popup.test' });
  const app = express(); app.use(express.json()); app.use('/api/cms', cmsRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/cms`;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (database) await database.stop();
});

test('unconfigured popups preserve the original wording, artwork and theme fonts', async () => {
  const result = await fetch(base + '/luxePopup');
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await result.json()).content, DEFAULT_LUXE_POPUP);
  assert.deepEqual(resolveLuxePopup(null), DEFAULT_LUXE_POPUP);
  assert.deepEqual(resolveLuxePopup({ title: 'Old heading' }), { ...DEFAULT_LUXE_POPUP, title: 'Old heading' });
  assert.equal(await cmsModel.countDocuments(), 0);
});

test('existing CMS permissions protect popup publishing and expose the matching admin menu', async () => {
  for (const [token, status] of [['', 401], [adminTokenFor(customer._id), 401], [adminTokenFor(restricted._id), 403]]) assert.equal((await save(copy(), token)).status, status);
  assert.equal((await save(copy(), adminTokenFor(editor._id))).status, 201);
  assert.equal(findSearchPages('VIP era', 'staff', ['/cms'])[0].href, '/luxe-popup');
  assert.equal(findSearchPages('Luxe Popup', 'staff', ['/coupons']).length, 0);
});

test('text, GIFs, fonts, colours, sizes and benefits survive publishing and public reads', async () => {
  const content = copy();
  Object.assign(content, { title: 'Your lovely club', image: 'https://media.example.test/luxe.gif', stillImage: 'https://media.example.test/luxe.png', autoOpenDelaySeconds: 6.5 });
  Object.assign(content.appearance, { headingFont: 'Georgia', bodyFont: 'Arial', headingSize: 46, backgroundColor: '#AABBCC', buttonColor: '#123456' });
  Object.assign(content.benefits[0], { title: 'Express dispatch', description: 'Your order goes first', icon: 'Crown', color: '#AABBCC', image: '/delivery.png' });
  const response = await save({ ...content, unrecognised: 'discard' });
  assert.equal(response.status, 201);
  const saved = (await response.json()).content;
  assert.equal(saved.unrecognised, undefined);
  assert.equal(saved.appearance.backgroundColor, '#aabbcc');
  assert.equal(saved.benefits[0].color, '#aabbcc');
  assert.deepEqual((await (await fetch(base + '/luxePopup')).json()).content, saved);
  assert.equal(saved.image, content.image);
  assert.equal(saved.appearance.headingFont, 'Georgia');
  assert.equal(saved.autoOpenDelaySeconds, 6.5);
  assert.equal(luxePopupFontUrl(saved), null);
  assert.match(luxePopupFontUrl({ appearance: { headingFont: 'Playfair Display', bodyFont: '' } }), /family=Playfair\+Display/);
});

test('invalid CSS, unsafe URLs, empty headings and invalid timing cannot replace a saved popup', async () => {
  const previous = (await cmsModel.findOne({ name: 'luxePopup' }).lean()).content;
  const invalid = [
    null, [], { ...copy(), enabled: 'yes' }, { ...copy(), title: ' ' },
    { ...copy(), image: 'javascript:alert(1)' }, { ...copy(), stillImage: '//evil.test/image.gif' },
    { ...copy(), image: '/\\evil.test/image.png' }, { ...copy(), autoOpenDelaySeconds: -1 },
    { ...copy(), appearance: { ...copy().appearance, headingFont: 'url(https://evil.test)' } },
    { ...copy(), appearance: { ...copy().appearance, buttonColor: 'red;display:none' } },
    { ...copy(), appearance: { ...copy().appearance, headingSize: 500 } },
    { ...copy(), benefits: [] },
  ];
  for (const content of invalid) {
    assert.throws(() => validateLuxePopup(content));
    assert.equal((await save(content)).status, 400);
  }
  assert.deepEqual((await cmsModel.findOne({ name: 'luxePopup' }).lean()).content, previous);
});

test('visibility can be disabled without changing the separate Luxe page or membership price', async () => {
  await cmsModel.create({ name: 'luxePage', content: { hero: { title: 'Existing Luxe page' } } });
  await cmsModel.create({ name: 'siteSettings', content: { membershipPrice: 499 } });
  assert.equal((await save({ ...copy(), enabled: false, autoOpen: false })).status, 201);
  assert.equal((await (await fetch(base + '/luxePopup')).json()).content.enabled, false);
  assert.equal((await cmsModel.findOne({ name: 'luxePage' })).content.hero.title, 'Existing Luxe page');
  assert.equal((await cmsModel.findOne({ name: 'siteSettings' })).content.membershipPrice, 499);
});
