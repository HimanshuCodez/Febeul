import express from 'express'
import { installSecurity, rejectUnsafeInput } from './middleware/security.js'
import 'dotenv/config'
import connectDB from './config/mongodb.js'
import userRouter from './routes/userRoute.js'
import productRouter from './routes/productRoute.js'
import cartRouter from './routes/cartRoute.js'
import orderRouter from './routes/orderRoute.js'
import reviewRouter from './routes/reviewRoute.js'
import otpRouter from './routes/otpRoute.js'
import giftWrapRouter from './routes/giftWrapRoute.js'
import webhookRouter from './routes/webhookRoute.js' // Corrected name
import refundRouter from './routes/refundRoute.js'
import returnRouter from './routes/returnRoute.js'
import exchangeRouter from './routes/exchangeRoute.js'
import policyRouter from './routes/policyRoute.js'
import adminRouter from './routes/adminRoute.js'
import ticketRouter from './routes/ticketRoute.js';
import couponRouter from './routes/couponRoute.js';
import cmsRouter from './routes/cmsRoute.js';
import resetRouter from './routes/resetRoute.js';
import emailTemplateRouter from './routes/emailTemplateRoute.js';
import errorHandler from './middleware/errorHandler.js'
import analyticsRouter from './analytics/routes.js'
import { startCancellationRefundWorker } from './utils/cancellationRefunds.js';
import { razorpayXPayoutWebhook } from './controllers/codPayoutController.js';
import notificationRouter from './notifications/routes.js';
import { startNotificationWorker } from './notifications/worker.js';
import { startSearchDiscoveryWorker } from './searchDiscovery/worker.js';

// App Config
const app = express()
const port = process.env.PORT || 4000
connectDB().then(() => { startCancellationRefundWorker(); startNotificationWorker(); startSearchDiscoveryWorker(); })

// middlewares
// Isolated parser keeps the analytics limit from changing existing API limits.
installSecurity(app)
app.use('/api/analytics', analyticsRouter)
app.post('/api/razorpayx/webhook', express.raw({ type: 'application/json', limit: '100kb' }), razorpayXPayoutWebhook)
app.use(express.json({ limit: '100kb' }))
app.use(rejectUnsafeInput)

// api endpoints
app.use('/api/user',userRouter)
app.use('/api/notifications', notificationRouter)
app.use('/api/product',productRouter)
app.use('/api/cart',cartRouter)
app.use('/api/order',orderRouter)
app.use('/api/review',reviewRouter)
app.use('/api/otp',otpRouter)
app.use('/api/giftwrap',giftWrapRouter)
app.use('/api/tracking',webhookRouter)
app.use('/api/refund',refundRouter)
app.use('/api/return',returnRouter)
app.use('/api/exchange',exchangeRouter)
app.use('/api/policy',policyRouter)
app.use('/api/admin',adminRouter)
app.use('/api/ticket', ticketRouter);
app.use('/api/coupon', couponRouter);
app.use('/api/cms', cmsRouter);
app.use('/api/reset', resetRouter);
app.use('/api/email-template', emailTemplateRouter);

app.get('/',(req,res)=>{
    res.send("API Working")
})
app.get('/health', (req, res) => {
  res.status(200).send('OK');
});

app.use(errorHandler)

app.listen(port, ()=> console.log('Server started on PORT : '+ port))
