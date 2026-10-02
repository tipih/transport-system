const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { parsePositiveInteger } = require('../utils/ids');

const loginRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator: req => {
        const driverId = parsePositiveInteger(req.body.driver_id) || 'unknown';
        return `${ipKeyGenerator(req.ip)}:${driverId}`;
    },
    message: {
        error: 'For mange loginforsøg. Prøv igen senere.'
    }
});

const languagePreferenceRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: req => `driver:${req.driverId}`,
    message: {
        error: 'For mange sprogændringer. Prøv igen senere.'
    }
});

module.exports = {
    languagePreferenceRateLimit,
    loginRateLimit
};
