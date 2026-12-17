import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ImageKit from '@imagekit/nodejs';
import nock from 'nock';
import { createMediaStorage, imageKitSettings, isImageKitUrl, settleMediaUploads } from '../services/mediaStorage.js';

const endpoint = 'https://ik.imagekit.io/media-test';
const privateKey = 'private_local_test_only';
const gif = Buffer.from('47494638396102000100800000ff00000000ff21ff0b4e45545343415045322e30030100000021f90400320000002c0000000002000100000202040a0021f90400320000002c00000000020001000002024c0a003b', 'hex');
const mp4 = Buffer.from('000000206674797069736f6d0000020069736f6d69736f32617663316d70343100000000', 'hex');
let directory, records, storage;
const sdk = new ImageKit({ privateKey, maxRetries: 0 });
const uploaded = (name = 'animation.gif', id = 'opaque-file-id') => ({ fileId: id, url: `${endpoint}/febeul/cms/${name}`, filePath: `/febeul/cms/${name}`, size: gif.length });
const uploadScope = () => nock('https://upload.imagekit.io', { reqheaders: { authorization: 'Basic ' + Buffer.from(privateKey + ':' + sdk.password).toString('base64') } });
const assetStore = () => ({
    updateOne: async ({ _id }, { $set }) => { records.set(_id, { _id, ...$set }); },
    findOne: async query => [...records.values()].find(asset => Object.entries(query).every(([key, value]) => asset[key] === value)),
    deleteOne: async ({ _id }) => { records.delete(_id); },
});

before(async () => {
    directory = await mkdtemp(join(tmpdir(), 'imagekit-unit-'));
    await writeFile(join(directory, 'animation'), gif);
    await writeFile(join(directory, 'video'), mp4);
    nock.disableNetConnect();
});
beforeEach(() => {
    nock.cleanAll(); records = new Map();
    process.env.IMAGEKIT_PRIVATE_KEY = privateKey;
    process.env.IMAGEKIT_URL_ENDPOINT = endpoint;
    storage = createMediaStorage({ client: () => sdk, assets: assetStore() });
});
after(async () => {
    nock.cleanAll(); nock.enableNetConnect();
    await unlink(join(directory, 'animation')); await unlink(join(directory, 'video')); await rmdir(directory);
});

test('missing/invalid backend configuration fails safely before any upload', async () => {
    for (const env of [{}, { IMAGEKIT_PRIVATE_KEY: privateKey }, { IMAGEKIT_PRIVATE_KEY: privateKey, IMAGEKIT_URL_ENDPOINT: 'http://ik.imagekit.io/test' }, { IMAGEKIT_PRIVATE_KEY: privateKey, IMAGEKIT_URL_ENDPOINT: 'https://secret@ik.imagekit.io/test' }]) {
        assert.throws(() => imageKitSettings(env), error => error.status === 503 && error.code === 'MEDIA_NOT_CONFIGURED' && !error.message.includes(privateKey));
    }
    delete process.env.IMAGEKIT_PRIVATE_KEY;
    await assert.rejects(storage.upload(join(directory, 'animation')), { code: 'MEDIA_NOT_CONFIGURED' });
});

test('real SDK uploads an extensionless animated GIF unchanged and stores its opaque file ID', async () => {
    let received;
    const scope = uploadScope().post('/api/v1/files/upload', body => { received = body; return true; }).reply(200, uploaded());
    const result = await storage.upload(join(directory, 'animation'), { folder: 'cms' });
    assert.deepEqual(result, { url: uploaded().url, fileId: 'opaque-file-id' });
    const bytes = Buffer.isBuffer(received) ? received : Buffer.from(received, /^[0-9a-f]+$/i.test(received) ? 'hex' : 'utf8');
    assert.ok(bytes.includes(gif), 'Original GIF frames must remain in the multipart upload');
    assert.match(bytes.toString(), /name="fileName"[\s\S]*?\.gif/);
    assert.match(bytes.toString(), /\/febeul\/cms/);
    assert.equal(bytes.includes(Buffer.from('transformation')), false);
    assert.equal(records.get('opaque-file-id').url, result.url);
    scope.done();
});

test('real SDK uploads video with the detected MP4 extension', async () => {
    const scope = uploadScope().post('/api/v1/files/upload', body => String(body).includes('.mp4')).reply(200, uploaded('video.mp4', 'video-file-id'));
    const result = await storage.upload(join(directory, 'video'), { folder: 'cms' });
    assert.equal(result.fileId, 'video-file-id'); scope.done();
});

for (const [status, message, expectedStatus, code] of [
    [401, 'private-api-secret', 502, 'MEDIA_PROVIDER_RESTRICTED'],
    [403, 'Your account is disabled private-api-secret', 502, 'MEDIA_PROVIDER_DISABLED'],
    [403, 'Storage limit exceeded private-api-secret', 502, 'MEDIA_PROVIDER_QUOTA'],
    [400, 'File size too large private-api-secret', 413, 'MEDIA_PROVIDER_SIZE_LIMIT'],
    [429, 'private-api-secret', 503, 'MEDIA_PROVIDER_BUSY'],
    [504, 'private-api-secret', 504, 'MEDIA_UPLOAD_TIMEOUT'],
    [500, 'private-api-secret', 502, 'MEDIA_UPLOAD_FAILED'],
]) test(`ImageKit ${status} is reported safely as ${code}, preserving the admin session`, async () => {
    const scope = uploadScope().post('/api/v1/files/upload').reply(status, { message });
    await assert.rejects(storage.upload(join(directory, 'animation')), error => {
        assert.equal(error.status, expectedStatus); assert.equal(error.code, code);
        assert.equal(JSON.stringify(error).includes(privateKey), false);
        assert.equal(error.message.includes('private-api-secret'), false);
        assert.equal(error.cause, undefined); return true;
    });
    assert.equal(records.size, 0); scope.done();
});

test('an upload whose file ID cannot be persisted is removed instead of returning an unmanaged URL', async () => {
    const scope = uploadScope().post('/api/v1/files/upload').reply(200, uploaded());
    const deletion = nock('https://api.imagekit.io').delete('/v1/files/opaque-file-id').reply(204);
    const brokenStore = { ...assetStore(), updateOne: async () => { throw new Error('database unavailable'); } };
    const failing = createMediaStorage({ client: () => sdk, assets: brokenStore });
    await assert.rejects(failing.upload(join(directory, 'animation')), { code: 'MEDIA_SAVE_FAILED' });
    scope.done(); deletion.done();
});

test('a mismatched delivery endpoint never saves a broken URL and cleans up the new asset', async () => {
    const scope = uploadScope().post('/api/v1/files/upload').reply(200, { ...uploaded(), url: 'https://ik.imagekit.io/another-account/file.gif' });
    const deletion = nock('https://api.imagekit.io').delete('/v1/files/opaque-file-id').reply(204);
    await assert.rejects(storage.upload(join(directory, 'animation')), { code: 'MEDIA_UPLOAD_FAILED' });
    assert.equal(records.size, 0); scope.done(); deletion.done();
});

test('large galleries use at most three upload streams and drain queued work before reporting failure', async () => {
    let active = 0, maximum = 0, completed = 0;
    const queued = createMediaStorage({ assets: assetStore(), client: () => ({ files: { upload: async ({ file }) => {
        active++; maximum = Math.max(maximum, active);
        try {
            for await (const chunk of file) assert.ok(chunk.length > 0);
            await new Promise(resolve => setTimeout(resolve, 10));
            const number = ++completed;
            if (number === 1) throw { status: 403, message: 'Storage limit exceeded' };
            return uploaded('file-' + number + '.gif', 'opaque-' + number);
        } finally { active--; }
    } } }) });
    await assert.rejects(settleMediaUploads(Array.from({ length: 12 }, () => queued.upload(join(directory, 'animation')))), { code: 'MEDIA_PROVIDER_QUOTA' });
    assert.equal(completed, 12); assert.equal(active, 0); assert.equal(maximum, 3);
});

test('deletion uses the recorded ImageKit ID and ignores Cloudinary, external and lookalike URLs', async () => {
    records.set('opaque-file-id', { _id: 'opaque-file-id', url: uploaded().url });
    const deletion = nock('https://api.imagekit.io').delete('/v1/files/opaque-file-id').reply(204);
    assert.deepEqual(await storage.remove(uploaded().url), { deleted: true });
    assert.equal(records.size, 0); deletion.done();
    for (const url of ['https://res.cloudinary.com/old/image/upload/banner.gif', 'https://ik.imagekit.io/other/banner.gif', 'https://ik.imagekit.io/media-test-attacker/file.gif', 'https://example.com/file.gif']) {
        assert.deepEqual(await storage.remove(url), { deleted: false });
    }
    assert.equal(isImageKitUrl(endpoint + '/febeul/cms/file.gif'), true);
});

test('legacy imports are resumable and use URLs only from the Cloudinary delivery host', async () => {
    const source = 'https://res.cloudinary.com/legacy/image/upload/v1/animation.gif';
    const scope = uploadScope().post('/api/v1/files/upload', body => String(body).includes(source)).reply(200, uploaded());
    const first = await storage.importCloudinary(source);
    assert.deepEqual(await storage.importCloudinary(source), first);
    assert.equal(records.get(first.fileId).sourceUrl, source); scope.done();
    for (const url of ['http://res.cloudinary.com/legacy/image/upload/file.gif', 'https://example.com/file.gif', 'https://res.cloudinary.com.attacker.test/file.gif']) {
        await assert.rejects(storage.importCloudinary(url), /Invalid legacy media URL/);
    }
});

test('account usage maps ImageKit values and unavailable permission never invents zero usage', async () => {
    const scope = nock('https://api.imagekit.io').get('/v1/accounts/usage').query(true).reply(200, { bandwidthBytes: 1234, mediaLibraryStorageBytes: 5678, videoProcessingUnitsCount: 12 });
    assert.deepEqual(await storage.usage(), { provider: 'ImageKit', storageBytes: 5678, bandwidthBytes: 1234, videoProcessingUnits: 12 }); scope.done();
    const denied = nock('https://api.imagekit.io').get('/v1/accounts/usage').query(true).reply(403, { message: 'no usage permission' });
    const unavailable = await storage.usage();
    assert.equal(unavailable.usageUnavailable, true); assert.equal(unavailable.storageBytes, undefined); denied.done();
});
