import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/mongodb.js';
import '../models/userModel.js';
import '../models/orderModel.js';
import '../models/productModel.js';
import '../models/ticketModel.js';
import '../models/reviewModel.js';
import * as models from './models.js';
import { notificationTick } from './worker.js';
await connectDB();
if (mongoose.connection.readyState !== 1) throw new Error('Database connection required');
if (process.argv.includes('--indexes')) {
  for (const model of Object.values(models)) await model.createIndexes();
  for (const name of ['order', 'user', 'product', 'ticket', 'review']) await mongoose.models[name].createIndexes();
  console.log('Additive notification indexes created.'); await mongoose.disconnect();
} else if (process.argv.includes('--once')) { await notificationTick(); await mongoose.disconnect(); }
else {
  await notificationTick(); setInterval(() => void notificationTick(), 30000);
  const stop = async () => { await mongoose.disconnect(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
