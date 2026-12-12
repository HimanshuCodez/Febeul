import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/mongodb.js';
const indexesOnly = process.argv.includes('--indexes');
if (indexesOnly) {
  // Set these before loading models so connection startup cannot build unrelated
  // legacy indexes in parallel with the notification migration.
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
}
await Promise.all([
  import('../models/userModel.js'), import('../models/orderModel.js'),
  import('../models/productModel.js'), import('../models/ticketModel.js'),
  import('../models/reviewModel.js'), import('./models.js'),
]);
await connectDB();
if (mongoose.connection.readyState !== 1) throw new Error('Database connection required');
if (indexesOnly) {
  try {
    const { createNotificationIndexes } = await import('./indexes.js');
    await createNotificationIndexes();
    console.log('Additive notification indexes created.');
  } finally { await mongoose.disconnect(); }
} else {
  const { notificationTick } = await import('./worker.js');
  if (process.argv.includes('--once')) {
    try { await notificationTick(); } finally { await mongoose.disconnect(); }
  } else {
    await notificationTick(); setInterval(() => void notificationTick(), 30000);
    const stop = async () => { await mongoose.disconnect(); process.exit(0); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
  }
}
