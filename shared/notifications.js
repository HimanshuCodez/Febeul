// Copy is deliberately neutral: no product, address, bank or payment details.
const customer = (category, title, body, channels, template) => ({ audience: 'customer', category, title, body, channels: ['bell', ...channels], template, priority: 'medium' });
const admin = (category, title, body, channels = ['push'], priority = 'high', permission) => ({ audience: 'admin', category, title, body, channels: ['bell', ...channels], priority, permission });
export const NOTIFICATION_CATALOG = {
  'marketing.automated': { audience: 'customer', category: 'marketing', channels: ['push'], priority: 'low', marketing: true },
  'account.signup': customer('account', 'Welcome to Febeul', 'Your account is ready.', ['email'], 'welcome'),
  'account.profile': customer('account', 'Account updated', 'Your account details were updated.', ['email']),
  'account.address': customer('account', 'Address updated', 'Your saved addresses were updated.', ['email']),
  'order.placed': customer('orders', 'Order received', 'View your order for confirmation and payment status.', ['push', 'email'], 'order-confirmation'),
  'payment.succeeded': customer('orders', 'Payment confirmed', 'Your payment has been confirmed. View your order for details.', ['push', 'email'], 'order-confirmation'),
  'payment.failed': customer('orders', 'Payment update', 'Your payment could not be completed. View your order before trying again.', ['push', 'email']),
  'order.cancelled': customer('orders', 'Order cancelled', 'Your order has been cancelled. Follow any refund updates in your order.', ['push', 'email'], 'order-cancelled'),
  'shipping.packed': customer('shipping', 'Preparing your order', 'Your parcel is being prepared for courier collection.', ['push', 'email']),
  'shipping.dispatched': customer('shipping', 'Order dispatched', 'Your parcel has been collected by the courier.', ['push', 'email'], 'order-shipped'),
  'shipping.transit': customer('shipping', 'Tracking update', 'Your parcel is on its way. View tracking for the latest milestone.', []),
  'shipping.out': customer('shipping', 'Out for delivery', 'Your parcel is out for delivery.', ['push']),
  'shipping.failed': customer('shipping', 'Delivery update', 'Delivery could not be completed. Check your order for the next steps.', ['push']),
  'shipping.delivered': customer('shipping', 'Order delivered', 'Your order has been marked delivered.', ['push', 'email'], 'order-delivered'),
  'shipping.rto': customer('shipping', 'Courier return update', 'Your parcel is being returned to the seller. Follow updates in your order.', ['email']),
  'return.requested': customer('returns', 'Request received', 'Your return or refund request is awaiting review.', ['push', 'email'], 'return-request'),
  'return.approved': customer('returns', 'Return approved', 'Your return request was approved. Follow pickup updates in your order.', ['push', 'email']),
  'return.rejected': customer('returns', 'Return request update', 'Your request was reviewed. Sign in to view the decision and next steps.', ['push', 'email']),
  'return.scheduled': customer('returns', 'Return pickup scheduled', 'Your return pickup has been scheduled. View your order for details.', ['push']),
  'return.picked': customer('returns', 'Return collected', 'The courier has collected your return.', ['push']),
  'return.received': customer('returns', 'Return received', 'Your return has arrived for inspection.', ['push', 'email']),
  'return.qc': customer('returns', 'Return inspection updated', 'Your return inspection is complete. Sign in to view the result.', ['email']),
  'refund.initiated': customer('refunds', 'Refund initiated', 'Your refund is being processed. Follow its payment status in your order.', ['push', 'email']),
  'refund.completed': customer('refunds', 'Refund completed', 'Your refund has been confirmed. View your order for payment details.', ['push', 'email'], 'refund-processed'),
  'admin.order': admin('orders', 'New order', 'A new order is ready for review.', ['push'], 'high', '/orders'),
  'admin.cancelled': admin('orders', 'Customer cancellation', 'A customer cancelled an order. Review its settlement status.', ['push'], 'high', '/orders'),
  'admin.payment': admin('orders', 'Payment failed', 'An order payment needs attention.', ['push'], 'high', '/orders'),
  'admin.refund': admin('refunds', 'Refund failed', 'A refund needs attention. Review the authenticated order record.', ['push'], 'high', '/return-requests'),
  'admin.stock.low': admin('stock', 'Low stock', 'Inventory crossed the low-stock threshold. Review the stock list.', ['push', 'email'], 'high', '/list'),
  'admin.stock.out': admin('stock', 'Out of stock', 'An inventory option is out of stock. Review the stock list.', ['push', 'email'], 'high', '/list'),
  'admin.delay': admin('shipping', 'Courier follow-up', 'A confirmed courier exception needs attention.', [], 'medium', '/orders'),
  'admin.rto': admin('shipping', 'Return to origin', 'A courier return needs review.', ['push'], 'medium', '/orders'),
  'admin.return': admin('returns', 'New return request', 'A customer return or refund request needs review.', ['push'], 'high', '/return-requests'),
  'admin.received': admin('returns', 'Return received', 'A returned parcel is awaiting quality inspection.', [], 'medium', '/return-requests'),
  'admin.critical': admin('returns', 'Critical Return', 'A return has not been received 10 days after confirmed collection.', ['push', 'email'], 'critical', '/return-requests'),
  'admin.lost': admin('returns', 'Lost Return', 'A return has not been received 50 days after confirmed collection.', ['push', 'email'], 'critical', '/return-requests'),
  'admin.claim': admin('returns', 'Courier Claim Pending', 'An unresolved courier claim needs follow-up.', ['email'], 'medium', '/return-requests'),
  'admin.recovered': admin('returns', 'Lost return recovered', 'A previously lost return was marked received. The actor and timestamp are in the return audit history.', [], 'medium', '/return-requests'),
  'admin.message': admin('support', 'New customer message', 'A customer message needs a response.', ['push'], 'high', '/tickets'),
  'admin.review': admin('reviews', 'New review', 'A new customer review is awaiting moderation.', [], 'medium', '/reviews'),
  'admin.review.low': admin('reviews', 'Low-rated review', 'A new low-rated review needs attention.', ['push'], 'medium', '/reviews'),
  'admin.digest': { ...admin('summary', 'Daily Febeul summary', 'Review today’s orders, confirmed revenue and returns in your dashboard.', ['email'], 'low', '/'), channels: ['email'] },
  ...Object.fromEntries(['cart.1h', 'cart.24h', 'wishlist.stock', 'wishlist.price', 'review.request', 'marketing.sale', 'marketing.collection', 'marketing.birthday', 'marketing.coupon'].map(event => [event, { audience: 'customer', category: event.startsWith('marketing.') ? 'marketing' : 'engagement', title: 'An update from Febeul', body: { 'cart.1h': 'Your saved bag is waiting for you.', 'cart.24h': 'You can revisit your saved bag whenever you are ready.', 'wishlist.stock': 'An item on your wishlist is available again.', 'wishlist.price': 'There is a price update on your wishlist.', 'review.request': 'Share feedback on your recent purchase.', 'marketing.coupon': 'An offer available to you expires soon.' }[event] || 'Explore the latest updates and offers.', channels: ['push', 'email'], priority: 'low', marketing: true }])),
};
export const NOTIFICATION_CATEGORIES = ['account', 'orders', 'shipping', 'returns', 'refunds', 'stock', 'support', 'reviews', 'summary', 'engagement', 'marketing'];
export const ADMIN_NOTIFICATION_PAGES = ['/', '/orders', '/list', '/return-requests', '/refund-requests', '/tickets', '/reviews', '/notifications'];
export const validPromotionLink = link => typeof link === 'string' && link.length <= 1000 && /^\/(?:product\/[a-f\d]{24}|products(?:\/[a-zA-Z0-9_-]+){0,3}|collections\/(?:satin-nightwear|babydoll-nightwear)|new-and-now|bestsellers|luxe)?(?:\?[a-zA-Z0-9_=&%+.,~-]*)?$/.test(link) && !/%(?:2f|5c|2e|0[0-9a-f]|1[0-9a-f]|7f)/i.test(link);
export const validNotificationLink = (link, audience) => typeof link === 'string' && (audience === 'customer' && validPromotionLink(link) || (audience === 'admin'
  ? /^\/(?:orders|list|return-requests|refund-requests|tickets|reviews|notifications)?(?:\?[a-zA-Z0-9_=&%-]*)?$/
  : /^\/(?:order-detail\/[a-f\d]{24}|myorders|profile|support|cart|wishlist|products|luxe|notifications)(?:\?[a-zA-Z0-9_=&%-]*)?$/).test(link));
