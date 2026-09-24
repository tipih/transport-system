/*
 * Route status service.
 *
 * Calculates the status that should be shown for a route based on delivery
 * progress. Routes with some delivered stops are shown as I GANG, routes where
 * every stop is delivered are AFSLUTTET, and untouched routes keep their stored
 * status. Delivery routes use this after status changes and route listing uses
 * it to avoid stale route statuses.
 */
const pool = require('../db');

// Calculates route status using the supplied database executor.
async function getEffectiveRouteStatus(routeId, storedStatus, db = pool) {
    const result = await db.query(
        `SELECT
            COUNT(*) FILTER (
                WHERE UPPER(status) = 'LEVERET'
            ) AS delivered_count,
            COUNT(*) AS stop_count
         FROM deliveries
         WHERE route_id = $1`,
        [routeId]
    );

    const deliveredCount = Number(
        result.rows[0].delivered_count
    );
    const stopCount = Number(
        result.rows[0].stop_count
    );

    if (deliveredCount === 0) {
        return storedStatus;
    }

    return deliveredCount === stopCount
        ? 'AFSLUTTET'
        : 'I GANG';
}

module.exports = {
    getEffectiveRouteStatus
};
