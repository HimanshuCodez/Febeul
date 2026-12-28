// Separate-process recovery/concurrency fixture. No real provider is contacted.
import mongoose from 'mongoose';
import { schedulePromotions, runPromotionDeliveries } from '../../notifications/promotions.js';
await mongoose.connect(process.argv[2]);
try {
  const now = new Date(process.argv[4]);
  if (process.argv[3] === 'schedule') await schedulePromotions({ now, pageLimit: 1 });
  else await runPromotionDeliveries({ now, limit: 100, push: async job => {
    await mongoose.connection.collection('testproviderattempts').insertOne({ _id: job._id });
    return { status: 'accepted', acceptedAt: now };
  } });
} finally { await mongoose.disconnect(); }
