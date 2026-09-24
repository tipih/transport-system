/*
 * Driver session middleware.
 *
 * Accepts the server-issued session from the HttpOnly browser cookie or from an
 * Authorization bearer header for API clients and attaches the driver ID.
 */
const { getSession } = require('../services/sessions');

// Reads a named cookie from the request header.
function readCookie(cookieHeader, name) {
    const cookies = String(cookieHeader || '').split(';');
    const cookie = cookies.find(item => item.trim().startsWith(`${name}=`));
    return cookie ? decodeURIComponent(cookie.trim().slice(name.length + 1)) : '';
}

// Returns the bearer header token or the browser session cookie.
function readSessionToken(req) {
    const authorization = String(req.get('Authorization') || '');
    if (authorization.startsWith('Bearer ')) {
        return authorization.slice(7).trim();
    }

    return readCookie(req.get('Cookie'), 'driver_session');
}

// Requires a valid server session and exposes its driver ID to the route.
function requireDriverSession(req, res, next) {
    const session = getSession(readSessionToken(req));

    if (!session) {
        return res.status(401).json({
            error: 'Chauffør-session mangler eller er udløbet'
        });
    }

    req.driverId = session.driverId;
    next();
}

module.exports = {
    readSessionToken,
    requireDriverSession
};