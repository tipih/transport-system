/*
 * Driver location tracking.
 *
 * This module owns browser geolocation, periodic reporting, and the refresh that
 * runs when the transport page becomes visible again after external navigation.
 * Sends session-authenticated samples online or queues the original coordinates,
 * capture timestamp, and idempotency key through OfflineDB for later replay.
 * Browser polling and wake locks do not provide native background GPS tracking.
 */

// Sends location updates approximately every two minutes.
const LOCATION_INTERVAL_MS = 2 * 60 * 1000;

// Stores the timer and prevents overlapping geolocation requests.
let locationIntervalId = null;
let locationRequestRunning = false;
let wakeLock = null;

// Keeps the screen on so the browser doesn't suspend location updates.
async function requestWakeLock() {
    if (!('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
    try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', function() {
            wakeLock = null;
        });
    } catch (error) {
        console.warn('Wake lock afvist:', error);
    }
}

// Releases the screen wake lock when location tracking stops.
function releaseWakeLock() {
    if (wakeLock) {
        wakeLock.release();
        wakeLock = null;
    }
}

// Displays the latest location request status in the application header.
function setLocationStatus(message) {
    const element = document.getElementById('hdrLocation');
    if (element) element.textContent = message;
}

// Requests the device's current position through the browser Geolocation API.
function requestCurrentPosition() {
    return new Promise(function(resolve, reject) {
        if (!navigator.geolocation) {
            reject(new Error('Geolocation understøttes ikke'));
            return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
        });
    });
}

// Persists one timestamped location sample with the key used by its first request.
async function enqueueLocationSample(driverId, sample, idempotencyKey) {
    return OfflineDB.enqueueAction({
        driverId,
        actionType: 'driver-location',
        idempotencyKey,
        data: sample
    });
}

// Gets the driver's position and sends it to the backend for the active route.
async function updateLocation() {
    if (!currentDriver || locationRequestRunning) return;
    const driverId = currentDriver.driver_id;
    const routeId = activeRoute ? activeRoute.route_id : null;
    locationRequestRunning = true;
    setLocationStatus('Henter position...');

    try {
        const position = await requestCurrentPosition();
        if (String(currentDriver?.driver_id) !== String(driverId)) return;
        const sample = {
            route_id: routeId,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy_m: position.coords.accuracy,
            recorded_at: new Date(position.timestamp).toISOString()
        };
        const idempotencyKey = crypto.randomUUID();
        const queueSample = async () => {
            await enqueueLocationSample(driverId, sample, idempotencyKey);
            setLocationStatus('Position gemt offline og venter på synkronisering');
        };

        if (!navigator.onLine) {
            try {
                await queueSample();
            } catch (queueError) {
                console.error('Offlineposition kunne ikke gemmes:', queueError);
                setLocationStatus('Position kunne ikke gemmes offline');
            }
            return;
        }

        let response;
        try {
            response = await fetch('/api/locations', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': idempotencyKey
                },
                body: JSON.stringify(sample)
            });
        } catch (networkError) {
            try {
                await queueSample();
            } catch (queueError) {
                console.error('Positionen kunne ikke gemmes i køen:', queueError);
                setLocationStatus('Position kunne ikke gemmes offline');
            }
            return;
        }

        if (response.status === 401) {
            handleSessionExpired();
            return;
        }
        if (!response.ok) {
            if (response.status === 408 || response.status === 429 || response.status >= 500) {
                await queueSample();
                return;
            }
            const error = await response.json().catch(() => ({}));
            throw new Error(error.error || 'Position kunne ikke gemmes');
        }

        const data = await response.json().catch(() => null);
        if (!data?.success) {
            await queueSample();
            return;
        }

        const time = new Date().toLocaleTimeString('da-DK', {hour:'2-digit', minute:'2-digit'});
        const accuracy = Math.round(position.coords.accuracy);
        setLocationStatus('Position ' + time + ' (+/-' + accuracy + ' m)');
    } catch (error) {
        console.error('Lokationsfejl:', error);
        if (error.code === 1) setLocationStatus('Lokationstilladelse afvist');
        else if (error.code === 2) setLocationStatus('Position utilgaengelig');
        else if (error.code === 3) setLocationStatus('Position timeout');
        else setLocationStatus(error.message || 'Lokationsfejl');
    } finally {
        locationRequestRunning = false;
    }
}

// Starts immediate and recurring location updates for the logged-in driver.
function startLocationUpdates() {
    stopLocationUpdates();
    requestWakeLock();
    updateLocation();
    locationIntervalId = setInterval(updateLocation, LOCATION_INTERVAL_MS);
}

// Cancels the recurring location update timer, if one is running.
function stopLocationUpdates() {
    if (locationIntervalId !== null) {
        clearInterval(locationIntervalId);
        locationIntervalId = null;
    }
    releaseWakeLock();
}

// Requests a fresh position whenever the visible app becomes active again.
document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible' && currentDriver) {
        requestWakeLock();
        updateLocation();
    }
});