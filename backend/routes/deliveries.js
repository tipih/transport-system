/*
 * Delivery and stop routes.
 *
 * Owns the delivery stop API used by the driver app: loading stops for a route,
 * creating demo stops when a route has none, logging SMS attempts, uploading
 * delivery photos, marking deliveries as delivered, and resetting mistaken
 * completions. Route status is recalculated after delivery state changes.
 */
const express = require('express');
const path = require('path');
const pool = require('../db');
const { requireDriverSession } = require('../middleware/driverSession');
const { getEffectiveRouteStatus } = require('../services/routeStatus');
const { logDeliveryAction } = require('../services/auditLog');
const { revokeTrackingToken } = require('../services/trackingToken');
const { parsePositiveInteger } = require('../utils/ids');
const {
    removeUploadedFile,
    upload,
    uploadDir,
    validateUploadedImage
} = require('../utils/uploads');

const router = express.Router();

const deliveryEventOptions = [
    'Leveret',
    'Varer afhentet',
    'Ingen hjemme',
    'Fejl i adresse',
    'Sat u/kvittering',
    'Modt. Nægtet'
];

const customerNames = [
    'Maja Nielsen',
    'Jonas Kristensen',
    'Sofie Larsen',
    'Emil Rasmussen',
    'Clara Madsen',
    'Oliver Pedersen',
    'Alma Sørensen',
    'William Thomsen',
    'Freja Andersen',
    'Noah Poulsen'
];

const streetNames = [
    'Industrivej',
    'Algade',
    'Ringstedvej',
    'Københavnsvej',
    'Skomagergade',
    'Vindingevej',
    'Holbækvej',
    'Møllehusvej',
    'Søndre Ringvej',
    'Trekroner Centervej'
];

function selectStopsForRoute(routeId) {
    return pool.query(
        `SELECT
            delivery_id,
            route_id,
            stop_order,
            customer_name,
            customer_phone,
            address,
            postal_code,
            city,
            packages_count,
            weight_kg,
            volume_m3,
            contents,
            estimated_arrival,
            status,
            CASE
                WHEN photo_url IS NULL THEN NULL
                ELSE '/api/deliveries/' || delivery_id || '/photo'
            END AS photo_url,
            CASE
                WHEN signature_url IS NULL THEN NULL
                ELSE '/api/deliveries/' || delivery_id || '/signature'
            END AS signature_url,
            (
                SELECT COUNT(*)
                FROM delivery_events
                WHERE delivery_events.delivery_id = deliveries.delivery_id
            )::int AS event_count,
            (
                SELECT COUNT(*)
                FROM delivery_comments
                WHERE delivery_comments.delivery_id = deliveries.delivery_id
            )::int AS comment_count
            ,(
                SELECT COUNT(*)
                FROM delivery_packages
                WHERE delivery_packages.delivery_id = deliveries.delivery_id
            )::int AS package_count
            ,(
                SELECT COUNT(*)
                FROM delivery_packages
                WHERE delivery_packages.delivery_id = deliveries.delivery_id
                    AND UPPER(delivery_packages.status) = 'SCANNED'
            )::int AS package_scanned_count
         FROM deliveries
         WHERE route_id = $1
         ORDER BY stop_order ASC`,
        [routeId]
    );
}

// Streams one delivery media file only to its assigned driver.
async function sendProtectedDeliveryMedia(req, res, columnName) {
    const deliveryId = parsePositiveInteger(req.params.deliveryId);

    if (!deliveryId) {
        return res.status(400).json({
            error: 'Ugyldigt leverings-ID'
        });
    }

    const result = await pool.query(
        `SELECT
            d.${columnName} AS media_path,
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

    const media = result.rows[0];
    if (Number(media.driver_id) !== Number(req.driverId)) {
        return res.status(403).json({
            error: 'Du har ikke adgang til denne fil'
        });
    }

    if (!media.media_path) {
        return res.status(404).json({
            error: 'Filen blev ikke fundet'
        });
    }

    await logDeliveryAction(
        deliveryId,
        req.driverId,
        columnName === 'photo_url' ? 'MEDIA_VIEWED_PHOTO' : 'MEDIA_VIEWED_SIGNATURE'
    );

    return res.sendFile(
        path.basename(media.media_path),
        { root: uploadDir }
    );
}

// Sends a delivery photo to the assigned driver after session authorization.
router.get(
    '/api/deliveries/:deliveryId/photo',
    requireDriverSession,
    async (req, res) => {
        try {
            return await sendProtectedDeliveryMedia(req, res, 'photo_url');
        } catch (err) {
            console.error('Fejl ved hentning af leveringsfoto:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente leveringsfoto'
            });
        }
    }
);

// Sends a delivery signature to the assigned driver after session authorization.
router.get(
    '/api/deliveries/:deliveryId/signature',
    requireDriverSession,
    async (req, res) => {
        try {
            return await sendProtectedDeliveryMedia(req, res, 'signature_url');
        } catch (err) {
            console.error('Fejl ved hentning af underskrift:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente underskrift'
            });
        }
    }
);

async function createDemoStops(routeId) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        for (
            let stopOrder = 1;
            stopOrder <= 10;
            stopOrder += 1
        ) {
            const customerIndex =
                (stopOrder + routeId) %
                customerNames.length;

            const addressIndex =
                stopOrder % streetNames.length;

            const customerName =
                `${customerNames[customerIndex]} ` +
                `(Stop ${stopOrder})`;

            const customerPhone =
                `+45 20 12 34 ${String(
                    ((stopOrder - 1) % 10) + 1
                ).padStart(2, '0')}`;

            const address =
                `${streetNames[addressIndex]} ` +
                `${stopOrder * 2}, 4000 Roskilde`;

            const packagesCount =
                (stopOrder % 5) + 1;

            await client.query(
                `INSERT INTO deliveries (
                    route_id,
                    stop_order,
                    customer_name,
                    customer_phone,
                    address,
                    postal_code,
                    city,
                    packages_count,
                    weight_kg,
                    volume_m3,
                    contents,
                    status
                )
                VALUES (
                    $1,
                    $2,
                    $3,
                    $4,
                    $5,
                    $6,
                    $7,
                    $8,
                    $9,
                    $10,
                    $11,
                    $12
                )`,
                [
                    routeId,
                    stopOrder,
                    customerName,
                    customerPhone,
                    address,
                    '4000',
                    'Roskilde',
                    packagesCount,
                    packagesCount * 8.39,
                    1.2,
                    'Blandet gods',
                    'VENTER'
                ]
            );
        }

        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

router.get(
    '/api/routes/:routeId/stops',
    async (req, res) => {
        const routeId = parsePositiveInteger(
            req.params.routeId
        );

        if (!routeId) {
            return res.status(400).json({
                error: 'Ugyldigt tur-ID'
            });
        }

        try {
            const routeResult = await pool.query(
                `SELECT
                    route_id,
                    driver_id,
                    route_date,
                    status
                 FROM routes
                 WHERE route_id = $1`,
                [routeId]
            );

            if (routeResult.rowCount === 0) {
                return res.status(404).json({
                    error: 'Turen blev ikke fundet'
                });
            }

            let result = await selectStopsForRoute(routeId);

            if (result.rows.length === 0) {
                await createDemoStops(routeId);
                result = await selectStopsForRoute(routeId);
            }

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error(
                'Databasefejl ved hentning af stop:',
                err
            );

            return res.status(500).json({
                error: 'Kunne ikke hente stop',
                details: err.message
            });
        }
    }
);

// Loads package state through the provided database executor.
async function selectPackagesForDelivery(deliveryId, db = pool) {
    const result = await db.query(
        `SELECT
            package_id,
            delivery_id,
            package_no,
            barcode,
            status,
            scanned_at,
            manually_checked_at
         FROM delivery_packages
         WHERE delivery_id = $1
         ORDER BY package_no ASC,
            package_id ASC`,
        [deliveryId]
    );

    return result.rows;
}

router.get(
    '/api/deliveries/:deliveryId/packages',
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        try {
            const packages = await selectPackagesForDelivery(deliveryId);
            return res.status(200).json(packages);
        } catch (err) {
            console.error('Fejl ved hentning af pakker:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente pakker',
                details: err.message
            });
        }
    }
);

// Validates and records one package scan atomically with delivery status updates.
router.post(
    '/api/deliveries/:deliveryId/packages/scan',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const routeId = parsePositiveInteger(
            req.body.route_id
        );
        const scanDriverId = req.driverId;
        const barcode = String(
            req.body.barcode || ''
        ).trim();

        if (!deliveryId) {
            return res.status(400).json({
                valid: false,
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (!routeId) {
            return res.status(400).json({
                valid: false,
                reason: 'INVALID_ROUTE',
                error: 'Ugyldigt tur-ID'
            });
        }

        if (!barcode) {
            return res.status(400).json({
                valid: false,
                error: 'Stregkode skal udfyldes'
            });
        }

        const client = await pool.connect();

        try {
            await client.query('BEGIN');

            const deliveryResult = await client.query(
                `SELECT
                    d.delivery_id,
                    d.route_id,
                    d.status AS delivery_status,
                    r.status AS route_status
                 FROM deliveries d
                 JOIN routes r ON r.route_id = d.route_id
                 WHERE d.delivery_id = $1
                 FOR UPDATE OF d, r`,
                [deliveryId]
            );

            if (deliveryResult.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({
                    valid: false,
                    reason: 'UNKNOWN_DELIVERY',
                    message: 'Leveringen blev ikke fundet'
                });
            }

            const delivery = deliveryResult.rows[0];

            if (Number(delivery.route_id) !== Number(routeId)) {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    valid: false,
                    reason: 'WRONG_ROUTE',
                    message: 'Leveringen hører til en anden tur'
                });
            }

            if (String(delivery.delivery_status).toUpperCase() === 'LEVERET') {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    valid: false,
                    reason: 'DELIVERY_ALREADY_DELIVERED',
                    message: 'Leveringen er allerede markeret som leveret'
                });
            }

            const packageResult = await client.query(
                `SELECT
                    package_id,
                    delivery_id,
                    status
                 FROM delivery_packages
                 WHERE barcode = $1
                 FOR UPDATE`,
                [barcode]
            );

            if (packageResult.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({
                    valid: false,
                    reason: 'UNKNOWN_PACKAGE',
                    message: 'Pakken blev ikke fundet'
                });
            }

            const packageRow = packageResult.rows[0];

            if (Number(packageRow.delivery_id) !== Number(deliveryId)) {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    valid: false,
                    reason: 'WRONG_DELIVERY',
                    message: 'Pakken hører til et andet stop'
                });
            }

            if (String(packageRow.status).toUpperCase() === 'SCANNED') {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    valid: false,
                    reason: 'DUPLICATE_PACKAGE',
                    message: 'Pakken er allerede scannet'
                });
            }

            await client.query(
                `UPDATE delivery_packages
                 SET
                    status = 'SCANNED',
                    scanned_at = NOW()
                 WHERE package_id = $1`,
                [packageRow.package_id]
            );

            const packages = await selectPackagesForDelivery(deliveryId, client);
            const allScanned = packages.every(
                item => String(item.status).toUpperCase() === 'SCANNED'
            );

            let deliveryStatus = delivery.delivery_status;
            let routeStatus = delivery.route_status;

            if (allScanned && packages.length > 0) {
                const deliveryUpdate = await client.query(
                    `UPDATE deliveries
                     SET status = 'LEVERET'
                     WHERE delivery_id = $1
                       AND UPPER(status) <> 'LEVERET'
                     RETURNING status`,
                    [deliveryId]
                );
                deliveryStatus = deliveryUpdate.rows[0]
                    ? deliveryUpdate.rows[0].status
                    : 'LEVERET';
                routeStatus = await getEffectiveRouteStatus(
                    routeId,
                    delivery.route_status,
                    client
                );

                await client.query(
                    `UPDATE routes
                     SET status = $1
                     WHERE route_id = $2`,
                    [routeStatus, routeId]
                );

                await revokeTrackingToken(deliveryId, client);
            }

            await logDeliveryAction(
                deliveryId,
                scanDriverId,
                'PACKAGE_SCANNED',
                { package_id: packageRow.package_id, barcode },
                client
            );

            await client.query('COMMIT');

            return res.status(200).json({
                valid: true,
                all_scanned: allScanned,
                packages,
                delivery_status: deliveryStatus,
                route_status: routeStatus
            });
        } catch (err) {
            await client.query('ROLLBACK');
            console.error('Fejl ved pakkescanning:', err);
            return res.status(500).json({
                valid: false,
                error: 'Kunne ikke validere pakke',
                details: err.message
            });
        } finally {
            client.release();
        }
    }
);

router.get(
    '/api/deliveries/:deliveryId/events',
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT
                    event_id,
                    delivery_id,
                    event_text,
                    created_by_driver_id,
                    created_at
                 FROM delivery_events
                 WHERE delivery_id = $1
                 ORDER BY created_at DESC,
                    event_id DESC`,
                [deliveryId]
            );

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error('Fejl ved hentning af begivenheder:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente begivenheder',
                details: err.message
            });
        }
    }
);

router.post(
    '/api/deliveries/:deliveryId/events',
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const driverId = req.body.driver_id
            ? parsePositiveInteger(req.body.driver_id)
            : null;
        const eventText = String(
            req.body.event_text || ''
        ).trim();

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (!eventText) {
            return res.status(400).json({
                error: 'Begivenhedstekst skal udfyldes'
            });
        }

        if (!deliveryEventOptions.includes(eventText)) {
            return res.status(400).json({
                error: 'Ugyldig begivenhed'
            });
        }

        try {
            const deliveryResult = await pool.query(
                `SELECT delivery_id
                 FROM deliveries
                 WHERE delivery_id = $1`,
                [deliveryId]
            );

            if (deliveryResult.rowCount === 0) {
                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            const result = await pool.query(
                `INSERT INTO delivery_events (
                    delivery_id,
                    event_text,
                    created_by_driver_id
                 )
                 VALUES ($1, $2, $3)
                 RETURNING
                    event_id,
                    delivery_id,
                    event_text,
                    created_by_driver_id,
                    created_at`,
                [
                    deliveryId,
                    eventText,
                    driverId
                ]
            );

            return res.status(201).json({
                success: true,
                event: result.rows[0]
            });
        } catch (err) {
            console.error('Fejl ved oprettelse af begivenhed:', err);
            return res.status(500).json({
                error: 'Kunne ikke gemme begivenhed',
                details: err.message
            });
        }
    }
);

router.get(
    '/api/deliveries/:deliveryId/comments',
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT
                    comment_id,
                    delivery_id,
                    comment_text,
                    created_by_driver_id,
                    created_at
                 FROM delivery_comments
                 WHERE delivery_id = $1
                 ORDER BY created_at DESC,
                    comment_id DESC`,
                [deliveryId]
            );

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error('Fejl ved hentning af kommentarer:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente kommentarer',
                details: err.message
            });
        }
    }
);

router.post(
    '/api/deliveries/:deliveryId/comments',
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const driverId = req.body.driver_id
            ? parsePositiveInteger(req.body.driver_id)
            : null;
        const commentText = String(
            req.body.comment_text || ''
        ).trim();

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (!commentText) {
            return res.status(400).json({
                error: 'Kommentartekst skal udfyldes'
            });
        }

        try {
            const deliveryResult = await pool.query(
                `SELECT delivery_id
                 FROM deliveries
                 WHERE delivery_id = $1`,
                [deliveryId]
            );

            if (deliveryResult.rowCount === 0) {
                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            const result = await pool.query(
                `INSERT INTO delivery_comments (
                    delivery_id,
                    comment_text,
                    created_by_driver_id
                 )
                 VALUES ($1, $2, $3)
                 RETURNING
                    comment_id,
                    delivery_id,
                    comment_text,
                    created_by_driver_id,
                    created_at`,
                [
                    deliveryId,
                    commentText,
                    driverId
                ]
            );

            return res.status(201).json({
                success: true,
                comment: result.rows[0]
            });
        } catch (err) {
            console.error('Fejl ved oprettelse af kommentar:', err);
            return res.status(500).json({
                error: 'Kunne ikke gemme kommentar',
                details: err.message
            });
        }
    }
);

router.post(
    '/api/deliveries/:deliveryId/signature',
    requireDriverSession,
    upload.single('signature'),
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );

        if (!deliveryId) {
            removeUploadedFile(req.file);

            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                error: 'Underskrift mangler'
            });
        }

        try {
            await validateUploadedImage(req.file);
        } catch (err) {
            removeUploadedFile(req.file);
            return res.status(400).json({
                error: err.message
            });
        }

        const signaturePath = `/uploads/${req.file.filename}`;

        try {
            const result = await pool.query(
                `UPDATE deliveries
                 SET signature_url = $1
                 WHERE delivery_id = $2
                 RETURNING
                    delivery_id,
                    route_id,
                    stop_order,
                    customer_name,
                    status,
                    signature_url`,
                [
                    signaturePath,
                    deliveryId
                ]
            );

            if (result.rowCount === 0) {
                removeUploadedFile(req.file);

                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                'SIGNATURE_UPLOADED',
                { filename: req.file.filename }
            );

            return res.status(200).json({
                success: true,
                signatureUrl: signaturePath,
                delivery: result.rows[0]
            });
        } catch (err) {
            removeUploadedFile(req.file);

            console.error('Fejl ved gemning af underskrift:', err);

            return res.status(500).json({
                error: 'Kunne ikke gemme underskrift',
                details: err.message
            });
        }
    }
);

router.post(
    '/api/deliveries/:deliveryId/sms',
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT
                    delivery_id,
                    customer_name,
                    customer_phone
                 FROM deliveries
                 WHERE delivery_id = $1`,
                [deliveryId]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            const delivery = result.rows[0];
            console.log(
                '[SMS-LOG]',
                JSON.stringify({
                    deliveryId,
                    customerName: delivery.customer_name,
                    phone: delivery.customer_phone || null,
                    message: String(req.body.message || '').trim(),
                    createdAt: new Date().toISOString()
                })
            );

            return res.status(200).json({
                success: true,
                logged: true,
                phone: delivery.customer_phone || null
            });
        } catch (err) {
            console.error('Fejl ved SMS-logning:', err);
            return res.status(500).json({
                error: 'Kunne ikke logge SMS-forsøg'
            });
        }
    }
);

router.post(
    '/api/deliveries/:deliveryId/photo',
    requireDriverSession,
    upload.single('photo'),
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const requestedStatus = String(
            req.body.status || 'LEVERET'
        ).trim().toUpperCase();

        if (!deliveryId) {
            removeUploadedFile(req.file);

            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (!['LEVERET', 'VENTER', 'FOTO', 'ANNULLERET'].includes(requestedStatus)) {
            removeUploadedFile(req.file);

            return res.status(400).json({
                error: 'Ugyldig leveringsstatus'
            });
        }

        if (req.file) {
            try {
                await validateUploadedImage(req.file);
            } catch (err) {
                removeUploadedFile(req.file);
                return res.status(400).json({
                    error: err.message
                });
            }
        }

        if (requestedStatus === 'VENTER' && req.file) {
            removeUploadedFile(req.file);
        }

        const photoPath = ['LEVERET', 'FOTO'].includes(requestedStatus) && req.file
            ? `/uploads/${req.file.filename}`
            : null;

        try {
            let result;

            if (photoPath && requestedStatus === 'FOTO') {
                result = await pool.query(
                    `UPDATE deliveries
                     SET photo_url = $1
                     WHERE delivery_id = $2
                     RETURNING
                        delivery_id,
                        route_id,
                        stop_order,
                        customer_name,
                        status,
                        photo_url`,
                    [
                        photoPath,
                        deliveryId
                    ]
                );
            } else if (photoPath) {
                result = await pool.query(
                    `UPDATE deliveries
                     SET
                        status = $1,
                        photo_url = $2
                     WHERE delivery_id = $3
                     RETURNING
                        delivery_id,
                        route_id,
                        stop_order,
                        customer_name,
                        status,
                        photo_url`,
                    [
                        'LEVERET',
                        photoPath,
                        deliveryId
                    ]
                );
            } else if (requestedStatus === 'VENTER') {
                result = await pool.query(
                    `UPDATE deliveries
                     SET
                        status = $1,
                        photo_url = NULL
                     WHERE delivery_id = $2
                     RETURNING
                        delivery_id,
                        route_id,
                        stop_order,
                        customer_name,
                        status,
                        photo_url`,
                    [
                        requestedStatus,
                        deliveryId
                    ]
                );
            } else {
                result = await pool.query(
                    `UPDATE deliveries
                     SET status = $1
                     WHERE delivery_id = $2
                     RETURNING
                        delivery_id,
                        route_id,
                        stop_order,
                        customer_name,
                        status,
                        photo_url`,
                    [
                        requestedStatus,
                        deliveryId
                    ]
                );
            }

            if (result.rowCount === 0) {
                removeUploadedFile(req.file);

                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            const delivery = result.rows[0];
            const routeResult = await pool.query(
                `SELECT status
                 FROM routes
                 WHERE route_id = $1`,
                [delivery.route_id]
            );
            const storedRouteStatus = routeResult.rows[0]
                ? routeResult.rows[0].status
                : 'PLANLAGT';
            const routeStatus = await getEffectiveRouteStatus(
                delivery.route_id,
                storedRouteStatus
            );

            await pool.query(
                `UPDATE routes
                 SET status = $1
                 WHERE route_id = $2`,
                [routeStatus, delivery.route_id]
            );

            if (['LEVERET', 'ANNULLERET'].includes(requestedStatus)) {
                await revokeTrackingToken(deliveryId);
            }

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                'DELIVERY_STATUS_CHANGED',
                { status: requestedStatus, photo_uploaded: Boolean(photoPath) }
            );

            return res.status(200).json({
                success: true,
                updatedRows: result.rowCount,
                photoUrl: photoPath,
                routeStatus,
                delivery
            });
        } catch (err) {
            removeUploadedFile(req.file);

            console.error(
                'Fejl ved opdatering af levering:',
                err
            );

            return res.status(500).json({
                error: 'Kunne ikke opdatere levering',
                details: err.message
            });
        }
    }
);

module.exports = router;
