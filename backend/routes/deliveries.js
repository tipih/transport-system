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
const {
    hashDeliveryPhotoRequest,
    hashDeliverySignatureRequest,
    hashDeliveryEventRequest,
    hashDeliveryCommentRequest,
    hashPackageScanRequest,
    hashUploadedFile,
    isValidIdempotencyKey,
    reserveIdempotencyKey,
    saveIdempotencyResponse
} = require('../services/idempotency');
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

const simulatedDeliveryStatuses = [
    { ID: 101, Name: 'Leveret', RequireComment: false, RequirePhoto: false, SenderPhotos: false, RequireSignature: false, ShowInApp: true, IsOpen: false },
    { ID: 102, Name: 'Varer afhentet', RequireComment: false, RequirePhoto: false, SenderPhotos: false, RequireSignature: false, ShowInApp: true, IsOpen: false },
    { ID: 103, Name: 'Ingen hjemme', RequireComment: true, RequirePhoto: false, SenderPhotos: false, RequireSignature: false, ShowInApp: true, IsOpen: true },
    { ID: 104, Name: 'Fejl i adresse', RequireComment: true, RequirePhoto: false, SenderPhotos: false, RequireSignature: false, ShowInApp: true, IsOpen: true },
    { ID: 105, Name: 'Sat u/kvittering', RequireComment: false, RequirePhoto: false, SenderPhotos: false, RequireSignature: false, ShowInApp: true, IsOpen: false },
    { ID: 106, Name: 'Modt. Nægtet', RequireComment: true, RequirePhoto: false, SenderPhotos: false, RequireSignature: false, ShowInApp: true, IsOpen: true }
];

const supportedPackageStatusIds = new Set([
    '9', '10', '19', '20', '21', '80', '90', '91', '92',
    ...simulatedDeliveryStatuses.map(status => String(status.ID))
]);

const completedDeliveryStatusIds = new Set(['19', '20', '101', '102', '105']);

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

// Loads ordered stops and their package, event, comment, and protected-media summaries.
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

// Responds with 404/403 unless the signed-in driver owns the delivery's route.
async function ensureDeliveryOwnership(req, res, deliveryId, db = pool) {
    const result = await db.query(
        `SELECT r.driver_id
         FROM deliveries d
         JOIN routes r ON r.route_id = d.route_id
         WHERE d.delivery_id = $1`,
        [deliveryId]
    );

    if (result.rowCount === 0) {
        res.status(404).json({
            error: 'Leveringen blev ikke fundet'
        });
        return false;
    }

    if (Number(result.rows[0].driver_id) !== Number(req.driverId)) {
        res.status(403).json({
            error: 'Leveringen tilhører ikke denne chauffør'
        });
        return false;
    }

    return true;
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

// Creates ten deterministic demo stops transactionally when a route has no stops.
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

// Returns session-owned stops and their delivery/package summary fields.
router.get(
    '/api/routes/:routeId/stops',
    requireDriverSession,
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

            if (Number(routeResult.rows[0].driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Turen tilhører ikke denne chauffør'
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

// Removes each temporary multipart file when a multi-file request is rejected.
function removeUploadedFiles(files) {
    for (const file of files || []) {
        removeUploadedFile(file);
    }
}

// Stores one validated photo or signature from the iPhone-compatible upload shape.
router.post(
    '/api/Pakke/UploadFile/',
    requireDriverSession,
    upload.any(),
    async (req, res) => {
        const files = Array.isArray(req.files) ? req.files : [];
        const deliveryId = parsePositiveInteger(req.body.deliveryId);
        const imageType = String(req.body.imageType || '').trim().toUpperCase();

        if (!deliveryId || !['IMG', 'SIG'].includes(imageType) || files.length !== 1) {
            removeUploadedFiles(files);
            return res.status(400).json({
                error: 'Levering, billedtype og præcis én fil er påkrævet'
            });
        }

        try {
            await validateUploadedImage(files[0]);
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) {
                removeUploadedFiles(files);
                return;
            }

            const mediaColumn = imageType === 'SIG'
                ? 'signature_url'
                : 'photo_url';
            const mediaPath = `/api/deliveries/${deliveryId}/${imageType === 'SIG' ? 'signature' : 'photo'}`;
            const result = await pool.query(
                `UPDATE deliveries
                 SET ${mediaColumn} = $1
                 WHERE delivery_id = $2
                 RETURNING delivery_id`,
                [`/uploads/${files[0].filename}`, deliveryId]
            );

            if (result.rowCount === 0) {
                removeUploadedFiles(files);
                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                imageType === 'SIG' ? 'SIGNATURE_UPLOADED' : 'PHOTO_UPLOADED',
                { image_type: imageType }
            );

            return res.status(200).json(mediaPath);
        } catch (err) {
            removeUploadedFiles(files);
            console.error('Fejl ved upload af leveringsmedie:', err);
            return res.status(400).json({
                error: err.message || 'Upload kunne ikke gennemføres'
            });
        }
    }
);

// Records an SMS attempt for compatibility; it never contacts a provider.
router.post(
    '/api/DeliveryHeader/SendSMSAndUpdate',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(req.body.DeliveryID);
        const message = String(req.body.SMSTekst || '').trim();
        const recipient = String(req.body.DestTelephone_Mob || '').trim();

        if (!deliveryId || message.length > 2000 || recipient.length > 40) {
            return res.status(400).json({
                error: 'Ugyldige SMS-oplysninger'
            });
        }

        try {
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                'SMS_SIMULATED',
                {
                    recipient_present: recipient.length > 0,
                    message_length: message.length,
                    sender_present: Boolean(req.body.Afsender)
                }
            );

            return res.status(200).json({
                success: true,
                simulated: true
            });
        } catch (err) {
            console.error('Fejl ved simulering af SMS:', err);
            return res.status(500).json({
                error: 'Kunne ikke simulere SMS'
            });
        }
    }
);

// Records an advisory-time update request as a simulation-only audit event.
router.get(
    '/api/DeliveryHeader/UpdateAdviseringTime',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(req.query.deliveryId);

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        try {
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                'ADVISORY_TIME_UPDATE_SIMULATED'
            );

            return res.status(200).json({
                success: true,
                simulated: true
            });
        } catch (err) {
            console.error('Fejl ved simulering af adviseringstid:', err);
            return res.status(500).json({
                error: 'Kunne ikke simulere adviseringstid'
            });
        }
    }
);

// Resolves a package barcode to the iPhone-compatible delivery DTO.
router.get(
    '/api/delivery/getdelivery',
    requireDriverSession,
    async (req, res) => {
        const barcode = String(req.query.pakke_id || '').trim();

        if (!barcode || barcode.length > 100) {
            return res.status(400).json({
                error: 'Ugyldigt pakke-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT
                    p.barcode AS "PakkeId",
                    'Tur #' || r.route_id::text AS "RouteRef",
                    d.stop_order AS "StopNr",
                    NULL::int AS "Hub",
                    COALESCE(d.packages_count, 0) AS "Colli",
                    r.route_date AS "Date",
                                        COALESCE(
                                                (
                                                        SELECT (a.metadata->>'weight')::float8
                                                        FROM delivery_audit_log a
                                                        WHERE a.delivery_id = d.delivery_id
                              AND a.action = 'DELIVERY_MEASUREMENTS_UPDATED'
                              AND a.metadata->>'package_barcode' = p.barcode
                            ORDER BY a.created_at DESC, a.audit_id DESC
                            LIMIT 1
                        ),
                        COALESCE(d.weight_kg, 0)::float8
                    ) AS "Weight",
                    COALESCE(
                        (
                            SELECT (a.metadata->>'volume')::float8
                            FROM delivery_audit_log a
                            WHERE a.delivery_id = d.delivery_id
                              AND a.action = 'DELIVERY_MEASUREMENTS_UPDATED'
                              AND a.metadata->>'package_barcode' = p.barcode
                            ORDER BY a.created_at DESC, a.audit_id DESC
                            LIMIT 1
                        ),
                        COALESCE(d.volume_m3, 0)::float8
                    ) AS "Volume",
                    NULL::text AS "MappeNavn",
                    d.status AS "StatusName",
                    r.driver_id
                 FROM delivery_packages p
                 JOIN deliveries d ON d.delivery_id = p.delivery_id
                 JOIN routes r ON r.route_id = d.route_id
                 WHERE p.barcode = $1`,
                [barcode]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Pakken blev ikke fundet'
                });
            }

            const delivery = result.rows[0];
            if (Number(delivery.driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Pakken tilhører ikke denne chauffør'
                });
            }

            delete delivery.driver_id;
            return res.status(200).json(delivery);
        } catch (err) {
            console.error('Fejl ved opslag af pakke:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente pakken'
            });
        }
    }
);

// Validates package measurements and stores them as an append-only audit record.
router.put(
    '/api/Delivery/Update/',
    requireDriverSession,
    async (req, res) => {
        const barcode = String(req.body.PakkeId || '').trim();
        const weight = Number(req.body.Weight);
        const volume = Number(req.body.Volume);

        if (
            !barcode ||
            barcode.length > 100 ||
            !Number.isFinite(weight) ||
            weight < 0 ||
            !Number.isFinite(volume) ||
            volume < 0
        ) {
            return res.status(400).json({
                error: 'Ugyldigt pakke-ID, vægt eller volumen'
            });
        }

        try {
            const result = await pool.query(
                `SELECT d.delivery_id, r.driver_id
                 FROM delivery_packages p
                 JOIN deliveries d ON d.delivery_id = p.delivery_id
                 JOIN routes r ON r.route_id = d.route_id
                 WHERE p.barcode = $1`,
                [barcode]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Pakken blev ikke fundet'
                });
            }

            const delivery = result.rows[0];
            if (Number(delivery.driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Pakken tilhører ikke denne chauffør'
                });
            }

            await pool.query(
                `INSERT INTO delivery_audit_log (
                    delivery_id,
                    driver_id,
                    action,
                    metadata
                 )
                 VALUES ($1, $2, 'DELIVERY_MEASUREMENTS_UPDATED', $3::jsonb)`,
                [
                    delivery.delivery_id,
                    req.driverId,
                    JSON.stringify({
                        package_barcode: barcode,
                        weight,
                        volume
                    })
                ]
            );

            return res.status(200).json({
                success: true,
                PakkeId: barcode,
                Weight: weight,
                Volume: volume
            });
        } catch (err) {
            console.error('Fejl ved opdatering af pakkemålinger:', err);
            return res.status(500).json({
                error: 'Kunne ikke opdatere pakkemålinger'
            });
        }
    }
);

// Returns the latest audit-backed header values for a package's delivery.
router.get(
    '/api/DeliveryHeader/GetHeaderFromPakkeId',
    requireDriverSession,
    async (req, res) => {
        const barcode = String(req.query.pakId || req.query.pakkeId || '').trim();

        if (!barcode || barcode.length > 100) {
            return res.status(400).json({
                error: 'Ugyldigt pakke-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT
                    d.delivery_id::text AS "ID",
                    COALESCE(
                        (header_log.metadata->>'weight_actual')::float8,
                        (measurements.metadata->>'weight')::float8,
                        COALESCE(d.weight_kg, 0)::float8
                    ) AS "Weight_Actual",
                    COALESCE(
                        (header_log.metadata->>'volume_actual')::float8,
                        (measurements.metadata->>'volume')::float8,
                        COALESCE(d.volume_m3, 0)::float8
                    ) AS "Volumen_Actual",
                    COALESCE((header_log.metadata->>'planning_status')::int, 0) AS "Planning_Status",
                    COALESCE(header_log.metadata->>'dest_remark_customer', '') AS "DestRemark_customer",
                    r.driver_id
                 FROM delivery_packages p
                 JOIN deliveries d ON d.delivery_id = p.delivery_id
                 JOIN routes r ON r.route_id = d.route_id
                 LEFT JOIN LATERAL (
                    SELECT metadata
                    FROM delivery_audit_log
                    WHERE delivery_id = d.delivery_id
                      AND action = 'DELIVERY_HEADER_UPDATED'
                    ORDER BY created_at DESC, audit_id DESC
                    LIMIT 1
                 ) header_log ON TRUE
                 LEFT JOIN LATERAL (
                    SELECT metadata
                    FROM delivery_audit_log
                    WHERE delivery_id = d.delivery_id
                      AND action = 'DELIVERY_MEASUREMENTS_UPDATED'
                      AND metadata->>'package_barcode' = p.barcode
                    ORDER BY created_at DESC, audit_id DESC
                    LIMIT 1
                 ) measurements ON TRUE
                 WHERE p.barcode = $1`,
                [barcode]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Pakken blev ikke fundet'
                });
            }

            const header = result.rows[0];
            if (Number(header.driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Pakken tilhører ikke denne chauffør'
                });
            }

            delete header.driver_id;
            return res.status(200).json(header);
        } catch (err) {
            console.error('Fejl ved hentning af leveringshoved:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente leveringshoved'
            });
        }
    }
);

// Stores supported hub status and customer remark values in audit metadata.
router.post(
    '/api/DeliveryHeader/UpdateHubAndRemark',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(req.body.ID);
        const weightActual = Number(req.body.Weight_Actual);
        const volumeActual = Number(req.body.Volumen_Actual);
        const planningStatus = Number(req.body.Planning_Status);
        const remark = String(req.body.DestRemark_customer || '').trim();

        if (
            !deliveryId ||
            !Number.isFinite(weightActual) || weightActual < 0 ||
            !Number.isFinite(volumeActual) || volumeActual < 0 ||
            ![61, 62].includes(planningStatus) ||
            remark.length > 2000
        ) {
            return res.status(400).json({
                error: 'Ugyldigt leveringshoved'
            });
        }

        try {
            const result = await pool.query(
                `SELECT r.driver_id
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

            if (Number(result.rows[0].driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Leveringen tilhører ikke denne chauffør'
                });
            }

            await pool.query(
                `INSERT INTO delivery_audit_log (
                    delivery_id,
                    driver_id,
                    action,
                    metadata
                 )
                 VALUES ($1, $2, 'DELIVERY_HEADER_UPDATED', $3::jsonb)`,
                [
                    deliveryId,
                    req.driverId,
                    JSON.stringify({
                        weight_actual: weightActual,
                        volume_actual: volumeActual,
                        planning_status: planningStatus,
                        dest_remark_customer: remark
                    })
                ]
            );

            return res.status(200).json({
                success: true
            });
        } catch (err) {
            console.error('Fejl ved opdatering af leveringshoved:', err);
            return res.status(500).json({
                error: 'Kunne ikke opdatere leveringshoved'
            });
        }
    }
);

// Returns the authenticated driver's package checklist for one delivery.
router.get(
    '/api/deliveries/:deliveryId/packages',
    requireDriverSession,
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
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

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

// Returns all packages on a route in descending stop order for warehouse loading.
router.get(
    '/api/v2/plukliste/get',
    requireDriverSession,
    async (req, res) => {
        const routeId = parsePositiveInteger(req.query.actualrouteId);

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
                    error: 'Turen tilhører ikke denne chauffør'
                });
            }

            const result = await pool.query(
                `SELECT
                    r.route_id AS "RouteId",
                    d.stop_order AS "StopNr",
                    1 AS "DeliveryType",
                    d.delivery_id::text AS "DeliveryID",
                    p.barcode AS "ArtID",
                    COALESCE(d.contents, '') AS "pakke_indhold",
                    (COALESCE(d.weight_kg, 0) / GREATEST(COALESCE(d.packages_count, 1), 1))::float8 AS "Weight_pakke",
                    (COALESCE(d.volume_m3, 0) / GREATEST(COALESCE(d.packages_count, 1), 1))::float8 AS "Volumen_pakke",
                    d.customer_name AS "DestName",
                    d.postal_code AS "DestZip",
                    p.barcode AS "PakkeID",
                                        COALESCE(
                                                (
                                                        SELECT (a.metadata->>'hide_details')::boolean
                                                        FROM delivery_audit_log a
                                                        WHERE a.delivery_id = d.delivery_id
                                                            AND a.action = 'PICKLIST_DETAILS_UPDATED'
                                                            AND a.metadata->>'barcode' = p.barcode
                                                        ORDER BY a.created_at DESC, a.audit_id DESC
                                                        LIMIT 1
                                                ),
                                                FALSE
                                        ) AS "HideDetails",
                    1 AS "KanLæsses",
                    UPPER(p.status) = 'SCANNED' AS "IsScanned",
                    p.status AS "PackageStatus",
                    (
                        SELECT metadata->>'status_id'
                        FROM delivery_audit_log a
                        WHERE a.delivery_id = d.delivery_id
                          AND a.action = 'PACKAGE_STATUS_RECORDED'
                          AND a.metadata->>'barcode' = p.barcode
                        ORDER BY a.created_at DESC, a.audit_id DESC
                        LIMIT 1
                    ) AS "LastStatusId",
                    '' AS "Afsender",
                    0 AS "ReturSammeDag",
                    '' AS "ReturBesked"
                 FROM delivery_packages p
                 JOIN deliveries d ON d.delivery_id = p.delivery_id
                 JOIN routes r ON r.route_id = d.route_id
                 WHERE r.route_id = $1
                 ORDER BY d.stop_order DESC, p.package_no ASC`,
                [routeId]
            );

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error('Fejl ved hentning af plukliste:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente plukliste'
            });
        }
    }
);

// Persists whether a driver hides details for one route-wide package row.
router.get(
    '/api/v2/plukliste/updateshowdetails',
    requireDriverSession,
    async (req, res) => {
        const barcode = String(req.query.paketeId || req.query.pakkeId || '').trim();
        const hideDetailsValue = String(req.query.hideDetails || '').toLowerCase();

        if (!barcode || barcode.length > 100 || !['true', 'false'].includes(hideDetailsValue)) {
            return res.status(400).json({
                error: 'Ugyldigt pakke-ID eller hideDetails-værdi'
            });
        }

        try {
            const result = await pool.query(
                `SELECT d.delivery_id, r.driver_id
                 FROM delivery_packages p
                 JOIN deliveries d ON d.delivery_id = p.delivery_id
                 JOIN routes r ON r.route_id = d.route_id
                 WHERE p.barcode = $1`,
                [barcode]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Pakken blev ikke fundet'
                });
            }

            const packageRow = result.rows[0];
            if (Number(packageRow.driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Pakken tilhører ikke denne chauffør'
                });
            }

            const hideDetails = hideDetailsValue === 'true';
            await pool.query(
                `INSERT INTO delivery_audit_log (
                    delivery_id,
                    driver_id,
                    action,
                    metadata
                 )
                 VALUES ($1, $2, 'PICKLIST_DETAILS_UPDATED', $3::jsonb)`,
                [
                    packageRow.delivery_id,
                    req.driverId,
                    JSON.stringify({ barcode, hide_details: hideDetails })
                ]
            );

            return res.status(200).json(hideDetails);
        } catch (err) {
            console.error('Fejl ved opdatering af pluklistedetaljer:', err);
            return res.status(500).json({
                error: 'Kunne ikke opdatere pluklistedetaljer'
            });
        }
    }
);

// Records that the authenticated driver closed the route-wide pick list.
router.get(
    '/api/v2/plukliste/close',
    requireDriverSession,
    async (req, res) => {
        const routeId = parsePositiveInteger(req.query.actualrouteId);

        if (!routeId) {
            return res.status(400).json({
                error: 'Ugyldigt tur-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT driver_id
                 FROM routes
                 WHERE route_id = $1`,
                [routeId]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Turen blev ikke fundet'
                });
            }

            if (Number(result.rows[0].driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Turen tilhører ikke denne chauffør'
                });
            }

            await pool.query(
                `INSERT INTO delivery_audit_log (
                    driver_id,
                    action,
                    metadata
                 )
                 VALUES ($1, 'PICKLIST_CLOSED', $2::jsonb)`,
                [req.driverId, JSON.stringify({ route_id: routeId })]
            );

            return res.status(200).json({
                success: true
            });
        } catch (err) {
            console.error('Fejl ved lukning af plukliste:', err);
            return res.status(500).json({
                error: 'Kunne ikke lukke pluklisten'
            });
        }
    }
);

// Returns whether the driver's route pick list has a recorded close event.
router.get(
    '/api/v2/plukliste/getleveringsstatus',
    requireDriverSession,
    async (req, res) => {
        const routeId = parsePositiveInteger(req.query.actualrouteId);

        if (!routeId) {
            return res.status(400).json({
                error: 'Ugyldigt tur-ID'
            });
        }

        try {
            const result = await pool.query(
                `SELECT driver_id
                 FROM routes
                 WHERE route_id = $1`,
                [routeId]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    error: 'Turen blev ikke fundet'
                });
            }

            if (Number(result.rows[0].driver_id) !== Number(req.driverId)) {
                return res.status(403).json({
                    error: 'Turen tilhører ikke denne chauffør'
                });
            }

            const state = await pool.query(
                `SELECT EXISTS (
                    SELECT 1
                    FROM delivery_audit_log
                    WHERE driver_id = $1
                      AND action = 'PICKLIST_CLOSED'
                      AND metadata->>'route_id' = $2
                 ) AS closed`,
                [req.driverId, String(routeId)]
            );

            return res.status(200).json(state.rows[0].closed ? 5 : 0);
        } catch (err) {
            console.error('Fejl ved hentning af pluklistestatus:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente pluklistestatus'
            });
        }
    }
);

// Validates and records one package status, including completion policy checks.
router.post(
    '/api/v1/pakkestatus/insert',
    requireDriverSession,
    async (req, res) => {
        const barcode = String(req.body.packageId || '').trim();
        const statusId = String(req.body.statusId || '').trim();
        const manuallyRegistered = req.body.manuelregistrering === true;
        const comment = String(req.body.comments || '').trim();
        const signature = String(req.body.signature || '').trim();
        const fileUrl = String(req.body.url || '').trim();
        const deliveryStatus = simulatedDeliveryStatuses.find(
            status => String(status.ID) === statusId
        );

        if (
            !barcode ||
            barcode.length > 100 ||
            !supportedPackageStatusIds.has(statusId) ||
            comment.length > 2000 ||
            signature.length > 200 ||
            fileUrl.length > 500
        ) {
            return res.status(400).json({
                error: 'Ugyldigt pakke-ID eller status'
            });
        }

        if (statusId === '9') {
            return res.status(403).json({
                error: 'Mangler kræver lagerbekræftelse, som ikke understøttes i simulatoren'
            });
        }

        if (deliveryStatus?.RequireComment && !comment) {
            return res.status(400).json({
                error: 'Denne leveringsstatus kræver en kommentar'
            });
        }

        if (deliveryStatus?.RequirePhoto && !fileUrl) {
            return res.status(400).json({
                error: 'Denne leveringsstatus kræver et billede'
            });
        }

        if (deliveryStatus?.RequireSignature && !signature) {
            return res.status(400).json({
                error: 'Denne leveringsstatus kræver en underskrift'
            });
        }

        const isCompletionStatus = completedDeliveryStatusIds.has(statusId);
        try {
            const client = await pool.connect();

            try {
                await client.query('BEGIN');

                const packageResult = await client.query(
                `SELECT
                    p.package_id,
                    p.delivery_id,
                    p.status AS package_status,
                    d.status AS delivery_status,
                    d.route_id,
                    r.status AS route_status,
                    r.driver_id
                 FROM delivery_packages p
                 JOIN deliveries d ON d.delivery_id = p.delivery_id
                 JOIN routes r ON r.route_id = d.route_id
                      WHERE p.barcode = $1
                      FOR UPDATE OF p, d, r`,
                [barcode]
            );

            if (packageResult.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({
                    error: 'Pakken blev ikke fundet'
                });
            }

            const packageRow = packageResult.rows[0];
            if (Number(packageRow.driver_id) !== Number(req.driverId)) {
                await client.query('ROLLBACK');
                return res.status(403).json({
                    error: 'Pakken tilhører ikke denne chauffør'
                });
            }

            if (
                String(packageRow.delivery_status).toUpperCase() === 'LEVERET' &&
                !isCompletionStatus
            ) {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    error: 'Leveringen er allerede afsluttet'
                });
            }

            if (statusId === '91') {
                await client.query(
                    `UPDATE delivery_packages
                     SET status = 'SCANNED',
                         scanned_at = COALESCE(scanned_at, NOW()),
                         manually_checked_at = CASE
                             WHEN $2 THEN COALESCE(manually_checked_at, NOW())
                             ELSE manually_checked_at
                         END
                     WHERE package_id = $1`,
                    [packageRow.package_id, manuallyRegistered]
                );
            }

            if (isCompletionStatus) {
                if (String(packageRow.package_status).toUpperCase() !== 'SCANNED') {
                    await client.query('ROLLBACK');
                    return res.status(409).json({
                        error: 'Pakken skal scannes før leveringsstatus registreres'
                    });
                }

                const priorCompletion = await client.query(
                    `SELECT 1
                     FROM delivery_audit_log
                     WHERE delivery_id = $1
                       AND action = 'PACKAGE_STATUS_RECORDED'
                       AND metadata->>'barcode' = $2
                       AND metadata->>'completed' = 'true'
                     LIMIT 1`,
                    [packageRow.delivery_id, barcode]
                );

                if (priorCompletion.rowCount > 0) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({
                        error: 'Denne pakke er allerede afsluttet'
                    });
                }
            }

            await client.query(
                `INSERT INTO delivery_audit_log (
                    delivery_id,
                    driver_id,
                    action,
                    metadata
                 )
                 VALUES ($1, $2, 'PACKAGE_STATUS_RECORDED', $3::jsonb)`,
                [
                    packageRow.delivery_id,
                    req.driverId,
                    JSON.stringify({
                        barcode,
                        status_id: statusId,
                        completed: isCompletionStatus,
                        manually_registered: manuallyRegistered,
                        comment_present: comment.length > 0,
                        signature_present: signature.length > 0,
                        photo_present: fileUrl.length > 0
                    })
                ]
            );

            if (comment) {
                await client.query(
                    `INSERT INTO delivery_comments (
                        delivery_id,
                        comment_text,
                        created_by_driver_id
                    )
                    VALUES ($1, $2, $3)`,
                    [packageRow.delivery_id, comment, req.driverId]
                );
            }

            let deliveryCompleted = false;
            let currentDeliveryStatus = packageRow.delivery_status;
            let currentRouteStatus = packageRow.route_status;

            if (isCompletionStatus) {
                const completionResult = await client.query(
                    `SELECT
                        COUNT(*)::int AS package_count,
                        COUNT(*) FILTER (
                            WHERE EXISTS (
                                SELECT 1
                                FROM delivery_audit_log a
                                WHERE a.delivery_id = p.delivery_id
                                  AND a.action = 'PACKAGE_STATUS_RECORDED'
                                  AND a.metadata->>'barcode' = p.barcode
                                  AND a.metadata->>'completed' = 'true'
                            )
                        )::int AS completed_count
                     FROM delivery_packages p
                     WHERE p.delivery_id = $1`,
                    [packageRow.delivery_id]
                );

                const counts = completionResult.rows[0];
                if (
                    counts.package_count > 0 &&
                    counts.package_count === counts.completed_count
                ) {
                    await client.query(
                        `UPDATE deliveries
                         SET status = 'LEVERET'
                         WHERE delivery_id = $1`,
                        [packageRow.delivery_id]
                    );
                    currentDeliveryStatus = 'LEVERET';
                    currentRouteStatus = await getEffectiveRouteStatus(
                        packageRow.route_id,
                        packageRow.route_status,
                        client
                    );
                    await client.query(
                        `UPDATE routes
                         SET status = $1
                         WHERE route_id = $2`,
                        [currentRouteStatus, packageRow.route_id]
                    );
                    await revokeTrackingToken(packageRow.delivery_id, client);
                    deliveryCompleted = true;
                }
            }

            await client.query('COMMIT');

            return res.status(200).json({
                success: true,
                package_id: packageRow.package_id,
                status_id: statusId,
                scanned: statusId === '91' ||
                    String(packageRow.package_status).toUpperCase() === 'SCANNED',
                completed: isCompletionStatus,
                delivery_completed: deliveryCompleted,
                delivery_status: currentDeliveryStatus,
                route_status: currentRouteStatus
            });
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        } catch (err) {
            console.error('Fejl ved registrering af pakkestatus:', err);
            return res.status(500).json({
                error: 'Kunne ikke registrere pakkestatus'
            });
        }
    }
);

// Validates and records one package scan atomically with delivery status updates.
// Validates a barcode against the selected driver, route, and delivery transactionally.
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
        const manuallyRegistered = req.body.manually_registered === true;
        const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();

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

        if (idempotencyKey && !isValidIdempotencyKey(idempotencyKey)) {
            return res.status(400).json({
                valid: false,
                error: 'Ugyldig Idempotency-Key'
            });
        }

        const requestHash = idempotencyKey
            ? hashPackageScanRequest({ deliveryId, routeId, barcode, manuallyRegistered })
            : null;

        const client = await pool.connect();

        try {
            await client.query('BEGIN');

            if (idempotencyKey) {
                const reservation = await reserveIdempotencyKey(client, {
                    driverId: scanDriverId,
                    idempotencyKey,
                    deliveryId,
                    actionType: 'package-scan',
                    requestHash
                });

                if (reservation.conflict || reservation.incomplete) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({
                        valid: false,
                        reason: 'IDEMPOTENCY_KEY_CONFLICT',
                        error: reservation.conflict
                            ? 'Idempotency-Key er allerede brugt til en anden scanning'
                            : 'Scanningen behandles allerede'
                    });
                }

                if (reservation.replay) {
                    await client.query('ROLLBACK');
                    return res.status(reservation.status).json(reservation.body);
                }
            }

            const deliveryResult = await client.query(
                `SELECT
                    d.delivery_id,
                    d.route_id,
                    d.status AS delivery_status,
                    r.status AS route_status,
                    r.driver_id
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

            if (Number(delivery.driver_id) !== Number(scanDriverId)) {
                await client.query('ROLLBACK');
                return res.status(403).json({
                    valid: false,
                    reason: 'WRONG_DRIVER',
                    message: 'Turen tilhører ikke denne chauffør'
                });
            }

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
                    scanned_at = COALESCE(scanned_at, NOW()),
                    manually_checked_at = CASE
                        WHEN $2 THEN COALESCE(manually_checked_at, NOW())
                        ELSE manually_checked_at
                    END
                 WHERE package_id = $1`,
                [packageRow.package_id, manuallyRegistered]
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
                { package_id: packageRow.package_id, barcode, manually_registered: manuallyRegistered },
                client,
                { throwOnError: true }
            );

            const responseBody = {
                valid: true,
                all_scanned: allScanned,
                packages,
                delivery_status: deliveryStatus,
                route_status: routeStatus
            };

            if (idempotencyKey) {
                await saveIdempotencyResponse(client, {
                    driverId: scanDriverId,
                    idempotencyKey,
                    requestHash,
                    status: 200,
                    body: responseBody
                });
            }

            await client.query('COMMIT');
            return res.status(200).json(responseBody);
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

// Returns the local simulator's six delivery action definitions.
router.get(
    '/api/v1/deliverystatus/get',
    requireDriverSession,
    (req, res) => {
        return res.status(200).json(simulatedDeliveryStatuses);
    }
);

// Returns the event history for a delivery after checking session and ownership.
router.get(
    '/api/deliveries/:deliveryId/events',
    requireDriverSession,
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
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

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

// Validates and idempotently stores a fixed event for a delivery owned by the session driver.
router.post(
    '/api/deliveries/:deliveryId/events',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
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

        if (idempotencyKey && !isValidIdempotencyKey(idempotencyKey)) {
            return res.status(400).json({ error: 'Ugyldig Idempotency-Key' });
        }

        const requestHash = idempotencyKey
            ? hashDeliveryEventRequest({ deliveryId, eventText })
            : null;
        const client = await pool.connect();

        try {
            await client.query('BEGIN');

            if (!await ensureDeliveryOwnership(req, res, deliveryId, client)) {
                await client.query('ROLLBACK');
                return;
            }

            if (idempotencyKey) {
                const reservation = await reserveIdempotencyKey(client, {
                    driverId: req.driverId,
                    idempotencyKey,
                    deliveryId,
                    actionType: 'delivery-event',
                    requestHash
                });

                if (reservation.conflict || reservation.incomplete) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({
                        error: reservation.conflict
                            ? 'Idempotency-Key er allerede brugt til en anden begivenhed'
                            : 'Begivenheden behandles allerede'
                    });
                }

                if (reservation.replay) {
                    await client.query('ROLLBACK');
                    return res.status(reservation.status).json(reservation.body);
                }
            }

            const result = await client.query(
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
                    req.driverId
                ]
            );

            const responseBody = {
                success: true,
                event: result.rows[0]
            };

            if (idempotencyKey) {
                await saveIdempotencyResponse(client, {
                    driverId: req.driverId,
                    idempotencyKey,
                    requestHash,
                    status: 201,
                    body: responseBody
                });
            }

            await client.query('COMMIT');
            return res.status(201).json(responseBody);
        } catch (err) {
            await client.query('ROLLBACK').catch(rollbackError => {
                console.error('Fejl ved rollback af begivenhed:', rollbackError);
            });
            console.error('Fejl ved oprettelse af begivenhed:', err);
            return res.status(500).json({
                error: 'Kunne ikke gemme begivenhed',
                details: err.message
            });
        } finally {
            client.release();
        }
    }
);

// Returns comments for a delivery after checking session ownership.
router.get(
    '/api/deliveries/:deliveryId/comments',
    requireDriverSession,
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
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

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

// Stores a comment authored by the authenticated driver for an owned delivery.
router.post(
    '/api/deliveries/:deliveryId/comments',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
        const driverId = req.driverId;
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

        if (idempotencyKey && !isValidIdempotencyKey(idempotencyKey)) {
            return res.status(400).json({ error: 'Ugyldig Idempotency-Key' });
        }

        const requestHash = idempotencyKey
            ? hashDeliveryCommentRequest({ deliveryId, commentText })
            : null;
        const client = await pool.connect();

        try {
            await client.query('BEGIN');

            if (!await ensureDeliveryOwnership(req, res, deliveryId, client)) {
                await client.query('ROLLBACK');
                return;
            }

            if (idempotencyKey) {
                const reservation = await reserveIdempotencyKey(client, {
                    driverId,
                    idempotencyKey,
                    deliveryId,
                    actionType: 'delivery-comment',
                    requestHash
                });

                if (reservation.conflict || reservation.incomplete) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({
                        error: reservation.conflict
                            ? 'Idempotency-Key er allerede brugt til en anden kommentar'
                            : 'Kommentaren behandles allerede'
                    });
                }

                if (reservation.replay) {
                    await client.query('ROLLBACK');
                    return res.status(reservation.status).json(reservation.body);
                }
            }

            const result = await client.query(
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

            const responseBody = {
                success: true,
                comment: result.rows[0]
            };

            if (idempotencyKey) {
                await saveIdempotencyResponse(client, {
                    driverId,
                    idempotencyKey,
                    requestHash,
                    status: 201,
                    body: responseBody
                });
            }

            await client.query('COMMIT');
            return res.status(201).json(responseBody);
        } catch (err) {
            await client.query('ROLLBACK').catch(rollbackError => {
                console.error('Fejl ved rollback af kommentar:', rollbackError);
            });
            console.error('Fejl ved oprettelse af kommentar:', err);
            return res.status(500).json({
                error: 'Kunne ikke gemme kommentar',
                details: err.message
            });
        } finally {
            client.release();
        }
    }
);

// Returns comments in the iPhone RouteComment DTO shape for an owned delivery.
router.get(
    '/api/Rute/GetComments',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(req.query.deliveryid);

        if (!deliveryId) {
            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        try {
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

            const result = await pool.query(
                `SELECT
                    c.comment_id AS "MessageID",
                    c.delivery_id::text AS "DeliveryID",
                    c.comment_text AS "Comment",
                    c.created_at AS "CreateDate",
                    concat_ws(' ', d.first_name, d.last_name) AS "CreatedBy"
                 FROM delivery_comments c
                 LEFT JOIN drivers d ON d.driver_id = c.created_by_driver_id
                 WHERE c.delivery_id = $1
                 ORDER BY c.created_at DESC,
                    c.comment_id DESC`,
                [deliveryId]
            );

            return res.status(200).json(result.rows);
        } catch (err) {
            console.error('Fejl ved hentning af kommentarer:', err);
            return res.status(500).json({
                error: 'Kunne ikke hente kommentarer'
            });
        }
    }
);

// Creates an owned delivery comment and returns the iPhone-compatible DTO.
router.post(
    '/api/Rute/WriteComment',
    requireDriverSession,
    async (req, res) => {
        const deliveryId = parsePositiveInteger(req.body.DeliveryID);
        const commentText = String(req.body.Comment || '').trim();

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
            if (!await ensureDeliveryOwnership(req, res, deliveryId)) return;

            const result = await pool.query(
                `WITH created AS (
                    INSERT INTO delivery_comments (
                        delivery_id,
                        comment_text,
                        created_by_driver_id
                    )
                    VALUES ($1, $2, $3)
                    RETURNING comment_id, delivery_id, comment_text,
                        created_by_driver_id, created_at
                )
                SELECT
                    c.comment_id AS "MessageID",
                    c.delivery_id::text AS "DeliveryID",
                    c.comment_text AS "Comment",
                    c.created_at AS "CreateDate",
                    concat_ws(' ', d.first_name, d.last_name) AS "CreatedBy"
                FROM created c
                LEFT JOIN drivers d ON d.driver_id = c.created_by_driver_id`,
                [deliveryId, commentText, req.driverId]
            );

            return res.status(201).json({
                success: true,
                comment: result.rows[0]
            });
        } catch (err) {
            console.error('Fejl ved oprettelse af kommentar:', err);
            return res.status(500).json({
                error: 'Kunne ikke gemme kommentar'
            });
        }
    }
);

// Validates and stores one signature image for a delivery owned by the driver.
router.post(
    '/api/deliveries/:deliveryId/signature',
    requireDriverSession,
    upload.single('signature'),
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();

        if (!deliveryId) {
            removeUploadedFile(req.file);

            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (idempotencyKey && !isValidIdempotencyKey(idempotencyKey)) {
            removeUploadedFile(req.file);
            return res.status(400).json({ error: 'Ugyldig Idempotency-Key' });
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
        let requestHash = null;

        if (idempotencyKey) {
            try {
                requestHash = hashDeliverySignatureRequest({
                    deliveryId,
                    signatureHash: await hashUploadedFile(req.file.path)
                });
            } catch (err) {
                removeUploadedFile(req.file);
                console.error('Fejl ved fingerprint af idempotent underskrift:', err);
                return res.status(500).json({ error: 'Underskrift kunne ikke forberedes' });
            }
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            if (!await ensureDeliveryOwnership(req, res, deliveryId, client)) {
                await client.query('ROLLBACK');
                removeUploadedFile(req.file);
                return;
            }

            if (idempotencyKey) {
                const reservation = await reserveIdempotencyKey(client, {
                    driverId: req.driverId,
                    idempotencyKey,
                    deliveryId,
                    actionType: 'delivery-signature',
                    requestHash
                });

                if (reservation.conflict || reservation.incomplete) {
                    await client.query('ROLLBACK');
                    removeUploadedFile(req.file);
                    return res.status(409).json({
                        error: reservation.conflict
                            ? 'Idempotency-Key er allerede brugt til en anden handling'
                            : 'Handlingen behandles allerede'
                    });
                }

                if (reservation.replay) {
                    await client.query('ROLLBACK');
                    removeUploadedFile(req.file);
                    return res.status(reservation.status).json(reservation.body);
                }
            }

            const result = await client.query(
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
                await client.query('ROLLBACK');
                removeUploadedFile(req.file);

                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                'SIGNATURE_UPLOADED',
                { filename: req.file.filename },
                client,
                { throwOnError: true }
            );

            const responseBody = {
                success: true,
                signatureUrl: signaturePath,
                delivery: result.rows[0]
            };

            if (idempotencyKey) {
                await saveIdempotencyResponse(client, {
                    driverId: req.driverId,
                    idempotencyKey,
                    requestHash,
                    status: 200,
                    body: responseBody
                });
            }

            await client.query('COMMIT');
            return res.status(200).json(responseBody);
        } catch (err) {
            await client.query('ROLLBACK').catch(rollbackError => {
                console.error('Fejl ved rollback af idempotent underskrift:', rollbackError);
            });
            removeUploadedFile(req.file);

            console.error('Fejl ved gemning af underskrift:', err);

            return res.status(500).json({
                error: 'Kunne ikke gemme underskrift',
                details: err.message
            });
        } finally {
            client.release();
        }
    }
);

// Logs an SMS contact attempt for the driver UI without sending a real SMS.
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

// Updates delivery status/photo atomically and replays idempotent photo requests.
router.post(
    '/api/deliveries/:deliveryId/photo',
    requireDriverSession,
    upload.single('photo'),
    async (req, res) => {
        const deliveryId = parsePositiveInteger(
            req.params.deliveryId
        );
        const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
        const requestedStatus = String(
            req.body.status || 'LEVERET'
        ).trim().toUpperCase();

        if (!deliveryId) {
            removeUploadedFile(req.file);

            return res.status(400).json({
                error: 'Ugyldigt leverings-ID'
            });
        }

        if (idempotencyKey && !isValidIdempotencyKey(idempotencyKey)) {
            removeUploadedFile(req.file);
            return res.status(400).json({ error: 'Ugyldig Idempotency-Key' });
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
        let requestHash = null;

        if (idempotencyKey) {
            try {
                requestHash = hashDeliveryPhotoRequest({
                    deliveryId,
                    status: requestedStatus,
                    photoHash: req.file ? await hashUploadedFile(req.file.path) : null
                });
            } catch (err) {
                removeUploadedFile(req.file);
                console.error('Fejl ved fingerprint af idempotent upload:', err);
                return res.status(500).json({ error: 'Upload kunne ikke forberedes' });
            }
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            if (!await ensureDeliveryOwnership(req, res, deliveryId, client)) {
                await client.query('ROLLBACK');
                removeUploadedFile(req.file);
                return;
            }

            if (idempotencyKey) {
                const reservation = await reserveIdempotencyKey(client, {
                    driverId: req.driverId,
                    idempotencyKey,
                    deliveryId,
                    actionType: 'delivery-photo',
                    requestHash
                });

                if (reservation.conflict || reservation.incomplete) {
                    await client.query('ROLLBACK');
                    removeUploadedFile(req.file);
                    return res.status(409).json({
                        error: reservation.conflict
                            ? 'Idempotency-Key er allerede brugt til en anden handling'
                            : 'Handlingen behandles allerede'
                    });
                }

                if (reservation.replay) {
                    await client.query('ROLLBACK');
                    removeUploadedFile(req.file);
                    return res.status(reservation.status).json(reservation.body);
                }
            }

            let result;

            if (photoPath && requestedStatus === 'FOTO') {
                result = await client.query(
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
                result = await client.query(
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
                result = await client.query(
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
                result = await client.query(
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
                await client.query('ROLLBACK');
                removeUploadedFile(req.file);

                return res.status(404).json({
                    error: 'Leveringen blev ikke fundet'
                });
            }

            const delivery = result.rows[0];
            const routeResult = await client.query(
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
                storedRouteStatus,
                client
            );

            await client.query(
                `UPDATE routes
                 SET status = $1
                 WHERE route_id = $2`,
                [routeStatus, delivery.route_id]
            );

            if (['LEVERET', 'ANNULLERET'].includes(requestedStatus)) {
                await revokeTrackingToken(deliveryId, client);
            }

            await logDeliveryAction(
                deliveryId,
                req.driverId,
                'DELIVERY_STATUS_CHANGED',
                { status: requestedStatus, photo_uploaded: Boolean(photoPath) },
                client,
                { throwOnError: true }
            );

            const responseBody = {
                success: true,
                updatedRows: result.rowCount,
                photoUrl: photoPath,
                routeStatus,
                delivery
            };

            if (idempotencyKey) {
                await saveIdempotencyResponse(client, {
                    driverId: req.driverId,
                    idempotencyKey,
                    requestHash,
                    status: 200,
                    body: responseBody
                });
            }

            await client.query('COMMIT');
            return res.status(200).json(responseBody);
        } catch (err) {
            await client.query('ROLLBACK').catch(rollbackError => {
                console.error('Fejl ved rollback af idempotent upload:', rollbackError);
            });
            removeUploadedFile(req.file);

            console.error(
                'Fejl ved opdatering af levering:',
                err
            );

            return res.status(500).json({
                error: 'Kunne ikke opdatere levering',
                details: err.message
            });
        } finally {
            client.release();
        }
    }
);

module.exports = router;
