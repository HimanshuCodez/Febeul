import ImageKit from '@imagekit/nodejs';
import { createReadStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileTypeFromFile } from 'file-type';
import mediaAssetModel from '../models/mediaAssetModel.js';

export class MediaStorageError extends Error {
    constructor(status, code, message) {
        super(message);
        this.name = 'MediaStorageError';
        this.status = status;
        this.code = code;
    }
}

export function imageKitSettings(env = process.env) {
    const privateKey = env.IMAGEKIT_PRIVATE_KEY?.trim();
    let endpoint;
    try { endpoint = new URL(env.IMAGEKIT_URL_ENDPOINT?.trim()); } catch { /* reported below */ }
    if (!privateKey || !endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        throw new MediaStorageError(503, 'MEDIA_NOT_CONFIGURED', 'ImageKit is not configured. Set IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT on the backend.');
    }
    return { privateKey, urlEndpoint: endpoint.href.replace(/\/$/, '') };
}

export function mediaStorageError(error) {
    if (error instanceof MediaStorageError) return error;
    const status = error?.status ?? error?.http_code;
    const message = String(error?.message || error?.error?.message || '');
    if (/storage.*(?:limit|exceed|full)|quota.*exceed/i.test(message)) {
        return new MediaStorageError(502, 'MEDIA_PROVIDER_QUOTA', 'Your ImageKit storage or upload allowance has been reached. Check your ImageKit usage before retrying.');
    }
    if (status === 413 || /file size too large|file too large|exceeds.*(?:size|limit)|maximum file size/i.test(message)) {
        return new MediaStorageError(413, 'MEDIA_PROVIDER_SIZE_LIMIT', 'ImageKit rejected this file because it exceeds your account upload limit. Use a smaller file or check your ImageKit plan limits.');
    }
    if (/account.*(?:disabled|suspended)|action is disabled/i.test(message)) {
        return new MediaStorageError(502, 'MEDIA_PROVIDER_DISABLED', 'ImageKit has disabled uploads for this media account. Check the account status in your ImageKit dashboard or contact ImageKit Support.');
    }
    if ([401, 403].includes(status)) {
        return new MediaStorageError(502, 'MEDIA_PROVIDER_RESTRICTED', 'ImageKit is refusing media uploads. Check the backend private key, account status and upload permissions.');
    }
    if (status === 429) return new MediaStorageError(503, 'MEDIA_PROVIDER_BUSY', 'ImageKit is receiving too many requests. Wait a moment and retry.');
    if ([408, 499, 504].includes(status) || ['ETIMEDOUT', 'ECONNABORTED'].includes(error?.code) || /timeout/i.test(error?.name || '')) {
        return new MediaStorageError(504, 'MEDIA_UPLOAD_TIMEOUT', 'The media upload timed out. Please retry with a smaller file or a stable connection.');
    }
    // Never retain the SDK error, request headers or provider response in the public error.
    return new MediaStorageError(502, 'MEDIA_UPLOAD_FAILED', 'ImageKit could not complete the media upload. Please try again.');
}

export function sendMediaError(res, error) {
    if (!(error instanceof MediaStorageError)) return false;
    res.status(error.status).json({ success: false, code: error.code, message: error.message });
    return true;
}

// Let all queued uploads finish before an error response removes Multer's files.
export async function settleMediaUploads(jobs) {
    const results = await Promise.allSettled(jobs);
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    return results.map(result => result.value);
}

let cachedClient, cachedPrivateKey;
function imageKitClient() {
    const { privateKey } = imageKitSettings();
    if (!cachedClient || cachedPrivateKey !== privateKey) {
        cachedPrivateKey = privateKey;
        // Upload retries can create duplicate files after an ambiguous timeout.
        cachedClient = new ImageKit({ privateKey, timeout: 120000, maxRetries: 0 });
    }
    return cachedClient;
}

export function isImageKitUrl(value, endpoint) {
    try {
        const base = new URL(endpoint || imageKitSettings().urlEndpoint);
        const url = new URL(value);
        const prefix = base.pathname.replace(/\/$/, '') + '/';
        return url.origin === base.origin && url.pathname.startsWith(prefix) && !url.username && !url.password;
    } catch { return false; }
}

export function createMediaStorage({ client = imageKitClient, assets = mediaAssetModel } = {}) {
    let activeUploads = 0;
    const waitingUploads = [];
    async function withUploadSlot(task) {
        if (activeUploads >= 3) await new Promise(resolve => waitingUploads.push(resolve));
        else activeUploads++;
        try { return await task(); }
        finally {
            const next = waitingUploads.shift();
            if (next) next(); else activeUploads--;
        }
    }
    async function saveUpload(file, { fileName, folder = 'uploads', timeout = 120000, sourceUrl } = {}) {
        let uploaded;
        try {
            const sdk = client();
            uploaded = await withUploadSlot(async () => {
                const input = typeof file === 'function' ? file() : file;
                try {
                    return await sdk.files.upload({
                        file: input, fileName,
                        folder: '/febeul/' + folder.replace(/^\/+|\/+$/g, ''),
                        useUniqueFileName: true,
                    }, { timeout, maxRetries: 0 });
                } finally { if (typeof file === 'function') input.destroy(); }
            });
            if (!uploaded.fileId || !uploaded.url || !isImageKitUrl(uploaded.url)) throw new Error('Invalid ImageKit upload response');
        } catch (error) {
            if (uploaded?.fileId) {
                try { await client().files.delete(uploaded.fileId); } catch { /* retain only an orphan, never a product reference */ }
            }
            throw mediaStorageError(error);
        }
        try {
            await assets.updateOne({ _id: uploaded.fileId }, { $set: {
                url: uploaded.url, filePath: uploaded.filePath, size: uploaded.size,
                ...(sourceUrl ? { sourceUrl } : {}),
            } }, { upsert: true });
        } catch {
            // A file without a persisted ID would be impossible to manage safely.
            try { await client().files.delete(uploaded.fileId); } catch { /* safe orphan; no record changed */ }
            throw new MediaStorageError(503, 'MEDIA_SAVE_FAILED', 'The uploaded media could not be saved. Please retry.');
        }
        return { url: uploaded.url, fileId: uploaded.fileId };
    }
    return {
        async upload(path, options = {}) {
            imageKitSettings();
            const type = await fileTypeFromFile(path);
            if (!type || !/^(image|video)\//.test(type.mime)) throw new MediaStorageError(400, 'INVALID_MEDIA', 'Use a valid image or video file.');
            return saveUpload(() => createReadStream(path), { ...options, fileName: randomUUID() + '.' + type.ext });
        },
        // Used only by the offline migration; routes never accept arbitrary remote URLs.
        async importCloudinary(sourceUrl) {
            const source = new URL(sourceUrl);
            if (source.protocol !== 'https:' || source.hostname !== 'res.cloudinary.com' || source.username || source.password) throw new Error('Invalid legacy media URL');
            imageKitSettings();
            const previous = await assets.findOne({ sourceUrl });
            if (previous && isImageKitUrl(previous.url)) return { url: previous.url, fileId: previous._id };
            const fileName = source.pathname.split('/').pop().replace(/[^a-zA-Z0-9._-]/g, '_') || randomUUID();
            return saveUpload(source.href, { fileName, folder: 'migrated', sourceUrl });
        },
        async remove(url) {
            // Legacy and externally hosted URLs must never trigger a delete in the new account.
            if (!isImageKitUrl(url)) return { deleted: false };
            const asset = await assets.findOne({ url });
            if (!asset) return { deleted: false };
            try { await client().files.delete(asset._id); }
            catch (error) { if (error?.status !== 404) throw mediaStorageError(error); }
            await assets.deleteOne({ _id: asset._id });
            return { deleted: true };
        },
        async usage() {
            try {
                const now = new Date();
                const end = new Date(now); end.setUTCDate(end.getUTCDate() + 1);
                const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
                const usage = await client().accounts.usage.get({ startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) }, { timeout: 10000 });
                return { provider: 'ImageKit', storageBytes: usage.mediaLibraryStorageBytes ?? null, bandwidthBytes: usage.bandwidthBytes ?? null, videoProcessingUnits: usage.videoProcessingUnitsCount ?? null };
            } catch {
                // Standard ImageKit keys do not grant account-usage access.
                return { provider: 'ImageKit', usageUnavailable: true, configured: Boolean(process.env.IMAGEKIT_PRIVATE_KEY?.trim() && process.env.IMAGEKIT_URL_ENDPOINT?.trim()) };
            }
        },
    };
}

export const mediaStorage = createMediaStorage();
