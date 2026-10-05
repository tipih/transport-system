/*
 * Offline driver data storage.
 *
 * Owns the versioned IndexedDB database for cached routes, stops, packages,
 * manual package checks, confirmed signature images, and pending action payloads.
 * Records are scoped to a driver; media payloads are stored as Blobs. Schema
 * upgrades preserve existing data. Exposes window.OfflineDB to the classic scripts.
 * This module stores data; sync-manager.js owns network replay and app.js owns UI.
 */
const OfflineDB = (() => {
    const DATABASE_NAME = 'transport-driver-offline';
    const DATABASE_VERSION = 4;
    const PENDING_ACTION_STORE = 'pendingActions';
    const ROUTE_LIST_STORE = 'routeLists';
    const ROUTE_STOPS_STORE = 'routeStops';
    const PACKAGE_LIST_STORE = 'packageLists';
    const MANUAL_CHECK_STORE = 'manualPackageChecks';
    const SIGNATURE_CACHE_STORE = 'deliverySignatures';
    let databasePromise;

    // Opens or upgrades the local database and reuses the active connection.
    function openDatabase() {
        if (databasePromise) return databasePromise;

        databasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(PACKAGE_LIST_STORE)) {
                    database.createObjectStore(PACKAGE_LIST_STORE, { keyPath: 'deliveryKey' });
                }
                if (!database.objectStoreNames.contains(ROUTE_LIST_STORE)) {
                    database.createObjectStore(ROUTE_LIST_STORE, { keyPath: 'driverKey' });
                }
                if (!database.objectStoreNames.contains(ROUTE_STOPS_STORE)) {
                    database.createObjectStore(ROUTE_STOPS_STORE, { keyPath: 'routeKey' });
                }
                if (!database.objectStoreNames.contains(PENDING_ACTION_STORE)) {
                    const store = database.createObjectStore(PENDING_ACTION_STORE, { keyPath: 'id' });
                    store.createIndex('driverId', 'driverId', { unique: false });
                    store.createIndex('createdAt', 'createdAt', { unique: false });
                }
                if (!database.objectStoreNames.contains(MANUAL_CHECK_STORE)) {
                    database.createObjectStore(MANUAL_CHECK_STORE, { keyPath: 'deliveryKey' });
                }
                if (!database.objectStoreNames.contains(SIGNATURE_CACHE_STORE)) {
                    database.createObjectStore(SIGNATURE_CACHE_STORE, { keyPath: 'deliveryKey' });
                }
            };
            request.onsuccess = () => {
                request.result.onversionchange = () => {
                    request.result.close();
                    databasePromise = null;
                };
                resolve(request.result);
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error('Offline database upgrade is blocked'));
        }).catch(error => {
            databasePromise = null;
            throw error;
        });

        return databasePromise;
    }

    // Creates a composite key that isolates one delivery within a driver.
    function deliveryKey(driverId, deliveryId) {
        return `${driverId}:${deliveryId}`;
    }

    // Creates a composite key that isolates one route within a driver.
    function routeKey(driverId, routeId) {
        return `${driverId}:${routeId}`;
    }

    // Reads one primary-key record and rejects failed IndexedDB transactions.
    async function readRecord(storeName, key) {
        const database = await openDatabase();
        return new Promise((resolve, reject) => {
            const transaction = database.transaction(storeName, 'readonly');
            const request = transaction.objectStore(storeName).get(key);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error);
            transaction.onabort = () => reject(transaction.error || new Error('Offline database read failed'));
        });
    }

    // Runs a single object-store mutation and resolves only after commit.
    async function writeRecord(storeName, update) {
        const database = await openDatabase();
        return new Promise((resolve, reject) => {
            const transaction = database.transaction(storeName, 'readwrite');
            transaction.oncomplete = resolve;
            transaction.onerror = () => reject(transaction.error || new Error('Offline database write failed'));
            transaction.onabort = () => reject(transaction.error || new Error('Offline database write aborted'));
            try {
                update(transaction.objectStore(storeName));
            } catch (error) {
                transaction.abort();
                reject(error);
            }
        });
    }

    return Object.freeze({
        // Stores the most recent route rows for one driver.
        async saveRoutes(driverId, routes) {
            if (!Array.isArray(routes)) throw new TypeError('Route data must be an array');
            await writeRecord(ROUTE_LIST_STORE, store => {
                store.put({ driverKey: String(driverId), routes, savedAt: Date.now() });
            });
        },
        // Returns the driver's cached route rows or null when no cache exists.
        async getRoutes(driverId) {
            const record = await readRecord(ROUTE_LIST_STORE, String(driverId));
            return record ? record.routes : null;
        },
        // Stores the most recent stop rows for one driver and route.
        async saveStops(driverId, routeId, stops) {
            if (!Array.isArray(stops)) throw new TypeError('Stop data must be an array');
            const key = routeKey(driverId, routeId);
            await writeRecord(ROUTE_STOPS_STORE, store => {
                store.put({ routeKey: key, stops, savedAt: Date.now() });
            });
        },
        // Returns cached stops for one driver/route pair or null when absent.
        async getStops(driverId, routeId) {
            const record = await readRecord(ROUTE_STOPS_STORE, routeKey(driverId, routeId));
            return record ? record.stops : null;
        },
        // Stores a delivery's latest package list for offline scanning.
        async savePackages(driverId, deliveryId, packages) {
            if (!Array.isArray(packages)) throw new TypeError('Package data must be an array');
            const key = deliveryKey(driverId, deliveryId);
            await writeRecord(PACKAGE_LIST_STORE, store => {
                store.put({ deliveryKey: key, packages, savedAt: Date.now() });
            });
        },
        // Returns cached packages for a driver/delivery pair or null when absent.
        async getPackages(driverId, deliveryId) {
            const record = await readRecord(PACKAGE_LIST_STORE, deliveryKey(driverId, deliveryId));
            return record ? record.packages : null;
        },
        // Keeps confirmed signature bytes available after their pending upload is removed.
        async saveSignatureCache(driverId, deliveryId, signature, sourceUrl, etag = null) {
            if (!(signature instanceof Blob) || !signature.size || !signature.type.startsWith('image/')) {
                throw new TypeError('Signature cache requires a nonempty image Blob');
            }
            const key = deliveryKey(driverId, deliveryId);
            await writeRecord(SIGNATURE_CACHE_STORE, store => store.put({
                deliveryKey: key,
                signature,
                sourceUrl: String(sourceUrl),
                etag,
                cacheId: crypto.randomUUID(),
                savedAt: Date.now()
            }));
        },
        // Reads only the requesting driver's cached signature for this delivery.
        async getSignatureCache(driverId, deliveryId) {
            return readRecord(SIGNATURE_CACHE_STORE, deliveryKey(driverId, deliveryId));
        },
        // Adds one package ID to the driver's local manual-check set.
        async saveManualCheck(driverId, deliveryId, packageId) {
            const key = deliveryKey(driverId, deliveryId);
            await writeRecord(MANUAL_CHECK_STORE, store => {
                const request = store.get(key);
                request.onsuccess = () => {
                    const packageIds = new Set(request.result?.packageIds || []);
                    packageIds.add(String(packageId));
                    store.put({ deliveryKey: key, packageIds: [...packageIds], updatedAt: Date.now() });
                };
            });
        },
        // Returns local manual checks as a package-ID lookup object.
        async getManualChecks(driverId, deliveryId) {
            const record = await readRecord(MANUAL_CHECK_STORE, deliveryKey(driverId, deliveryId));
            return (record?.packageIds || []).reduce((checks, packageId) => {
                checks[packageId] = true;
                return checks;
            }, {});
        },
        // Removes one locally checked package after server confirmation.
        async clearManualCheck(driverId, deliveryId, packageId) {
            const key = deliveryKey(driverId, deliveryId);
            await writeRecord(MANUAL_CHECK_STORE, store => {
                const request = store.get(key);
                request.onsuccess = () => {
                    const packageIds = new Set(request.result?.packageIds || []);
                    packageIds.delete(String(packageId));
                    if (packageIds.size) {
                        store.put({ deliveryKey: key, packageIds: [...packageIds], updatedAt: Date.now() });
                    } else {
                        store.delete(key);
                    }
                };
            });
        },
        // Removes all local manual checks for one delivery.
        async clearManualChecks(driverId, deliveryId) {
            const key = deliveryKey(driverId, deliveryId);
            await writeRecord(MANUAL_CHECK_STORE, store => store.delete(key));
        },
        // Validates and durably inserts one pending action, including Blob data.
        async enqueueAction(action) {
            if (!action || !String(action.driverId || '') || !String(action.actionType || '') || !Object.prototype.hasOwnProperty.call(action, 'data')) {
                throw new TypeError('Pending actions require a driver, action type, and data');
            }

            const id = action.id || crypto.randomUUID();
            const record = {
                id: String(id),
                driverId: String(action.driverId),
                deliveryId: action.deliveryId == null ? null : String(action.deliveryId),
                actionType: String(action.actionType),
                idempotencyKey: String(action.idempotencyKey || id),
                data: action.data,
                createdAt: Number.isFinite(Number(action.createdAt)) ? Number(action.createdAt) : Date.now(),
                retries: 0,
                lastError: null
            };
            await writeRecord(PENDING_ACTION_STORE, store => {
                const request = store.index('driverId').getAll(record.driverId);
                request.onsuccess = () => {
                    const latestCreatedAt = request.result.reduce(
                        (latest, pending) => Math.max(latest, pending.createdAt),
                        -Infinity
                    );
                    record.createdAt = Math.max(record.createdAt, latestCreatedAt + 1);
                    store.add(record);
                };
            });
            return record.id;
        },
        // Lists one driver's pending actions in original creation order.
        async getPendingActions(driverId) {
            const database = await openDatabase();
            return new Promise((resolve, reject) => {
                const transaction = database.transaction(PENDING_ACTION_STORE, 'readonly');
                const request = transaction.objectStore(PENDING_ACTION_STORE)
                    .index('driverId')
                    .getAll(String(driverId));
                request.onsuccess = () => resolve(request.result.sort((left, right) => left.createdAt - right.createdAt));
                request.onerror = () => reject(request.error);
                transaction.onabort = () => reject(transaction.error || new Error('Pending actions could not be loaded'));
            });
        },
        // Deletes a pending action only when it belongs to the requesting driver.
        async removePendingAction(driverId, actionId) {
            await writeRecord(PENDING_ACTION_STORE, store => {
                const request = store.get(String(actionId));
                request.onsuccess = () => {
                    if (request.result?.driverId === String(driverId)) {
                        store.delete(String(actionId));
                    }
                };
            });
        },
        // Records a failed delivery attempt and returns its updated retry record.
        async incrementPendingActionRetry(driverId, actionId, error) {
            let updatedRecord = null;
            await writeRecord(PENDING_ACTION_STORE, store => {
                const request = store.get(String(actionId));
                request.onsuccess = () => {
                    const record = request.result;
                    if (!record || record.driverId !== String(driverId)) return;
                    record.retries += 1;
                    record.lastError = String(error || '').slice(0, 300);
                    record.updatedAt = Date.now();
                    store.put(record);
                    updatedRecord = record;
                };
            });
            return updatedRecord;
        }
    });
})();

window.OfflineDB = OfflineDB;
