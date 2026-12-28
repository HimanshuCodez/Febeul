import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import express from 'express';
import policyRouter from '../routes/policyRoute.js';
import policyModel from '../models/policyModel.js';
import { mediaStorage } from '../services/mediaStorage.js';
import errorHandler from '../middleware/errorHandler.js';
import { adminTokenFor } from './helpers/auth.js';

Object.assign(process.env, { JWT_SECRET: 'local-policy-image-test-only', ADMIN_EMAIL: 'admin@policy.test', ADMIN_PASSWORD: 'local-only', STAFF_EMAIL: 'staff@policy.test', STAFF_PASSWORD: 'local-staff' });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
const gif = Buffer.from('47494638396102000100800000ff00000000ff21ff0b4e45545343415045322e30030100000021f90400320000002c0000000002000100000202040a0021f90400320000002c00000000020001000002024c0a003b', 'hex');
const imageUrl = 'https://ik.imagekit.io/local-test/policy-image.png';
const adminToken = () => adminTokenFor(process.env.ADMIN_EMAIL + process.env.ADMIN_PASSWORD);
let server, base, records, uploaded, files, mocks;
before(async () => {
  mocks = [
    mock.method(mediaStorage, 'upload', async () => { uploaded++; return { url: imageUrl }; }),
    mock.method(policyModel, 'findOneAndUpdate', async ({ policyName }, update) => { records.set(policyName, structuredClone({ policyName, ...update })); return records.get(policyName); }),
    mock.method(policyModel, 'findOne', async ({ policyName }) => records.get(policyName)),
  ];
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { res.on('finish', () => { if (req.file?.path) files.push(req.file.path); }); next(); });
  app.use('/api/policy', policyRouter); app.use(errorHandler);
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(() => { records = new Map(); uploaded = 0; files = []; process.env.STAFF_PERMISSIONS = '/policy-update'; });
afterEach(async () => {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (!(await Promise.all(files.map(file => access(file).then(() => true, () => false)))).some(Boolean)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Temporary policy upload files must be removed.');
});
after(async () => { await new Promise(resolve => server.close(resolve)); for (const entry of mocks) entry.mock.restore(); });
async function upload({ token = adminToken(), bytes = png, type = 'image/png' } = {}) {
  const body = new FormData(); body.append('image', new Blob([bytes], { type }), 'policy-image');
  const response = await fetch(base + '/api/policy/upload', { method: 'POST', headers: { token }, body });
  return { status: response.status, data: await response.json() };
}
async function save(content) {
  const response = await fetch(base + '/api/policy', { method: 'POST', headers: { token: adminToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ policyName: 'ReturnRefund', pageTitle: 'Return & Refund', content }) });
  return { status: response.status, data: await response.json() };
}

test('uploaded policy images, descriptions, captions and existing text survive save and public reads', async () => {
  assert.deepEqual(await upload(), { status: 200, data: { success: true, imageUrl } });
  const content = [{ title: 'Return steps', content: [{ type: 'paragraph', text: 'Keep the original label.' }, { type: 'image', src: imageUrl, alt: 'Where to find the label', caption: 'Example label' }, { type: 'list', items: ['First step', 'Second step'] }] }];
  assert.equal((await save(content)).status, 201);
  const response = await fetch(base + '/api/policy/ReturnRefund');
  assert.equal(response.status, 200); assert.deepEqual((await response.json()).content, content);
  assert.equal(uploaded, 1);
});

test('policy editors can upload without CMS permission; unrelated staff and anonymous requests cannot', async () => {
  const token = adminTokenFor(process.env.STAFF_EMAIL + process.env.STAFF_PASSWORD);
  assert.equal((await upload({ token })).status, 200);
  process.env.STAFF_PERMISSIONS = '/cms';
  assert.equal((await upload({ token })).status, 403);
  assert.equal((await upload({ token: '' })).status, 401);
  assert.equal(uploaded, 1);
});

test('policy uploads allow GIFs but reject disguised images and videos before calling storage', async () => {
  assert.equal((await upload({ bytes: gif, type: 'image/gif' })).status, 200);
  for (const input of [{ bytes: Buffer.from('<html>invalid</html>') }, { type: 'image/jpeg' }, { bytes: Buffer.from('000000206674797069736f6d0000020069736f6d69736f32617663316d70343100000000', 'hex'), type: 'video/mp4' }]) assert.equal((await upload(input)).status, 400);
  assert.equal(uploaded, 1);
});

test('unsafe or unfinished image blocks cannot replace the saved document', async () => {
  const original = [{ title: 'Existing content', content: [{ type: 'paragraph', text: 'Original text' }] }];
  await save(original);
  for (const src of ['', 'javascript:alert(1)', 'data:image/svg+xml,<svg/>', '//untrusted.test/picture.png', '/\\untrusted.test/picture.png']) {
    assert.equal((await save([{ title: 'Image', content: [{ type: 'image', src }] }])).status, 400);
    assert.deepEqual(records.get('ReturnRefund').content, original);
  }
  assert.equal((await save([{ title: 'Image', content: [{ type: 'image', src: '/logo.jpg', caption: {} }] }])).status, 400);
  assert.equal((await save([{ title: 'Image', content: [{ type: 'image', src: '/logo.jpg' }] }])).status, 201);
});
