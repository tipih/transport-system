/*
 * Local-only debug page for watching incoming driver location updates.
 *
 * Lives outside /api/ so nginx never proxies it; the backend port is bound to
 * 127.0.0.1 in docker-compose.yml, so it is only reachable from the server
 * itself (or via an SSH tunnel) at http://localhost:3000/debug/locations.
 */
const express = require('express');
const pool = require('../db');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

// Defense in depth: refuse anything that arrived through the nginx proxy.
function localOnly(req, res, next) {
    if (req.get('X-Forwarded-For') || req.get('X-Real-IP')) {
        return res.status(404).json({ error: 'Endpoint blev ikke fundet' });
    }
    next();
}

// Returns recent location samples with timing gaps for the local debug viewer.
router.get('/debug/locations/data', localOnly, async function (req, res) {
    const driverId = req.query.driver_id
        ? parsePositiveInteger(req.query.driver_id)
        : null;
    const limit = Math.min(parsePositiveInteger(req.query.limit) || 100, 1000);

    try {
        const result = await pool.query(
            `SELECT *
             FROM (
                SELECT
                    l.location_id,
                    l.driver_id,
                    d.first_name || ' ' || d.last_name AS driver_name,
                    l.route_id,
                    l.latitude,
                    l.longitude,
                    l.accuracy_m,
                    l.recorded_at,
                    EXTRACT(EPOCH FROM l.recorded_at - LAG(l.recorded_at) OVER (
                        PARTITION BY l.driver_id ORDER BY l.recorded_at
                    )) AS gap_seconds
                FROM driver_locations l
                LEFT JOIN drivers d ON d.driver_id = l.driver_id
                WHERE ($1::int IS NULL OR l.driver_id = $1)
                  AND l.recorded_at > NOW() - INTERVAL '24 hours'
             ) t
             ORDER BY recorded_at DESC
             LIMIT $2`,
            [driverId, limit]
        );

        return res.status(200).json({
            server_time: new Date().toISOString(),
            rows: result.rows
        });
    } catch (err) {
        console.error('Debug-positioner fejlede:', err);
        return res.status(500).json({ error: 'Kunne ikke hente positioner' });
    }
});

// Serves the local HTML table that polls and displays incoming locations.
router.get('/debug/locations', localOnly, function (req, res) {
    res.type('html').send(`<!DOCTYPE html>
<html lang="da">
<head>
<meta charset="UTF-8">
<title>Positionsopdateringer (lokal)</title>
<style>
    body { font-family: system-ui, sans-serif; margin: 20px; background: #f5f6f8; }
    table { border-collapse: collapse; width: 100%; background: #fff; font-size: 14px; }
    th, td { padding: 6px 10px; border-bottom: 1px solid #ddd; text-align: left; white-space: nowrap; }
    th { background: #222; color: #fff; position: sticky; top: 0; }
    .gap-warn { background: #fff3cd; }
    .gap-bad { background: #f8d7da; }
    .controls { margin-bottom: 12px; display: flex; gap: 12px; align-items: center; }
    #status { color: #555; }
</style>
</head>
<body>
<h1>Positionsopdateringer</h1>
<div class="controls">
    <label>Chauffør-ID <input id="driver" type="number" min="1" style="width:70px"></label>
    <label>Antal <input id="limit" type="number" min="1" max="1000" value="100" style="width:70px"></label>
    <label><input id="auto" type="checkbox" checked> Auto-opdater (5 s)</label>
    <button id="refresh">Opdater</button>
    <span id="status"></span>
</div>
<table>
    <thead><tr>
        <th>ID</th><th>Chauffør</th><th>Rute</th><th>Tidspunkt</th><th>Alder</th>
        <th>Gap til forrige</th><th>Latitude</th><th>Longitude</th><th>Nøjagtighed (m)</th>
    </tr></thead>
    <tbody id="rows"></tbody>
</table>
<script>
const rowsEl = document.getElementById('rows');
const statusEl = document.getElementById('status');

// Formats a duration in seconds as compact Danish time units for the table.
function fmtSeconds(s) {
    if (s == null) return '-';
    s = Math.round(Number(s));
    if (s < 60) return s + ' s';
    if (s < 3600) return Math.floor(s / 60) + ' m ' + (s % 60) + ' s';
    return Math.floor(s / 3600) + ' t ' + Math.floor((s % 3600) / 60) + ' m';
}

// Appends one safely text-encoded table cell to a location row.
function cell(tr, text) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.appendChild(td);
}

// Fetches the selected driver's recent positions and rebuilds the table.
async function load() {
    const params = new URLSearchParams();
    const driver = document.getElementById('driver').value;
    if (driver) params.set('driver_id', driver);
    params.set('limit', document.getElementById('limit').value || '100');

    try {
        const res = await fetch('/debug/locations/data?' + params, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || res.status);

        const now = new Date(data.server_time).getTime();
        rowsEl.replaceChildren();
        for (const r of data.rows) {
            const tr = document.createElement('tr');
            const gap = r.gap_seconds == null ? null : Number(r.gap_seconds);
            if (gap !== null && gap > 300) tr.className = 'gap-bad';
            else if (gap !== null && gap > 60) tr.className = 'gap-warn';

            const recorded = new Date(r.recorded_at);
            cell(tr, r.location_id);
            cell(tr, r.driver_id + ' ' + (r.driver_name || ''));
            cell(tr, r.route_id ?? '-');
            cell(tr, recorded.toLocaleString('da-DK'));
            cell(tr, fmtSeconds((now - recorded.getTime()) / 1000));
            cell(tr, fmtSeconds(gap));
            cell(tr, Number(r.latitude).toFixed(6));
            cell(tr, Number(r.longitude).toFixed(6));
            cell(tr, r.accuracy_m == null ? '-' : Math.round(r.accuracy_m));
            rowsEl.appendChild(tr);
        }
        statusEl.textContent = data.rows.length + ' rækker, hentet ' + new Date().toLocaleTimeString('da-DK');
    } catch (err) {
        statusEl.textContent = 'Fejl: ' + err.message;
    }
}

document.getElementById('refresh').addEventListener('click', load);
setInterval(function () {
    if (document.getElementById('auto').checked) load();
}, 5000);
load();
</script>
</body>
</html>`);
});

module.exports = router;
