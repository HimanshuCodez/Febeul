import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  _id: String, fingerprint: String, visible: Boolean, revision: { type: Number, default: 1 },
  status: String, dueAt: Date, attempts: { type: Number, default: 0 }, lease: String, leaseUntil: Date,
  responseCode: Number, acceptedAt: Date, errorCode: String,
}, { timestamps: true });
schema.index({ status: 1, dueAt: 1, leaseUntil: 1 });
export const SearchDiscoveryUrl = mongoose.models.SearchDiscoveryUrl || mongoose.model('SearchDiscoveryUrl', schema);
const clock = new mongoose.Schema({ _id: String, lease: String, leaseUntil: Date, lastReconciledAt: Date, lastSubmittedAt: Date, lastResponseCode: Number });
export const SearchDiscoveryClock = mongoose.models.SearchDiscoveryClock || mongoose.model('SearchDiscoveryClock', clock);
