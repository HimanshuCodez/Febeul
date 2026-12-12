import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import nock from 'nock';
import orderModel from '../models/orderModel.js';
import exchangeModel from '../models/exchangeModel.js';

// No dotenv, real database, gateway, email, or courier traffic.
Object.assign(process.env, {
    JWT_SECRET: 'webhook-tests-only-secret-at-least-32-bytes',
    RAZORPAY_KEY_ID: 'rzp_test_local', RAZORPAY_KEY_SECRET: 'local-secret',
    STRIPE_SECRET_KEY: 'sk_test_local', RESEND_API_KEY: 're_local',
    SHIPROCKET_WEBHOOK_SECRET: 'local-hook', NODE_ENV: 'test',
    NOTIFICATIONS_ENABLED: 'false', ANALYTICS_ENABLED: 'false',
});
const { default: webhookRouter } = await import('../routes/webhookRoute.js');
let server, base, orderLookup, exchangeLookup;

const request = async (body, headers = { 'x-api-key': 'local-hook' }) => {
    const response = await fetch(`${base}/api/tracking/tracking-updates`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(3000),
    });
    return { status: response.status, body: await response.json() };
};

before(async () => {
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1/);
    const app = express();
    app.use(express.json());
    app.use('/api/tracking', webhookRouter);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
    process.env.SHIPROCKET_WEBHOOK_SECRET = 'local-hook';
    orderLookup = mock.method(orderModel, 'findOne', () => ({ populate: async () => null }));
    exchangeLookup = mock.method(exchangeModel, 'findOne', async () => null);
});
afterEach(() => {
    assert.deepEqual(nock.pendingMocks(), []);
    mock.restoreAll();
});
after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    nock.cleanAll();
    nock.enableNetConnect();
});

test('missing, incorrect, and Authorization tokens cannot access webhook processing', async () => {
    for (const headers of [{}, { 'x-api-key': 'wrong-hook' }, { Authorization: 'local-hook' }]) {
        const result = await request({ awb: 'unlinked-test-awb' }, headers);
        assert.equal(result.status, 401);
        assert.equal(result.body.success, false);
    }
    assert.equal(orderLookup.mock.callCount(), 0);
    assert.equal(exchangeLookup.mock.callCount(), 0);
});

test('a missing server secret rejects even otherwise matching credentials', async () => {
    delete process.env.SHIPROCKET_WEBHOOK_SECRET;
    assert.equal((await request({})).status, 401);
    assert.equal(orderLookup.mock.callCount(), 0);
    assert.equal(exchangeLookup.mock.callCount(), 0);
});

test('authenticated empty and metadata-only connection checks receive 200 without database access', async () => {
    for (const body of [undefined, {}, { test: true }, { awb: '', order_id: '', shipment_id: null }]) {
        const result = await request(body);
        assert.equal(result.status, 200);
        assert.equal(result.body.success, true);
        assert.equal(result.body.ignored, true);
    }
    assert.equal(orderLookup.mock.callCount(), 0);
    assert.equal(exchangeLookup.mock.callCount(), 0);
});

test('authenticated sample shipments are acknowledged without matching absent identifiers', async () => {
    const result = await request({ awb: 'unlinked-test-awb', current_status: 'IN TRANSIT' });
    assert.equal(result.status, 200);
    assert.equal(result.body.ignored, true);
    assert.deepEqual(orderLookup.mock.calls.map(call => call.arguments[0]), [
        { 'shiprocket.awb': 'unlinked-test-awb' },
        { 'refundDetails.pickup.awb': 'unlinked-test-awb' },
    ]);
    assert.equal(exchangeLookup.mock.callCount(), 0);
});

for (const prefix of ['EXCR-', 'EXCF-']) {
    test(`unmatched ${prefix} exchange callbacks receive an ignored 200 acknowledgement`, async () => {
        const result = await request({ order_id: `${prefix}507f1f77bcf86cd799439011`, current_status: 'IN TRANSIT' });
        assert.equal(result.status, 200);
        assert.equal(result.body.success, true);
        assert.equal(result.body.ignored, true);
        assert.equal(orderLookup.mock.callCount(), 0);
        assert.ok(exchangeLookup.mock.callCount() > 0);
    });
}

test('a callback with only the Shiprocket order ID still attempts a shipment lookup', async () => {
    const result = await request({ sr_order_id: 'unlinked-courier-order' });
    assert.equal(result.status, 200);
    assert.deepEqual(orderLookup.mock.calls.map(call => call.arguments[0]), [
        { 'shiprocket.srOrderId': 'unlinked-courier-order' },
        { 'refundDetails.pickup.shiprocketReturnOrderId': 'unlinked-courier-order' },
    ]);
});

test('shipment database failures remain retryable server errors', async () => {
    orderLookup.mock.mockImplementation(() => ({ populate: async () => { throw new Error('Simulated database failure'); } }));
    const result = await request({ awb: 'unlinked-test-awb' });
    assert.equal(result.status, 500);
    assert.equal(result.body.success, false);
});

test('exchange database failures are caught and remain retryable server errors', async () => {
    exchangeLookup.mock.mockImplementation(async () => { throw new Error('Simulated database failure'); });
    const result = await request({ order_id: 'EXCR-507f1f77bcf86cd799439011' });
    assert.equal(result.status, 500);
    assert.equal(result.body.success, false);
});
