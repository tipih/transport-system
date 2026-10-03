/*
 * Internal delivery audit log.
 *
 * Audit writes are best-effort so a temporary logging failure does not make a
 * valid delivery action fail. The log is not exposed through a public endpoint.
 */
const pool = require('../db');

// Records one internal action associated with a delivery and driver.
async function logDeliveryAction(deliveryId, driverId, action, metadata = {}, db = pool, { throwOnError = false } = {}) {
    try {
        await db.query(
            `INSERT INTO delivery_audit_log (
                delivery_id,
                driver_id,
                action,
                metadata
             )
             VALUES ($1, $2, $3, $4::jsonb)`,
            [deliveryId, driverId || null, action, JSON.stringify(metadata)]
        );
    } catch (err) {
        console.error('Kunne ikke skrive audit-log:', err.message);
        if (throwOnError) throw err;
    }
}

module.exports = {
    logDeliveryAction
};