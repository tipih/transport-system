/*
 * In-memory driver sessions.
 *
 * This is the first security step: the backend issues an opaque token at login
 * instead of trusting only a driver ID from browser storage. Sessions are kept
 * in memory for now and will be moved to durable storage if multiple backend
 * instances are introduced later.
 */
const crypto = require('crypto');

const sessions = new Map();
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

// Creates a session token for an authenticated driver.
function createSession(driver) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, {
        driverId: driver.driver_id,
        createdAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL_MS
    });

    return token;
}

// Returns the driver session when the token is valid and unexpired.
function getSession(token) {
    const session = sessions.get(token);

    if (!session || session.expiresAt <= Date.now()) {
        if (session) sessions.delete(token);
        return null;
    }

    return session;
}

// Removes a session during logout or explicit invalidation.
function destroySession(token) {
    sessions.delete(token);
}

module.exports = {
    createSession,
    destroySession,
    getSession
};