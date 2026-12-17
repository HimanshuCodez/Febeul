// Only application content collections are scanned. Authentication credentials,
// notification queues and audit records are outside this migration.
export const MEDIA_COLLECTIONS = ['products', 'cms', 'giftwraps', 'reviews', 'tickets', 'orders', 'exchanges', 'users', 'coupons', 'policies', 'mailhistories'];
const legacyUrlPattern = () => /https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/(?:image|video|raw)\/(?:upload|authenticated|private)\/[^\s"'<>\\)\]}]+/g;

function visitStrings(value, callback, path = '') {
    if (typeof value === 'string') { callback(value, path); return; }
    if (Array.isArray(value)) { value.forEach((item, index) => visitStrings(item, callback, path ? `${path}.${index}` : String(index))); return; }
    if (!value || Object.getPrototypeOf(value) !== Object.prototype) return;
    for (const [key, item] of Object.entries(value)) {
        if (key === '_id' || key.startsWith('$') || key.includes('.')) continue;
        visitStrings(item, callback, path ? `${path}.${key}` : key);
    }
}

export function legacyMediaUrls(document) {
    const urls = new Set();
    visitStrings(document, value => { for (const match of value.matchAll(legacyUrlPattern())) urls.add(match[0]); });
    return urls;
}

export function mediaChanges(document, replacements) {
    const changes = [];
    visitStrings(document, (before, path) => {
        const after = before.replace(legacyUrlPattern(), url => replacements.get(url)?.url || url);
        if (before !== after) changes.push({ path, before, after });
    });
    return changes;
}

export async function migrateMedia(db, { storage, apply = false, journal = { assets: {}, failures: [], updates: [] }, persist = async () => {} } = {}) {
    const available = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(item => item.name));
    const collections = MEDIA_COLLECTIONS.filter(name => available.has(name));
    const sources = new Set();
    let documentsWithMedia = 0;
    for (const name of collections) {
        for await (const document of db.collection(name).find({})) {
            const urls = legacyMediaUrls(document);
            if (urls.size) documentsWithMedia++;
            for (const url of urls) sources.add(url);
        }
    }
    const summary = { apply, collections: collections.length, documentsWithMedia, uniqueFiles: sources.size, transferred: 0, failed: 0, updatedDocuments: 0, conflicts: 0 };
    if (!apply) return summary;
    const replacements = new Map();
    for (const sourceUrl of sources) {
        try {
            const asset = await storage.importCloudinary(sourceUrl);
            replacements.set(sourceUrl, asset);
            journal.assets[sourceUrl] = asset;
            summary.transferred++;
        } catch (error) {
            // An unavailable file retains its original URL; other transfers can proceed.
            journal.failures.push({ sourceUrl, code: error?.code || 'TRANSFER_FAILED' });
            summary.failed++;
        }
        await persist(journal);
    }
    for (const name of collections) {
        for await (const document of db.collection(name).find({})) {
            const changes = mediaChanges(document, replacements);
            if (!changes.length) continue;
            const entry = { collection: name, id: String(document._id), changes, applied: false };
            journal.updates.push(entry);
            // Write the original values to the local journal before touching the database.
            await persist(journal);
            const result = await db.collection(name).updateOne({
                _id: document._id,
                $and: changes.map(change => ({ [change.path]: change.before })),
            }, { $set: Object.fromEntries(changes.map(change => [change.path, change.after])) });
            // Guarded leaf updates preserve edits made while the migration is running.
            entry.applied = result.modifiedCount === 1;
            if (entry.applied) summary.updatedDocuments++; else summary.conflicts++;
            await persist(journal);
        }
    }
    return summary;
}
