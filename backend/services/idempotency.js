const crypto = require('crypto');
const fs = require('fs');

const IDEMPOTENCY_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Returns whether a header value is a UUID accepted as an idempotency key.
function isValidIdempotencyKey(value) {
    return typeof value === 'string' && IDEMPOTENCY_KEY_PATTERN.test(value);
}

// Creates a stable fingerprint for the delivery photo/status request payload.
function hashDeliveryPhotoRequest({ deliveryId, status, photoHash }) {
    return crypto.createHash('sha256')
        .update(JSON.stringify({
            actionType: 'delivery-photo',
            deliveryId: Number(deliveryId),
            status: String(status).toUpperCase(),
            photoHash: photoHash || null
        }))
        .digest('hex');
}

// Creates a stable fingerprint for a delivery signature upload.
function hashDeliverySignatureRequest({ deliveryId, signatureHash }) {
    return crypto.createHash('sha256')
        .update(JSON.stringify({
            actionType: 'delivery-signature',
            deliveryId: Number(deliveryId),
            signatureHash
        }))
        .digest('hex');
}

// Creates a stable fingerprint for a barcode scan or manual package check.
function hashPackageScanRequest({ deliveryId, routeId, barcode, manuallyRegistered = false }) {
    return crypto.createHash('sha256')
        .update(JSON.stringify({
            actionType: 'package-scan',
            deliveryId: Number(deliveryId),
            routeId: Number(routeId),
            barcode: String(barcode).trim(),
            manuallyRegistered: Boolean(manuallyRegistered)
        }))
        .digest('hex');
}

// Creates a stable fingerprint for a fixed delivery event selection.
function hashDeliveryEventRequest({ deliveryId, eventText }) {
    return crypto.createHash('sha256')
        .update(JSON.stringify({
            actionType: 'delivery-event',
            deliveryId: Number(deliveryId),
            eventText: String(eventText).trim()
        }))
        .digest('hex');
}

// Creates a stable fingerprint for a delivery comment request.
function hashDeliveryCommentRequest({ deliveryId, commentText }) {
    return crypto.createHash('sha256')
        .update(JSON.stringify({
            actionType: 'delivery-comment',
            deliveryId: Number(deliveryId),
            commentText: String(commentText).trim()
        }))
        .digest('hex');
}

// Creates a stable fingerprint for one driver's sampled location update.
function hashDriverLocationRequest({ driverId, routeId, latitude, longitude, accuracy, recordedAt }) {
    return crypto.createHash('sha256')
        .update(JSON.stringify({
            actionType: 'driver-location',
            driverId: Number(driverId),
            routeId: routeId == null ? null : Number(routeId),
            latitude: Number(latitude),
            longitude: Number(longitude),
            accuracy: accuracy == null ? null : Number(accuracy),
            recordedAt: new Date(recordedAt).toISOString()
        }))
        .digest('hex');
}

// Hashes an uploaded file incrementally so large images are not read all at once.
async function hashUploadedFile(filePath) {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    for await (const chunk of stream) hash.update(chunk);
    return hash.digest('hex');
}

// Reserves a new key or returns the stored response/conflict for a prior request.
async function reserveIdempotencyKey(db, { driverId, idempotencyKey, deliveryId, actionType, requestHash }) {
    if (!isValidIdempotencyKey(idempotencyKey)) {
        throw new TypeError('A valid idempotency key is required');
    }

    const inserted = await db.query(
        `INSERT INTO delivery_idempotency_keys (
            driver_id,
            idempotency_key,
            delivery_id,
            action_type,
            request_hash
         )
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (driver_id, idempotency_key) DO NOTHING
         RETURNING idempotency_key`,
        [driverId, idempotencyKey, deliveryId, actionType, requestHash]
    );

    if (inserted.rowCount === 1) return { reserved: true };

    const existing = await db.query(
        `SELECT
            delivery_id,
            action_type,
            request_hash,
            response_status,
            response_body
         FROM delivery_idempotency_keys
         WHERE driver_id = $1
           AND idempotency_key = $2
         FOR UPDATE`,
        [driverId, idempotencyKey]
    );
    const record = existing.rows[0];
    if (!record) throw new Error('Idempotency record disappeared during reservation');

    if (
        Number(record.delivery_id) !== Number(deliveryId) ||
        record.action_type !== actionType ||
        record.request_hash.trim() !== requestHash
    ) {
        return { conflict: true };
    }

    if (record.response_status === null || record.response_body === null) {
        return { incomplete: true };
    }

    return {
        replay: true,
        status: record.response_status,
        body: record.response_body
    };
}

// Stores the first successful response on the reserved key inside its transaction.
async function saveIdempotencyResponse(db, { driverId, idempotencyKey, requestHash, status, body }) {
    const result = await db.query(
        `UPDATE delivery_idempotency_keys
         SET response_status = $1,
             response_body = $2::jsonb,
             updated_at = NOW()
         WHERE driver_id = $3
           AND idempotency_key = $4
           AND request_hash = $5
           AND response_status IS NULL`,
        [status, JSON.stringify(body), driverId, idempotencyKey, requestHash]
    );

    if (result.rowCount !== 1) {
        throw new Error('Idempotency response could not be stored');
    }
}

module.exports = {
    hashDeliveryPhotoRequest,
    hashDeliverySignatureRequest,
    hashDeliveryEventRequest,
    hashDeliveryCommentRequest,
    hashDriverLocationRequest,
    hashPackageScanRequest,
    hashUploadedFile,
    isValidIdempotencyKey,
    reserveIdempotencyKey,
    saveIdempotencyResponse
};
