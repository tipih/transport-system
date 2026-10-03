/*
 * Traccar Client ingestion.
 *
 * Accepts background GPS updates from the Traccar Client app (OsmAnd protocol:
 * query/form parameters, or the JSON body used by newer app versions) and
 * stores them in driver_locations. The app's "Device identifier" must be the
 * driver ID, and its server URL must include the shared TRACCAR_TOKEN path
 * segment: https://<host>/api/locations/traccar/<TRACCAR_TOKEN>
 */
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

// Compares the configured Traccar token without leaking timing information.
function tokensMatch(receivedToken, configuredToken) {
    const received = Buffer.from(receivedToken);
    const configured = Buffer.from(configuredToken);

    return received.length === configured.length &&
        crypto.timingSafeEqual(received, configured);
}

// Parses Traccar timestamps expressed as epoch seconds, milliseconds, or date text.
function parseTimestamp(value) {
    if (value == null || value === '') return null;
    const numeric = Number(value);
    const date = Number.isFinite(numeric)
        // Seconds vs. milliseconds since epoch.
        ? new Date(numeric < 1e12 ? numeric * 1000 : numeric)
        : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

// Normalizes both OsmAnd parameter style and the newer JSON body style.
function extractPosition(req) {
    const body = req.body || {};

    if (body.location && typeof body.location === 'object') {
        const coords = body.location.coords || {};
        return {
            deviceId: body.device_id,
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracy: coords.accuracy,
            timestamp: body.location.timestamp
        };
    }

    const params = { ...req.query, ...body };
    let latitude = params.lat;
    let longitude = params.lon;

    if (params.location && latitude == null) {
        [latitude, longitude] = String(params.location).split(',');
    }

    return {
        deviceId: params.id || params.deviceid,
        latitude,
        longitude,
        accuracy: params.accuracy,
        timestamp: params.timestamp
    };
}

// Authenticates one Traccar update, normalizes it, and persists its driver location.
async function handleTraccar(req, res) {
    const configuredToken = String(process.env.TRACCAR_TOKEN || '');
    const receivedToken = String(req.params.token || '');

    if (!configuredToken || !tokensMatch(receivedToken, configuredToken)) {
        return res.status(404).json({ error: 'Endpoint blev ikke fundet' });
    }

    const position = extractPosition(req);
    const driverId = parsePositiveInteger(position.deviceId);
    const latitude = Number(position.latitude);
    const longitude = Number(position.longitude);
    const accuracy = position.accuracy == null || position.accuracy === ''
        ? null
        : Number(position.accuracy);
    const recordedAt = parseTimestamp(position.timestamp) || new Date();

    if (
        !driverId ||
        !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0))
    ) {
        // 400 makes the app drop the point instead of retrying it forever.
        return res.status(400).json({ error: 'Ugyldig position' });
    }

    try {
        // Reuse the route the driver last reported from the web app today.
        const result = await pool.query(
            `INSERT INTO driver_locations (
                driver_id, route_id, latitude, longitude, accuracy_m, recorded_at
             )
             SELECT
                d.driver_id,
                (
                    SELECT l.route_id
                    FROM driver_locations l
                    WHERE l.driver_id = d.driver_id
                      AND l.route_id IS NOT NULL
                      AND l.recorded_at > NOW() - INTERVAL '12 hours'
                    ORDER BY l.recorded_at DESC
                    LIMIT 1
                ),
                $2, $3, $4, $5
             FROM drivers d
             WHERE d.driver_id = $1
             RETURNING location_id`,
            [driverId, latitude, longitude, accuracy, recordedAt]
        );

        if (result.rowCount === 0) {
            return res.status(400).json({ error: 'Ukendt chauffoer' });
        }

        return res.status(200).json({ success: true });
    } catch (err) {
        console.error('Fejl ved Traccar-position:', err);
        return res.status(500).json({ error: 'Kunne ikke gemme position' });
    }
}

// Accepts OsmAnd query/form GPS updates and delegates them to the shared parser.
router.get('/api/locations/traccar/:token', handleTraccar);
// Accepts Traccar POST updates and delegates them to the shared parser.
router.post('/api/locations/traccar/:token', handleTraccar);

module.exports = router;
