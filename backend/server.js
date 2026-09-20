const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const port = Number(process.env.PORT || 3000);

/*
 * Express-konfiguration
 */
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({
    extended: true,
    limit: '1mb'
}));

/*
 * PostgreSQL-forbindelse.
 *
 * Matcher miljøvariablerne i docker-compose.yml:
 * DB_HOST=database
 * DB_USER=transport_user
 * DB_PASSWORD=transport_password
 * DB_NAME=transport_test_db
 * DB_PORT=5432
 */
const pool = new Pool({
    host: process.env.DB_HOST || 'database',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'transport_user',
    password: process.env.DB_PASSWORD || 'transport_password',
    database: process.env.DB_NAME || 'transport_test_db',
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

pool.on('error', (err) => {
    console.error('Uventet PostgreSQL-fejl:', err);
});

/*
 * Upload-folder
 */
const uploadDir = path.join(__dirname, 'uploads');

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, {
        recursive: true
    });
}

app.use('/uploads', express.static(uploadDir));

/*
 * Tilladte billedtyper
 */
const allowedMimeTypes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif'
]);

const extensionByMimeType = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/heic': '.heic',
    'image/heif': '.heif'
};

/*
 * Multer-konfiguration til billedupload
 */
const storage = multer.diskStorage({
    destination: (req, file, callback) => {
        callback(null, uploadDir);
    },

    filename: (req, file, callback) => {
        const extension =
            extensionByMimeType[file.mimetype] ||
            path.extname(file.originalname).toLowerCase();

        const uniqueFilename =
            `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`;

        callback(null, uniqueFilename);
    }
});

const upload = multer({
    storage,

    limits: {
        fileSize: 20 * 1024 * 1024,
        files: 1
    },

    fileFilter: (req, file, callback) => {
        if (!allowedMimeTypes.has(file.mimetype)) {
            return callback(
                new Error(
                    'Kun JPG, PNG, WebP, HEIC og HEIF billeder er tilladt'
                )
            );
        }

        callback(null, true);
    }
});

/*
 * Valider et positivt heltals-ID
 */
function parsePositiveInteger(value) {
    const parsedValue = Number.parseInt(value, 10);

    if (
        !Number.isInteger(parsedValue) ||
        parsedValue <= 0
    ) {
        return null;
    }

    return parsedValue;
}

/*
 * Fjern en uploadet fil igen, hvis databaseopdateringen fejler
 */
function removeUploadedFile(file) {
    if (!file || !file.path) {
        return;
    }

    fs.unlink(file.path, (err) => {
        if (err && err.code !== 'ENOENT') {
            console.error(
                'Kunne ikke slette uploadet fil:',
                err.message
            );
        }
    });
}

/*
 * Return the effective route status based on completed deliveries.
 * A route with at least one completed stop is in progress until every stop
 * is completed. Routes without completed stops keep their stored status.
 */
async function getEffectiveRouteStatus(routeId, storedStatus) {
    const result = await pool.query(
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

/*
 * Healthcheck
 *
 * GET /api/health
 */
app.get('/api/health', async (req, res) => {
    try {
        const dbResult = await pool.query(
            'SELECT NOW() AS database_time'
        );

        return res.status(200).json({
            status: 'ok',
            backend: 'running',
            database: 'connected',
            database_time: dbResult.rows[0].database_time
        });
    } catch (err) {
        console.error(
            'Healthcheck fejlede:',
            err.message
        );

        return res.status(503).json({
            status: 'error',
            backend: 'running',
            database: 'disconnected',
            error: err.message
        });
    }
});

/*
 * Fælles funktion til at hente ruter for en chauffør.
 *
 * Ruterne hentes fra tabellen "routes".
 */

/*
 * Chauffør-login
 *
 * POST /api/auth/login
 *
 * Body:
 * {
 *   "driver_id": 1,
 *   "pin": "1234"
 * }
 */
const driverAccounts = {
    1: {
        driver_id: 1,
        name: 'Lars Jensen',
        pin: String(process.env.DRIVER_1_PIN || '')
    },
    2: {
        driver_id: 2,
        name: 'Mette Hansen',
        pin: String(process.env.DRIVER_2_PIN || '')
    },
    3: {
        driver_id: 3,
        name: 'Anders Nielsen',
        pin: String(process.env.DRIVER_3_PIN || '')
    }
};

app.post('/api/auth/login', (req, res) => {
    const driverId = parsePositiveInteger(
        req.body.driver_id
    );

    const pin = String(
        req.body.pin || ''
    ).trim();

    if (!driverId || !pin) {
        return res.status(400).json({
            error: 'Chauffør og pinkode skal udfyldes'
        });
    }

    const account = driverAccounts[driverId];

    if (
        !account ||
        !account.pin ||
        pin !== account.pin
    ) {
        return res.status(401).json({
            error: 'Forkert chauffør eller pinkode'
        });
    }

    return res.status(200).json({
        success: true,
        driver: {
            driver_id: account.driver_id,
            name: account.name
        }
    });
});

/*
 * Gem chauffoerens aktuelle position.
 *
 * POST /api/locations
 */
app.post('/api/locations', async function (req, res) {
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

/*
 * Hent seneste position for en chauffoer.
 *
 * GET /api/locations/driver/1/latest
 */
app.get(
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

/*
 * Anbefalet endpoint:
 *
 * GET /api/routes/driver/1
 */
app.get(
    '/api/routes/driver/:driverId',
    getRoutesForDriver
);

/*
 * Kompatibilitets-endpoint til den nuværende frontend:
 *
 * GET /api/routes/1
 */
app.get(
    '/api/routes/:driverId',
    getRoutesForDriver
);

/*
 * Hent stop for en specifik tur.
 *
 * GET /api/routes/1/stops
 */
app.get(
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
            /*
             * Kontrollér først at turen findes.
             */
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

            let result = await pool.query(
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
                    photo_url
                 FROM deliveries
                 WHERE route_id = $1
                 ORDER BY stop_order ASC`,
                [routeId]
            );

            /*
             * Hvis turen ikke har stop, oprettes 10 teststop.
             * Fjern denne blok senere, hvis manglende stop i stedet
             * skal returnere en tom liste.
             */
            if (result.rows.length === 0) {
                const kundenavne = [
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

                const adresser = [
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
                            kundenavne.length;

                        const addressIndex =
                            stopOrder % adresser.length;

                        const customerName =
                            `${kundenavne[customerIndex]} ` +
                            `(Stop ${stopOrder})`;

                        const customerPhone =
                            `+45 20 12 34 ${String(
                                ((stopOrder - 1) % 10) + 1
                            ).padStart(2, '0')}`;

                        const address =
                            `${adresser[addressIndex]} ` +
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
                                $8,
                                $9,
                                $10,
                                $11,
                                $12
                                $7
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

                result = await pool.query(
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
                        photo_url
                     FROM deliveries
                     WHERE route_id = $1
                     ORDER BY stop_order ASC`,
                    [routeId]
                );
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

/*
 * Log chaufførens SMS-forsøg. En rigtig SMS-udbyder kan kobles på senere.
 *
 * POST /api/deliveries/:deliveryId/sms
 */
app.post(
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

/*
 * Marker levering som leveret.
 *
 * Understøtter:
 *
 * 1. multipart/form-data med feltet "photo"
 * 2. application/json uden billede
 *
 * POST /api/deliveries/1/photo
 */
app.post(
    '/api/deliveries/:deliveryId/photo',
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

        if (!['LEVERET', 'VENTER'].includes(requestedStatus)) {
            removeUploadedFile(req.file);

            return res.status(400).json({
                error: 'Ugyldig leveringsstatus'
            });
        }

        const photoPath = requestedStatus === 'LEVERET' && req.file
            ? `/uploads/${req.file.filename}`
            : null;

        try {
            let result;

            if (photoPath) {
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

/*
 * Multer- og generel fejlhåndtering
 */
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({
                error: 'Billedet må højst fylde 20 MB'
            });
        }

        return res.status(400).json({
            error: `Uploadfejl: ${err.message}`
        });
    }

    if (err) {
        console.error('Serverfejl:', err);

        return res.status(400).json({
            error: err.message || 'Ugyldig forespørgsel'
        });
    }

    next();
});

/*
 * 404 for ukendte endpoints
 */
app.use((req, res) => {
    return res.status(404).json({
        error: 'Endpoint blev ikke fundet',
        method: req.method,
        path: req.originalUrl
    });
});

/*
 * Start backend på alle interfaces i containeren.
 */
const server = app.listen(
    port,
    '0.0.0.0',
    () => {
        console.log(
            `Backend kører på port ${port}`
        );
    }
);

/*
 * Kontrolleret nedlukning
 */
async function shutdown(signal) {
    console.log(
        `${signal} modtaget. Backend lukkes.`
    );

    server.close(async () => {
        try {
            await pool.end();

            console.log(
                'PostgreSQL-forbindelser er lukket'
            );
        } catch (err) {
            console.error(
                'Fejl ved lukning af PostgreSQL:',
                err
            );
        } finally {
            process.exit(0);
        }
    });
}

process.on(
    'SIGTERM',
    () => shutdown('SIGTERM')
);

process.on(
    'SIGINT',
    () => shutdown('SIGINT')
);

