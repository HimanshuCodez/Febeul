import { test, expect } from '@playwright/test';
import { buildCustomerReturnStatus } from '../../../backend/utils/returnStatus.js';
import { sanitizeExchangeForCustomer } from '../../../backend/utils/exchangeStatus.js';

const shop = 'http://127.0.0.1:5177';
const buyer = { _id: '650000000000000000000001', name: 'Test Buyer', email: 'buyer@example.test', addresses: [],
  bankAccount: { accountHolderName: 'Test Buyer', bankName: 'Test Bank', accountNumber: '123456789012', ifsc: 'HDFC0001234' } };
const makeOrder = (extra = {}) => ({
  _id: '650000000000000000000011', orderItemId: 'TEST-1001',
  items: [{ productId: '650000000000000000000099', name: 'Rose Lace Set', image: '/test-product.svg', price: 999, quantity: 1, color: 'Rose', size: 'M', sku: 'TEST-ROSE' }],
  orderTotal: 999, productAmount: 999, date: Date.now() - 5 * 86400000,
  orderStatus: 'Delivered', shiprocketStatus: 'DELIVERED', deliveredAt: new Date(Date.now() - 3600000).toISOString(),
  paymentMethod: 'COD', payment: false, refundDetails: { status: 'none', pickup: { status: 'none' } }, exchanges: [],
  address: { name: buyer.name, address: 'Test street', state: 'Delhi', city: 'Delhi', zip: '110001', country: 'India', phone: '9999999999' }, ...extra,
});
const photos = Array.from({ length: 4 }, (_, index) => ({ name: `photo-${index + 1}.png`, mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/gnkAAAAASUVORK5CYII=', 'base64') }));
const multipartField = (body, name) => body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]+)`))?.[1];

async function mockApp(context, order = makeOrder()) {
  const state = { order, user: structuredClone(buyer), payoutSaves: [], calls: [], errors: [], reject: false, delay: 0 };
  context.on('page', page => page.on('pageerror', error => state.errors.push(error.message)));
  await context.addInitScript(() => localStorage.setItem('token', 'local-order-request-test'));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      let result = { success: true, content: null, data: {}, products: [], wishlist: [], cartItems: [], tickets: [], coupons: [], giftWraps: [], reviews: [], policies: [], messages: [] };
      if (url.pathname === '/api/user/profile') result.user = state.user;
      if (url.pathname === '/api/user/bank-account/add' || url.pathname === '/api/user/payout-details/save') {
        const body = request.postDataJSON();
        if (state.rejectPayoutSave) return route.fulfill({ status: 400, json: { success: false, message: 'Could not save refund details.' } });
        if (body.type === 'upi') state.user.upiDetails = { upiId: body.upiId.trim() };
        else state.user.bankAccount = { accountHolderName: body.accountHolderName, bankName: body.bankName, accountNumber: body.accountNumber, ifsc: body.ifsc };
        state.payoutSaves.push({ body, token: request.headers().token });
        result.payoutDetails = { bankAccount: state.user.bankAccount || null, upiDetails: state.user.upiDetails || null };
      }
      if (url.pathname === '/api/analytics/config') result.enabled = false;
      if (url.pathname === `/api/order/${order._id}`) {
        result.order = { ...state.order, returnStatus: buildCustomerReturnStatus(state.order) };
        result.trackingData = state.trackingData || null;
      }
      if (url.pathname === '/api/order/userorders') result.orders = (state.orders || [state.order]).map(item => ({ ...item, returnStatus: buildCustomerReturnStatus(item) }));
      if (['/api/refund/request', '/api/exchange/request'].includes(url.pathname)) {
        const body = request.postDataBuffer().toString();
        state.calls.push({ path: url.pathname, body });
        if (state.delay) await new Promise(resolve => setTimeout(resolve, state.delay));
        if (state.reject) return route.fulfill({ status: 409, json: { success: false, message: 'Unable to submit right now. Please try again.' } });
        if (url.pathname === '/api/exchange/request') {
          state.order.exchanges = [sanitizeExchangeForCustomer({ _id: 'test-exchange', ticketId: 'EX-123456', orderItemIndex: Number(multipartField(body, 'orderItemIndex')),
            status: 'REQUESTED', createdAt: new Date(), reason: multipartField(body, 'reason') })];
        } else {
          state.order.orderStatus = 'Refund Initiated';
          state.order.refundDetails = { status: 'pending', requestType: multipartField(body, 'requestType'), requestedAt: new Date().toISOString(), pickup: { status: 'none' } };
        }
      }
      return route.fulfill({ json: result });
    }
    if (url.origin !== shop) return route.abort();
    if (url.pathname === '/test-product.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="120"><rect width="100" height="120" fill="#e4b9c4"/><path d="M30 30L20 90H80L70 30L60 40H40Z" fill="#a45b73"/></svg>' });
    return route.continue();
  });
  return state;
}
async function visit(page, order) {
  await page.goto(`${shop}/order-detail/${order._id}`);
  await expect(page.getByRole('heading', { name: 'Need help with your purchase?' })).toBeVisible();
}
async function fillSavedBank(page, scope, { holder = 'Test Buyer', number = '987654321012', ifsc = 'SBIN0001234' } = {}) {
  await scope.getByLabel('Account Holder Name', { exact: true }).fill(holder);
  await scope.getByLabel('Account Number', { exact: true }).fill(number);
  await scope.getByLabel('Confirm Account Number', { exact: true }).fill(number);
  await scope.getByLabel('IFSC Code', { exact: true }).fill(ifsc);
  await scope.getByRole('button', { name: 'Bank Name', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Select your bank', exact: true });
  await picker.getByRole('searchbox', { name: 'Search banks' }).fill('SBI');
  await picker.getByRole('button', { name: 'Select State Bank of India', exact: true }).click();
  await picker.getByRole('button', { name: 'Confirm SBI', exact: true }).click();
}

test('a bank saved with the searchable Profile picker is available in the return form after navigation', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  state.user.bankAccount = null;
  await page.goto(shop + '/profile');
  await page.getByRole('navigation', { name: 'Account navigation' }).getByRole('button', { name: 'Bank Account', exact: true }).click();
  const profile = page.getByRole('main', { name: 'Account details' });
  await profile.getByRole('button', { name: 'Add Bank Account', exact: true }).click();
  await fillSavedBank(page, profile);
  await profile.getByRole('button', { name: 'Save Bank Account', exact: true }).click();
  await expect(profile.getByText('State Bank of India', { exact: true })).toBeVisible();
  await visit(page, order); await action(page, 'Return').click();
  const modal = page.locator('.aftercare-dialog');
  await expect(modal.getByRole('radio', { name: /Saved bank account/ })).toBeChecked();
  await expect(modal.getByText(/State Bank of India.*Ending in 1012/)).toBeVisible();
  await evidence(modal);
  await modal.getByRole('button', { name: 'Submit return request' }).click();
  await expect(modal).toHaveCount(0);
  expect(JSON.parse(multipartField(state.calls[0].body, 'payoutDetails'))).toEqual({ type: 'bank', accountHolderName: 'Test Buyer', bankAccount: '987654321012', bankName: 'State Bank of India', ifsc: 'SBIN0001234' });
  expect(state.errors).toEqual([]);
});

test('bank and UPI saved in a return form appear in Profile, and edited Profile UPI is reused for a refund', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page, order); await action(page, 'Return').click();
  const modal = page.locator('.aftercare-dialog');
  await evidence(modal);
  await modal.getByRole('radio', { name: 'Use a different bank account' }).check();
  await fillSavedBank(page, modal);
  await expect(modal.getByText('This replaces your saved bank account for future refunds.')).toBeVisible();
  state.rejectPayoutSave = true;
  await modal.getByRole('button', { name: 'Save to profile', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('Could not save refund details.');
  await expect(modal.getByLabel('Account Number', { exact: true })).toHaveValue('987654321012');
  await expect(modal.getByText('4/4 added')).toBeVisible();
  state.rejectPayoutSave = false;
  await modal.getByRole('button', { name: 'Save to profile', exact: true }).click();
  await expect(modal.getByRole('radio', { name: /Saved bank account/ })).toBeChecked();
  await modal.getByRole('radio', { name: 'UPI', exact: true }).check();
  await modal.getByLabel('UPI ID', { exact: false }).fill('buyer@upi');
  await modal.getByRole('button', { name: 'Save to profile', exact: true }).click();
  await expect(modal.getByRole('radio', { name: /Saved UPI ID/ })).toBeChecked();
  await modal.screenshot({ path: test.info().outputPath('saved-refund-upi-mobile.png') });
  expect(state.calls).toHaveLength(0);
  expect(state.payoutSaves.map(value => value.body.type)).toEqual(['bank', 'upi']);
  expect(state.payoutSaves.every(value => value.token === 'local-order-request-test')).toBe(true);
  await modal.getByRole('button', { name: 'Close request', exact: true }).click();
  await page.goto(shop + '/profile');
  await page.getByRole('navigation', { name: 'Account navigation' }).getByRole('button', { name: 'Bank Account', exact: true }).click();
  const profile = page.getByRole('main', { name: 'Account details' });
  await expect(profile.getByText('State Bank of India', { exact: true })).toBeVisible();
  const upi = profile.getByRole('region', { name: 'Saved UPI details' });
  await expect(upi.getByText('buyer@upi', { exact: true })).toBeVisible();
  await upi.getByRole('button', { name: 'Edit UPI ID', exact: true }).click();
  await upi.getByLabel('UPI ID', { exact: true }).fill('updated@bank');
  await upi.getByRole('button', { name: 'Save UPI ID', exact: true }).click();
  await expect(upi.getByText('updated@bank', { exact: true })).toBeVisible();
  await visit(page, order); await action(page, 'Refund').click();
  await modal.getByRole('radio', { name: 'UPI', exact: true }).check();
  await expect(modal.getByRole('radio', { name: /Saved UPI ID updated@bank/ })).toBeChecked();
  await evidence(modal);
  await modal.getByRole('button', { name: 'Submit refund request' }).click();
  await expect(modal).toHaveCount(0);
  expect(JSON.parse(multipartField(state.calls[0].body, 'payoutDetails'))).toEqual({ type: 'upi', upiId: 'updated@bank' });
  expect(state.errors).toEqual([]);
});
const action = (page, type) => page.getByRole('region', { name: 'Need help with your purchase?' }).getByRole('button', { name: new RegExp(`^${type}\\b`) });
async function evidence(modal) {
  await modal.getByRole('textbox', { name: /Reason for your request|Tell us more/ }).fill('The item arrived damaged. Please help resolve this.');
  await modal.locator('input[type=file]').setInputFiles(photos);
}
async function refresh(page, order) {
  const response = page.waitForResponse(response => response.url().includes(`/api/order/${order._id}?refresh=1`));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await response;
}

for (const [timezoneId, time] of [['Asia/Kolkata', '2:15pm'], ['UTC', '8:45am']]) test.describe(`shipment timestamps in ${timezoneId}`, () => {
  test.use({ timezoneId });
  test('shipped time stays on the recorded milestone while courier updates advance, including without scans', async ({ context, page }) => {
    const shippedAt = '2026-11-04T08:45:00.000Z';
    const order = makeOrder({ orderStatus: 'Shipped', shiprocketStatus: 'IN_TRANSIT', deliveredAt: null, shippedAt,
      shiprocket: { trackingHistory: [
        { status: 'SHIPPED', date: shippedAt, activity: 'Courier collected your parcel.' },
        { status: 'IN_TRANSIT', date: '2026-11-05T10:00:00Z', activity: 'Your parcel reached the next hub.' },
      ] } });
    const state = await mockApp(context, order);
    await page.goto(`${shop}/order-detail/${order._id}`);
    const shipped = page.getByRole('group', { name: 'Shipped milestone', exact: true });
    const timestamp = shipped.locator('time[aria-label="Shipped date and time"]');
    await expect(timestamp).toHaveAttribute('datetime', shippedAt);
    await expect(timestamp).toHaveText(`Wed, 4th Nov '26 - ${time}`);
    await expect(shipped.getByText('Latest courier update', { exact: true })).toBeVisible();
    await expect(shipped.getByText('Your parcel reached the next hub.', { exact: true })).toBeVisible();
    state.order.shiprocket.trackingHistory.push({ status: 'IN_TRANSIT', date: '2026-11-06T12:00:00Z', activity: 'Your parcel left the next hub.' });
    await refresh(page, order);
    await expect(shipped.getByText('Your parcel left the next hub.', { exact: true })).toBeVisible();
    await expect(timestamp).toHaveText(`Wed, 4th Nov '26 - ${time}`);
    state.order.shiprocket.trackingHistory = [];
    await refresh(page, order);
    await expect(shipped.getByText('On the way to you', { exact: true })).toBeVisible();
    await expect(timestamp).toHaveText(`Wed, 4th Nov '26 - ${time}`);
    expect(state.errors).toEqual([]);
  });
});

test.describe('legacy courier timestamps', () => {
  test.use({ timezoneId: 'UTC' });
  test('raw courier dates use India time before matching the admin timestamp', async ({ context, page }) => {
    const order = makeOrder({ orderStatus: 'Shipped', shiprocketStatus: 'IN_TRANSIT', deliveredAt: null });
    const state = await mockApp(context, order);
    state.trackingData = { tracking_data: { shipment_track_activities: [
      { status: 'SHIPPED', activity: 'Courier collected your parcel.', date: '2026-11-04 14:15:00' },
      { status: 'IN TRANSIT', activity: 'Your parcel reached the next hub.', date: '2026-11-05 15:30:00' },
    ] } };
    await page.goto(`${shop}/order-detail/${order._id}`);
    const shipped = page.getByRole('group', { name: 'Shipped milestone', exact: true });
    await expect(shipped.locator('time[aria-label="Shipped date and time"]')).toHaveText("Wed, 4th Nov '26 - 8:45am");
    await expect(shipped.getByText("Thu, 5th Nov '26 - 10:00am", { exact: true })).toBeVisible();
    expect(state.errors).toEqual([]);
  });
});

test('COD payout failures, customer notes and automatic bank references appear on the order page', async ({ context, page }) => {
  const order = makeOrder({ refundDetails: { requestType: 'return', status: 'failed', amount: 125.25, payoutNote: 'Please contact support to update your bank details.\nYour refund is still due.',
    payout: { status: 'failed', message: 'We could not send your refund to the supplied UPI ID or bank account.' },
    returnTracking: { receivedDate: new Date().toISOString(), qcResult: 'PASS' } } });
  const state = await mockApp(context, order);
  await visit(page, order);
  const update = page.getByRole('region', { name: 'Refund payment update' });
  await expect(update).toContainText('could not send your refund');
  await expect(update).toContainText('Please contact support to update your bank details.');
  await expect(update).toContainText('Your refund is still due.');
  state.order.refundDetails.status = 'completed';
  state.order.refundDetails.payout = { status: 'processed', message: 'Your refund has been paid to your selected bank account or UPI ID.', utr: 'AUTOMATIC-UTR' };
  state.order.refundDetails.payoutNote = 'Your agreed partial refund has been sent.';
  await refresh(page, order);
  await expect(update).toContainText('Your agreed partial refund has been sent.');
  await expect(update).toContainText('Bank reference (UTR): AUTOMATIC-UTR');
  await expect(update).not.toContainText('could not send');
  expect(state.errors).toEqual([]);
});

test('COD return requires four photos, sends saved payout and continues below Delivered through courier stages', async ({ context, page }) => {
  const order = makeOrder({ orderStatus: 'Out for delivery', shiprocketStatus: 'OUT_FOR_DELIVERY', deliveredAt: null });
  const state = await mockApp(context, order);
  await page.goto(`${shop}/order-detail/${order._id}`);
  await expect(page.getByRole('status', { name: 'Payment status', exact: true })).toHaveText('Pending');
  order.orderStatus = 'Delivered';
  order.shiprocketStatus = 'DELIVERED';
  order.deliveredAt = new Date().toISOString();
  await refresh(page, order);
  await expect(page.getByRole('status', { name: 'Payment status', exact: true })).toHaveText('Paid on delivery');
  await action(page, 'Return').click();
  const modal = page.getByRole('dialog');
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('radio', { name: /^Return/ })).toBeChecked();
  await expect(modal.getByRole('radio', { name: /^Exchange/ })).toBeEnabled();
  await expect(modal.getByText('Upload 4 Images', { exact: false })).toBeVisible();
  await expect(modal.locator('#request-photos-label .aftercare-required')).toHaveCSS('color', 'rgb(220, 38, 38)');
  await modal.getByRole('textbox', { name: /Reason for your request/ }).fill('The item is damaged.');
  await modal.locator('input[type=file]').setInputFiles(photos.slice(0, 3));
  await expect(modal.getByRole('button', { name: 'Submit return request' })).toBeDisabled();
  await modal.locator('input[type=file]').setInputFiles(photos.slice(3));
  await expect(modal.getByText('4/4 added')).toBeVisible();
  await modal.getByRole('button', { name: 'Remove photo 3' }).click();
  await expect(modal.getByRole('button', { name: 'Submit return request' })).toBeDisabled();
  await modal.locator('input[type=file]').setInputFiles(photos.slice(2, 3));
  await expect(modal.getByText('Test Bank · Ending in 9012')).toBeVisible();
  state.delay = 500;
  await modal.getByRole('button', { name: 'Submit return request' }).dblclick();
  await expect(modal).not.toBeVisible();
  expect(state.calls).toHaveLength(1);
  const body = state.calls[0].body;
  expect(multipartField(body, 'requestType')).toBe('return');
  expect(JSON.parse(multipartField(body, 'payoutDetails'))).toMatchObject({ type: 'bank', bankAccount: buyer.bankAccount.accountNumber });
  expect(body.match(/name="images"/g)).toHaveLength(4);
  const journey = page.getByRole('region', { name: 'Return tracking' });
  await expect(journey.locator('[aria-current=step]')).toContainText('Return initiated');
  await expect(journey.getByText('We received your request. Our team will review it before arranging pickup.', { exact: true })).toBeVisible();
  for (const label of ['Pickup Scheduled', 'Picked Up', 'In Transit', 'Received', 'Quality Check Done', 'Refund Initiated', 'Refund Completed']) {
    const step = journey.getByRole('heading', { name: label, exact: true }).locator('xpath=ancestor::li[1]');
    await expect(step.getByText('Awaiting update', { exact: true })).toBeVisible();
    await expect(step.getByRole('button')).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: 'Cancel Return/Refund Request' })).toBeVisible();
  await expect(page.getByText('Return/refund cancellation closes once pickup is scheduled.', { exact: true })).toBeVisible();
  await page.locator('#aftercare-timeline').screenshot({ path: 'test-results/order-aftercare/return-timeline.png' });
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await journey.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.locator('#aftercare-timeline').screenshot({ path: 'test-results/order-aftercare/return-timeline-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const delivery = page.getByText('Delivered', { exact: true }).first();
  expect(await delivery.evaluate((node) => Boolean(node.compareDocumentPosition(document.getElementById('aftercare-timeline')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  order.refundDetails.pickup = { status: 'scheduled', awb: 'RETURN-123', courier: 'Test Courier', scheduledDate: new Date().toISOString() };
  await refresh(page, order);
  await expect(journey.locator('[aria-current=step]')).toContainText('Pickup Scheduled');
  await expect(journey.getByText('Collection has been arranged with our courier partner. Keep your item and packaging ready.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel Return/Refund Request' })).toHaveCount(0);
  await expect(page.getByText('Return/refund cancellation closes once pickup is scheduled.', { exact: true })).toBeVisible();
  order.refundDetails.pickup.status = 'failed';
  await refresh(page, order);
  await expect(page.getByRole('button', { name: 'Cancel Return/Refund Request' })).toHaveCount(0);
  order.refundDetails.pickup.status = 'picked_up';
  order.refundDetails.returnTracking = { pickupDate: new Date(Date.now() - 1000).toISOString() };
  await refresh(page, order);
  await expect(journey.locator('[aria-current=step]')).toContainText('Picked Up');
  await expect(page.getByRole('status', { name: 'Payment status', exact: true })).toHaveText('Paid on delivery');
  await expect(page.getByRole('button', { name: 'Cancel Return/Refund Request' })).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test('prepaid refund has no payout fields and shows review before payment processing', async ({ context, page }) => {
  const order = makeOrder({ paymentMethod: 'Razorpay', payment: true }), state = await mockApp(context, order);
  await visit(page, order);
  await expect(page.getByRole('status', { name: 'Payment status', exact: true })).toHaveText('Paid');
  await action(page, 'Refund').click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByRole('region', { name: 'Refund payout method' })).toHaveCount(0);
  await evidence(modal);
  await modal.getByRole('button', { name: 'Submit refund request' }).click();
  const journey = page.getByRole('region', { name: 'Refund tracking' });
  await expect(journey.locator('[aria-current=step]')).toContainText('Refund requested');
  await expect(journey.getByText('We received your refund request. It is awaiting review.', { exact: true })).toBeVisible();
  await expect(journey).not.toContainText('Pickup');
  expect(state.calls[0].body).not.toContain('payoutDetails');
  expect(multipartField(state.calls[0].body, 'requestType')).toBe('refund');
  order.refundDetails.status = 'processing';
  await refresh(page, order);
  await expect(journey.locator('[aria-current=step]')).toContainText('Refund initiated');
  await expect(journey.getByText('Your refund is being processed.', { exact: true })).toBeVisible();
  order.refundDetails.status = 'completed'; order.refundDetails.processedAt = new Date().toISOString();
  await refresh(page, order);
  await expect(journey.locator('[aria-current=step]')).toContainText('Refund completed');
  await expect(journey.getByText('Your refund has been processed. Your bank or payment provider may take time to show the credit.', { exact: true })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('return milestones match shipment updates with a visible latest entry and expandable earlier history', async ({ context, page }, testInfo) => {
  const now = Date.now(), hour = 3600000;
  const scans = [
    { status: 'IN_TRANSIT', activity: 'Your return parcel reached the first hub.', location: 'Delhi', date: new Date(now - 3 * hour).toISOString() },
    { status: 'IN_TRANSIT', activity: 'Your return parcel reached the next hub.', location: 'Mumbai', date: new Date(now - 2 * hour).toISOString() },
    { status: 'IN_TRANSIT', activity: 'Your return parcel has left the final hub.', location: 'Pune', date: new Date(now - hour).toISOString() },
  ];
  const order = makeOrder({ deliveredAt: new Date(now - 60 * hour).toISOString(), refundDetails: {
    requestType: 'return', status: 'pending', requestedAt: new Date(now - 40 * hour).toISOString(),
    pickup: { status: 'in_transit', scheduledDate: new Date(now - 38 * hour).toISOString(), trackingHistory: [scans[2], scans[0], scans[1], scans[0],
      { status: 'UNKNOWN', activity: 'Shiprocket internal update', date: new Date(now - hour).toISOString() }] },
    returnTracking: { approvedAt: new Date(now - 39 * hour).toISOString(), pickupDate: new Date(now - 36 * hour).toISOString() },
  } });
  const state = await mockApp(context, order);
  await visit(page, order);
  const journey = page.getByRole('region', { name: 'Return tracking' });
  const step = journey.getByRole('heading', { name: 'In Transit', exact: true }).locator('xpath=ancestor::li[1]');
  const latest = step.getByText(scans[2].activity, { exact: true });
  const earlier = step.getByText(scans[0].activity, { exact: true });
  const toggle = step.getByRole('button');
  await expect(latest).toBeVisible();
  await expect(earlier).not.toBeVisible();
  await expect(earlier).toHaveCount(1);
  await expect(toggle).toHaveText('Show more (2)');
  await expect(step.locator('.aftercare-milestone-date')).toBeVisible();
  await expect(step.locator('time').last()).toHaveText(/[A-Z][a-z]{2}, \d{1,2}(st|nd|rd|th) [A-Z][a-z]{2} '\d{2} - \d{1,2}:\d{2}(am|pm)/);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toHaveText('Show less');
  await expect(earlier).toBeVisible();
  await expect(step.getByText(scans[1].activity, { exact: true })).toBeVisible();
  await expect(latest).toBeVisible();
  await step.screenshot({ path: testInfo.outputPath('return-updates-expanded.png') });
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(earlier).not.toBeVisible();
  await expect(latest).toBeVisible();
  await expect(journey).not.toContainText('Shiprocket');
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await step.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await step.screenshot({ path: testInfo.outputPath(`return-updates-${width}.png`) });
  }
  expect(state.calls).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('COD bank search includes the PDF catalogue, selects one bank and submits its full name', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  await visit(page, order);
  await action(page, 'Return').click();
  const request = page.locator('.aftercare-dialog');
  await evidence(request);
  await request.getByRole('radio', { name: 'Use a different bank account' }).check();
  await request.getByLabel('Account Holder Name').fill('Test Buyer');
  await request.getByLabel('Account Number', { exact: true }).fill('123456789012');
  await request.getByLabel('Confirm Account Number').fill('123456789012');
  await request.getByLabel('IFSC Code').fill('sbin0001234');
  await request.getByRole('button', { name: 'Submit return request' }).click();
  await expect(request.getByRole('button', { name: 'Bank Name', exact: true })).toHaveAttribute('aria-invalid', 'true');
  expect(state.calls).toEqual([]);
  await request.getByRole('button', { name: 'Bank Name', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Select your bank', exact: true });
  await expect(picker.getByRole('searchbox', { name: 'Search banks' })).toBeFocused();
  await expect(picker.getByRole('region', { name: 'Popular banks' }).getByRole('button')).toHaveCount(12);
  const allBanks = picker.getByRole('region', { name: 'All banks' });
  await expect(allBanks.getByRole('button')).toHaveCount(120);
  for (const bank of ['AB Bank PLC', 'PT Bank Maybank Indonesia TBK', 'slice Small Finance Bank', 'YES Bank']) {
    await expect(allBanks.getByRole('button', { name: `Select ${bank}`, exact: true })).toHaveCount(1);
  }
  await picker.getByRole('searchbox', { name: 'Search banks' }).fill('  s b i  ');
  await expect(picker.getByRole('region', { name: 'Search results' }).getByRole('button')).toHaveCount(1);
  await picker.getByRole('button', { name: 'Select State Bank of India', exact: true }).click();
  await picker.getByRole('button', { name: 'Confirm SBI', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(request.getByRole('button', { name: 'Bank Name', exact: true })).toContainText('State Bank of India');
  await expect(request.getByRole('button', { name: 'Bank Name', exact: true })).toBeFocused();
  await request.getByRole('button', { name: 'Submit return request' }).click();
  await expect(request).toHaveCount(0);
  expect(state.calls).toHaveLength(1);
  expect(JSON.parse(multipartField(state.calls[0].body, 'payoutDetails'))).toEqual({
    type: 'bank', accountHolderName: 'Test Buyer', bankAccount: '123456789012', ifsc: 'SBIN0001234', bankName: 'State Bank of India',
  });
  expect(state.errors).toEqual([]);
});

test('bank-picker Escape, search and cancellation keep the parent refund form and photos intact', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const order = makeOrder(), state = await mockApp(context, order);
  await visit(page, order); await action(page, 'Refund').click();
  const request = page.locator('.aftercare-dialog');
  await evidence(request);
  await request.getByRole('radio', { name: 'Use a different bank account' }).check();
  await request.getByLabel('Account Holder Name').fill('Keep these details');
  const bankField = request.getByRole('button', { name: 'Bank Name', exact: true });
  await bankField.click();
  let picker = page.getByRole('dialog', { name: 'Select your bank', exact: true });
  await expect(picker.getByRole('button', { name: 'Choose a bank to continue' })).toBeDisabled();
  await picker.getByRole('searchbox', { name: 'Search banks' }).fill('no-such-bank-xyz');
  await expect(picker.getByText('No banks found', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: 'Clear bank search' }).click();
  await picker.getByRole('region', { name: 'Popular banks' }).getByRole('button', { name: 'Select HDFC Bank', exact: true }).click();
  await picker.getByRole('button', { name: 'Back to account details' }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await picker.evaluate(node => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  await expect(picker.getByRole('button', { name: 'Back to account details' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.bank-picker-dialog')).toHaveCount(0);
  await expect(request).toBeVisible();
  await expect(bankField).toBeFocused();
  await expect(bankField).toContainText('Select your bank');
  await expect(request.getByLabel('Account Holder Name')).toHaveValue('Keep these details');
  await expect(request.getByText('4/4 added')).toBeVisible();
  await bankField.click();
  picker = page.getByRole('dialog', { name: 'Select your bank', exact: true });
  await picker.getByRole('button', { name: 'Close bank selection' }).click();
  await expect(request).toBeVisible();
  await bankField.click();
  await page.evaluate(() => {
    history.pushState({}, '', '/myorders');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.bank-picker-dialog, .aftercare-dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  expect(state.calls).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('bank selection fits narrow phones and desktop with a visible confirm button and scrollable bank list', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  await visit(page, order); await action(page, 'Return').click();
  const request = page.locator('.aftercare-dialog');
  await request.getByRole('radio', { name: 'Use a different bank account' }).check();
  await request.getByRole('button', { name: 'Bank Name', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Select your bank', exact: true });
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await expect(picker.getByRole('button', { name: /Choose a bank to continue|Confirm/ })).toBeInViewport();
    const box = await picker.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height + 1);
    expect(await picker.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    expect(await picker.locator('.bank-picker-scroll').evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    await picker.screenshot({ path: test.info().outputPath(`bank-picker-${width}.png`) });
  }
  await picker.getByRole('region', { name: 'All banks' }).getByRole('button', { name: 'Select YES Bank', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Confirm YES Bank' })).toBeInViewport();
  await picker.getByRole('button', { name: 'Confirm YES Bank' }).click();
  await expect(request.getByRole('button', { name: 'Bank Name', exact: true })).toContainText('YES Bank');
  expect(state.errors).toEqual([]);
});

test('exchange chooses a line item, uses its own endpoint and follows replacement tracking', async ({ context, page }) => {
  const order = makeOrder(); order.items.push({ ...order.items[0], name: 'Second Item', size: 'L', sku: 'SECOND' });
  const state = await mockApp(context, order);
  await visit(page, order);
  await action(page, 'Exchange').click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Item to exchange').selectOption('1');
  await modal.getByLabel('Reason for exchange').selectOption('damaged');
  await expect(modal.getByRole('region', { name: 'Refund payout method' })).toHaveCount(0);
  await evidence(modal);
  await modal.getByRole('button', { name: 'Submit exchange request' }).click();
  const journey = page.getByRole('region', { name: 'Exchange tracking EX-123456' });
  await expect(journey.locator('[aria-current=step]')).toContainText('Exchange initiated');
  await expect(journey).toContainText('Second Item');
  expect(state.calls).toHaveLength(1);
  expect(state.calls[0].path).toBe('/api/exchange/request');
  expect(multipartField(state.calls[0].body, 'orderItemIndex')).toBe('1');
  expect(multipartField(state.calls[0].body, 'reason')).toBe('damaged');
  expect(state.calls[0].body).not.toContain('payoutDetails');
  await expect(action(page, 'Return')).toBeDisabled();
  order.exchanges = [sanitizeExchangeForCustomer({ _id: 'test-exchange', ticketId: 'EX-123456', orderItemIndex: 1, status: 'NEW_PRODUCT_DISPATCHED', createdAt: new Date(), forwardShipment: { dispatchedDate: new Date() } })];
  await refresh(page, order);
  await expect(journey.locator('[aria-current=step]')).toContainText('New Product Dispatched');
  expect(state.errors).toEqual([]);
});

test('mobile modal supports UPI, preserves evidence on failure, traps focus and restores it on Escape', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const order = makeOrder(), state = await mockApp(context, order);
  await visit(page, order);
  await action(page, 'Return').click();
  const modal = page.getByRole('dialog');
  await modal.getByRole('radio', { name: /^Refund/ }).check();
  await modal.getByRole('radio', { name: 'UPI', exact: true }).check();
  await modal.getByLabel('UPI ID').fill('test@upi');
  await evidence(modal);
  state.reject = true;
  await modal.getByRole('button', { name: 'Submit refund request' }).click();
  await expect(modal.getByRole('alert')).toContainText('Unable to submit');
  await expect(modal.getByText('4/4 added')).toBeVisible();
  expect(JSON.parse(multipartField(state.calls[0].body, 'payoutDetails'))).toEqual({ type: 'upi', upiId: 'test@upi' });
  for (let index = 0; index < 20; index++) {
    await page.keyboard.press('Tab');
    const focus = await modal.evaluate(node => ({ inside: node.contains(document.activeElement), active: document.activeElement?.outerHTML.slice(0, 300) }));
    expect(focus.inside, `Tab ${index}: ${focus.active}`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(modal).not.toBeVisible();
  await expect(action(page, 'Return')).toBeFocused();
  expect(state.errors).toEqual([]);
});

test('request windows remain separate and expired orders show disabled actions', async ({ context, page }) => {
  const order = makeOrder({ deliveredAt: new Date(Date.now() - 2.5 * 86400000).toISOString() });
  const state = await mockApp(context, order);
  await visit(page, order);
  await expect(action(page, 'Return')).toBeEnabled();
  await expect(action(page, 'Refund')).toBeEnabled();
  await expect(action(page, 'Exchange')).toBeDisabled();
  await expect(action(page, 'Exchange')).toContainText('The 2-day exchange window has closed.');
  await expect(action(page, 'Exchange')).toContainText('Window closed');
  await action(page, 'Return').click();
  await expect(page.getByRole('dialog').getByRole('radio', { name: /^Exchange/ })).toBeDisabled();
  await page.keyboard.press('Escape');
  order.refundDetails = { requestType: 'return', status: 'pending', requestedAt: new Date().toISOString() };
  await refresh(page, order);
  await expect(action(page, 'Return')).toContainText('This order already has a return or refund request.');
  await expect(action(page, 'Refund')).toContainText('Within 3 days');
  await expect(action(page, 'Exchange')).toContainText('The 2-day exchange window has closed.');
  order.deliveredAt = new Date(Date.now() - 4 * 86400000).toISOString();
  await refresh(page, order);
  for (const [type, message] of [['Return', 'The 3-day return window has closed.'], ['Refund', 'The 3-day refund request window has closed.'], ['Exchange', 'The 2-day exchange window has closed.']]) {
    await expect(action(page, type)).toBeDisabled();
    await expect(action(page, type)).toContainText(message);
    await expect(action(page, type)).toContainText('Window closed');
    await expect(action(page, type)).not.toContainText('already has a return');
    await expect(action(page, type)).not.toContainText('Within');
  }
  expect(state.calls).toEqual([]);
});

test('request layout fits narrow phones, tablets and desktop with visible footer and scrollable fields', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  await visit(page, order);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await action(page, 'Return').click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Submit return request' })).toBeInViewport();
    expect(await modal.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    // Check the request UI independently of the existing wide desktop navbar.
    expect(await page.locator('.aftercare-dialog, .aftercare-actions').evaluateAll(nodes => nodes.every(node => {
      const box = node.getBoundingClientRect();
      return box.left >= -1 && box.right <= window.innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
    }))).toBe(true);
    expect(await modal.locator('.aftercare-scroll').evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    await modal.locator('.aftercare-scroll').evaluate(node => { node.scrollTop = 0; });
    await page.screenshot({ path: `test-results/order-aftercare/modal-${width}.png` });
    await page.keyboard.press('Escape');
  }
  expect(state.errors).toEqual([]);
});

test('My Orders shows one live request badge and keeps the full timeline on Details', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  await page.goto(`${shop}/myorders`);
  const card = page.getByRole('article', { name: 'Order TEST-1001' });
  const badge = card.getByLabel('Order status', { exact: true });
  await expect(badge).toHaveText('Delivered');
  await expect(card.getByRole('list', { name: 'Delivery progress' })).toHaveCount(0);
  const refreshList = async () => {
    const response = page.waitForResponse(response => response.url().endsWith('/api/order/userorders'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await response;
  };
  order.refundDetails = { requestType: 'return', status: 'pending', requestedAt: new Date().toISOString(), pickup: { status: 'none' } };
  await refreshList();
  await expect(badge).toHaveText('Return initiated');
  await expect(card.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
  order.refundDetails.pickup.status = 'scheduled';
  await refreshList();
  await expect(badge).toHaveText('Pickup Scheduled');
  order.refundDetails = { requestType: 'refund', status: 'pending', requestedAt: new Date().toISOString() };
  await refreshList();
  await expect(badge).toHaveText('Refund requested');
  order.refundDetails.status = 'processing';
  await refreshList();
  await expect(badge).toHaveText('Refund initiated');
  order.refundDetails.status = 'completed';
  await refreshList();
  await expect(badge).toHaveText('Refund completed');
  order.refundDetails.status = 'none';
  const exchange = { _id: 'test-exchange', ticketId: 'EX-123456', orderItemIndex: 0, createdAt: new Date() };
  order.exchanges = [sanitizeExchangeForCustomer({ ...exchange, status: 'VERIFICATION_APPROVED' })];
  await refreshList();
  await expect(badge).toHaveText('Exchange Approved');
  order.exchanges = [sanitizeExchangeForCustomer({ ...exchange, status: 'NEW_PRODUCT_DISPATCHED' })];
  await refreshList();
  await expect(badge).toHaveText('New Product Dispatched');
  await expect(card.getByLabel('Order status', { exact: true })).toHaveCount(1);
  await expect(card.locator('[aria-current=step]')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await badge.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await card.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('region', { name: 'Exchange tracking EX-123456' }).locator('[aria-current=step]')).toContainText('New Product Dispatched');
  expect(state.errors).toEqual([]);
});

test('My Orders filters use request status and an open exchange takes precedence over a completed one', async ({ context, page }) => {
  const order = makeOrder(), state = await mockApp(context, order);
  state.orders = [order,
    makeOrder({ _id: '650000000000000000000012', orderItemId: 'RETURN-1002', refundDetails: { requestType: 'return', status: 'pending', requestedAt: new Date() } }),
    makeOrder({ _id: '650000000000000000000013', orderItemId: 'EXCHANGE-1003', exchanges: [
      sanitizeExchangeForCustomer({ ticketId: 'EX-111111', orderItemIndex: 0, status: 'VERIFICATION_APPROVED', createdAt: new Date(Date.now() - 86400000) }),
      sanitizeExchangeForCustomer({ ticketId: 'EX-222222', orderItemIndex: 1, status: 'DELIVERED', createdAt: new Date() }),
    ] }),
    makeOrder({ _id: '650000000000000000000014', orderItemId: 'CANCEL-1004', isCancelled: true, orderStatus: 'Cancelled', refundDetails: { requestType: 'cancellation', status: 'processing' } }),
  ];
  await page.goto(`${shop}/myorders`);
  await expect(page.getByRole('article')).toHaveCount(4);
  await expect(page.getByRole('article', { name: 'Order EXCHANGE-1003' }).getByLabel('Order status', { exact: true })).toHaveText('Exchange Approved');
  const filters = page.getByRole('group', { name: 'Order status filters' });
  for (const [label, reference] of [['Exchanges', 'EXCHANGE-1003'], ['Returns/Refunds', 'RETURN-1002'], ['Delivered', 'TEST-1001'], ['Cancelled', 'CANCEL-1004']]) {
    await filters.getByRole('button', { name: label, exact: true }).click();
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(page.getByRole('article', { name: `Order ${reference}` })).toBeVisible();
  }
  expect(state.errors).toEqual([]);
});
