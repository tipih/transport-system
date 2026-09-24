/*
 * Internal monitoring routes.
 *
 * The endpoint exposes operational metrics only after a monitor token has been
 * supplied. It avoids the Docker socket and reports the backend container's
 * resources, the upload volume's filesystem, and PostgreSQL health metrics.
 */
const express = require('express');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const pool = require('../db');

const router = express.Router();

// Compares tokens without exposing timing differences to callers.
function tokensMatch(receivedToken, configuredToken) {
    const received = Buffer.from(receivedToken);
    const configured = Buffer.from(configuredToken);

    return received.length === configured.length &&
        crypto.timingSafeEqual(received, configured);
}

// Converts bytes to a stable megabyte value for the dashboard.
function megabytes(bytes) {
    return Math.round(bytes / 1024 / 1024);
}

// Reads filesystem statistics for the upload volume.
function readDiskMetrics() {
    const diskPath = '/app/uploads';
    const stats = fs.statfsSync(diskPath);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const usedBytes = Math.max(totalBytes - freeBytes, 0);

    return {
        path: diskPath,
        total_mb: megabytes(totalBytes),
        free_mb: megabytes(freeBytes),
        used_percent: totalBytes === 0
            ? 0
            : Math.round((usedBytes / totalBytes) * 100)
    };
}

// Returns CPU, memory, disk, database, and process metrics for the dashboard.
router.get('/api/monitor/metrics', async function(req, res) {
    const configuredToken = String(process.env.MONITOR_TOKEN || '');
    const receivedToken = String(req.get('X-Monitor-Token') || '');

    if (!configuredToken || !tokensMatch(receivedToken, configuredToken)) {
        return res.status(401).json({
            error: 'Monitor-adgang nægtet'
        });
    }

    try {
        const databaseResult = await pool.query(
            `SELECT
                current_database() AS database_name,
                pg_database_size(current_database()) AS database_size_bytes,
                (
                    SELECT COUNT(*)
                    FROM pg_stat_activity
                    WHERE datname = current_database()
                )::int AS active_connections`
        );
        const database = databaseResult.rows[0];
        const cpuCount = os.cpus().length || 1;
        const loadOne = os.loadavg()[0] || 0;
        const memoryTotal = os.totalmem();
        const memoryFree = os.freemem();
        const memoryUsed = memoryTotal - memoryFree;

        return res.status(200).json({
            collected_at: new Date().toISOString(),
            process: {
                uptime_seconds: Math.round(process.uptime()),
                node_version: process.version
            },
            cpu: {
                cores: cpuCount,
                load_1m: Number(loadOne.toFixed(2)),
                used_percent: Math.min(Math.round((loadOne / cpuCount) * 100), 100)
            },
            memory: {
                total_mb: megabytes(memoryTotal),
                used_mb: megabytes(memoryUsed),
                free_mb: megabytes(memoryFree),
                used_percent: Math.round((memoryUsed / memoryTotal) * 100)
            },
            disk: readDiskMetrics(),
            database: {
                name: database.database_name,
                size_mb: megabytes(Number(database.database_size_bytes)),
                active_connections: database.active_connections
            }
        });
    } catch (err) {
        console.error('Monitor-metrics fejlede:', err);
        return res.status(503).json({
            error: 'Monitor-metrics er midlertidigt utilgængelige'
        });
    }
});

module.exports = router;