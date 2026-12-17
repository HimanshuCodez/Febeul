import 'dotenv/config';
import mongoose from 'mongoose';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createMediaStorage, imageKitSettings } from '../services/mediaStorage.js';
import { migrateMedia } from '../utils/mediaMigration.js';

const args = process.argv.slice(2);
if (args.some(arg => arg !== '--apply')) {
    console.error('Usage: npm run media:migrate [-- --apply]. Without --apply, only a read-only inventory runs.');
    process.exit(1);
}
let client;
try {
    const apply = args.includes('--apply');
    if (!process.env.MONGODB_URI?.trim()) throw new Error('Set MONGODB_URI in backend/.env.');
    if (apply) imageKitSettings();
    // Match the running application's database selection, including legacy URI options.
    // Native driver avoids Mongoose auto-indexing and notification/order middleware.
    client = new mongoose.mongo.MongoClient(`${process.env.MONGODB_URI}/e-commerce`, { serverSelectionTimeoutMS: 15000 });
    await client.connect();
    const db = client.db();
    const storage = createMediaStorage({ assets: db.collection('mediaassets') });
    const journal = { version: 1, database: db.databaseName, startedAt: new Date().toISOString(), assets: {}, failures: [], updates: [] };
    const report = resolve('.security-build', `imagekit-migration-${Date.now()}.json`);
    const persist = async data => {
        await mkdir(dirname(report), { recursive: true });
        await writeFile(report + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 });
        await rename(report + '.tmp', report);
    };
    const summary = await migrateMedia(db, { storage, apply, journal, persist });
    if (apply) { journal.summary = summary; await persist(journal); }
    console.log(JSON.stringify({ database: db.databaseName, ...summary, ...(apply ? { report } : {}) }, null, 2));
    if (!apply) console.log('Inventory only. No files uploaded or database records changed. Run npm run media:migrate -- --apply after configuring ImageKit.');
    if (summary.failed) console.log('Some Cloudinary files could not be transferred. Their references were retained. Recover the originals and re-upload them, then retry.');
    if (summary.failed || summary.conflicts) process.exitCode = 2;
} catch (error) {
    // Never print connection strings, keys, provider request objects or database documents.
    console.error(error?.name === 'MediaStorageError' ? error.message : 'Media migration failed. Check database access and the ImageKit configuration. No unavailable media references are replaced.');
    process.exitCode = 1;
} finally { await client?.close(); }
