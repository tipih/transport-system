    /*
     * Frontend application coordinator.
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

                const res = await fetch('/api/Rute/Get');
                if (res.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!res.ok) {
                    throw new Error('Kunne ikke hente ture');
                }

                const routeStops = await res.json();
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

        function showHistoryList() {
            document.getElementById('historyDetails').classList.add('hidden');
            document.getElementById('historyList').classList.remove('hidden');
        }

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

        async function showRoutePicklist() {
            if (!activeRoute) return;

            document.getElementById('stopsView').classList.add('hidden');
            document.getElementById('routePicklistView').classList.remove('hidden');
            document.getElementById('routePicklistTitle').textContent = `Plukliste · Tur #${activeRoute.route_id}`;
            document.getElementById('routePicklistMessage').textContent = '';
            document.getElementById('routePicklistBarcode').value = '';
            await loadRoutePicklist();
        }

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

        function choosePicklistDamagePhoto(item) {
            pendingPicklistDamagePackage = item;
            document.getElementById('routePicklistDamagePhoto').click();
        }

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

        // Fetches a route's stops and renders their delivery status and actions.
        async function loadStops(routeId) {
            const container = document.getElementById('stopsContainer');
            container.innerHTML = '<div class="card"><p>Henter stop...</p></div>';

            try {
                const res = await fetch(`/api/routes/${routeId}/stops`);
                if (res.status === 401) {
                    handleSessionExpired();
                    return;
                }
                if (!res.ok) {
                    throw new Error('Kunne ikke hente stop');
                }
                const stops = await res.json();
                currentStops = stops;
                container.innerHTML = '';

                if(stops.length === 0) {
                    container.innerHTML = '<div class="card"><p>Ingen stop på denne tur.</p></div>';
                    return;
                }

                // Builds one compact delivery card for each stop returned by the API.
                stops.forEach(stop => {
                    const isDelivered = stop.status === 'LEVERET';
                    const deliveryId = stop.delivery_id || stop.id;
                    const postalCode = stop.postal_code || '';
                    const city = stop.city || '';
                    const card = document.createElement('div');
                    card.className = `card stop-compact ${isDelivered ? 'stop-completed' : ''}`;
                    card.innerHTML = `
                        <div class="stop-brand">
                            <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                            <span>Stop ${stop.stop_order}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <h3>Ordre #${stop.delivery_id}: ${stop.customer_name}</h3>
                            <span class="badge ${isDelivered ? 'badge-success' : ''}">${stop.status}</span>
                        </div>
                        <p class="stop-compact-address">${stop.address}, ${postalCode} ${city}</p>
                        <p class="stop-compact-eta">⏱️ ETA: ${stop.estimated_arrival || '08:00'}</p>
                        ${isDelivered ? `
                            <p style="color: #28a745; font-weight: bold; margin-top: 10px;">✓ Levering gennemført</p>
                            <button class="btn btn-reset" onclick="markNotDelivered(${deliveryId})">Markér som Ikke Leveret</button>
                        ` : `
                            <button class="btn btn-detail" onclick="showDeliveryDetail(${deliveryId})">Levering</button>
                        `}
                    `;
                    container.appendChild(card);
                });
            } catch (err) {
                console.error(err);
                container.innerHTML = `<div class="card"><p style="color:red;">Fejl ved indlæsning af stop</p></div>`;
            }
        }

//#endregion Route and stop loading

//#region Delivery navigation and rendering

        // Opens the delivery detail workflow for one stop.
        function showDeliveryDetail(deliveryId) {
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
            renderDeliveryDetail(stop);
        }

        // Returns from the delivery detail workflow to the stop list.
        function showStopsList() {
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
        function showDeliveryActions(deliveryId) {
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            stopPackageCameraScan();
            document.getElementById('deliveryEventView').classList.add('hidden');
            document.getElementById('deliveryCommentView').classList.add('hidden');
            document.getElementById('deliverySignatureView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.add('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.remove('hidden');
            renderDeliveryActions(stop);
        }

        // Reports whether every package for a stop has been scanned, checking both
        // the in-memory flag and the backend package counts so reloads stay in sync.
        function isBarcodeScanned(stop) {
            const deliveryId = stop.delivery_id || stop.id;
            return Boolean(scannedDeliveries[deliveryId]) || (
                Number(stop.package_count || 0) > 0 &&
                Number(stop.package_count || 0) === Number(stop.package_scanned_count || 0)
            );
        }

        // Renders the checklist of delivery actions and the final complete button.
        function renderDeliveryActions(stop) {
            const deliveryId = stop.delivery_id || stop.id;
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
                        <span>Stop ${stop.stop_order}</span>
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
                        <span>Stop ${stop.stop_order}</span>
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

            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/events`);
                const events = await res.json();

                if (!res.ok) {
                    throw new Error(events.error || 'Kunne ikke hente begivenheder');
                }

                renderDeliveryEvents(stop, events);
            } catch (err) {
                console.error(err);
                container.innerHTML = `<div class="card"><p style="color:red;">Fejl ved indlæsning af begivenheder</p><button class="btn btn-back" onclick="showDeliveryActions(${deliveryId})">‹</button></div>`;
            }
        }

        // Renders the fixed event choices and marks the most recent choice.
        function renderDeliveryEvents(stop, events) {
            const deliveryId = stop.delivery_id || stop.id;
            const selectedEvent = events[0] ? events[0].event_text : '';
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

        // Saves a selected fixed event without opening a free-text editor.
        function saveDeliveryEvent(deliveryId, eventText) {
            if (eventSavePromise) return eventSavePromise;

            document
                .querySelectorAll(`input[name="delivery-event-${deliveryId}"]`)
                .forEach(input => {
                    input.disabled = true;
                });

            eventSavePromise = (async function() {
                const res = await fetch(`/api/deliveries/${deliveryId}/events`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        driver_id: currentDriver ? currentDriver.driver_id : null,
                        event_text: eventText
                    })
                });
                const data = await res.json();

                if (!res.ok) {
                    throw new Error(data.error || 'Kunne ikke gemme begivenhed');
                }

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

            try {
                const res = await fetch(`/api/Rute/GetComments?deliveryid=${encodeURIComponent(deliveryId)}`);
                const comments = await res.json();

                if (!res.ok) {
                    throw new Error(comments.error || 'Kunne ikke hente kommentarer');
                }

                renderDeliveryComments(stop, comments);
            } catch (err) {
                console.error(err);
                container.innerHTML = `<div class="card"><p style="color:red;">Fejl ved indlæsning af kommentarer</p><button class="btn btn-back" onclick="showDeliveryActions(${deliveryId})">‹</button></div>`;
            }
        }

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
                    return `<div class="event-item">${escapeCommentHtml(comment.Comment)}<span class="event-time">${escapeCommentHtml(createdAt)}</span></div>`;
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

        // Saves a new comment if text was entered, then returns to the detail view.
        async function closeDeliveryComments(deliveryId) {
            const textarea = document.getElementById(`commentText-${deliveryId}`);
            const commentText = textarea ? textarea.value.trim() : '';

            if (commentText) {
                try {
                    const res = await fetch('/api/Rute/WriteComment', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            DeliveryID: deliveryId,
                            Comment: commentText
                        })
                    });
                    const data = await res.json();

                    if (!res.ok) {
                        throw new Error(data.error || 'Kunne ikke gemme kommentar');
                    }
                } catch (err) {
                    console.error(err);
                    alert(err.message || 'Fejl ved gemning af kommentar');
                    return;
                }
            }

            if (activeRoute) {
                await loadStops(activeRoute.route_id);
            }

            showDeliveryActions(deliveryId);
        }

        // Opens a canvas where the driver can draw and save a signature.
        function showDeliverySignature(deliveryId) {
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliverySignatureView').classList.remove('hidden');

            document.getElementById('deliverySignatureContainer').innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>Stop ${stop.stop_order}</span>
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

            function resizeCanvas() {
                const rect = canvas.getBoundingClientRect();
                canvas.width = Math.round(rect.width * window.devicePixelRatio);
                canvas.height = Math.round(rect.height * window.devicePixelRatio);
                context.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
                context.lineWidth = 3;
                context.lineCap = 'round';
                context.strokeStyle = '#07566d';
            }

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
            const canvas = document.getElementById(`signatureCanvas-${deliveryId}`);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

            if (!blob) {
                alert('Underskrift kunne ikke gemmes');
                return;
            }

            const formData = new FormData();
            formData.append('signature', blob, `signature-${deliveryId}.png`);

            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/signature`, {
                    method: 'POST',
                    body: formData
                });
                const data = await res.json();

                if (!res.ok) {
                    throw new Error(data.error || 'Kunne ikke gemme underskrift');
                }

                if (activeRoute) {
                    await loadStops(activeRoute.route_id);
                }

                showDeliveryActions(deliveryId);
            } catch (err) {
                console.error(err);
                alert(err.message || 'Fejl ved upload af underskrift');
            }
        }

//#endregion Events, comments, and signatures

//#region Customer contact and delivery completion

        // Stores the selected stop ID and opens the device camera/file picker.
        function triggerCamera(stopId) {
            currentStopId = stopId;
            document.getElementById('camera-input').click();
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
            const file = e.target.files[0];
            if (!file || !currentStopId) return;

            const formData = new FormData();
            formData.append('photo', file);
            formData.append('status', 'FOTO');

            try {
                const res = await fetch(`/api/deliveries/${currentStopId}/photo`, {
                    method: 'POST',
                    body: formData
                });
                if(res.ok) {
                    await loadStops(activeRoute.route_id);
                    showDeliveryActions(currentStopId);
                } else {
                    alert('Fejl ved upload af billede');
                }
            } catch(err) {
                alert('Netværksfejl ved upload');
            }
        });

        // Marks a delivery as completed without uploading a delivery photo.
        async function markDeliveredOnly(deliveryId) {
            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/photo`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: 'LEVERET' })
                });
                if(res.ok) {
                    await loadStops(activeRoute.route_id);
                    showStopsList();
                } else {
                    alert('Fejl ved opdatering');
                }
            } catch(err) {
                alert('Netværksfejl ved opdatering');
            }
        }

        // Resets a completed delivery to VENTER and removes its delivery photo.
        async function markNotDelivered(deliveryId) {
            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/photo`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: 'VENTER' })
                });
                if (res.ok) {
                    await loadStops(activeRoute.route_id);
                    showStopsList();
                } else {
                    alert('Fejl ved nulstilling af levering');
                }
            } catch (err) {
                alert('Netværksfejl ved nulstilling');
            }
        }

//#endregion Customer contact and delivery completion
