/*
 * Customer tracking page behavior.
 *
 * The token is read from the URL and sent only to the public tracking endpoint.
 * The response contains no driver, customer, route, or delivery identity.
 */

const trackingToken = new URLSearchParams(window.location.search).get('token');
const trackingStatus = document.getElementById('trackingStatus');
const trackingMap = L.map('trackingMap', {
    zoomControl: true,
    attributionControl: true
}).setView([55.6761, 12.5683], 7);
const trackingMarker = L.marker([55.6761, 12.5683]);
let trackingAccuracyCircle = null;
let trackingTimer = null;

// Adds the public map tiles without exposing any application data.
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap-bidragsydere'
}).addTo(trackingMap);

// Displays a generic status message for the customer.
function setTrackingStatus(message) {
    trackingStatus.textContent = message;
}

// Stops polling after the token is expired or otherwise invalid.
function stopTrackingPolling() {
    if (trackingTimer !== null) {
        window.clearInterval(trackingTimer);
        trackingTimer = null;
    }
}

// Fetches and displays the latest driver position for the bearer token.
async function updateTrackingLocation() {
    if (!trackingToken) {
        setTrackingStatus('Tracking-linket mangler eller er ikke gyldigt.');
        stopTrackingPolling();
        return;
    }

    try {
        const response = await fetch(
            `/api/public/tracking/${encodeURIComponent(trackingToken)}`,
            { cache: 'no-store' }
        );

        if (!response.ok) {
            setTrackingStatus('Tracking-linket er udløbet eller ikke gyldigt.');
            stopTrackingPolling();
            return;
        }

        const data = await response.json();

        if (!data.location) {
            setTrackingStatus('Chaufførens position er endnu ikke modtaget.');
            return;
        }

        const location = data.location;
        const point = [Number(location.latitude), Number(location.longitude)];
        trackingMarker.setLatLng(point).addTo(trackingMap);
        const accuracyMeters = Number(location.accuracy_m);
        if (Number.isFinite(accuracyMeters) && accuracyMeters >= 0) {
            if (trackingAccuracyCircle) {
                trackingAccuracyCircle.remove();
            }
            trackingAccuracyCircle = L.circle(point, {
                radius: accuracyMeters,
                color: '#075e73',
                fillColor: '#14b8d6',
                fillOpacity: 0.15,
                weight: 1
            }).addTo(trackingMap);
        }
        trackingMap.setView(point, Math.max(trackingMap.getZoom(), 14));

        const updatedAt = new Date(location.recorded_at).toLocaleTimeString(I18n.locale, {
            hour: '2-digit',
            minute: '2-digit'
        });
        const accuracyText = Number.isFinite(accuracyMeters)
            ? `, nøjagtighed ca. ${Math.round(accuracyMeters)} m`
            : '';
        setTrackingStatus(`Senest opdateret kl. ${updatedAt}${accuracyText}`);
    } catch (error) {
        console.error('Customer tracking error:', error);
        setTrackingStatus('Tracking er midlertidigt utilgængelig.');
    }
}

// Starts periodic tracking and performs the first request immediately.
function startTracking() {
    updateTrackingLocation();
    trackingTimer = window.setInterval(updateTrackingLocation, 30000);
}

startTracking();