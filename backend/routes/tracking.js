/*
 * Customer tracking routes.
 *
 * The public endpoint is intentionally token-only and returns no customer,
 * driver, route, address, or delivery details beyond the latest coordinates.
 */
const express = require('express');
const pool = require('../db');
const { hashTrackingToken, issueTrackingToken } = require('../services/trackingToken');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

const inactiveDeliveryStatuses = [
    'LEVERET',
    'ANNULLERET',
    'CANCELLED',
    'AFBRUDT'
];

// Issues a new customer link for a delivery assigned to the requesting driver.
router.post('/api/deliveries/:deliveryId/tracking-token', async function(req, res) {
    const deliveryId = parsePositiveInteger(req.params.deliveryId);
    const driverId = parsePositiveInteger(req.body.driver_id);

    if (!deliveryId || !driverId) {
        return res.status(400).json({
            error: 'Ugyldigt leverings- eller chauffør-ID'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                d.delivery_id,
                d.status,
                r.driver_id
             FROM deliveries d
             JOIN routes r ON r.route_id = d.route_id
             WHERE d.delivery_id = $1`,
            [deliveryId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: 'Leveringen blev ikke fundet'
            });
        }

        const delivery = result.rows[0];

        if (Number(delivery.driver_id) !== Number(driverId)) {
            return res.status(403).json({
                error: 'Leveringen tilhører ikke denne chauffør'
            });
        }

        if (inactiveDeliveryStatuses.includes(String(delivery.status).toUpperCase())) {
            return res.status(409).json({
                error: 'Tracking kan ikke aktiveres for denne levering'
            });
        }

        const token = await issueTrackingToken(deliveryId);

        return res.status(201).json({
            success: true,
            token,
            tracking_path: `/track.html?token=${encodeURIComponent(token)}`
        });
    } catch (err) {
        console.error('Fejl ved oprettelse af tracking-link:', err);
        return res.status(500).json({
            error: 'Kunne ikke oprette tracking-link'
        });
    }
});

// Returns only the latest driver coordinates for an active customer token.
router.get('/api/public/tracking/:token', async function(req, res) {
    const token = String(req.params.token || '');

    if (!/^[a-f0-9]{64}$/i.test(token)) {
        return res.status(404).json({
            error: 'Tracking-linket er ikke gyldigt'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                dl.latitude,
                dl.longitude,
                dl.accuracy_m,
                dl.recorded_at
             FROM delivery_tracking_tokens t
             JOIN deliveries d ON d.delivery_id = t.delivery_id
             JOIN routes r ON r.route_id = d.route_id
             LEFT JOIN LATERAL (
                SELECT latitude, longitude, accuracy_m, recorded_at
                FROM driver_locations
                WHERE driver_id = r.driver_id
                  AND route_id = r.route_id
                ORDER BY recorded_at DESC
                LIMIT 1
             ) dl ON TRUE
             WHERE t.token_hash = $1
               AND t.revoked_at IS NULL
               AND (t.expires_at IS NULL OR t.expires_at > NOW())
               AND UPPER(d.status) <> ALL($2::text[])`,
            [hashTrackingToken(token), inactiveDeliveryStatuses]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: 'Tracking-linket er udløbet eller ikke gyldigt'
            });
        }

        return res.status(200).json({
            active: true,
            location: result.rows[0].latitude === null
                ? null
                : result.rows[0]
        });
    } catch (err) {
        console.error('Fejl ved offentlig tracking:', err);
        return res.status(500).json({
            error: 'Tracking er midlertidigt utilgængelig'
        });
    }
});

module.exports = router;