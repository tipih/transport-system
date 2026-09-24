/*
 * Customer tracking token service.
 *
 * Raw bearer tokens are returned only when a link is issued. The database stores
 * only a SHA-256 hash, so a database read alone cannot be used as a customer link.
 */
const crypto = require('crypto');
const pool = require('../db');

// Creates a cryptographically random token for a customer tracking link.
function createTrackingToken() {
    return crypto.randomBytes(32).toString('hex');
}

// Hashes a raw token before it is compared with the database value.
function hashTrackingToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

// Replaces the delivery token and returns the raw value exactly once.
async function issueTrackingToken(deliveryId, db = pool) {
    const token = createTrackingToken();
    const tokenHash = hashTrackingToken(token);

    await db.query(
        `INSERT INTO delivery_tracking_tokens (
            delivery_id,
            token_hash,
            revoked_at
         )
         VALUES ($1, $2, NULL)
         ON CONFLICT (delivery_id)
         DO UPDATE SET
            token_hash = EXCLUDED.token_hash,
            created_at = NOW(),
            expires_at = NULL,
            revoked_at = NULL`,
        [deliveryId, tokenHash]
    );

    return token;
}

// Permanently revokes the current customer link for a delivery.
async function revokeTrackingToken(deliveryId, db = pool) {
    await db.query(
        `UPDATE delivery_tracking_tokens
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE delivery_id = $1`,
        [deliveryId]
    );
}

module.exports = {
    hashTrackingToken,
    issueTrackingToken,
    revokeTrackingToken
};