/*
 * Authentication routes.
 *
 * Handles driver login through POST /api/auth/login. The route validates the
 * submitted driver ID and PIN against the configured development accounts and
 * returns the driver object stored by the frontend in localStorage.
 */
const express = require('express');
const driverAccounts = require('../config/driverAccounts');
const { parsePositiveInteger } = require('../utils/ids');

const router = express.Router();

router.post('/api/auth/login', (req, res) => {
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

module.exports = router;
