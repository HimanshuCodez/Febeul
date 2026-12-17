import mongoose from 'mongoose';

// Keep ImageKit's opaque file ID: it cannot be reconstructed from a delivery URL.
const mediaAssetSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    url: { type: String, required: true, index: true },
    filePath: String,
    size: Number,
    sourceUrl: { type: String, index: true },
}, { timestamps: true });

export default mongoose.models.mediaAsset || mongoose.model('mediaAsset', mediaAssetSchema);
