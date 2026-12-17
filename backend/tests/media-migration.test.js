import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { legacyMediaUrls, mediaChanges, migrateMedia } from '../utils/mediaMigration.js';

const image = 'https://res.cloudinary.com/legacy/image/upload/v1/product.jpg';
const video = 'https://res.cloudinary.com/legacy/video/upload/v1/hero.mp4';
const missing = 'https://res.cloudinary.com/legacy/image/upload/v1/unavailable.jpg';
const target = url => ({ url: `https://ik.imagekit.io/test/febeul/migrated/${url.split('/').pop()}`, fileId: 'opaque-' + url.split('/').pop() });

test('finds nested galleries and rich-text URLs without changing dates, IDs or unrelated media', () => {
    const date = new Date(); const id = new mongoose.Types.ObjectId();
    const doc = { _id: id, createdAt: date, variations: [{ images: [image, image] }], content: `<img src="${image}"><video src='${video}'></video>`, other: 'https://example.com/image.jpg', falseHost: 'https://res.cloudinary.com.evil.test/image/upload/x.jpg' };
    assert.deepEqual([...legacyMediaUrls(doc)], [image, video]);
    const changes = mediaChanges(doc, new Map([[image, target(image)]]));
    assert.deepEqual(changes.map(change => change.path), ['variations.0.images.0', 'variations.0.images.1', 'content']);
    assert.equal(changes[2].after, `<img src="${target(image).url}"><video src='${video}'></video>`);
    assert.equal(doc.createdAt, date); assert.equal(doc._id, id); assert.equal(doc.variations[0].images[0], image);
});

test('inventory is read-only; apply deduplicates media, preserves unavailable files and safely resumes', async () => {
    const server = await MongoMemoryServer.create();
    const client = new mongoose.mongo.MongoClient(server.getUri());
    try {
        await client.connect(); const db = client.db('media-migration');
        const id = new mongoose.Types.ObjectId(); const date = new Date();
        await db.collection('products').insertOne({ _id: id, date, stock: 10, variations: [{ images: [image, missing] }], description: `<img src="${image}">` });
        await db.collection('orders').insertOne({ items: [{ image }], orderStatus: 'Delivered', payment: true, refundAmount: 123 });
        await db.collection('cms').insertOne({ content: { video } });
        await db.collection('users').insertOne({ email: 'local@test.example', password: 'preserve-me', profilePhoto: image });
        await db.collection('notificationoutboxes').insertOne({ image });
        const calls = []; const imported = new Map();
        const storage = { importCloudinary: async url => {
            if (url === missing) throw Object.assign(new Error('source unavailable'), { code: 'SOURCE_UNAVAILABLE' });
            if (!imported.has(url)) { calls.push(url); imported.set(url, target(url)); }
            return imported.get(url);
        } };
        const before = await db.collection('products').findOne({ _id: id });
        const inventory = await migrateMedia(db, { storage });
        assert.equal(inventory.uniqueFiles, 3); assert.equal(inventory.documentsWithMedia, 4);
        assert.equal(calls.length, 0); assert.deepEqual(await db.collection('products').findOne({ _id: id }), before);
        const journal = { assets: {}, failures: [], updates: [] };
        const summary = await migrateMedia(db, { apply: true, storage, journal, persist: async data => {
            for (const entry of data.updates.filter(item => !item.applied)) assert.ok(entry.changes.every(change => change.before.includes('res.cloudinary.com')));
        } });
        assert.equal(summary.transferred, 2); assert.equal(summary.failed, 1); assert.equal(summary.updatedDocuments, 4);
        assert.deepEqual(calls.sort(), [image, video].sort());
        const product = await db.collection('products').findOne({ _id: id });
        assert.deepEqual(product.variations[0].images, [target(image).url, missing]);
        assert.equal(product.stock, 10); assert.deepEqual(product.date, date);
        const order = await db.collection('orders').findOne({});
        assert.equal(order.items[0].image, target(image).url); assert.equal(order.orderStatus, 'Delivered'); assert.equal(order.refundAmount, 123); assert.equal(order.payment, true);
        assert.equal((await db.collection('users').findOne({})).password, 'preserve-me');
        assert.equal((await db.collection('notificationoutboxes').findOne({})).image, image);
        assert.equal(journal.updates.length, 4); assert.equal(journal.failures[0].sourceUrl, missing);
        const resumed = await migrateMedia(db, { apply: true, storage });
        assert.equal(resumed.updatedDocuments, 0); assert.equal(resumed.failed, 1); assert.equal(calls.length, 2);
    } finally { await client.close(); await server.stop(); }
});

test('concurrent gallery edits are guarded while unrelated updates remain intact', async () => {
    const server = await MongoMemoryServer.create();
    const client = new mongoose.mongo.MongoClient(server.getUri());
    try {
        await client.connect(); const db = client.db('media-migration');
        const first = await db.collection('products').insertOne({ image, stock: 1 });
        const second = await db.collection('products').insertOne({ image, stock: 1 });
        let edited = false;
        const result = await migrateMedia(db, { apply: true, storage: { importCloudinary: async () => target(image) }, persist: async journal => {
            if (!edited && journal.updates.length === 1) {
                edited = true;
                await db.collection('products').updateOne({ _id: first.insertedId }, { $set: { image: 'https://example.com/admin-new.jpg' } });
                await db.collection('products').updateOne({ _id: second.insertedId }, { $set: { stock: 99 } });
            }
        } });
        assert.equal(result.conflicts, 1); assert.equal(result.updatedDocuments, 1);
        assert.equal((await db.collection('products').findOne({ _id: first.insertedId })).image, 'https://example.com/admin-new.jpg');
        const saved = await db.collection('products').findOne({ _id: second.insertedId });
        assert.equal(saved.stock, 99); assert.equal(saved.image, target(image).url);
    } finally { await client.close(); await server.stop(); }
});
