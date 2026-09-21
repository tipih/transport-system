/*
 * Driver location routes.
 *
 * Receives browser geolocation updates from the frontend and stores them in
 * driver_locations. Also exposes the latest known position for a driver. Input
 * validation keeps invalid coordinates and accuracy values out of the database.
 */
const express = require('express');
const pool = require('../db');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

router.post('/api/locations', async function (req, res) {
    const driverId = parsePositiveInteger(
        req.body.driver_id
    );

    const routeId = req.body.route_id
        ? parsePositiveInteger(req.body.route_id)
        : null;

    const latitude = Number(
        req.body.latitude
    );

    const longitude = Number(
        req.body.longitude
    );

    const accuracy = req.body.accuracy_m == null
        ? null
        : Number(req.body.accuracy_m);

    if (!driverId) {
        return res.status(400).json({
            error: 'Ugyldigt chauffoer-ID'
        });
    }

    if (
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90
    ) {
        return res.status(400).json({
            error: 'Ugyldig latitude'
        });
    }

    if (
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
    ) {
        return res.status(400).json({
            error: 'Ugyldig longitude'
        });
    }

    if (
        accuracy !== null &&
        (
            !Number.isFinite(accuracy) ||
            accuracy < 0
        )
    ) {
        return res.status(400).json({
            error: 'Ugyldig positionsnoejagtighed'
        });
    }

    try {
        const result = await pool.query(
            `INSERT INTO driver_locations (
                driver_id,
                route_id,
                latitude,
                longitude,
                accuracy_m
             )
             VALUES ($1, $2, $3, $4, $5)
             RETURNING
                location_id,
                driver_id,
                route_id,
                latitude,
                longitude,
                accuracy_m,
                recorded_at`,
            [
                driverId,
                routeId,
                latitude,
                longitude,
                accuracy
            ]
        );

        return res.status(201).json({
            success: true,
            location: result.rows[0]
        });
    } catch (err) {
        console.error(
            'Fejl ved gemning af position:',
            err
        );

        return res.status(500).json({
            error: 'Kunne ikke gemme position',
            details: err.message
        });
    }
});

router.get(
    '/api/locations/driver/:driverId/latest',
    async function (req, res) {
        const driverId = parsePositiveInteger(
            req.params.driverId
        );

        if (!driverId) {
            return res.status(400).json({
                error: 'Ugyldigt chauffoer-ID'
            });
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
