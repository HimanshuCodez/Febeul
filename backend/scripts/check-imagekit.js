import 'dotenv/config';
import { mkdtemp, writeFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMediaStorage, imageKitSettings } from '../services/mediaStorage.js';

let directory;
try {
    imageKitSettings();
    // Probe only ImageKit, with no database writes or real product media.
    const records = new Map();
    const assets = {
        updateOne: async ({ _id }, { $set }) => { records.set(_id, { _id, ...$set }); },
        findOne: async ({ url }) => [...records.values()].find(asset => asset.url === url),
        deleteOne: async ({ _id }) => { records.delete(_id); },
    };
    const storage = createMediaStorage({ assets });
    directory = await mkdtemp(join(tmpdir(), 'febeul-imagekit-'));
    const file = join(directory, 'probe.png');
    await writeFile(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64'));
    const uploaded = await storage.upload(file, { folder: 'diagnostics' });
    let delivered = false;
    try {
        const response = await fetch(uploaded.url, { signal: AbortSignal.timeout(15000) });
        delivered = response.ok && response.headers.get('content-type')?.startsWith('image/');
        await response.body?.cancel();
    } finally { await storage.remove(uploaded.url); }
    if (!delivered) throw new Error('Delivery failed');
    console.log('ImageKit upload, image delivery and deletion succeeded. The test file was removed.');
} catch (error) {
    console.error(error?.name === 'MediaStorageError' ? error.message : 'ImageKit verification failed. Check upload, delivery and delete permissions in the ImageKit dashboard.');
    process.exitCode = 1;
} finally {
    // Only our explicitly created file and empty directory are removed.
    if (directory) { await rm(join(directory, 'probe.png'), { force: true }); await rmdir(directory); }
}
