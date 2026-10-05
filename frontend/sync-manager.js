/*
 * Offline action synchronization.
 *
 * Replays a driver's queued photos, signatures, package scans, events, comments,
 * delivery statuses, and locations through the authenticated API. Preserves the
 * original idempotency keys, retains failed actions, and bounds automatic retries.
 * Confirmed signature bytes are cached before their queue entries are removed.
 * Exposes window.SyncManager and publishes progress/auth/completion events;
 * app.js triggers synchronization and decides how those events affect the UI.
 */
const SyncManager = (() => {
    const MAX_RETRIES = 5;
    const BASE_RETRY_DELAY_MS = 1000;
    const MAX_RETRY_DELAY_MS = 30000;
    let activeSync = null;
    let retryTimer = null;

    // Publishes sync progress without coupling this module to a specific view.
    function emit(name, detail) {
        window.dispatchEvent(new CustomEvent(name, { detail }));
    }

    // Schedules bounded exponential retry only while the same driver remains saved.
    function scheduleRetry(driverId, retryCount) {
        if (retryCount > MAX_RETRIES) return;
        if (retryTimer !== null) window.clearTimeout(retryTimer);

        const delay = Math.min(
            BASE_RETRY_DELAY_MS * (2 ** Math.max(retryCount - 1, 0)),
            MAX_RETRY_DELAY_MS
        );
        retryTimer = window.setTimeout(() => {
            retryTimer = null;
            let savedDriver;
            try {
                savedDriver = JSON.parse(localStorage.getItem('currentDriver') || 'null');
            } catch (error) {
                return;
            }
            if (navigator.onLine && String(savedDriver?.driver_id) === String(driverId)) {
                syncPendingActions(driverId);
            }
        }, delay);
    }

    // Persists a failure and schedules another attempt when retry policy permits.
    async function retryAction(driverId, action, error) {
        const updated = await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        const retryCount = updated ? updated.retries : action.retries + 1;
        const willRetry = retryCount <= MAX_RETRIES;
        emit('offline-sync-state', {
            state: 'failed',
            retrying: willRetry,
            actionId: action.id
        });
        if (willRetry) scheduleRetry(driverId, retryCount);
    }

    // Maps each currently supported media action to its API field and request path.
    function uploadSpec(action) {
        if (action.actionType === 'delivery-photo') {
            return {
                field: 'photo',
                blob: action.data?.photo,
                path: `/api/deliveries/${encodeURIComponent(action.deliveryId)}/photo`,
                filename: `delivery-${action.deliveryId}.jpg`,
                status: action.data?.status || 'FOTO'
            };
        }
        if (action.actionType === 'delivery-signature') {
            return {
                field: 'signature',
                blob: action.data?.signature,
                path: `/api/deliveries/${encodeURIComponent(action.deliveryId)}/signature`,
                filename: `signature-${action.deliveryId}.png`
            };
        }
        return null;
    }

    // Replays one idempotent media upload and removes it only after a 2xx response.
    async function sendMediaAction(driverId, action) {
        const spec = uploadSpec(action);
        if (!action.deliveryId || !action.idempotencyKey || !(spec?.blob instanceof Blob)) {
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
            return 'blocked';
        }

        let uploadBlob;
        try {
            const bytes = await spec.blob.arrayBuffer();
            if (!bytes.byteLength || bytes.byteLength !== spec.blob.size) {
                throw new Error('Det gemte billede kunne ikke l\u00e6ses fuldt ud');
            }
            uploadBlob = new Blob([bytes], { type: spec.blob.type });
        } catch (error) {
            await OfflineDB.incrementPendingActionRetry(driverId, action.id, error.message);
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id, error: error.message });
            return 'blocked';
        }

        const formData = new FormData();
        formData.append(spec.field, uploadBlob, spec.blob.name || spec.filename);
        if (spec.status) formData.append('status', spec.status);

        let response;
        try {
            response = await fetch(spec.path, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Idempotency-Key': action.idempotencyKey },
                body: formData
            });
        } catch (error) {
            await retryAction(driverId, action, error.message || 'Network error');
            return 'retry';
        }

        if (response.status === 401) {
            emit('offline-sync-auth-required', { actionId: action.id });
            return 'auth';
        }

        if (response.ok) {
            if (action.actionType === 'delivery-signature') {
                try {
                    await OfflineDB.saveSignatureCache(driverId, action.deliveryId, uploadBlob, spec.path);
                } catch (error) {
                    await retryAction(driverId, action, error.message || 'Signature cache unavailable');
                    return 'retry';
                }
            }
            await OfflineDB.removePendingAction(driverId, action.id);
            emit('offline-action-synced', {
                actionType: action.actionType,
                deliveryId: Number(action.deliveryId),
                routeId: action.data.routeId == null ? null : Number(action.data.routeId)
            });
            return 'sent';
        }

        const result = await response.json().catch(() => null);
        const error = `HTTP ${response.status}${result?.error ? `: ${result.error}` : ''}`;
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
            await retryAction(driverId, action, error);
            return 'retry';
        }

        await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id, error });
        return 'blocked';
    }

    // Replays one cached-barcode scan or explicit manual package check.
    async function sendPackageScanAction(driverId, action) {
        const { barcode, routeId, packageId, manuallyRegistered = false } = action.data || {};
        if (!action.deliveryId || !action.idempotencyKey || !barcode || !routeId || !packageId) {
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
            return 'blocked';
        }

        let response;
        try {
            response = await fetch(`/api/deliveries/${encodeURIComponent(action.deliveryId)}/packages/scan`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': action.idempotencyKey
                },
                body: JSON.stringify({
                    barcode,
                    route_id: routeId,
                    manually_registered: Boolean(manuallyRegistered)
                })
            });
        } catch (error) {
            await retryAction(driverId, action, error.message || 'Network error');
            return 'retry';
        }

        if (response.status === 401) {
            emit('offline-sync-auth-required', { actionId: action.id });
            return 'auth';
        }

        let result = {};
        try {
            result = await response.json();
        } catch (error) {
            if (response.ok) {
                await retryAction(driverId, action, 'Invalid success response');
                return 'retry';
            }
        }

        if (response.ok && result.valid) {
            if (Array.isArray(result.packages)) {
                await OfflineDB.savePackages(driverId, action.deliveryId, result.packages);
            }
            if (result.all_scanned) {
                await OfflineDB.clearManualChecks(driverId, action.deliveryId);
            } else {
                await OfflineDB.clearManualCheck(driverId, action.deliveryId, packageId);
            }
            await OfflineDB.removePendingAction(driverId, action.id);
            emit('offline-action-synced', {
                actionType: action.actionType,
                deliveryId: Number(action.deliveryId),
                routeId: Number(routeId),
                packageId: String(packageId),
                allScanned: Boolean(result.all_scanned),
                manuallyRegistered: Boolean(manuallyRegistered)
            });
            return 'sent';
        }

        const error = result.error || result.message || `HTTP ${response.status}`;
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
            await retryAction(driverId, action, error);
            return 'retry';
        }

        await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
        return 'blocked';
    }

    // Replays one idempotent fixed delivery event with its original key.
    async function sendDeliveryEventAction(driverId, action) {
        const eventText = action.data?.eventText;
        if (!action.deliveryId || !action.idempotencyKey || !eventText) {
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
            return 'blocked';
        }

        let response;
        try {
            response = await fetch(`/api/deliveries/${encodeURIComponent(action.deliveryId)}/events`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': action.idempotencyKey
                },
                body: JSON.stringify({ event_text: eventText })
            });
        } catch (error) {
            await retryAction(driverId, action, error.message || 'Network error');
            return 'retry';
        }

        if (response.status === 401) {
            emit('offline-sync-auth-required', { actionId: action.id });
            return 'auth';
        }

        let result = {};
        try {
            result = await response.json();
        } catch (error) {
            if (response.ok) {
                await retryAction(driverId, action, 'Invalid success response');
                return 'retry';
            }
        }

        if (response.status === 201 && result.success) {
            await OfflineDB.removePendingAction(driverId, action.id);
            emit('offline-action-synced', {
                actionType: action.actionType,
                deliveryId: Number(action.deliveryId),
                routeId: action.data.routeId == null ? null : Number(action.data.routeId)
            });
            return 'sent';
        }

        const error = result.error || `HTTP ${response.status}`;
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
            await retryAction(driverId, action, error);
            return 'retry';
        }

        await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
        return 'blocked';
    }

    // Replays one authenticated, idempotent delivery comment.
    async function sendDeliveryCommentAction(driverId, action) {
        const commentText = action.data?.commentText;
        if (!action.deliveryId || !action.idempotencyKey || !commentText) {
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
            return 'blocked';
        }

        let response;
        try {
            response = await fetch(`/api/deliveries/${encodeURIComponent(action.deliveryId)}/comments`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': action.idempotencyKey
                },
                body: JSON.stringify({ comment_text: commentText })
            });
        } catch (error) {
            await retryAction(driverId, action, error.message || 'Network error');
            return 'retry';
        }

        if (response.status === 401) {
            emit('offline-sync-auth-required', { actionId: action.id });
            return 'auth';
        }

        let result = {};
        try {
            result = await response.json();
        } catch (error) {
            if (response.ok) {
                await retryAction(driverId, action, 'Invalid success response');
                return 'retry';
            }
        }

        if (response.status === 201 && result.success) {
            await OfflineDB.removePendingAction(driverId, action.id);
            emit('offline-action-synced', {
                actionType: action.actionType,
                deliveryId: Number(action.deliveryId),
                routeId: action.data.routeId == null ? null : Number(action.data.routeId)
            });
            return 'sent';
        }

        const error = result.error || `HTTP ${response.status}`;
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
            await retryAction(driverId, action, error);
            return 'retry';
        }

        await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
        return 'blocked';
    }

    // Replays a delivery status/reset request using the same key as the first attempt.
    async function sendDeliveryStatusAction(driverId, action) {
        const status = String(action.data?.status || '').toUpperCase();
        if (!action.deliveryId || !action.idempotencyKey || !['LEVERET', 'VENTER'].includes(status)) {
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
            return 'blocked';
        }

        let response;
        try {
            response = await fetch(`/api/deliveries/${encodeURIComponent(action.deliveryId)}/photo`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': action.idempotencyKey
                },
                body: JSON.stringify({ status })
            });
        } catch (error) {
            await retryAction(driverId, action, error.message || 'Network error');
            return 'retry';
        }

        if (response.status === 401) {
            emit('offline-sync-auth-required', { actionId: action.id });
            return 'auth';
        }

        let result = {};
        try {
            result = await response.json();
        } catch (error) {
            if (response.ok) {
                await retryAction(driverId, action, 'Invalid success response');
                return 'retry';
            }
        }

        if (response.ok && result.success) {
            await OfflineDB.removePendingAction(driverId, action.id);
            emit('offline-action-synced', {
                actionType: action.actionType,
                deliveryId: Number(action.deliveryId),
                routeId: action.data.routeId == null ? null : Number(action.data.routeId),
                status
            });
            return 'sent';
        }

        const error = result.error || `HTTP ${response.status}`;
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
            await retryAction(driverId, action, error);
            return 'retry';
        }

        await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
        return 'blocked';
    }

    // Replays a sampled position without replacing its original capture timestamp.
    async function sendDriverLocationAction(driverId, action) {
        const sample = action.data;
        if (!action.idempotencyKey || !sample?.recorded_at ||
            !Number.isFinite(sample.latitude) || !Number.isFinite(sample.longitude)) {
            emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
            return 'blocked';
        }

        let response;
        try {
            response = await fetch('/api/locations', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': action.idempotencyKey
                },
                body: JSON.stringify(sample)
            });
        } catch (error) {
            await retryAction(driverId, action, error.message || 'Network error');
            return 'retry';
        }

        if (response.status === 401) {
            emit('offline-sync-auth-required', { actionId: action.id });
            return 'auth';
        }

        const result = await response.json().catch(() => null);
        if (response.ok && result?.success) {
            await OfflineDB.removePendingAction(driverId, action.id);
            emit('offline-action-synced', {
                actionType: action.actionType,
                routeId: sample.route_id
            });
            return 'sent';
        }
        const error = result?.error || `HTTP ${response.status}`;
        if (response.ok || response.status === 408 || response.status === 429 || response.status >= 500) {
            await retryAction(driverId, action, error);
            return 'retry';
        }
        await OfflineDB.incrementPendingActionRetry(driverId, action.id, error);
        emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
        return 'blocked';
    }

    // Processes a driver's queue in order and stops on auth, permanent, or network errors.
    async function run(driverId) {
        if (!navigator.onLine) return { state: 'offline', sent: 0 };

        const actions = await OfflineDB.getPendingActions(driverId);
        if (!actions.length) return { state: 'idle', sent: 0 };

        emit('offline-sync-state', { state: 'syncing', count: actions.length });
        let sent = 0;

        for (const action of actions) {
            if (action.retries > MAX_RETRIES && action.actionType !== 'delivery-photo') {
                emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
                return { state: 'blocked', sent };
            }
            if (!navigator.onLine) return { state: 'offline', sent };
            if (!['delivery-photo', 'delivery-signature', 'package-scan', 'delivery-event', 'delivery-comment', 'delivery-status', 'driver-location'].includes(action.actionType)) {
                emit('offline-sync-state', { state: 'failed', retrying: false, actionId: action.id });
                return { state: 'unsupported', sent };
            }

            let result;
            if (action.actionType === 'package-scan') {
                result = await sendPackageScanAction(driverId, action);
            } else if (action.actionType === 'delivery-event') {
                result = await sendDeliveryEventAction(driverId, action);
            } else if (action.actionType === 'delivery-comment') {
                result = await sendDeliveryCommentAction(driverId, action);
            } else if (action.actionType === 'delivery-status') {
                result = await sendDeliveryStatusAction(driverId, action);
            } else if (action.actionType === 'driver-location') {
                result = await sendDriverLocationAction(driverId, action);
            } else {
                result = await sendMediaAction(driverId, action);
            }
            if (result !== 'sent') return { state: result, sent };
            sent += 1;
        }

        emit('offline-sync-state', { state: 'synced', count: sent });
        return { state: 'synced', sent };
    }

    // Starts one sync pass per browser context and shares any active pass.
    function syncPendingActions(driverId) {
        if (!driverId || !navigator.onLine) return Promise.resolve({ state: 'offline', sent: 0 });
        if (activeSync) return activeSync;

        activeSync = run(String(driverId)).finally(() => {
            activeSync = null;
        });
        return activeSync;
    }

    return Object.freeze({ syncPendingActions });
})();

window.SyncManager = SyncManager;
