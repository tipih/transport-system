/*
 * Shared ID parsing helpers.
 *
 * Route handlers use parsePositiveInteger before trusting URL parameters or
 * request body IDs. Invalid IDs return null so handlers can consistently return
 * 400 responses instead of passing unsafe values to SQL queries.
 */
function parsePositiveInteger(value) {
    const parsedValue = Number.parseInt(value, 10);

    if (
        !Number.isInteger(parsedValue) ||
        parsedValue <= 0
    ) {
        return null;
    }

    return parsedValue;
}

module.exports = {
    parsePositiveInteger
};
