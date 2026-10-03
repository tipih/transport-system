/*
 * Backend application entry point.
 *
 * Creates the Express app, installs shared middleware, serves uploaded files,
 * registers all route modules, handles errors, and closes the PostgreSQL pool
 * during controlled shutdown. Business logic should live in route, service, or
 * utility modules so this file stays focused on wiring the backend together.
 */
const express = require('express');
const cors = require('cors');
const multer = require('multer');

const pool = require('./db');
const authRoutes = require('./routes/auth');
const debugLocationRoutes = require('./routes/debugLocations');
const deliveryRoutes = require('./routes/deliveries');
const healthRoutes = require('./routes/health');
const locationRoutes = require('./routes/locations');
const monitorRoutes = require('./routes/monitor');
const routeRoutes = require('./routes/routes');
const traccarRoutes = require('./routes/traccar');
const trackingRoutes = require('./routes/tracking');

const app = express();
const port = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({
    extended: true,
    limit: '1mb'
}));
app.use(healthRoutes);
app.use(authRoutes);
app.use(locationRoutes);
app.use(traccarRoutes);
app.use(debugLocationRoutes);
app.use(monitorRoutes);
app.use(deliveryRoutes);
app.use(routeRoutes);
app.use(trackingRoutes);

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

app.use((req, res) => {
    return res.status(404).json({
        error: 'Endpoint blev ikke fundet',
        method: req.method,
        path: req.originalUrl
    });
});

const server = app.listen(
    port,
    '0.0.0.0',
    () => {
        console.log(
            `Backend kører på port ${port}`
        );
    }
);

// Stops accepting requests, closes PostgreSQL connections, and exits cleanly.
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
