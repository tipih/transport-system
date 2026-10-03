/*
 * Route listing routes.
 *
 * Returns the routes assigned to a driver and applies the route status service
 * before responding. The module exposes both the recommended endpoint and the
 * compatibility endpoint used by the current frontend.
 */
const express = require('express');
const pool = require('../db');
const { requireDriverSession } = require('../middleware/driverSession');
const { getEffectiveRouteStatus } = require('../services/routeStatus');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

// Validates the requested driver and returns routes with effective progress status.
async function getRoutesForDriver(req, res) {
    const driverId = parsePositiveInteger(
        req.params.driverId
    );

    if (!driverId) {
        return res.status(400).json({
            error: 'Ugyldigt chauffør-ID'
        });
    }

    if (Number(driverId) !== Number(req.driverId)) {
        return res.status(403).json({
            error: 'Turen tilhører ikke denne chauffør'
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

// Keeps the older /driver/:driverId route path as an alias for existing clients.
router.get(
    '/api/routes/driver/:driverId',
    requireDriverSession,
    getRoutesForDriver
);

// Recommended session-protected endpoint for the authenticated driver's routes.
router.get(
    '/api/routes/:driverId',
    requireDriverSession,
    getRoutesForDriver
);

// Returns the authenticated driver's deliveries in the iPhone RouteStop shape.
router.get('/api/Rute/Get', requireDriverSession, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                r.route_date AS "Date",
                d.delivery_id::text AS "DeliveryID",
                COALESCE(d.packages_count, 0) AS "Colli",
                d.stop_order::text AS "StopNrTekst",
                d.contents AS "pakke_indhold",
                d.customer_name AS "DestName",
                d.customer_phone AS "DestTelephone_Mob",
                d.address AS "DestAdr",
                d.postal_code AS "DestZip",
                d.city AS "DestCity",
                d.estimated_arrival AS "DelTime",
                d.status AS "DeliveryStatus",
                r.status AS "Planning_Status",
                d.stop_order AS "StopNr",
                r.route_id::text AS "RouteRef",
                r.route_id AS "ActualRouteId",
                UPPER(r.status) = 'I GANG' AS "Actual",
                COALESCE(d.weight_kg, 0)::float8 AS "Vægt",
                COALESCE(d.volume_m3, 0)::float8 AS "Volumen",
                COALESCE(d.contents, '') AS "DeliveryText"
             FROM routes r
             JOIN deliveries d ON d.route_id = r.route_id
             WHERE r.driver_id = $1
             ORDER BY r.route_date ASC, r.route_id ASC, d.stop_order ASC`,
            [req.driverId]
        );

        const effectiveStatusByRoute = new Map();
        for (const stop of result.rows) {
            const routeId = Number(stop.ActualRouteId);
            if (!effectiveStatusByRoute.has(routeId)) {
                effectiveStatusByRoute.set(
                    routeId,
                    await getEffectiveRouteStatus(routeId, stop.Planning_Status)
                );
            }
            stop.Planning_Status = effectiveStatusByRoute.get(routeId);
        }

        return res.status(200).json(result.rows);
    } catch (err) {
        console.error('Fejl ved hentning af iPhone-kompatible rutedata:', err);
        return res.status(500).json({
            error: 'Kunne ikke hente ture'
        });
    }
});

// Returns the authenticated driver's historic routes in the iPhone DTO shape.
router.get(
    '/api/historicroute/GetHistoricRoutes',
    requireDriverSession,
    async (req, res) => {
        const requestedDriverId = req.query.userId
            ? parsePositiveInteger(req.query.userId)
            : req.driverId;

        if (!requestedDriverId) {
            return res.status(400).json({
                error: 'Ugyldigt chauffør-ID'
            });
        }

        if (Number(requestedDriverId) !== Number(req.driverId)) {
            return res.status(403).json({
                error: 'Historikken tilhører ikke denne chauffør'
            });
        }

        try {
            const result = await pool.query(
                `SELECT
                    r.route_id AS "ActualRouteID",
                    r.route_id AS "RouteID",
                    r.driver_id AS "EmployeeID",
                    r.route_date AS "DriveDate",
                    0 AS "Type",
                    0 AS "LaveringsStatus",
                    'Tur #' || r.route_id::text AS "RouteRef",
                    NULL::text AS "Comment",
                    NULL::text AS "GPS_Tracker",
                    NULL::text AS "PortNr",
                    FALSE AS "Picked"
                 FROM routes r
                 WHERE r.driver_id = $1
                 ORDER BY r.route_date DESC, r.route_id ASC`,
                [req.driverId]
            );

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error('Fejl ved hentning af historiske ture:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente historiske ture'
            });
        }
    }
);

// Returns the stops for one historic route after checking route ownership.
router.get(
    '/api/historicroute/GetHistoricRouteDetails',
    requireDriverSession,
    async (req, res) => {
        const routeId = parsePositiveInteger(req.query.actualRouteid);

        if (!routeId) {
            return res.status(400).json({
                error: 'Ugyldigt tur-ID'
            });
        }

        try {
            const routeResult = await pool.query(
                `SELECT driver_id
                 FROM routes
                 WHERE route_id = $1`,
                [routeId]
            );

            if (routeResult.rowCount === 0) {
                return res.status(404).json({
                    error: 'Turen blev ikke fundet'
                });
            }

            if (Number(routeResult.rows[0].driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Historikken tilhører ikke denne chauffør'
                });
            }

            const result = await pool.query(
                `SELECT
                    r.route_date AS "Date",
                    d.stop_order AS "StopNr",
                    d.delivery_id::text AS "DeliveryID",
                    NULL::text AS "CustomerOrderRef",
                    COALESCE(d.packages_count, 0) AS "Colli",
                    d.contents AS "pakke_indhold",
                    (
                        SELECT p.barcode
                        FROM delivery_packages p
                        WHERE p.delivery_id = d.delivery_id
                        ORDER BY p.package_no ASC
                        LIMIT 1
                    ) AS "pakke_ID",
                    d.customer_name AS "DestName",
                    d.address AS "DestAdr",
                    NULL::text AS "DestAdr2",
                    d.postal_code AS "DestZip",
                    d.city AS "DestCity",
                    d.customer_name AS "DestContact",
                    d.stop_order::text AS "StopNrTekst",
                    1 AS "DeliveryType"
                 FROM deliveries d
                 JOIN routes r ON r.route_id = d.route_id
                 WHERE r.route_id = $1
                 ORDER BY d.stop_order ASC`,
                [routeId]
            );

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error('Fejl ved hentning af stop fra historisk tur:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente turhistorik'
            });
        }
    }
);

module.exports = router;
