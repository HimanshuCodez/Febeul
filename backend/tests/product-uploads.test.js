import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { mediaStorage } from '../services/mediaStorage.js';
import nock from 'nock';
import productRouter from '../routes/productRoute.js';
import giftWrapRouter from '../routes/giftWrapRoute.js';
import upload from '../middleware/multer.js';
import errorHandler from '../middleware/errorHandler.js';
import productModel from '../models/productModel.js';
import userModel from '../models/userModel.js';
import giftWrapModel from '../models/giftWrapModel.js';
import orderModel from '../models/orderModel.js';
import { signToken, userToken } from '../utils/authTokens.js';
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_UPLOAD_MAX_FILES } from '../../shared/productUploads.js';
import { productDetails } from './helpers/productFixture.js';

// Real multipart parsing and MongoDB; no deployment keys or ImageKit calls.
process.env.JWT_SECRET = 'product-upload-tests-only-32-characters';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
const variationsFor = count => Array.from({ length: count }, (_, i) => ({ color: `Color ${i}`, sku: `SKU-${i}`, sizes: [{ size: 'M', price: 399, mrp: 499, stock: 10 }], images: [] }));
const bodyFor = (counts, { variations = variationsFor(counts.length), productId } = {}) => {
    const body = new FormData();
    for (const [name, value] of Object.entries({ ...productDetails, name: 'Multi-color product', description: '<p>Test listing</p>', category: 'BABYDOLL', isActive: 'true', variations: JSON.stringify(variations), ...(productId ? { productId } : {}) })) body.append(name, value);
    counts.forEach((count, v) => { for (let i = 0; i < count; i++) body.append(`variations[${v}][images]`, new Blob([png, `marker:${v}-${i}`], { type: 'image/png' }), `${v}-${i}.png`); });
    return body;
};
let database, server, base, admin, customer, staff, calls = [], temporaryPaths = [], failCloud = false;
const originalUpload = mediaStorage.upload;
const originalDestroy = mediaStorage.remove;
const adminToken = account => signToken({ id: String(account._id), version: 0 }, 'admin', '1h');
async function send(path, body, token = adminToken(admin)) {
    const response = await fetch(base + path, { method: 'POST', headers: { token }, body });
    return { status: response.status, data: await response.json() };
}

before(async () => {
    nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
    database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri());
    [admin, customer, staff] = await userModel.create([{ name: 'Editor', email: 'editor@uploads.test', role: 'admin' }, { email: 'customer@uploads.test' }, { email: 'staff@uploads.test', role: 'staff', permissions: ['/orders'] }]);
    mediaStorage.upload = async path => {
        calls.push(path);
        if (failCloud) throw new Error('Simulated upload failure');
        const marker = (await readFile(path)).toString('utf8').split('marker:').at(-1);
        return { url: `https://ik.imagekit.io/local/febeul/products/${marker}.png` };
    };
    mediaStorage.remove = async () => { throw new Error('Existing gallery should not be removed in these tests'); };
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { res.on('finish', () => temporaryPaths.push(...(req.files || []).map(file => file.path).filter(Boolean))); next(); });
    app.use('/api/product', productRouter);
    app.use('/api/giftwrap', giftWrapRouter);
    app.post('/default-upload', upload.any(), (_req, res) => res.json({ success: true }));
    app.use(errorHandler);
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => { await productModel.deleteMany({}); calls = []; temporaryPaths = []; failCloud = false; });
afterEach(async () => {
    // Response cleanup is asynchronous; verify all accepted temporary files disappear.
    for (let attempt = 0; attempt < 20; attempt++) {
        const remaining = await Promise.all(temporaryPaths.map(path => access(path).then(() => true, () => false)));
        if (!remaining.some(Boolean)) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Uploaded temporary files were not cleaned up');
});
after(async () => {
    await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await database.stop();
    mediaStorage.upload = originalUpload; mediaStorage.remove = originalDestroy; nock.enableNetConnect();
});

for (const counts of [[5, 5, 5, 5], [6, 5, 5, 5, 5]]) test(`adds ${counts.length} variations with ${counts.reduce((sum, count) => sum + count, 0)} images and preserves each gallery`, async () => {
    const result = await send('/api/product/add', bodyFor(counts));
    assert.equal(result.status, 200); assert.equal(result.data.success, true);
    const saved = await productModel.findOne(); assert.equal(saved.variations.length, counts.length);
    counts.forEach((count, v) => assert.deepEqual([...saved.variations[v].images], Array.from({ length: count }, (_, i) => `https://ik.imagekit.io/local/febeul/products/${v}-${i}.png`)));
    assert.equal(calls.length, counts.reduce((sum, count) => sum + count, 0));
    assert.equal(saved.creator.name, 'Editor');
});

test('add accepts filled prices above MRP in later variations and sizes', async () => {
    const variations = variationsFor(2);
    variations[1].sizes.push({ size: 'L', price: '499.01', mrp: '499', stock: 10 });
    const result = await send('/api/product/add', bodyFor([1, 1], { variations }));
    assert.equal(result.status, 200);
    assert.equal(result.data.success, true);
    const saved = await productModel.findOne();
    assert.equal(saved.variations[1].sizes[1].price, 499.01);
});

test('add accepts prices equal to or below MRP', async () => {
    const variations = variationsFor(1);
    variations[0].sizes = [
        { size: 'M', price: '499.99', mrp: '499.99', stock: 10 },
        { size: 'L', price: '399.50', mrp: '499.99', stock: 10 },
    ];
    const result = await send('/api/product/add', bodyFor([1], { variations }));
    assert.equal(result.status, 200);
    assert.equal(result.data.success, true);
    const saved = await productModel.findOne();
    assert.deepEqual(saved.variations[0].sizes.map(size => size.price), [499.99, 399.5]);
});

test('add and update require every product detail and reject empty rich-text descriptions before cloud operations', async () => {
    const variations = variationsFor(1);
    variations[0].images = ['https://ik.imagekit.io/local/febeul/products/existing.png'];
    const product = await productModel.create({ ...productDetails, name: 'Existing', description: 'Existing', category: 'BABYDOLL', date: Date.now(), variations });
    const snapshot = await productModel.findById(product._id).lean();
    for (const mode of ['add', 'update']) {
        for (const field of ['name', 'description', 'category', ...Object.keys(productDetails)]) {
            const body = bodyFor([1], { ...(mode === 'update' ? { variations, productId: String(product._id) } : {}) });
            body.set(field, field === 'description' ? '<p><br></p><p>&nbsp;\u200b</p>' : '   ');
            const result = await send(`/api/product/${mode}`, body);
            assert.equal(result.status, 400, `${mode}: ${field}`);
            assert.equal(result.data.success, false);
            assert.equal(result.data.errors[0].field, field);
        }
        const duplicateDescription = bodyFor([1], { ...(mode === 'update' ? { variations, productId: String(product._id) } : {}) });
        duplicateDescription.append('description', 'Unexpected second description');
        assert.equal((await send(`/api/product/${mode}`, duplicateDescription)).status, 400);
    }
    assert.equal(calls.length, 0);
    assert.equal(await productModel.countDocuments(), 1);
    assert.deepEqual(await productModel.findById(product._id).lean(), snapshot);
});

test('empty values, malformed variations and values incompatible with numeric storage are rejected before upload', async () => {
    const original = variationsFor(1); original[0].images = ['https://ik.imagekit.io/local/febeul/products/existing.png'];
    const product = await productModel.create({ ...productDetails, name: 'Existing', description: 'Existing', category: 'BABYDOLL', date: Date.now(), variations: original });
    const snapshot = await productModel.findById(product._id).lean();
    for (const mode of ['add', 'update']) {
        for (const [field, value] of [['price', 'Infinity'], ['price', ''], ['price', 'not a price'], ['mrp', 'NaN'], ['mrp', null], ['mrp', '   '], ['stock', ''], ['stock', false], ['stock', 'two']]) {
            const variations = structuredClone(original); variations[0].sizes[0][field] = value;
            const result = await send(`/api/product/${mode}`, bodyFor([1], { variations, ...(mode === 'update' ? { productId: String(product._id) } : {}) }));
            assert.equal(result.status, 400, `${mode}: ${field}=${value}`);
        }
        for (const variations of [[], null, {}, [null], [{ ...original[0], color: ' ' }], [{ ...original[0], sku: '' }],
            [{ ...original[0], sizes: [] }], [{ ...original[0], sizes: [null] }], [{ ...original[0], images: 'invalid' }]]) {
            const result = await send(`/api/product/${mode}`, bodyFor([1], { variations, ...(mode === 'update' ? { productId: String(product._id) } : {}) }));
            assert.equal(result.status, 400, `${mode}: invalid variations`);
        }
        for (const [field, value] of [['keywords', ', ,']]) {
            const body = bodyFor([1], { variations: original, ...(mode === 'update' ? { productId: String(product._id) } : {}) });
            body.set(field, value);
            assert.equal((await send(`/api/product/${mode}`, body)).status, 400, `${mode}: ${field}`);
        }
    }
    assert.equal(calls.length, 0);
    assert.deepEqual(await productModel.findById(product._id).lean(), snapshot);
});

test('add and update accept free-text details and filled numeric values without format, range or MRP rules', async () => {
    const details = { hsn: 'HSN 62A4', sleeveLength: 'Full length', itemWeight: 'Approximately 150 grams', itemDimensionsLxWxH: 'Refer to size chart', netQuantity: 'Pack of two' };
    const variations = variationsFor(1); variations[0].sizes = [
        { size: 'M', price: '125.555', mrp: '20.99', stock: '0' },
        { size: 'L', price: '1e2', mrp: '0', stock: '2.5' },
        { size: 'S', price: '0', mrp: '-1', stock: '-1' },
    ];
    const body = bodyFor([1], { variations });
    for (const [field, value] of Object.entries(details)) body.set(field, value);
    assert.equal((await send('/api/product/add', body)).data.success, true);
    const product = await productModel.findOne();
    const updating = bodyFor([0], { variations: product.variations.map(variation => variation.toObject()), productId: String(product._id) });
    for (const [field, value] of Object.entries(details)) updating.set(field, value);
    assert.equal((await send('/api/product/update', updating)).data.success, true);
    const saved = await productModel.findById(product._id);
    assert.deepEqual(saved.variations[0].sizes.map(({ price, mrp, stock }) => ({ price, mrp, stock })), [
        { price: 125.555, mrp: 20.99, stock: 0 }, { price: 100, mrp: 0, stock: 2.5 }, { price: 0, mrp: -1, stock: -1 },
    ]);
    for (const [field, value] of Object.entries(details)) assert.equal(saved[field], value);
});

test('update accepts 26 new images while retaining existing variation images', async () => {
    const variations = variationsFor(5); variations[0].images = ['https://ik.imagekit.io/local/febeul/products/existing.png'];
    const product = await productModel.create({ name: 'Existing', description: 'Existing', category: 'BABYDOLL', date: Date.now(), variations });
    const result = await send('/api/product/update', bodyFor([6, 5, 5, 5, 5], { variations, productId: String(product._id) }));
    assert.equal(result.data.success, true);
    const saved = await productModel.findById(product._id);
    assert.equal(saved.variations[0].images[0], variations[0].images[0]);
    assert.deepEqual(saved.variations.map(v => v.images.length), [7, 5, 5, 5, 5]);
    assert.equal(calls.length, 26);
});

test('removing a gallery image preserves the original asset for order history', async () => {
    const variations = variationsFor(1);
    variations[0].images = ['https://ik.imagekit.io/local/febeul/products/ordered.png', 'https://ik.imagekit.io/local/febeul/products/retained.png'];
    const product = await productModel.create({ name: 'Existing', description: 'Existing', category: 'BABYDOLL', date: Date.now(), variations });
    const changed = [{ ...variations[0], images: [variations[0].images[1]] }];
    // The provider delete mock fails if called, because past orders may still use ordered.png.
    const result = await send('/api/product/update', bodyFor([0], { variations: changed, productId: String(product._id) }));
    assert.equal(result.data.success, true);
    assert.deepEqual([...(await productModel.findById(product._id)).variations[0].images], changed[0].images);
});

test('gift wrap deletion retains order-history images and removes only unused media', async () => {
    const orderedImage = 'https://ik.imagekit.io/local/febeul/giftwraps/ordered.png';
    const unusedImage = 'https://ik.imagekit.io/local/febeul/giftwraps/unused.png';
    const wraps = await giftWrapModel.create([{ name: 'Ordered', price: 10, image: orderedImage }, { name: 'Unused', price: 10, image: unusedImage }]);
    const order = await orderModel.collection.insertOne({ giftWrap: { image: orderedImage } });
    const original = mediaStorage.remove; const removed = [];
    mediaStorage.remove = async url => { removed.push(url); return { deleted: true }; };
    try {
        for (const wrap of wraps) {
            const response = await fetch(base + '/api/giftwrap/remove', { method: 'POST', headers: { token: adminToken(admin), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: String(wrap._id) }) });
            assert.equal((await response.json()).success, true);
            assert.equal(await giftWrapModel.findById(wrap._id), null);
        }
        assert.deepEqual(removed, [unusedImage]);
        assert.equal((await orderModel.collection.findOne({ _id: order.insertedId })).giftWrap.image, orderedImage);
    } finally {
        mediaStorage.remove = original;
        await giftWrapModel.deleteMany({ _id: { $in: wraps.map(wrap => wrap._id) } });
        await orderModel.collection.deleteOne({ _id: order.insertedId });
    }
});

test('update persists interleaved existing and new images, then supports reordering without uploading again', async () => {
    const variations = variationsFor(2);
    const oldImages = [1, 2, 3, 4].map(index => `https://ik.imagekit.io/local/febeul/products/existing-${index}.png`);
    variations[0].images = oldImages;
    variations[1].images = ['https://ik.imagekit.io/local/febeul/products/other.png'];
    const product = await productModel.create({ name: 'Existing', description: 'Existing', category: 'BABYDOLL', date: Date.now(), variations });
    variations[0].images = [oldImages[2], oldImages[0], oldImages[1], oldImages[3]];
    variations[0].imageOrder = [4, 0, 1, 5, 2, 3];
    const result = await send('/api/product/update', bodyFor([2, 0], { variations, productId: String(product._id) }));
    assert.equal(result.data.success, true);
    const expected = ['https://ik.imagekit.io/local/febeul/products/0-0.png', oldImages[2], oldImages[0], 'https://ik.imagekit.io/local/febeul/products/0-1.png', oldImages[1], oldImages[3]];
    let saved = await productModel.findById(product._id);
    assert.deepEqual([...saved.variations[0].images], expected);
    assert.deepEqual([...saved.variations[1].images], variations[1].images);
    assert.equal(calls.length, 2);

    const reordered = saved.variations.map(variation => variation.toObject());
    reordered[0].images = [...expected.slice(1), expected[0]];
    reordered[0].imageOrder = [0, 1, 2, 3, 4, 5];
    const second = await send('/api/product/update', bodyFor([0, 0], { variations: reordered, productId: String(product._id) }));
    assert.equal(second.data.success, true);
    saved = await productModel.findById(product._id);
    assert.deepEqual([...saved.variations[0].images], reordered[0].images);
    assert.equal(calls.length, 2);
});

test('invalid image orders never change the saved gallery or upload or delete images', async () => {
    const variations = variationsFor(1);
    variations[0].images = ['https://ik.imagekit.io/local/febeul/products/existing.png'];
    const product = await productModel.create({ name: 'Existing', description: 'Existing', category: 'BABYDOLL', date: Date.now(), variations });
    for (const imageOrder of [null, [], [0], [0, 0], [0, 2], [-1, 0], ['0', 1]]) {
        const result = await send('/api/product/update', bodyFor([1], { variations: [{ ...variations[0], imageOrder }], productId: String(product._id) }));
        assert.equal(result.status, 400);
        assert.match(result.data.message, /Invalid image order/);
        assert.deepEqual([...(await productModel.findById(product._id)).variations[0].images], variations[0].images);
    }
    assert.equal(calls.length, 0);
});

test('product uploads accept the 60-file boundary but reject 61 before contacting ImageKit', async () => {
    assert.equal((await send('/api/product/add', bodyFor([PRODUCT_UPLOAD_MAX_FILES]))).data.success, true);
    calls = [];
    const result = await send('/api/product/add', bodyFor([PRODUCT_UPLOAD_MAX_FILES + 1]));
    assert.equal(result.status, 400); assert.match(result.data.message, /60 new images/);
    assert.equal(calls.length, 0); assert.equal(await productModel.countDocuments(), 1);
});

test('other upload endpoints keep the original 12-file limit', async () => {
    const result = await send('/default-upload', bodyFor([13]));
    assert.equal(result.status, 400); assert.equal(calls.length, 0);
});

test('invalid formats, disguised HTML and unexpected file fields are rejected', async () => {
    for (const [field, type, bytes] of [['variations[0][images]', 'image/png', '<html>not an image</html>'], ['variations[0][images]', 'video/mp4', png], ['wrongField', 'image/png', png]]) {
        const body = bodyFor([0]); body.append(field, new Blob([bytes], { type }), 'test.png');
        const result = await send('/api/product/add', body);
        assert.equal(result.status, 400); assert.notEqual(result.data.message, 'Unable to complete request.');
    }
    assert.equal(calls.length, 0); assert.equal(await productModel.countDocuments(), 0);
});

test('oversize images return a clear 413 error before any cloud upload', async () => {
    const body = bodyFor([0]); body.append('variations[0][images]', new Blob([png, Buffer.alloc(PRODUCT_IMAGE_MAX_BYTES)], { type: 'image/png' }), 'too-large.png');
    const result = await send('/api/product/add', body);
    assert.equal(result.status, 413); assert.match(result.data.message, /5 MB/); assert.equal(calls.length, 0);
});

test('add and update still require admin or the appropriate staff permission', async () => {
    for (const path of ['/api/product/add', '/api/product/update']) {
        for (const [token, status] of [['', 401], [userToken(customer), 401], [adminToken(staff), 403]]) assert.equal((await send(path, bodyFor([13]), token)).status, status);
    }
    assert.equal(calls.length, 0); assert.equal(temporaryPaths.length, 0);
});

test('temporary files are removed when the cloud provider rejects the product upload', async () => {
    failCloud = true;
    const result = await send('/api/product/add', bodyFor([2]));
    assert.equal(result.data.success, false); assert.equal(await productModel.countDocuments(), 0);
    assert.equal(temporaryPaths.length, 2);
});
