/*
 * Shared PostgreSQL connection pool.
 *
 * Reads database settings from environment variables provided by Docker Compose
 * and exports one pool instance for all route and service modules. Reusing this
 * pool keeps connection handling centralized and lets server.js close it during
 * shutdown.
 */
const { Pool } = require('pg');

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

module.exports = pool;
