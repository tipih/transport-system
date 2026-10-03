const test = require('node:test');
const assert = require('node:assert/strict');
const {
    hashDeliveryPhotoRequest,
    hashDeliverySignatureRequest,
    hashDeliveryEventRequest,
    hashDeliveryCommentRequest,
    hashDriverLocationRequest,
    hashPackageScanRequest,
    isValidIdempotencyKey,
    reserveIdempotencyKey,
    saveIdempotencyResponse
} = require('../services/idempotency');
const { logDeliveryAction } = require('../services/auditLog');

const IDEMPOTENCY_KEY = '9e8b6829-9b45-42cb-86f0-d3f98e76ea12';

// Builds a minimal queryable store that models idempotency insert/read/update behavior.
function createMemoryDatabase() {
    const records = new Map();

    return {
        records,
        // Applies the idempotency SQL shapes to the in-memory record map.
        async query(sql, parameters) {
            if (sql.includes('INSERT INTO delivery_idempotency_keys')) {
                const [driverId, key, deliveryId, actionType, requestHash] = parameters;
                const recordKey = `${driverId}:${key}`;
                if (records.has(recordKey)) return { rowCount: 0, rows: [] };

                records.set(recordKey, {
                    driver_id: driverId,
                    idempotency_key: key,
                    delivery_id: deliveryId,
                    action_type: actionType,
                    request_hash: requestHash,
                    response_status: null,
                    response_body: null
                });
                return { rowCount: 1, rows: [{ idempotency_key: key }] };
            }

            if (sql.includes('SELECT') && sql.includes('FROM delivery_idempotency_keys')) {
                const record = records.get(`${parameters[0]}:${parameters[1]}`);
                return { rowCount: record ? 1 : 0, rows: record ? [{ ...record }] : [] };
            }

            if (sql.includes('UPDATE delivery_idempotency_keys')) {
                const [status, body, driverId, key, requestHash] = parameters;
                const record = records.get(`${driverId}:${key}`);
                if (!record || record.request_hash !== requestHash || record.response_status !== null) {
                    return { rowCount: 0, rows: [] };
                }
                record.response_status = status;
                record.response_body = JSON.parse(body);
                return { rowCount: 1, rows: [] };
            }

            throw new Error(`Unexpected query: ${sql}`);
        }
    };
}

// Produces the same request fingerprint used by the photo idempotency service.
function requestHash(photoHash = 'photo-hash-a', status = 'FOTO') {
    return hashDeliveryPhotoRequest({ deliveryId: 42, status, photoHash });
}

test('validates UUID idempotency keys', () => {
    assert.equal(isValidIdempotencyKey(IDEMPOTENCY_KEY), true);
    assert.equal(isValidIdempotencyKey('not-a-uuid'), false);
    assert.equal(isValidIdempotencyKey(null), false);
});

test('hashes equivalent photo requests consistently and distinguishes changed payloads', () => {
    assert.equal(requestHash(), requestHash());
    assert.notEqual(requestHash(), requestHash('photo-hash-b'));
    assert.notEqual(requestHash(), requestHash('photo-hash-a', 'LEVERET'));
});

test('fingerprints signatures independently from photos and changed signature bytes', () => {
    const signatureHash = hashDeliverySignatureRequest({ deliveryId: 42, signatureHash: 'signature-a' });
    assert.equal(
        signatureHash,
        hashDeliverySignatureRequest({ deliveryId: 42, signatureHash: 'signature-a' })
    );
    assert.notEqual(
        signatureHash,
        hashDeliverySignatureRequest({ deliveryId: 42, signatureHash: 'signature-b' })
    );
    assert.notEqual(signatureHash, requestHash('signature-a'));
});

test('fingerprints scans by delivery, route, barcode, and manual intent', () => {
    const scan = { deliveryId: 42, routeId: 7, barcode: ' PKG-42-01 ', manuallyRegistered: false };
    const fingerprint = hashPackageScanRequest(scan);
    assert.equal(fingerprint, hashPackageScanRequest({ ...scan, barcode: 'PKG-42-01' }));
    assert.notEqual(fingerprint, hashPackageScanRequest({ ...scan, barcode: 'PKG-42-02' }));
    assert.notEqual(fingerprint, hashPackageScanRequest({ ...scan, manuallyRegistered: true }));
});

test('fingerprints delivery events by delivery and selected event text', () => {
    const event = { deliveryId: 42, eventText: 'Ingen hjemme' };
    const fingerprint = hashDeliveryEventRequest(event);
    assert.equal(fingerprint, hashDeliveryEventRequest({...event, eventText: ' Ingen hjemme '}));
    assert.notEqual(fingerprint, hashDeliveryEventRequest({...event, eventText: 'Fejl i adresse'}));
});

test('fingerprints comments by delivery and normalized comment text', () => {
    const comment = { deliveryId: 42, commentText: ' Kunde ønsker bagdør ' };
    const fingerprint = hashDeliveryCommentRequest(comment);
    assert.equal(fingerprint, hashDeliveryCommentRequest({...comment, commentText: 'Kunde ønsker bagdør'}));
    assert.notEqual(fingerprint, hashDeliveryCommentRequest({...comment, commentText: 'Ring først'}));
});

test('fingerprints location samples by driver, route, coordinates, accuracy, and capture time', () => {
    const sample = {
        driverId: 7,
        routeId: 4,
        latitude: 55.6,
        longitude: 12.3,
        accuracy: 8,
        recordedAt: '2026-10-03T10:00:00.000Z'
    };
    const fingerprint = hashDriverLocationRequest(sample);
    assert.equal(fingerprint, hashDriverLocationRequest(sample));
    assert.notEqual(fingerprint, hashDriverLocationRequest({...sample, latitude: 55.7}));
    assert.notEqual(fingerprint, hashDriverLocationRequest({...sample, recordedAt: '2026-10-03T10:02:00.000Z'}));
});

test('replays the stored response for the same driver, key, and payload', async () => {
    const database = createMemoryDatabase();
    const input = {
        driverId: 7,
        idempotencyKey: IDEMPOTENCY_KEY,
        deliveryId: 42,
        actionType: 'delivery-photo',
        requestHash: requestHash()
    };

    assert.deepEqual(await reserveIdempotencyKey(database, input), { reserved: true });
    const responseBody = { success: true, photoUrl: '/uploads/photo-a.jpg' };
    await saveIdempotencyResponse(database, {
        ...input,
        status: 200,
        body: responseBody
    });

    assert.deepEqual(await reserveIdempotencyKey(database, input), {
        replay: true,
        status: 200,
        body: responseBody
    });
});

test('rejects a reused key with a changed request and scopes keys by driver', async () => {
    const database = createMemoryDatabase();
    const input = {
        driverId: 7,
        idempotencyKey: IDEMPOTENCY_KEY,
        deliveryId: 42,
        actionType: 'delivery-photo',
        requestHash: requestHash()
    };

    await reserveIdempotencyKey(database, input);
    assert.deepEqual(await reserveIdempotencyKey(database, {
        ...input,
        requestHash: requestHash('different-photo')
    }), { conflict: true });
    assert.deepEqual(await reserveIdempotencyKey(database, {
        ...input,
        driverId: 8
    }), { reserved: true });
});

test('keeps best-effort audits by default and propagates errors for transactional audits', async () => {
    const database = {
        async query() {
            throw new Error('audit storage unavailable');
        }
    };
    const originalError = console.error;
    console.error = () => {};

    try {
        await assert.doesNotReject(logDeliveryAction(42, 7, 'PHOTO', {}, database));
        await assert.rejects(
            logDeliveryAction(42, 7, 'PHOTO', {}, database, { throwOnError: true }),
            /audit storage unavailable/
        );
    } finally {
        console.error = originalError;
    }
});
