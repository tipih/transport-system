/*
 * Development driver account configuration.
 *
 * The login route uses this map to validate driver ID and PIN combinations.
 * PINs come from environment variables so docker-compose.yml can configure them
 * without changing route code. Replace this with database-backed authentication
 * before production use.
 */
const driverAccounts = {
    1: {
        driver_id: 1,
        name: 'Lars Jensen',
        pin: String(process.env.DRIVER_1_PIN || '')
    },
    2: {
        driver_id: 2,
        name: 'Mette Hansen',
        pin: String(process.env.DRIVER_2_PIN || '')
    },
    3: {
        driver_id: 3,
        name: 'Anders Nielsen',
        pin: String(process.env.DRIVER_3_PIN || '')
    }
};

module.exports = driverAccounts;
