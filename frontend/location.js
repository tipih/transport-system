/*
 * Driver location tracking.
 *
 * This module owns browser geolocation, periodic reporting, and the refresh that
 * runs when the transport page becomes visible again after external navigation.
 */

// Sends location updates approximately every two minutes.
const LOCATION_INTERVAL_MS = 2 * 60 * 1000;

// Stores the timer and prevents overlapping geolocation requests.
let locationIntervalId = null;
let locationRequestRunning = false;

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
            maximumAge: 60000
        });
    });
}

// Gets the driver's position and sends it to the backend for the active route.
async function updateLocation() {
    if (!currentDriver || locationRequestRunning) return;
    locationRequestRunning = true;
    setLocationStatus('Henter position...');

    try {
        const position = await requestCurrentPosition();
        const routeId = activeRoute ? activeRoute.route_id : null;
        const response = await fetch('/api/locations', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                driver_id: currentDriver.driver_id,
                route_id: routeId,
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy_m: position.coords.accuracy
            })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Position kunne ikke gemmes');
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
    updateLocation();
    locationIntervalId = setInterval(updateLocation, LOCATION_INTERVAL_MS);
}

// Cancels the recurring location update timer, if one is running.
function stopLocationUpdates() {
    if (locationIntervalId !== null) {
        clearInterval(locationIntervalId);
        locationIntervalId = null;
    }
}

// Requests a fresh position whenever the visible app becomes active again.
document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible' && currentDriver) updateLocation();
});