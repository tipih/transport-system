/*
 * Authentication routes.
 *
 * Handles driver login through POST /api/auth/login. The route validates the
 * submitted driver ID and PIN against the drivers table (bcrypt password_hash)
 * and returns the driver object stored by the frontend in localStorage.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { createSession, destroySession } = require('../services/sessions');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

router.post('/api/auth/login', async (req, res, next) => {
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

    try {
        const result = await pool.query(
            `SELECT driver_id, first_name, last_name, password_hash
             FROM drivers
             WHERE driver_id = $1`,
            [driverId]
        );

        const driver = result.rows[0];
        const passwordMatches = driver
            ? await bcrypt.compare(pin, driver.password_hash)
            : false;

        if (!driver || !passwordMatches) {
            return res.status(401).json({
                error: 'Forkert chauffør eller pinkode'
            });
        }

        const name = `${driver.first_name} ${driver.last_name}`;
        const sessionToken = createSession({ driver_id: driver.driver_id });

        res.setHeader(
            'Set-Cookie',
            `driver_session=${encodeURIComponent(sessionToken)}; ` +
            'HttpOnly; Secure; SameSite=Lax; Max-Age=28800; Path=/'
        );

        return res.status(200).json({
            success: true,
            session_token: sessionToken,
            driver: {
                driver_id: driver.driver_id,
                name
            }
        });
    } catch (err) {
        return next(err);
    }
});

// Invalidates the current driver session during logout.
router.post('/api/auth/logout', (req, res) => {
    const { readSessionToken } = require('../middleware/driverSession');
    const token = readSessionToken(req);

    if (token) destroySession(token);

    res.setHeader(
        'Set-Cookie',
        'driver_session=; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Path=/'
    );

    return res.status(204).send();
});

module.exports = router;
