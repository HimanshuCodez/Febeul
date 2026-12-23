import { before, beforeEach, after, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import cmsRouter from '../routes/cmsRoute.js';
import cmsModel from '../models/cmsModel.js';
import { adminTokenFor } from './helpers/auth.js';
import { DEFAULT_STOREFRONT_THEME, STOREFRONT_THEMES, resolveStorefrontTheme, validateStorefrontTheme } from '../../shared/storefrontTheme.js';

Object.assign(process.env, { JWT_SECRET: 'local-theme-setting-tests-32-characters', ADMIN_EMAIL: 'admin@theme.test', ADMIN_PASSWORD: 'local-admin', STAFF_EMAILS: 'staff@theme.test', STAFF_PASSWORDS: 'local-staff', STAFF_PERMISSIONS: '', NODE_ENV: 'test' });
let database, server, base;
const token = () => adminTokenFor(process.env.ADMIN_EMAIL + process.env.ADMIN_PASSWORD);
async function request(content, credentials = token()) {
    const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', token: credentials }, body: JSON.stringify({ name: 'themeSettings', content }) });
    return { status: response.status, data: await response.json() };
}
async function read() {
    const response = await fetch(base + '/themeSettings');
    return { status: response.status, cache: response.headers.get('cache-control'), data: await response.json() };
}
before(async () => {
    database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri());
    const app = express(); app.use(express.json()); app.use('/api/cms', cmsRouter);
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/api/cms`;
});
beforeEach(async () => { await cmsModel.deleteMany({}); process.env.STAFF_PERMISSIONS = ''; });
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await database?.stop(); });

test('missing settings preserve the current Christmas theme and public reads are not cached', async () => {
    const result = await read();
    assert.equal(result.status, 200); assert.equal(result.cache, 'no-store');
    assert.deepEqual(result.data, { success: true, content: DEFAULT_STOREFRONT_THEME });
    assert.equal(await cmsModel.countDocuments(), 0);
});

test('admin can activate every event exclusively and restore normal without changing other CMS configuration', async () => {
    await cmsModel.create({ name: 'siteSettings', content: { membershipPrice: 499, shippingThreshold: 699 } });
    for (const activeTheme of [...STOREFRONT_THEMES.map(theme => theme.id), 'none']) {
        const expected = { activeTheme, christmasEnabled: activeTheme === 'christmas' };
        const saved = await request({ activeTheme });
        assert.equal(saved.status, 201); assert.deepEqual(saved.data.content, expected);
        assert.deepEqual((await read()).data.content, expected);
        const stored = await cmsModel.findOne({ name: 'themeSettings' });
        assert.deepEqual(stored.content, expected); assert.equal(stored.creator.email, process.env.ADMIN_EMAIL);
    }
    assert.deepEqual((await cmsModel.findOne({ name: 'siteSettings' })).content, { membershipPrice: 499, shippingThreshold: 699 });
});

test('legacy saved settings and old admin clients retain their Christmas on/off choice', async () => {
    for (const christmasEnabled of [true, false]) {
        const expected = { activeTheme: christmasEnabled ? 'christmas' : 'none', christmasEnabled };
        await cmsModel.findOneAndUpdate({ name: 'themeSettings' }, { content: { christmasEnabled } }, { upsert: true });
        assert.deepEqual((await read()).data.content, expected);
        assert.deepEqual(resolveStorefrontTheme({ christmasEnabled }), expected);
        assert.deepEqual((await request({ christmasEnabled })).data.content, expected);
    }
});

test('malformed or extra theme values are rejected without replacing the saved switch', async () => {
    await request({ christmasEnabled: false });
    for (const content of [null, [], {}, 'false', { christmasEnabled: 'false' }, { christmasEnabled: 1 }, { christmasEnabled: true, css: 'arbitrary' }, { activeTheme: 'unknown' }, { activeTheme: true }, { activeTheme: ['holi'] }, { activeTheme: 'diwali', christmasEnabled: true }, { activeTheme: 'holi', css: 'arbitrary' }]) {
        assert.throws(() => validateStorefrontTheme(content));
        const result = await request(content); assert.equal(result.status, 400); assert.equal(result.data.success, false);
        assert.deepEqual((await read()).data.content, { activeTheme: 'none', christmasEnabled: false });
    }
});

test('only authenticated administrators or staff with CMS permission can save the switch', async () => {
    assert.equal((await request({ christmasEnabled: false }, '')).status, 401);
    const staff = adminTokenFor(process.env.STAFF_EMAILS + process.env.STAFF_PASSWORDS);
    assert.equal((await request({ christmasEnabled: false }, staff)).status, 403);
    assert.equal(await cmsModel.countDocuments({ name: 'themeSettings' }), 0);
    process.env.STAFF_PERMISSIONS = '/cms';
    assert.equal((await request({ christmasEnabled: false }, staff)).status, 201);
    assert.deepEqual((await read()).data.content, { activeTheme: 'none', christmasEnabled: false });
});
