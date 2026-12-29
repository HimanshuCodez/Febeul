import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/mongodb.js';
mongoose.set('autoIndex', false); mongoose.set('autoCreate', false);
const models = await import('./models.js');
await connectDB();
try {
  if (mongoose.connection.readyState !== 1) throw new Error('Database connection required');
  if (process.argv.includes('--indexes')) {
    for (const model of Object.values(models)) { await model.createCollection(); await model.createIndexes(); }
    console.log('Additive search discovery indexes created.');
  } else if (process.argv.includes('--status')) {
    const [statuses, clocks] = await Promise.all([models.SearchDiscoveryUrl.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]), models.SearchDiscoveryClock.find({}).select('-_id lastReconciledAt lastSubmittedAt lastResponseCode').lean()]);
    console.log(JSON.stringify({ statuses, clocks }));
  } else {
    if (process.argv.includes('--retry-failed')) await models.SearchDiscoveryUrl.updateMany({ status: 'failed' }, { $set: { status: 'pending', attempts: 0, dueAt: new Date() }, $unset: { lease: '', leaseUntil: '' } });
    const { searchDiscoveryTick } = await import('./worker.js'); await searchDiscoveryTick();
  }
} finally { await mongoose.disconnect(); }
