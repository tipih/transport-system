/*
 * Driver location routes.
 *
 * Receives browser geolocation updates from the frontend and stores them in
 * driver_locations. Also exposes the latest known position for a driver. Input
 * validation keeps invalid coordinates and accuracy values out of the database.
 */
const express = require('express');
const pool = require('../db');
const { requireDriverSession } = require('../middleware/driverSession');
const { hashDriverLocationRequest, isValidIdempotencyKey } = require('../services/idempotency');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

// Validates and stores a session-owned, replay-safe browser geolocation sample.
router.post('/api/locations', requireDriverSession, async function (req, res) {
    const driverId = req.driverId;
    const routeId = req.body.route_id == null
        ? null
        : parsePositiveInteger(req.body.route_id);
    const latitude = req.body.latitude;
    const longitude = req.body.longitude;
    const accuracy = req.body.accuracy_m == null || req.body.accuracy_m === ''
        ? null
        : Number(req.body.accuracy_m);
    const recordedAt = req.body.recorded_at == null
        ? new Date()
        : new Date(req.body.recorded_at);
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();

    if (req.body.route_id != null && !routeId) {
        return res.status(400).json({ error: 'Ugyldigt tur-ID' });
    }
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
        return res.status(400).json({ error: 'Ugyldig latitude' });
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        return res.status(400).json({ error: 'Ugyldig longitude' });
    }
    if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) {
        return res.status(400).json({ error: 'Ugyldig positionsnoejagtighed' });
    }
    if (Number.isNaN(recordedAt.getTime()) ||
        (idempotencyKey && typeof req.body.recorded_at !== 'string')) {
        return res.status(400).json({ error: 'Ugyldigt positionstidspunkt' });
    }
    if (idempotencyKey && !isValidIdempotencyKey(idempotencyKey)) {
        return res.status(400).json({ error: 'Ugyldig Idempotency-Key' });
    }

    const requestHash = idempotencyKey
        ? hashDriverLocationRequest({ driverId, routeId, latitude, longitude, accuracy, recordedAt })
        : null;
    let client;

    try {
        client = await pool.connect();
        await client.query('BEGIN');

        if (routeId) {
            const route = await client.query(
                'SELECT driver_id FROM routes WHERE route_id = $1 FOR SHARE',
                [routeId]
            );
            if (route.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ error: 'Turen blev ikke fundet' });
            }
            if (Number(route.rows[0].driver_id) !== Number(driverId)) {
                await client.query('ROLLBACK');
                return res.status(403).json({ error: 'Turen tilhører ikke denne chauffør' });
            }
        }

        const result = await client.query(
            `INSERT INTO driver_locations (
                driver_id, route_id, latitude, longitude, accuracy_m,
                recorded_at, idempotency_key, request_hash
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (driver_id, idempotency_key)
                 WHERE idempotency_key IS NOT NULL
             DO NOTHING
             RETURNING location_id, driver_id, route_id, latitude, longitude, accuracy_m, recorded_at`,
            [driverId, routeId, latitude, longitude, accuracy, recordedAt, idempotencyKey || null, requestHash]
        );

        if (result.rowCount === 0 && idempotencyKey) {
            const existing = await client.query(
                `SELECT location_id, driver_id, route_id, latitude, longitude, accuracy_m,
                        recorded_at, request_hash
                 FROM driver_locations
                 WHERE driver_id = $1 AND idempotency_key = $2
                 FOR UPDATE`,
                [driverId, idempotencyKey]
            );
            const sample = existing.rows[0];
            if (!sample) throw new Error('Location idempotency record disappeared');
            if (sample.request_hash.trim() !== requestHash) {
                await client.query('ROLLBACK');
                return res.status(409).json({ error: 'Idempotency-Key er allerede brugt til en anden position' });
            }

            delete sample.request_hash;
            await client.query('ROLLBACK');
            return res.status(200).json({ success: true, location: sample });
        }

        await client.query('COMMIT');
        return res.status(201).json({ success: true, location: result.rows[0] });
    } catch (err) {
        if (client) {
            await client.query('ROLLBACK').catch(rollbackError => {
                console.error('Fejl ved rollback af position:', rollbackError);
            });
        }
        console.error('Fejl ved gemning af position:', err);
        return res.status(500).json({
            error: 'Kunne ikke gemme position',
            details: err.message
        });
    } finally {
        if (client) client.release();
    }
});

// Returns the latest recorded location for one driver ID.
router.get(
    '/api/locations/driver/:driverId/latest',
    requireDriverSession,
    async function (req, res) {
        const driverId = parsePositiveInteger(
            req.params.driverId
        );

        if (!driverId) {
            return res.status(400).json({
                error: 'Ugyldigt chauffoer-ID'
            });
        }

        if (Number(driverId) !== Number(req.driverId)) {
            return res.status(403).json({ error: 'Positionen tilhører ikke denne chauffør' });
        }

        try {
            const result = await pool.query(
                `SELECT
                    location_id,
                    driver_id,
                    route_id,
                    latitude,
                    longitude,
                    accuracy_m,
                    recorded_at
                 FROM driver_locations
                 WHERE driver_id = $1
                 ORDER BY recorded_at DESC
                 LIMIT 1`,
                [driverId]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Ingen position fundet'
                });
            }

            return res.status(200).json(
                result.rows[0]
            );
        } catch (err) {
            console.error(
                'Fejl ved hentning af position:',
                err
            );

            return res.status(500).json({
                error: 'Kunne ikke hente position',
                details: err.message
            });
        }
    }
);

module.exports = router;
