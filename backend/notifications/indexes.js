import * as notificationModels from './models.js';
import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import productModel from '../models/productModel.js';
import { ticketModel } from '../models/ticketModel.js';
import reviewModel from '../models/reviewModel.js';

export async function createNotificationIndexes() {
  for (const model of Object.values(notificationModels)) {
    await model.createCollection();
    await model.createIndexes();
  }
  for (const model of [orderModel, userModel, productModel, ticketModel, reviewModel]) {
    const [keys, options] = model.schema.indexes().find(([fields]) => Object.hasOwn(fields, 'notificationOutbox.0'));
    // Raw index creation avoids replaying the model's preexisting unique indexes.
    await model.collection.createIndex(keys, options);
  }
}
