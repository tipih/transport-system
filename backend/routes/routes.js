/*
 * Route listing routes.
 *
 * Returns the routes assigned to a driver and applies the route status service
 * before responding. The module exposes both the recommended endpoint and the
 * compatibility endpoint used by the current frontend.
 */
const express = require('express');
const pool = require('../db');
const { getEffectiveRouteStatus } = require('../services/routeStatus');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

async function getRoutesForDriver(req, res) {
    const driverId = parsePositiveInteger(
        req.params.driverId
    );

    if (!driverId) {
        return res.status(400).json({
            error: 'Ugyldigt chauffør-ID'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                route_id,
                driver_id,
                route_date,
                status
             FROM routes
             WHERE driver_id = $1
             ORDER BY
                CASE
                    WHEN UPPER(status) = 'I GANG' THEN 1
                    WHEN UPPER(status) = 'PLANLAGT' THEN 2
                    WHEN UPPER(status) = 'AFSLUTTET' THEN 3
                    ELSE 4
                END,
                route_date ASC,
                route_id ASC`,
            [driverId]
        );

        for (const route of result.rows) {
            route.status = await getEffectiveRouteStatus(
                route.route_id,
                route.status
            );
        }

        return res.status(200).json(result.rows);
    } catch (err) {
        console.error(
            'Fejl ved hentning af ture:',
            err
        );

        return res.status(500).json({
            error: 'Kunne ikke hente ture',
            details: err.message
        });
    }
}

router.get(
    '/api/routes/driver/:driverId',
    getRoutesForDriver
);

router.get(
    '/api/routes/:driverId',
    getRoutesForDriver
);

module.exports = router;
