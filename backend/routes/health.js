/*
 * Healthcheck routes.
 *
 * Exposes GET /api/health so Docker, Nginx, and operators can confirm that the
 * backend is running and can query PostgreSQL. The endpoint is intentionally
 * small and has no dependency on authenticated driver state.
 */
const express = require('express');
const pool = require('../db');

const router = express.Router();

// Reports backend availability and whether PostgreSQL can answer a query.
router.get('/api/health', async (req, res) => {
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

module.exports = router;
