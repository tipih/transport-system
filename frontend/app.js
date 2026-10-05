    /*
     * Frontend application coordinator.
     *
    * Owns driver navigation, authenticated workflows, and delivery presentation.
    * Projects pending actions and cached signatures into local views without
    * changing server snapshots. Prepares selected-route data for offline use;
    * offline-db.js stores it and sync-manager.js owns queued API replay.
    *
     * Sections in this file:
     * 1. Bootstrap and clock
     * 2. Driver session and authentication
     * 3. Route and stop loading
     * 4. Delivery navigation and rendering
     * 5. Delivery events, comments, signatures, and completion actions
     *
     * Browser location tracking lives in location.js. Package scanning (barcode
     * scan, camera capture, completion checklist) lives entirely in scanner.js,
     * which loads after this file and must be the only place those functions
     * are defined.
     */


    //#region Bootstrap and clock

        let pendingDeliveryActions = [];
        const pendingPhotoUrls = new Map();
        const pendingSignatureUrls = new Map();
        const cachedSignatureUrls = new Map();
        const locallyScannedDeliveries = new Set();

        // Rebuilds local preview/checklist state from the driver's durable queue.
        async function refreshPendingDeliveryState() {
            if (!currentDriver) return;
            const driverId = currentDriver.driver_id;
            const actions = await OfflineDB.getPendingActions(driverId).catch(error => {
                console.warn('Pending delivery state could not be loaded:', error);
                return pendingDeliveryActions.filter(action => String(action.driverId) === String(driverId));
            });
            if (String(currentDriver?.driver_id) !== String(driverId)) return;
            pendingDeliveryActions = actions.filter(action => action.deliveryId != null);
            const mediaIds = new Set();
            for (const action of pendingDeliveryActions) {
                const media = action.actionType === 'delivery-photo' ? action.data?.photo :
                    action.actionType === 'delivery-signature' ? action.data?.signature : null;
                const urls = action.actionType === 'delivery-photo' ? pendingPhotoUrls : pendingSignatureUrls;
                if (!(media instanceof Blob)) continue;
                mediaIds.add(action.id);
                if (!urls.has(action.id)) {
                    urls.set(action.id, URL.createObjectURL(media));
                }
            }
            for (const urls of [pendingPhotoUrls, pendingSignatureUrls]) {
                for (const [actionId, url] of urls) {
                    if (mediaIds.has(actionId)) continue;
                    URL.revokeObjectURL(url);
                    urls.delete(actionId);
                }
            }
            const cachedKeys = new Set();
            for (const stop of currentStops) {
                const deliveryId = stop.delivery_id || stop.id;
                const key = `${driverId}:${deliveryId}`;
                const cached = await OfflineDB.getSignatureCache(driverId, deliveryId).catch(() => null);
                if (String(currentDriver?.driver_id) !== String(driverId)) return;
                if (!(cached?.signature instanceof Blob)) continue;
                cachedKeys.add(key);
                const previous = cachedSignatureUrls.get(key);
                if (previous?.cacheId !== cached.cacheId) {
                    if (previous) URL.revokeObjectURL(previous.url);
                    cachedSignatureUrls.set(key, { cacheId: cached.cacheId, url: URL.createObjectURL(cached.signature) });
                }
            }
            for (const [key, cached] of cachedSignatureUrls) {
                if (cachedKeys.has(key)) continue;
                URL.revokeObjectURL(cached.url);
                cachedSignatureUrls.delete(key);
            }
            locallyScannedDeliveries.clear();
            const deliveryIds = new Set(pendingDeliveryActions
                .filter(action => action.actionType === 'package-scan')
                .map(action => String(action.deliveryId)));
            for (const deliveryId of deliveryIds) {
                const packages = await OfflineDB.getPackages(driverId, deliveryId).catch(() => null);
                const scannedIds = new Set(pendingDeliveryActions
                    .filter(action => action.actionType === 'package-scan' && String(action.deliveryId) === deliveryId)
                    .map(action => String(action.data.packageId)));
                if (packages?.length && packages.every(item =>
                    item.status === 'SCANNED' || scannedIds.has(String(item.package_id)))) {
                    locallyScannedDeliveries.add(deliveryId);
                }
            }
        }

        // Overlays pending intent without modifying the cached/server stop row.
        function deliveryPresentation(stop) {
            const deliveryId = String(stop.delivery_id || stop.id);
            const actions = pendingDeliveryActions.filter(action => String(action.deliveryId) === deliveryId);
            const presented = { ...stop, pendingSync: actions.length > 0 };
            const cachedSignature = cachedSignatureUrls.get(`${currentDriver?.driver_id}:${deliveryId}`);
            if (cachedSignature) presented.signature_url = cachedSignature.url;
            for (const action of actions) {
                if (action.actionType === 'delivery-photo') {
                    presented.photo_url = pendingPhotoUrls.get(action.id) || presented.photo_url;
                } else if (action.actionType === 'delivery-signature') {
                    presented.signature_url = pendingSignatureUrls.get(action.id) || presented.signature_url;
                } else if (action.actionType === 'delivery-status') {
                    presented.status = action.data.status;
                    if (action.data.status === 'VENTER') presented.photo_url = null;
                } else if (action.actionType === 'delivery-event') {
                    presented.event_count = Number(presented.event_count || 0) + 1;
                } else if (action.actionType === 'delivery-comment') {
                    presented.comment_count = Number(presented.comment_count || 0) + 1;
                }
            }
            return presented;
        }

        function deliverySyncMarker(stop) {
            const label = I18n.translate('Afventer synkronisering');
            return stop.pendingSync
                ? `<span class="delivery-sync-marker" role="img" aria-label="${label}" title="${label}">!</span>`
                : '';
        }

        // Shows the offline badge only while the browser reports no connection.
        function updateConnectivityStatus() {
            const status = document.getElementById('connectivityStatus');
            const offline = !navigator.onLine;
            status.hidden = !offline;
            status.textContent = offline ? 'Offline' : '';
        }

        // Keeps connectivity/sync feedback current and resumes photo sync on reconnect.
        window.addEventListener('online', updateConnectivityStatus);
        window.addEventListener('offline', updateConnectivityStatus);
        updateConnectivityStatus();

        // Renders sync lifecycle events in the shared header status control.
        window.addEventListener('offline-sync-state', async event => {
            if (event.detail.state === 'failed') {
                updateConnectivityStatus();
                await refreshPendingDeliveryState();
                refreshVisibleDelivery();
                return;
            }
            const status = document.getElementById('connectivityStatus');
            const messages = {
                syncing: 'Synkroniserer...',
                synced: 'Synkroniseret'
            };
            status.textContent = I18n.translate(messages[event.detail.state] || '');
            status.hidden = false;

            if (event.detail.state === 'synced') {
                window.setTimeout(updateConnectivityStatus, 3000);
            }
        });

        window.addEventListener('offline-sync-auth-required', handleSessionExpired);
        // Refreshes the active stop after a queued photo is confirmed by the API.
        window.addEventListener('offline-action-synced', async event => {
            const { actionType, deliveryId, routeId } = event.detail;
            if (actionType === 'driver-location') return;
            if (!activeRoute || Number(activeRoute.route_id) !== routeId) return;
            await loadStops(routeId);
            if (actionType === 'delivery-comment') {
                if (!document.getElementById('deliveryCommentView').classList.contains('hidden')) {
                    await showDeliveryComments(deliveryId);
                }
                return;
            }
            if (actionType === 'delivery-status') {
                refreshVisibleDelivery();
                return;
            }
            if (actionType === 'delivery-event') {
                if (!document.getElementById('deliveryEventView').classList.contains('hidden')) {
                    await showDeliveryEvents(deliveryId);
                }
                return;
            }
            if (actionType === 'package-scan') {
                if (offlinePackageChecks[deliveryId]) {
                    delete offlinePackageChecks[deliveryId][event.detail.packageId];
                }
                if (event.detail.allScanned) {
                    showDeliveryActions(deliveryId);
                } else if (!document.getElementById('deliveryPackageScanView').classList.contains('hidden')) {
                    await showPackageScan(deliveryId);
                }
                return;
            }
            if (['delivery-photo', 'delivery-signature'].includes(actionType)) {
                refreshVisibleDelivery();
            }
        });

        window.addEventListener('online', () => {
            if (currentDriver) {
                SyncManager.syncPendingActions(currentDriver.driver_id).catch(error => {
                    console.error('Offline sync failed:', error);
                });
            }
        });

        // Registers the offline app-shell worker only in supported secure contexts.
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('/service-worker.js').catch(error => {
                    console.error('Service worker registration failed:', error);
                });
            });
        }

    // Updates the clock and date shown in the application header.
        function updateClock() {
            const now = new Date();
            document.getElementById('hdrClock').textContent = now.toLocaleTimeString(I18n.locale);
            document.getElementById('hdrDate').textContent = now.toLocaleDateString(I18n.locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        }
        setInterval(updateClock, 1000);
        updateClock();

    //#endregion Bootstrap and clock

    //#region Driver session and authentication

        // Restores a saved driver session or displays the login view on startup.
        window.onload = () => {
            localStorage.removeItem('sessionToken');
            if (currentDriver) {
                showApp();
            } else {
                currentDriver = null;
                localStorage.removeItem('currentDriver');
                showLogin();
            }
        };

        // Shows the login form and hides the authenticated application view.
        function showLogin() {
            document.getElementById('loginView').classList.remove('hidden');
            document.getElementById('appContainer').classList.add('hidden');
        }

        // Clears local driver/route state after the backend rejects the session.
        function handleSessionExpired() {
            stopLocationUpdates();
            currentDriver = null;
            activeRoute = null;
            localStorage.removeItem('currentDriver');
            localStorage.removeItem('activeRoute');
            showLogin();
        }

        // Shows the application view, starts location tracking, and loads the saved route or route list.
        function showApp() {
            document.getElementById('loginView').classList.add('hidden');
            document.getElementById('appContainer').classList.remove('hidden');
            document.getElementById('hdrDriverName').textContent = currentDriver.name;

            startLocationUpdates();

            if (activeRoute) {
                selectRoute(activeRoute, false);
            } else {
                loadRoutes();
            }

            SyncManager.syncPendingActions(currentDriver.driver_id).catch(error => {
                console.error('Offline sync failed:', error);
            });
        }

        // Validates the login form, authenticates the driver, and stores the session locally.
        async function loginDriver() {
            const select = document.getElementById('driverSelect');
            const pinInput = document.getElementById('pinInput');
            const loginButton = document.getElementById('loginButton');

            const driverId = Number.parseInt(select.value, 10);
            const pin = pinInput.value.trim();

            if (!pin) {
                alert('Indtast pinkode');
                pinInput.focus();
                return;
            }

            loginButton.disabled = true;
            loginButton.textContent = 'Logger ind...';

            try {
                const response = await fetch('/api/auth/login', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        driver_id: driverId,
                        pin: pin,
                        language: I18n.explicitSelection ? I18n.language : undefined
                    })
                });

                let data = {};

                try {
                    data = await response.json();
                } catch (jsonError) {
                    throw new Error('Serveren returnerede et ugyldigt svar');
                }

                if (!response.ok) {
                    throw new Error(
                        data.error || 'Forkert chauffør eller pinkode'
                    );
                }

                currentDriver = data.driver;
                activeRoute = null;
                I18n.setLanguage(data.driver.language || I18n.language);
                I18n.explicitSelection = false;
                localStorage.removeItem('languageSelectionPending');

                localStorage.setItem(
                    'currentDriver',
                    JSON.stringify(currentDriver)
                );

                localStorage.removeItem('activeRoute');

                pinInput.value = '';

                showApp();
                alert('Husk at starte Traccar Client (Continuous tracking), så din position sendes under navigation.');
            } catch (err) {
                console.error('Loginfejl:', err);

                currentDriver = null;
                activeRoute = null;

                localStorage.removeItem('currentDriver');
                localStorage.removeItem('activeRoute');

                pinInput.value = '';
                pinInput.focus();

                alert(
                    err.message || 'Kunne ikke logge ind'
                );
            } finally {
                loginButton.disabled = false;
                loginButton.textContent = 'Log ind';
            }
        }

        // Submits the login form when the driver presses Enter in the PIN field.
        document
            .getElementById('pinInput')
            .addEventListener('keydown', function(event) {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    loginDriver();
                }
            });

        // Stops tracking, clears the saved session, and reloads the page to log out.
        async function logoutDriver() {
            stopLocationUpdates();
            alert('Husk at slå Traccar Client fra (Continuous tracking), så din position ikke længere sendes.');
            await fetch('/api/auth/logout', {
                method: 'POST',
                credentials: 'same-origin'
            }).catch(() => {});
            localStorage.removeItem('currentDriver');
            localStorage.removeItem('activeRoute');
            currentDriver = null;
            activeRoute = null;
            window.location.reload();
        }

//#endregion Driver session and authentication

//#region Route and stop loading

    // Fetches JSON and refreshes its cache, falling back only for network/5xx failures.
        async function fetchJsonWithOfflineCache(url, readCached, writeCache, errorMessage) {
            let response;

            try {
                response = await fetch(url);
                if (response.status === 401) {
                    handleSessionExpired();
                    return null;
                }
                if (!response.ok) throw new Error(errorMessage);

                const data = await response.json();
                try {
                    await writeCache(data);
                } catch (cacheError) {
                    console.warn('Driver data could not be cached offline:', cacheError);
                }
                return data;
            } catch (error) {
                if (response && response.status < 500) throw error;

                try {
                    const cachedData = await readCached();
                    if (cachedData !== null) return cachedData;
                } catch (cacheError) {
                    console.warn('Cached driver data could not be loaded:', cacheError);
                }

                throw error;
            }
        }

        // Fetches the driver's routes and renders them as selectable cards.
        async function loadRoutes() {
            document.getElementById('routeSelectView').classList.remove('hidden');
            document.getElementById('routePicklistView').classList.add('hidden');
            document.getElementById('stopsView').classList.add('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryEventView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.add('hidden');
            document.getElementById('hdrRouteInfo').textContent = "Ingen tur valgt";

            try {
                const container = document.getElementById('routesList');
                container.innerHTML = '<p>Henter ture...</p>';

                const routeStops = await fetchJsonWithOfflineCache(
                    '/api/Rute/Get',
                    () => OfflineDB.getRoutes(currentDriver.driver_id),
                    routes => OfflineDB.saveRoutes(currentDriver.driver_id, routes),
                    'Kunne ikke hente ture'
                );
                if (routeStops === null) return;
                const routesById = new Map();
                routeStops.forEach(stop => {
                    const routeId = Number(stop.ActualRouteId);
                    if (!routesById.has(routeId)) {
                        routesById.set(routeId, {
                            route_id: routeId,
                            route_date: stop.Date,
                            status: stop.Planning_Status || stop.DeliveryStatus
                        });
                    }
                });
                const routes = Array.from(routesById.values());

                container.innerHTML = '';

                if (routes.length === 0) {
                    container.innerHTML = '<p>Ingen ture fundet for denne chauffør.</p>';
                    return;
                }

                // Builds one selectable route card for each route returned by the API.
                routes.forEach(r => {
                    const rDate = new Date(r.route_date).toLocaleDateString(I18n.locale);
                    const isRouteActive = String(r.status).toUpperCase() === 'I GANG';
                    const card = document.createElement('div');
                    card.className = `card ${isRouteActive ? 'route-active' : ''}`;
                    card.innerHTML = `
                        ${isRouteActive ? '<div class="route-active-label">Tur i gang</div>' : ''}
                        <div><strong>Tur #${r.route_id} | Dato: ${rDate}</strong></div>
                        <div style="margin: 6px 0; color: #64748b;">Status: ${r.status}</div>
                        <button class="btn" onclick='selectRoute(${JSON.stringify(r)}, true)'>Åbn tur #${r.route_id}</button>
                    `;
                    container.appendChild(card);
                });
            } catch (err) {
                console.error(err);
                document.getElementById('routesList').innerHTML = '<p style="color:red;">Fejl ved indlæsning af ture.</p>';
            }
        }

        // Loads and renders the authenticated driver's historic route list.
        async function showRouteHistory() {
            document.getElementById('routeSelectView').classList.add('hidden');
            document.getElementById('routeHistoryView').classList.remove('hidden');
            document.getElementById('historyList').classList.remove('hidden');
            document.getElementById('historyDetails').classList.add('hidden');

            const container = document.getElementById('historyList');
            container.textContent = 'Henter historik...';

            try {
                const response = await fetch('/api/historicroute/GetHistoricRoutes');
                if (response.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!response.ok) {
                    throw new Error('Kunne ikke hente historik');
                }

                const routes = await response.json();
                container.replaceChildren();

                if (routes.length === 0) {
                    container.textContent = 'Ingen historiske ture fundet.';
                    return;
                }

                routes.forEach(route => {
                    const card = document.createElement('article');
                    card.className = 'card';

                    const summary = document.createElement('div');
                    summary.className = 'history-route-summary';

                    const routeName = document.createElement('strong');
                    routeName.textContent = route.RouteRef || `Tur #${route.RouteID}`;

                    const routeDate = document.createElement('span');
                    routeDate.textContent = new Date(route.DriveDate).toLocaleDateString(I18n.locale);
                    summary.append(routeName, routeDate);

                    const openButton = document.createElement('button');
                    openButton.className = 'btn btn-detail';
                    openButton.type = 'button';
                    openButton.textContent = 'Vis stop';
                    openButton.addEventListener('click', () => showHistoricRouteDetails(route));

                    card.append(summary, openButton);
                    container.appendChild(card);
                });
            } catch (error) {
                console.error(error);
                container.textContent = 'Fejl ved indlæsning af historik.';
            }
        }

        // Loads and renders the stops belonging to one historic route.
        async function showHistoricRouteDetails(route) {
            const historyList = document.getElementById('historyList');
            const historyDetails = document.getElementById('historyDetails');
            const stopsContainer = document.getElementById('historyStopsContainer');
            const routeName = route.RouteRef || `Tur #${route.RouteID}`;

            historyList.classList.add('hidden');
            historyDetails.classList.remove('hidden');
            document.getElementById('historyRouteTitle').textContent = routeName;
            stopsContainer.textContent = 'Henter stop...';

            try {
                const response = await fetch(
                    `/api/historicroute/GetHistoricRouteDetails?actualRouteid=${encodeURIComponent(route.ActualRouteID)}`
                );
                if (response.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!response.ok) {
                    throw new Error('Kunne ikke hente turdetaljer');
                }

                const stops = await response.json();
                stopsContainer.replaceChildren();

                if (stops.length === 0) {
                    stopsContainer.textContent = 'Ingen stop på denne tur.';
                    return;
                }

                stops.forEach(stop => {
                    const card = document.createElement('article');
                    card.className = 'card history-stop-card';

                    const stopNumber = document.createElement('div');
                    stopNumber.className = 'history-stop-number';
                    stopNumber.textContent = `Stop ${stop.StopNrTekst || stop.StopNr}`;

                    const name = document.createElement('div');
                    name.className = 'history-stop-name';
                    name.textContent = stop.DestName || '';

                    const address = document.createElement('div');
                    address.className = 'history-stop-address';
                    address.textContent = [stop.DestAdr, stop.DestAdr2, stop.DestZip, stop.DestCity]
                        .filter(Boolean)
                        .join(', ');

                    const meta = document.createElement('div');
                    meta.className = 'history-stop-meta';
                    meta.textContent = [
                        stop.Colli ? `${stop.Colli} kolli` : '',
                        stop.pakke_indhold || ''
                    ].filter(Boolean).join(' · ');

                    card.append(stopNumber, name, address, meta);
                    stopsContainer.appendChild(card);
                });
            } catch (error) {
                console.error(error);
                stopsContainer.textContent = 'Fejl ved indlæsning af turdetaljer.';
            }
        }

        // Returns from historic stops to the history route list.
        function showHistoryList() {
            document.getElementById('historyDetails').classList.add('hidden');
            document.getElementById('historyList').classList.remove('hidden');
        }

        // Closes route history and refreshes the current route list.
        function closeRouteHistory() {
            document.getElementById('routeHistoryView').classList.add('hidden');
            document.getElementById('routeSelectView').classList.remove('hidden');
            loadRoutes();
        }

        // Activates a route, optionally saves it locally, and loads its delivery stops.
        function selectRoute(route, save = true) {
            activeRoute = route;
            if (save) {
                localStorage.setItem('activeRoute', JSON.stringify(route));
            }

            const rDate = new Date(route.route_date).toLocaleDateString(I18n.locale);
            document.getElementById('hdrRouteInfo').textContent = `Aktiv Tur #${route.route_id} (${rDate})`;

            document.getElementById('routeSelectView').classList.add('hidden');
            document.getElementById('routePicklistView').classList.add('hidden');
            document.getElementById('stopsView').classList.remove('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.add('hidden');

            loadStops(route.route_id);
            updateLocation();
        }

        // Opens the route-wide pick list and loads its package state.
        async function showRoutePicklist() {
            if (!activeRoute) return;

            document.getElementById('stopsView').classList.add('hidden');
            document.getElementById('routePicklistView').classList.remove('hidden');
            document.getElementById('routePicklistTitle').textContent = `Plukliste · Tur #${activeRoute.route_id}`;
            document.getElementById('routePicklistMessage').textContent = '';
            document.getElementById('routePicklistBarcode').value = '';
            await loadRoutePicklist();
        }

        // Loads route packages and close state before rendering the pick list.
        async function loadRoutePicklist() {
            if (!activeRoute) return;

            const container = document.getElementById('routePicklistPackages');
            const statusElement = document.getElementById('routePicklistStatus');
            const closeButton = document.getElementById('routePicklistCloseButton');
            container.textContent = 'Henter pakker...';

            try {
                const [listResponse, stateResponse] = await Promise.all([
                    fetch(`/api/v2/plukliste/get?actualrouteId=${encodeURIComponent(activeRoute.route_id)}`),
                    fetch(`/api/v2/plukliste/getleveringsstatus?actualrouteId=${encodeURIComponent(activeRoute.route_id)}`)
                ]);

                if (listResponse.status === 401 || stateResponse.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!listResponse.ok || !stateResponse.ok) {
                    throw new Error('Kunne ikke hente pluklisten');
                }

                currentPicklistPackages = await listResponse.json();
                const picklistStatus = await stateResponse.json();
                statusElement.textContent = Number(picklistStatus) === 5
                    ? 'Pluklisten er afsluttet'
                    : `${currentPicklistPackages.filter(item => item.IsScanned).length} af ${currentPicklistPackages.length} kolli scannet`;
                closeButton.disabled = Number(picklistStatus) === 5;
                closeButton.textContent = Number(picklistStatus) === 5 ? 'Afsluttet' : 'Afslut plukliste';
                renderRoutePicklist();
            } catch (error) {
                console.error(error);
                container.textContent = 'Fejl ved indlæsning af pluklisten.';
            }
        }

        // Builds package cards and their scan, detail, and exception controls.
        function renderRoutePicklist() {
            const container = document.getElementById('routePicklistPackages');
            const closeDisabled = document.getElementById('routePicklistCloseButton').disabled;
            container.replaceChildren();

            if (currentPicklistPackages.length === 0) {
                container.textContent = 'Ingen pakker på denne tur.';
                return;
            }

            for (const item of currentPicklistPackages) {
                const card = document.createElement('article');
                card.className = `card picklist-card ${item.IsScanned ? 'scanned' : ''}`;

                const heading = document.createElement('div');
                heading.className = 'picklist-card-heading';
                const stopLabel = document.createElement('strong');
                stopLabel.textContent = `Stop ${item.StopNr} · ${item.DestName || ''}`;
                const packageStatus = document.createElement('span');
                packageStatus.className = 'picklist-card-status';
                const statusLabels = {
                    '9': 'MANGLER',
                    '10': 'RETUR',
                    '19': 'LEVERET MED FORBEHOLD',
                    '20': 'LEVERET',
                    '21': 'I GANG',
                    '80': 'EMBALLAGE DEFEKT',
                    '90': 'MODTAGET',
                    '91': 'SCANNET',
                    '92': 'ANKOMMET',
                    '101': 'LEVERET',
                    '102': 'VARER AFHENTET',
                    '103': 'INGEN HJEMME',
                    '104': 'FEJL I ADRESSE',
                    '105': 'SAT U/KVITTERING',
                    '106': 'MODTAGELSE NÆGTET'
                };
                packageStatus.textContent = statusLabels[String(item.LastStatusId)] || (item.IsScanned ? 'SCANNET' : 'VENTER');
                heading.append(stopLabel, packageStatus);

                const barcode = document.createElement('div');
                barcode.className = 'history-stop-meta';
                barcode.textContent = item.ArtID;

                const details = document.createElement('div');
                details.className = 'picklist-card-details';
                details.hidden = Boolean(item.HideDetails);
                const detailsText = [
                    item.pakke_indhold || '',
                    item.Weight_pakke ? `${Number(item.Weight_pakke).toFixed(2)} kg` : '',
                    item.Volumen_pakke ? `${Number(item.Volumen_pakke).toFixed(2)} m³` : '',
                    item.DestZip || ''
                ].filter(Boolean).join(' · ');
                details.textContent = detailsText;

                const actions = document.createElement('div');
                actions.className = 'picklist-card-actions';
                actions.hidden = !item.ActionsOpen;

                const toggleButton = document.createElement('button');
                toggleButton.className = 'btn btn-reset';
                toggleButton.type = 'button';
                toggleButton.textContent = item.HideDetails ? 'Vis detaljer' : 'Skjul detaljer';
                toggleButton.addEventListener('click', () => setPicklistDetails(item, !item.HideDetails));

                const scanButton = document.createElement('button');
                scanButton.className = 'btn btn-green';
                scanButton.type = 'button';
                scanButton.textContent = item.IsScanned ? 'Scannet' : 'Markér scannet';
                scanButton.disabled = item.IsScanned || closeDisabled;
                scanButton.addEventListener('click', () => recordPicklistStatus(item, '91'));

                const actionsToggle = document.createElement('button');
                actionsToggle.className = 'btn btn-detail';
                actionsToggle.type = 'button';
                actionsToggle.textContent = item.ActionsOpen ? 'Luk handlinger' : 'Handling';
                actionsToggle.disabled = closeDisabled;
                actionsToggle.addEventListener('click', () => {
                    for (const packageItem of currentPicklistPackages) {
                        packageItem.ActionsOpen = packageItem === item && !item.ActionsOpen;
                    }
                    renderRoutePicklist();
                });

                const primaryActions = document.createElement('div');
                primaryActions.className = 'picklist-primary-actions';
                primaryActions.append(toggleButton, scanButton, actionsToggle);

                const damageButton = document.createElement('button');
                damageButton.className = 'btn btn-detail';
                damageButton.type = 'button';
                damageButton.textContent = 'Emballage defekt';
                damageButton.disabled = closeDisabled;
                damageButton.addEventListener('click', () => choosePicklistDamagePhoto(item));
                actions.appendChild(damageButton);

                const missingButton = document.createElement('button');
                missingButton.className = 'btn btn-reset';
                missingButton.type = 'button';
                missingButton.textContent = 'Mangler';
                missingButton.disabled = true;
                missingButton.title = 'Kræver lagerbekræftelse, som ikke findes i HTML-simulatoren endnu';
                actions.appendChild(missingButton);

                card.append(heading, barcode, details, primaryActions, actions);
                container.appendChild(card);
            }
        }

        // Persists one package's detail-visibility preference through the API.
        async function setPicklistDetails(item, hideDetails) {
            const response = await fetch(
                `/api/v2/plukliste/updateshowdetails?pakkeId=${encodeURIComponent(item.ArtID)}&hideDetails=${hideDetails}`
            );
            if (response.status === 401) {
                handleSessionExpired();
                return;
            }
            if (!response.ok) {
                alert('Kunne ikke opdatere pakkevisningen');
                return;
            }

            item.HideDetails = hideDetails;
            renderRoutePicklist();
        }

        // Sends a route pick-list status and reloads the route-wide package view.
        async function recordPicklistStatus(item, statusId, extra = {}) {
            const response = await fetch('/api/v1/pakkestatus/insert', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    packageId: item.ArtID,
                    statusId,
                    manuelregistrering: false,
                    ...extra
                })
            });
            const result = await response.json();
            if (response.status === 401) {
                handleSessionExpired();
                return;
            }
            if (!response.ok) {
                document.getElementById('routePicklistMessage').textContent = result.error || 'Pakkestatus kunne ikke gemmes';
                return;
            }

            document.getElementById('routePicklistMessage').textContent = 'Pakkestatus gemt';
            await loadRoutePicklist();
        }

        // Associates a package with the next damage-photo file selection.
        function choosePicklistDamagePhoto(item) {
            pendingPicklistDamagePackage = item;
            document.getElementById('routePicklistDamagePhoto').click();
        }

        // Uploads a selected damage photo before recording the package exception.
        async function uploadPicklistDamagePhoto(event) {
            const file = event.target.files[0];
            const item = pendingPicklistDamagePackage;
            event.target.value = '';
            pendingPicklistDamagePackage = null;
            if (!file || !item) return;

            const formData = new FormData();
            formData.set('deliveryId', item.DeliveryID);
            formData.set('imageType', 'IMG');
            formData.set('file', file, file.name);

            try {
                const uploadResponse = await fetch('/api/Pakke/UploadFile/', {
                    method: 'POST',
                    body: formData
                });
                if (uploadResponse.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!uploadResponse.ok) {
                    throw new Error('Billedet kunne ikke uploades');
                }

                const photoUrl = await uploadResponse.json();
                await recordPicklistStatus(item, '80', {
                    billedeType: '1',
                    url: photoUrl
                });
            } catch (error) {
                console.error(error);
                document.getElementById('routePicklistMessage').textContent = error.message || 'Billedet kunne ikke uploades';
            }
        }

        // Requests route pick-list closure and refreshes its completion state.
        async function closePicklistForRoute() {
            if (!activeRoute) return;
            const response = await fetch(
                `/api/v2/plukliste/close?actualrouteId=${encodeURIComponent(activeRoute.route_id)}`
            );
            if (response.status === 401) {
                handleSessionExpired();
                return;
            }
            if (!response.ok) {
                document.getElementById('routePicklistMessage').textContent = 'Pluklisten kunne ikke afsluttes';
                return;
            }

            await loadRoutePicklist();
        }

        // Returns from the route-wide pick list to the stop list.
        function closeRoutePicklist() {
            document.getElementById('routePicklistView').classList.add('hidden');
            document.getElementById('stopsView').classList.remove('hidden');
        }

        document.getElementById('routePicklistScanForm').addEventListener('submit', async event => {
            event.preventDefault();
            const barcode = document.getElementById('routePicklistBarcode').value.trim();
            const item = currentPicklistPackages.find(packageItem => packageItem.ArtID === barcode);
            if (!item) {
                document.getElementById('routePicklistMessage').textContent = 'Pakken findes ikke på denne rute';
                return;
            }
            if (item.IsScanned) {
                document.getElementById('routePicklistMessage').textContent = 'Pakken er allerede scannet';
                return;
            }
            await recordPicklistStatus(item, '91');
            document.getElementById('routePicklistBarcode').value = '';
        });

        document.getElementById('routePicklistDamagePhoto').addEventListener('change', uploadPicklistDamagePhoto);

        // Clears the active route and returns to the driver's route list.
        function resetActiveRoute() {
            localStorage.removeItem('activeRoute');
            activeRoute = null;
            currentStops = [];
            loadRoutes();
        }

        const routePackagePreparation = new Map();

        const signatureDownloads = new Map();

        // Downloads protected signature bytes while online instead of caching only a URL.
        function cacheServerSignature(driverId, deliveryId, sourceUrl) {
            const key = `${driverId}:${deliveryId}:${sourceUrl}`;
            if (signatureDownloads.has(key)) return signatureDownloads.get(key);
            const download = (async () => {
                try {
                    const cached = await OfflineDB.getSignatureCache(driverId, deliveryId);
                    const response = await fetch(sourceUrl, { credentials: 'same-origin', cache: 'no-cache' });
                    if (response.status === 401) {
                        handleSessionExpired();
                        return;
                    }
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    const etag = response.headers.get('ETag');
                    if (etag && cached?.sourceUrl === sourceUrl && cached.etag === etag) return;
                    const signature = await response.blob();
                    await OfflineDB.saveSignatureCache(driverId, deliveryId, signature, sourceUrl, etag);
                } catch (error) {
                    console.warn('Server signature could not be cached:', deliveryId, error);
                }
            })().finally(() => signatureDownloads.delete(key));
            signatureDownloads.set(key, download);
            return download;
        }

        // Prepares existing signatures for offline viewing with bounded downloads.
        async function prepareRouteSignatures(driverId, stops) {
            const remaining = stops.filter(stop => stop.signature_url);
            const worker = async () => {
                while (remaining.length && navigator.onLine && String(currentDriver?.driver_id) === String(driverId)) {
                    const stop = remaining.shift();
                    await cacheServerSignature(driverId, stop.delivery_id || stop.id, stop.signature_url);
                }
            };
            await Promise.all(Array.from({ length: Math.min(3, remaining.length) }, worker));
        }

        // Prepares the selected route's package caches with bounded parallel reads.
        function prepareRoutePackages(driverId, routeId, stops) {
            const key = `${driverId}:${routeId}`;
            if (routePackagePreparation.has(key)) return routePackagePreparation.get(key);
            const remaining = [...stops];
            const worker = async () => {
                while (remaining.length && navigator.onLine && String(currentDriver?.driver_id) === String(driverId)) {
                    const stop = remaining.shift();
                    const deliveryId = stop.delivery_id || stop.id;
                    try {
                        const cached = await OfflineDB.getPackages(driverId, deliveryId);
                        const expectedCount = Number(stop.package_count ?? stop.packages_count ?? 0);
                        const expectedScanned = Number(stop.package_scanned_count);
                        const cachedScanned = cached?.filter(item => String(item.status).toUpperCase() === 'SCANNED').length;
                        if (cached !== null && cached.length === expectedCount &&
                            (!Number.isFinite(expectedScanned) || cachedScanned === expectedScanned)) continue;
                        const response = await fetch(`/api/deliveries/${encodeURIComponent(deliveryId)}/packages`);
                        if (response.status === 401) {
                            handleSessionExpired();
                            return;
                        }
                        if (!response.ok) throw new Error(`HTTP ${response.status}`);
                        const packages = await response.json();
                        await OfflineDB.savePackages(driverId, deliveryId, packages);
                    } catch (error) {
                        console.warn('Route packages could not be prepared offline:', deliveryId, error);
                    }
                }
            };
            const preparation = Promise.all(Array.from({ length: Math.min(3, stops.length) }, worker))
                .finally(() => routePackagePreparation.delete(key));
            routePackagePreparation.set(key, preparation);
            return preparation;
        }

        // Fetches a route's stops and prepares offline package data before rendering.
        async function loadStops(routeId) {
            if (!currentDriver) return;
            const driverId = currentDriver.driver_id;
            const container = document.getElementById('stopsContainer');
            container.innerHTML = '<div class="card"><p>Henter stop...</p></div>';

            try {
                const stops = await fetchJsonWithOfflineCache(
                    `/api/routes/${routeId}/stops`,
                    () => OfflineDB.getStops(driverId, routeId),
                    async routeStops => {
                        await OfflineDB.saveStops(driverId, routeId, routeStops);
                        await prepareRouteSignatures(driverId, routeStops);
                    },
                    'Kunne ikke hente stop'
                );
                if (stops === null) return;
                if (navigator.onLine) await prepareRoutePackages(driverId, routeId, stops);
                if (String(currentDriver?.driver_id) !== String(driverId)) return;
                currentStops = stops;
                await refreshPendingDeliveryState();
                renderStopsList();
            } catch (err) {
                console.error(err);
                container.innerHTML = `<div class="card"><p style="color:red;">Fejl ved indlæsning af stop</p></div>`;
            }
        }

        // Renders server rows with pending local completion and sync markers.
        function renderStopsList() {
                const container = document.getElementById('stopsContainer');
                container.innerHTML = '';
                if(currentStops.length === 0) {
                    container.innerHTML = '<div class="card"><p>Ingen stop på denne tur.</p></div>';
                    return;
                }

                // Builds one compact delivery card for each stop returned by the API.
                currentStops.forEach(serverStop => {
                    const stop = deliveryPresentation(serverStop);
                    const isDelivered = stop.status === 'LEVERET';
                    const deliveryId = stop.delivery_id || stop.id;
                    const postalCode = stop.postal_code || '';
                    const city = stop.city || '';
                    const card = document.createElement('div');
                    card.dataset.deliveryId = String(deliveryId);
                    card.className = `card stop-compact ${isDelivered ? 'stop-completed' : ''}`;
                    card.innerHTML = `
                        <div class="stop-brand">
                            <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                            <span>${deliverySyncMarker(stop)} Stop ${stop.stop_order}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <h3>Ordre #${stop.delivery_id}: ${stop.customer_name}</h3>
                            <span class="badge ${isDelivered ? 'badge-success' : ''}">${stop.status}</span>
                        </div>
                        <p class="stop-compact-address">${stop.address}, ${postalCode} ${city}</p>
                        <p class="stop-compact-eta">⏱️ ETA: ${stop.estimated_arrival || '08:00'}</p>
                        ${isDelivered ? `
                            <p style="color: #28a745; font-weight: bold; margin-top: 10px;">✓ Levering gennemført</p>
                            <button class="btn btn-reset" onclick="showDeliveryDetail(${deliveryId})">Markér som Ikke Leveret</button>
                        ` : `
                            <button class="btn btn-detail" onclick="showDeliveryDetail(${deliveryId})">Levering</button>
                        `}
                    `;
                    container.appendChild(card);
                });
        }

//#region Delivery navigation and rendering

        // Opens the delivery detail workflow for one stop.
        async function showDeliveryDetail(deliveryId) {
            await refreshPendingDeliveryState();
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            stopPackageCameraScan();
            document.getElementById('stopsView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryEventView').classList.add('hidden');
            document.getElementById('deliveryCommentView').classList.add('hidden');
            document.getElementById('deliverySignatureView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.add('hidden');
            document.getElementById('deliveryDetailView').classList.remove('hidden');
            renderDeliveryDetail(deliveryPresentation(stop));
        }

        // Returns from the delivery detail workflow to the stop list.
        async function showStopsList() {
            await refreshPendingDeliveryState();
            renderStopsList();
            stopPackageCameraScan();
            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryEventView').classList.add('hidden');
            document.getElementById('deliveryCommentView').classList.add('hidden');
            document.getElementById('deliverySignatureView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.add('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('stopsView').classList.remove('hidden');
        }

        // Opens the action checklist (scan/begivenhed/billeder/kommentar/underskrift) for one stop.
        async function showDeliveryActions(deliveryId) {
            await refreshPendingDeliveryState();
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            stopPackageCameraScan();
            document.getElementById('deliveryEventView').classList.add('hidden');
            document.getElementById('deliveryCommentView').classList.add('hidden');
            document.getElementById('deliverySignatureView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.add('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.remove('hidden');
            renderDeliveryActions(deliveryPresentation(stop));
        }

        let visibleDeliveryId = null;

        // Updates capture/replay results without changing the driver's current view.
        function refreshVisibleDelivery() {
            renderStopsList();
            const serverStop = currentStops.find(stop => Number(stop.delivery_id || stop.id) === Number(visibleDeliveryId));
            if (!serverStop) return;
            const stop = deliveryPresentation(serverStop);
            if (!document.getElementById('deliveryActionsView').classList.contains('hidden')) {
                renderDeliveryActions(stop);
            }
            if (!document.getElementById('deliveryDetailView').classList.contains('hidden')) {
                renderDeliveryDetail(stop);
            }
        }

        // Reports whether every package for a stop has been scanned, checking both
        // the in-memory flag and the backend package counts so reloads stay in sync.
        function isBarcodeScanned(stop) {
            const deliveryId = stop.delivery_id || stop.id;
            return locallyScannedDeliveries.has(String(deliveryId)) || Boolean(scannedDeliveries[deliveryId]) || (
                Number(stop.package_count || 0) > 0 &&
                Number(stop.package_count || 0) === Number(stop.package_scanned_count || 0)
            );
        }

        // Renders the checklist of delivery actions and the final complete button.
        function renderDeliveryActions(stop) {
            const deliveryId = stop.delivery_id || stop.id;
            visibleDeliveryId = deliveryId;
            const hasPhoto = Boolean(stop.photo_url);
            const hasScannedBarcode = isBarcodeScanned(stop);
            const hasEvents = Number(stop.event_count || 0) > 0;
            const hasComments = Number(stop.comment_count || 0) > 0;
            const hasSignature = Boolean(stop.signature_url);
            const canCompleteDelivery = hasPhoto && hasScannedBarcode;

            document.getElementById('deliveryActionsContainer').innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>${deliverySyncMarker(stop)} Stop ${stop.stop_order}</span>
                    </div>
                    <h3>Ordre #${deliveryId}: ${stop.customer_name}</h3>
                    <div class="detail-actions">
                        <button class="detail-action-row" type="button" onclick="showPackageScan(${deliveryId})"><span>Scan stregkode</span><span class="circle ${hasScannedBarcode ? 'checked' : ''}"></span></button>
                        <button class="detail-action-row" type="button" onclick="showDeliveryEvents(${deliveryId})"><span>Begivenhed</span><span class="circle ${hasEvents ? 'checked' : ''}"></span></button>
                        <button class="detail-action-row" type="button" onclick="triggerCamera(${deliveryId})"><span>Billeder</span><span class="circle ${hasPhoto ? 'checked' : ''}"></span></button>
                        <button class="detail-action-row" type="button" onclick="showDeliveryComments(${deliveryId})"><span>Kommentar</span><span class="circle ${hasComments ? 'checked' : ''}"></span></button>
                        <button class="detail-action-row" type="button" onclick="showDeliverySignature(${deliveryId})"><span>Underskrift</span><span class="circle ${hasSignature ? 'checked' : ''}"></span></button>
                    </div>
                    <div class="detail-footer">
                        <button class="btn btn-back" onclick="showDeliveryDetail(${deliveryId})">‹</button>
                        <button class="btn btn-complete" type="button" onclick="completeDeliveryFromDetail(${deliveryId})" ${canCompleteDelivery ? '' : 'disabled'}>Udfør</button>
                    </div>
                </div>
            `;
        }

        // Renders the BFT-style delivery detail workflow.
        function renderDeliveryDetail(stop) {
            const isDelivered = stop.status === 'LEVERET';
            const deliveryId = stop.delivery_id || stop.id;
            visibleDeliveryId = deliveryId;
            const customerPhone = stop.customer_phone || '';
            const postalCode = stop.postal_code || '';
            const city = stop.city || '';
            const phoneLabel = customerPhone || 'Telefonnummer ikke registreret';
            const phoneField = customerPhone
                ? `<p style="margin-top: 4px; font-size: 0.86rem;">☎ ${phoneLabel}</p>`
                : `<input class="phone-input" id="phone-${deliveryId}" type="tel" inputmode="tel" placeholder="Indtast kundens telefonnummer" aria-label="Kundens telefonnummer">`;
            const container = document.getElementById('deliveryDetailContainer');

            container.innerHTML = `
                <div class="card ${isDelivered ? 'stop-completed' : ''}">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>${deliverySyncMarker(stop)} Stop ${stop.stop_order}</span>
                    </div>
                    <div class="order-heading">Ordrenr: ${deliveryId}</div>
                    <div class="stop-summary-row">
                        <strong>${stop.stop_order}</strong>
                        <span>${postalCode} ${city}</span>
                        <span class="circle ${isDelivered ? 'checked' : ''}"></span>
                    </div>
                    <div class="customer-section">
                        <h4>Kundeinformation</h4>
                        <p>${stop.customer_name}</p>
                        <p class="customer-address"><a
                            class="address-link"
                            href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(stop.address)}"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Start navigation to ${stop.address}"
                        >${stop.address}</a><br>${postalCode} ${city}</p>
                        ${phoneField}
                        <div class="stop-actions stop-actions-2col">
                            <button class="btn stop-action" onclick="logSms(${deliveryId})">✉ Send SMS</button>
                            <button class="btn stop-action" onclick="callCustomer('${customerPhone.replace(/'/g, "\\'")}', ${deliveryId})">☎ Ring kunden op</button>
                        </div>
                    </div>
                    <div class="delivery-note">Må stilles foran dør i gadeplan</div>
                    <button class="btn btn-detail" onclick="createTrackingLink(${deliveryId})">Kopiér tracking-link</button>
                    <div class="stop-metrics">
                        <div class="stop-metric"><strong>Kolli</strong><span>${stop.packages_count || '-'}</span></div>
                        <div class="stop-metric"><strong>Vægt</strong><span>${stop.weight_kg || '-'} kg</span></div>
                        <div class="stop-metric"><strong>Volumen</strong><span>${stop.volume_m3 || '-'} m³</span></div>
                    </div>
                    <button class="btn btn-navigate-full" onclick="navigateToAddress('${stop.address.replace(/'/g, "\\'")}')">➤ Navigér til kunde</button>
                    <div class="stop-content"><div class="stop-section-label">Indhold</div><div class="stop-content-value">${stop.contents || '-'}</div></div>
                    <div class="stop-content"><div class="stop-section-label">Stop nr.</div><div class="stop-content-value">${stop.stop_order}</div></div>
                    <div class="stop-content"><div class="stop-section-label">Status</div><div class="stop-content-value">${stop.status}</div></div>
                    <div class="stop-content"><div class="stop-section-label">Leveringstidspunkt</div><div class="stop-content-value">${stop.estimated_arrival || '08:00'}</div></div>
                    ${stop.photo_url ? `<div style="margin-top: 10px;"><img src="${stop.photo_url}" class="photo-preview" alt="Leveringsfoto"></div>` : ''}
                    ${stop.signature_url ? `<div class="stop-content"><div class="stop-section-label">Underskrift</div><img src="${stop.signature_url}" class="signature-preview" alt="Underskrift"></div>` : ''}
                    ${isDelivered ? `
                        <p style="color: #28a745; font-weight: bold; margin-top: 10px;">✓ Levering gennemført</p>
                        <button class="btn btn-reset" onclick="markNotDelivered(${deliveryId})">Markér som Ikke Leveret</button>
                    ` : `
                        <button class="btn btn-green" onclick="markDeliveredOnly(${deliveryId})">Leveret uden billede</button>
                    `}
                    <div class="detail-footer">
                        <button class="btn btn-back" onclick="showStopsList()">‹</button>
                        <button class="btn btn-complete" type="button" onclick="showDeliveryActions(${deliveryId})">Levér ordre</button>
                    </div>
                </div>
            `;
        }

//#endregion Delivery navigation and rendering

//#region Events, comments, and signatures

    // Defines the only event choices available to the driver.
    const DELIVERY_EVENT_OPTIONS = [
        'Leveret',
        'Varer afhentet',
        'Ingen hjemme',
        'Fejl i adresse',
        'Sat u/kvittering',
        'Modt. Nægtet'
    ];
        let eventSavePromise = null;

        // Opens the event view for a delivery and loads existing backend events.
        async function showDeliveryEvents(deliveryId) {
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryEventView').classList.remove('hidden');

            const container = document.getElementById('deliveryEventContainer');
            container.innerHTML = '<div class="card"><p>Henter begivenheder...</p></div>';

            let events = [];
            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/events`);
                if (res.status === 401) {
                    handleSessionExpired();
                    return;
                }
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Kunne ikke hente begivenheder');
                events = data;
            } catch (error) {
                console.warn('Serverbegivenheder kunne ikke hentes:', error);
            }

            const pendingActions = currentDriver
                ? await OfflineDB.getPendingActions(currentDriver.driver_id).catch(error => {
                    console.warn('Ventende begivenheder kunne ikke læses:', error);
                    return [];
                })
                : [];
            const pendingEvents = pendingActions
                .filter(action => action.actionType === 'delivery-event' && String(action.deliveryId) === String(deliveryId))
                .map(action => ({
                    event_text: action.data.eventText,
                    created_at: new Date(action.createdAt).toISOString(),
                    pending: true
                }));
            renderDeliveryEvents(stop, [...pendingEvents, ...events]);
        }

        // Renders the fixed event choices and marks the most recent choice.
        function renderDeliveryEvents(stop, events) {
            const deliveryId = stop.delivery_id || stop.id;
            const selectedEvent = events[0] ? events[0].event_text : '';
            const hasPendingEvent = events.some(event => event.pending);
            const eventChoices = DELIVERY_EVENT_OPTIONS.map(eventText => `
                <label class="event-choice">
                    <span>${eventText}</span>
                    <input
                        type="radio"
                        name="delivery-event-${deliveryId}"
                        value="${eventText}"
                        ${selectedEvent === eventText ? 'checked' : ''}
                    >
                </label>
            `).join('');

            const container = document.getElementById('deliveryEventContainer');
            container.innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>Stop ${stop.stop_order}</span>
                    </div>
                    <h3>Begivenhed</h3>
                    <p style="margin-top: 6px; color: #07566d;">${stop.customer_name}</p>
                    ${hasPendingEvent ? `<p class="scan-message">${I18n.translate('Begivenheden venter på synkronisering')}</p>` : ''}
                    <div class="event-choice-list">${eventChoices}</div>
                    <div class="event-footer event-footer-single">
                        <button class="btn btn-back" onclick="closeDeliveryEvents(${deliveryId})">‹</button>
                    </div>
                </div>
            `;

            // Binds the fixed choices after rendering so every selection reaches the save flow.
            container
                .querySelectorAll(`input[name="delivery-event-${deliveryId}"]`)
                .forEach(input => {
                    input.addEventListener('change', function() {
                        saveDeliveryEvent(deliveryId, input.value);
                    });
                });
        }

        // Persists an unsynced fixed event when offline or request delivery is uncertain.
        async function enqueueDeliveryEvent(deliveryId, eventText, idempotencyKey) {
            if (!currentDriver) throw new Error('Chaufføren er ikke logget ind');
            return OfflineDB.enqueueAction({
                driverId: currentDriver.driver_id,
                deliveryId,
                actionType: 'delivery-event',
                idempotencyKey,
                data: {
                    eventText,
                    routeId: activeRoute ? activeRoute.route_id : null
                }
            });
        }

        // Saves a selected fixed event or queues it with the same retry key.
        function saveDeliveryEvent(deliveryId, eventText) {
            if (eventSavePromise) return eventSavePromise;

            document
                .querySelectorAll(`input[name="delivery-event-${deliveryId}"]`)
                .forEach(input => {
                    input.disabled = true;
                });

            eventSavePromise = (async function() {
                const idempotencyKey = crypto.randomUUID();
                const queueEvent = async () => {
                    await enqueueDeliveryEvent(deliveryId, eventText, idempotencyKey);
                    alert('Begivenheden er gemt offline og venter på synkronisering');
                    showDeliveryActions(deliveryId);
                };

                if (!navigator.onLine) {
                    await queueEvent();
                    return;
                }

                let response;
                try {
                    response = await fetch(`/api/deliveries/${deliveryId}/events`, {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: {
                            'Content-Type': 'application/json',
                            'Idempotency-Key': idempotencyKey
                        },
                        body: JSON.stringify({ event_text: eventText })
                    });
                } catch (error) {
                    await queueEvent();
                    return;
                }

                if (response.status === 401) {
                    handleSessionExpired();
                    return;
                }

                let data = {};
                try {
                    data = await response.json();
                } catch (error) {
                    if (response.ok) {
                        await queueEvent();
                        return;
                    }
                }
                if (!response.ok) throw new Error(data.error || 'Kunne ikke gemme begivenhed');

                if (activeRoute) {
                    await loadStops(activeRoute.route_id);
                }

                showDeliveryActions(deliveryId);
            })().catch(function(err) {
                console.error(err);
                alert(err.message || 'Fejl ved gemning af begivenhed');
            }).finally(function() {
                eventSavePromise = null;
            });

            return eventSavePromise;
        }

        // Returns from the fixed event choices to the delivery action list.
        async function closeDeliveryEvents(deliveryId) {
            if (eventSavePromise) {
                await eventSavePromise;
                return;
            }

            showDeliveryActions(deliveryId);
        }

        // Opens the comment view for a delivery and loads existing backend comments.
        async function showDeliveryComments(deliveryId) {
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryCommentView').classList.remove('hidden');

            const container = document.getElementById('deliveryCommentContainer');
            container.innerHTML = '<div class="card"><p>Henter kommentarer...</p></div>';

            let response;
            let comments = [];
            try {
                response = await fetch(`/api/deliveries/${deliveryId}/comments`);
                if (response.status === 401) {
                    handleSessionExpired();
                    return;
                }
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Kunne ikke hente kommentarer');
                comments = data.map(comment => ({
                    Comment: comment.comment_text,
                    CreateDate: comment.created_at
                }));
            } catch (error) {
                if (response && response.status < 500) {
                    console.error(error);
                    container.innerHTML = `<div class="card"><p style="color:red;">Fejl ved indlæsning af kommentarer</p><button class="btn btn-back" onclick="showDeliveryActions(${deliveryId})">‹</button></div>`;
                    return;
                }
                console.warn('Serverkommentarer kunne ikke hentes:', error);
            }

            const pendingActions = currentDriver
                ? await OfflineDB.getPendingActions(currentDriver.driver_id).catch(error => {
                    console.warn('Ventende kommentarer kunne ikke læses:', error);
                    return [];
                })
                : [];
            const pendingComments = pendingActions
                .filter(action => action.actionType === 'delivery-comment' && String(action.deliveryId) === String(deliveryId))
                .map(action => ({
                    Comment: action.data.commentText,
                    CreateDate: new Date(action.createdAt).toISOString(),
                    pending: true
                }));
            renderDeliveryComments(stop, [...pendingComments, ...comments]);
        }

        // Escapes user/API text before inserting it into a comment HTML template.
        function escapeCommentHtml(value) {
            return String(value ?? '').replace(/[&<>"']/g, character => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            })[character]);
        }

        // Renders backend comments and a textarea for adding a new comment.
        function renderDeliveryComments(stop, comments) {
            const deliveryId = stop.delivery_id || stop.id;
            const commentItems = comments.length
                ? comments.map(comment => {
                    const createdAt = new Date(comment.CreateDate).toLocaleString(I18n.locale);
                    const pendingLabel = comment.pending
                        ? ` · ${I18n.translate('Kommentar afventer synkronisering')}`
                        : '';
                    return `<div class="event-item">${escapeCommentHtml(comment.Comment)}<span class="event-time">${escapeCommentHtml(createdAt + pendingLabel)}</span></div>`;
                }).join('')
                : '<p>Ingen kommentarer endnu.</p>';

            document.getElementById('deliveryCommentContainer').innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>Stop ${stop.stop_order}</span>
                    </div>
                    <h3>Kommentar</h3>
                    <p style="margin-top: 6px; color: #07566d;">${escapeCommentHtml(stop.customer_name)}</p>
                    <div class="event-list">${commentItems}</div>
                    <label class="stop-section-label" for="commentText-${deliveryId}">Ny kommentar</label>
                    <textarea class="event-input" id="commentText-${deliveryId}" placeholder="Skriv ny kommentar for dette stop"></textarea>
                    <div class="event-footer">
                        <button class="btn btn-back" onclick="closeDeliveryComments(${deliveryId})">‹</button>
                        <button class="btn btn-complete" onclick="closeDeliveryComments(${deliveryId})">Gem og luk</button>
                    </div>
                </div>
            `;
        }

        // Persists an unsynced comment with the idempotency key used by its first attempt.
        async function enqueueDeliveryComment(deliveryId, commentText, idempotencyKey) {
            if (!currentDriver) throw new Error('Chaufføren er ikke logget ind');
            return OfflineDB.enqueueAction({
                driverId: currentDriver.driver_id,
                deliveryId,
                actionType: 'delivery-comment',
                idempotencyKey,
                data: {
                    commentText,
                    routeId: activeRoute ? activeRoute.route_id : null
                }
            });
        }

        // Saves a new comment or queues it on offline/network failure.
        async function closeDeliveryComments(deliveryId) {
            const textarea = document.getElementById(`commentText-${deliveryId}`);
            const commentText = textarea ? textarea.value.trim() : '';

            if (commentText) {
                const idempotencyKey = crypto.randomUUID();
                const queueComment = async () => {
                    await enqueueDeliveryComment(deliveryId, commentText, idempotencyKey);
                    alert('Kommentaren er gemt offline og venter på synkronisering');
                    showDeliveryActions(deliveryId);
                };

                if (!navigator.onLine) {
                    try {
                        await queueComment();
                    } catch (error) {
                        console.error('Offlinekommentar kunne ikke gemmes:', error);
                        alert('Kommentaren kunne ikke gemmes offline');
                    }
                    return;
                }

                let response;
                try {
                    response = await fetch(`/api/deliveries/${deliveryId}/comments`, {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: {
                            'Content-Type': 'application/json',
                            'Idempotency-Key': idempotencyKey
                        },
                        body: JSON.stringify({ comment_text: commentText })
                    });
                } catch (networkError) {
                    try {
                        await queueComment();
                    } catch (queueError) {
                        console.error('Kommentar kunne hverken sendes eller køes:', networkError, queueError);
                        alert('Kommentaren kunne ikke gemmes offline');
                    }
                    return;
                }

                if (response.status === 401) {
                    handleSessionExpired();
                    return;
                }

                let data = {};
                try {
                    data = await response.json();
                } catch (error) {
                    if (response.ok) {
                        try {
                            await queueComment();
                        } catch (queueError) {
                            console.error('Usikkert kommentsvar kunne ikke køes:', queueError);
                            alert('Kommentaren kunne ikke gemmes offline');
                        }
                        return;
                    }
                }

                if (!response.ok) {
                    alert(data.error || 'Kunne ikke gemme kommentar');
                    return;
                }
            }

            if (activeRoute) {
                await loadStops(activeRoute.route_id);
            }

            showDeliveryActions(deliveryId);
        }

        // Opens a canvas where the driver can draw and save a signature.
        async function showDeliverySignature(deliveryId) {
            await refreshPendingDeliveryState();
            const serverStop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!serverStop) return;
            const stop = deliveryPresentation(serverStop);

            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliverySignatureView').classList.remove('hidden');

            document.getElementById('deliverySignatureContainer').innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>${deliverySyncMarker(stop)} Stop ${stop.stop_order}</span>
                    </div>
                    <h3>Underskrift</h3>
                    <p style="margin-top: 6px; color: #07566d;">${stop.customer_name}</p>
                    ${stop.signature_url ? `<img src="${stop.signature_url}" class="signature-preview" alt="Eksisterende underskrift">` : ''}
                    <canvas class="signature-pad" id="signatureCanvas-${deliveryId}" aria-label="Tegn underskrift"></canvas>
                    <div class="signature-actions">
                        <button class="btn btn-reset" onclick="clearSignature(${deliveryId})">Ryd</button>
                        <button class="btn btn-green" onclick="saveSignature(${deliveryId})">Gem underskrift</button>
                    </div>
                    <div class="event-footer">
                        <button class="btn btn-back" onclick="showDeliveryActions(${deliveryId})">‹</button>
                        <button class="btn btn-complete" onclick="saveSignature(${deliveryId})">Gem og luk</button>
                    </div>
                </div>
            `;

            setupSignatureCanvas(deliveryId);
        }

        // Prepares the signature canvas for mouse, pen, and touch drawing.
        function setupSignatureCanvas(deliveryId) {
            const canvas = document.getElementById(`signatureCanvas-${deliveryId}`);
            const context = canvas.getContext('2d');
            let drawing = false;

            // Resizes the signature drawing surface for the current display scale.
            function resizeCanvas() {
                const rect = canvas.getBoundingClientRect();
                canvas.width = Math.round(rect.width * window.devicePixelRatio);
                canvas.height = Math.round(rect.height * window.devicePixelRatio);
                context.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
                context.lineWidth = 3;
                context.lineCap = 'round';
                context.strokeStyle = '#07566d';
            }

            // Converts a pointer position into signature-canvas coordinates.
            function point(event) {
                const rect = canvas.getBoundingClientRect();
                return {
                    x: event.clientX - rect.left,
                    y: event.clientY - rect.top
                };
            }

            resizeCanvas();

            canvas.addEventListener('pointerdown', function(event) {
                drawing = true;
                canvas.setPointerCapture(event.pointerId);
                const start = point(event);
                context.beginPath();
                context.moveTo(start.x, start.y);
            });

            canvas.addEventListener('pointermove', function(event) {
                if (!drawing) return;
                const nextPoint = point(event);
                context.lineTo(nextPoint.x, nextPoint.y);
                context.stroke();
            });

            canvas.addEventListener('pointerup', function(event) {
                drawing = false;
                canvas.releasePointerCapture(event.pointerId);
            });

            canvas.addEventListener('pointercancel', function() {
                drawing = false;
            });
        }

        // Clears the current signature drawing.
        function clearSignature(deliveryId) {
            const canvas = document.getElementById(`signatureCanvas-${deliveryId}`);
            const context = canvas.getContext('2d');
            context.clearRect(0, 0, canvas.width, canvas.height);
        }

        // Uploads the drawn signature as a PNG image and returns to the detail view.
        async function saveSignature(deliveryId) {
            const driverId = currentDriver?.driver_id;
            if (!driverId) return;
            const canvas = document.getElementById(`signatureCanvas-${deliveryId}`);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

            if (!blob) {
                alert('Underskrift kunne ikke gemmes');
                return;
            }

            const idempotencyKey = crypto.randomUUID();
            if (!navigator.onLine) {
                try {
                    await enqueueDeliverySignature(blob, deliveryId, idempotencyKey);
                    await showDeliveryActions(deliveryId);
                } catch (error) {
                    console.error('Offlineunderskrift kunne ikke gemmes:', error);
                    alert('Underskriften kunne ikke gemmes offline');
                }
                return;
            }

            const formData = new FormData();
            formData.append('signature', blob, `signature-${deliveryId}.png`);

            let response;
            try {
                response = await fetch(`/api/deliveries/${deliveryId}/signature`, {
                    method: 'POST',
                    headers: { 'Idempotency-Key': idempotencyKey },
                    body: formData
                });
            } catch (err) {
                try {
                    await enqueueDeliverySignature(blob, deliveryId, idempotencyKey);
                    await showDeliveryActions(deliveryId);
                } catch (queueError) {
                    console.error('Offlineunderskrift kunne ikke gemmes:', queueError);
                    alert('Underskriften kunne ikke gemmes offline');
                }
                return;
            }

            if (!response.ok) {
                let data = {};
                try {
                    data = await response.json();
                } catch (error) {
                    console.error('Signature error response was not JSON:', error);
                }
                alert(data.error || 'Kunne ikke gemme underskrift');
                return;
            }

            try {
                await response.json();
            } catch (error) {
                try {
                    await enqueueDeliverySignature(blob, deliveryId, idempotencyKey);
                    await showDeliveryActions(deliveryId);
                } catch (queueError) {
                    console.error('Usikkert signatursvar kunne ikke køes:', queueError);
                    alert('Underskriften kunne ikke gemmes offline');
                }
                return;
            }

            try {
                await OfflineDB.saveSignatureCache(driverId, deliveryId, blob, `/api/deliveries/${deliveryId}/signature`);
            } catch (error) {
                console.warn('Confirmed signature could not be cached:', error);
                await enqueueDeliverySignature(blob, deliveryId, idempotencyKey);
            }

            if (activeRoute) {
                await loadStops(activeRoute.route_id);
            }

            showDeliveryActions(deliveryId);
        }

//#endregion Events, comments, and signatures

//#region Customer contact and delivery completion

        // Stores the selected stop ID and opens the device camera/file picker.
        function triggerCamera(stopId) {
            currentStopId = stopId;
            document.getElementById('camera-input').click();
        }

        // Persists a photo with the key used by its first server attempt.
        async function enqueueDeliveryPhoto(file, deliveryId, idempotencyKey) {
            if (!currentDriver) throw new Error('Chaufføren er ikke logget ind');
            const actionId = await OfflineDB.enqueueAction({
                driverId: currentDriver.driver_id,
                deliveryId,
                actionType: 'delivery-photo',
            idempotencyKey,
                data: {
                    photo: file,
                    status: 'FOTO',
                    routeId: activeRoute ? activeRoute.route_id : null
                }
            });
            await refreshPendingDeliveryState();
            refreshVisibleDelivery();
            return actionId;
        }

        // Persists a canvas signature with the key used by its initial upload.
        async function enqueueDeliverySignature(blob, deliveryId, idempotencyKey) {
            if (!currentDriver) throw new Error('Chaufføren er ikke logget ind');
            const actionId = await OfflineDB.enqueueAction({
                driverId: currentDriver.driver_id,
                deliveryId,
                actionType: 'delivery-signature',
                idempotencyKey,
                data: {
                    signature: blob,
                    routeId: activeRoute ? activeRoute.route_id : null
                }
            });
            await refreshPendingDeliveryState();
            refreshVisibleDelivery();
            return actionId;
        }

        // Opens the phone dialer when a customer phone number is available.
        function callCustomer(phone, deliveryId) {
            if (!phone) {
                const phoneInput = document.getElementById(`phone-${deliveryId}`);
                phone = phoneInput ? phoneInput.value : '';
            }

            if (!phone || !phone.trim()) {
                return;
            }

            window.location.href = `tel:${phone}`;
        }

        // Opens turn-by-turn directions for the selected stop address.
        function navigateToAddress(address) {
            window.open(
                `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`,
                '_blank',
                'noopener,noreferrer'
            );
        }

        // Creates a customer link for the delivery and copies it to the clipboard.
        async function createTrackingLink(deliveryId) {
            if (!currentDriver) return;

            try {
                const response = await fetch(`/api/deliveries/${deliveryId}/tracking-token`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ driver_id: currentDriver.driver_id })
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.error || 'Tracking-link kunne ikke oprettes');
                }

                const trackingUrl = `${window.location.origin}${data.tracking_path}`;
                await navigator.clipboard.writeText(trackingUrl);
                alert('Tracking-link kopieret');
            } catch (error) {
                console.error('Tracking-link fejl:', error);
                alert(error.message || 'Tracking-link kunne ikke oprettes');
            }
        }

        // Logs an SMS attempt until a real SMS provider is connected.
        async function logSms(deliveryId) {
            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/sms`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message: 'Chaufføren forsøger at kontakte kunden' })
                });
                if (res.ok) {
                    alert('SMS-forsøget er skrevet i loggen');
                } else {
                    alert('SMS-forsøget kunne ikke logges');
                }
            } catch (err) {
                alert('Netværksfejl ved SMS-logning');
            }
        }

        // Uploads the selected camera image for the delivery currently being completed.
        document.getElementById('camera-input').addEventListener('change', async function(e) {
            const selectedFile = e.target.files[0];
            if (!selectedFile || !currentStopId) return;
            const deliveryId = currentStopId;
            const idempotencyKey = crypto.randomUUID();
            let file;
            try {
                const bytes = await selectedFile.arrayBuffer();
                if (!bytes.byteLength || bytes.byteLength !== selectedFile.size) {
                    throw new Error('Kamerabilledet kunne ikke l\u00e6ses fuldt ud');
                }
                file = new File([bytes], selectedFile.name || `delivery-${deliveryId}.jpg`, {
                    type: selectedFile.type,
                    lastModified: selectedFile.lastModified
                });
            } catch (error) {
                console.error('Kamerabilledet kunne ikke kopieres:', error);
                alert('Billedet kunne ikke gemmes. Tag billedet igen.');
                return;
            }
            e.target.value = '';

            if (!navigator.onLine) {
                try {
                    await enqueueDeliveryPhoto(file, deliveryId, idempotencyKey);
                } catch (error) {
                    console.error('Offlinefoto kunne ikke gemmes:', error);
                    alert('Billedet kunne ikke gemmes offline');
                }
                return;
            }

            const formData = new FormData();
            formData.append('photo', file);
            formData.append('status', 'FOTO');

            let response;
            try {
                response = await fetch(`/api/deliveries/${deliveryId}/photo`, {
                    method: 'POST',
                    headers: { 'Idempotency-Key': idempotencyKey },
                    body: formData
                });
            } catch (error) {
                try {
                    await enqueueDeliveryPhoto(file, deliveryId, idempotencyKey);
                } catch (queueError) {
                    console.error('Offlinefoto kunne ikke gemmes:', queueError);
                    alert('Billedet kunne ikke gemmes offline');
                }
                return;
            }

            if (response.ok) {
                await loadStops(activeRoute.route_id);
                refreshVisibleDelivery();
            } else if (response.status === 401) {
                handleSessionExpired();
            } else {
                try {
                    await enqueueDeliveryPhoto(file, deliveryId, idempotencyKey);
                } catch (error) {
                    console.error('Afvist foto kunne ikke gemmes lokalt:', error);
                    alert('Billedet kunne ikke gemmes offline');
                }
            }
        });

        // Persists a status change with the request's idempotency key for safe replay.
        async function enqueueDeliveryStatus(deliveryId, status, idempotencyKey) {
            if (!currentDriver) throw new Error('Chaufføren er ikke logget ind');
            return OfflineDB.enqueueAction({
                driverId: currentDriver.driver_id,
                deliveryId,
                actionType: 'delivery-status',
                idempotencyKey,
                data: {
                    status,
                    routeId: activeRoute ? activeRoute.route_id : null
                }
            });
        }

        // Sends a status change online or queues it without changing UI state on failure.
        async function updateDeliveryStatus(deliveryId, status, queuedMessage, saveErrorMessage) {
            const idempotencyKey = crypto.randomUUID();
            const queueStatus = async () => {
                await enqueueDeliveryStatus(deliveryId, status, idempotencyKey);
                await showStopsList();
            };

            if (!navigator.onLine) {
                try {
                    await queueStatus();
                } catch (error) {
                    console.error('Offline delivery status could not be queued:', error);
                    alert(saveErrorMessage);
                }
                return;
            }

            try {
                const response = await fetch(`/api/deliveries/${deliveryId}/photo`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Idempotency-Key': idempotencyKey
                    },
                    body: JSON.stringify({ status })
                });
                if (response.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!response.ok) {
                    await queueStatus();
                    return;
                }
            } catch (error) {
                try {
                    await queueStatus();
                } catch (queueError) {
                    console.error('Delivery status could not be queued after network failure:', queueError);
                    alert(saveErrorMessage);
                }
                return;
            }

            if (activeRoute) await loadStops(activeRoute.route_id);
            showStopsList();
        }

        // Marks a delivery as completed without uploading a delivery photo.
        async function markDeliveredOnly(deliveryId) {
            await updateDeliveryStatus(
                deliveryId,
                'LEVERET',
                'Leveringen er gemt offline og venter på synkronisering',
                'Leveringsstatus kunne ikke gemmes offline'
            );
        }

        // Resets a completed delivery to VENTER and removes its photo on the server.
        async function markNotDelivered(deliveryId) {
            await updateDeliveryStatus(
                deliveryId,
                'VENTER',
                'Nulstilling er gemt offline og venter på synkronisering',
                'Nulstilling kunne ikke gemmes offline'
            );
        }

//#endregion Customer contact and delivery completion
