    /*
     * Frontend application coordinator.
     *
     * Sections in this file:
     * 1. Bootstrap and clock
     * 2. Driver session and authentication
     * 3. Route and stop loading
     * 4. Delivery navigation and rendering
     * 5. Package scanning compatibility handlers
     * 6. Delivery events, comments, signatures, and completion actions
     *
     * Browser location tracking lives in location.js. The active package scanner
     * lives in scanner.js; the compatibility handlers remain here during migration
     * because the existing page still uses inline HTML event handlers.
     */

    //#region Bootstrap and clock

    // Updates the clock and date shown in the application header.
        function updateClock() {
            const now = new Date();
            document.getElementById('hdrClock').textContent = now.toLocaleTimeString('da-DK');
            document.getElementById('hdrDate').textContent = now.toLocaleDateString('da-DK', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        }
        setInterval(updateClock, 1000);
        updateClock();

    //#endregion Bootstrap and clock

    //#region Driver session and authentication

        // Restores a saved driver session or displays the login view on startup.
        window.onload = () => {
            if (currentDriver && sessionToken) {
                showApp();
            } else {
                currentDriver = null;
                sessionToken = null;
                localStorage.removeItem('currentDriver');
                localStorage.removeItem('sessionToken');
                showLogin();
            }
        };

        // Shows the login form and hides the authenticated application view.
        function showLogin() {
            document.getElementById('loginView').classList.remove('hidden');
            document.getElementById('appContainer').classList.add('hidden');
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
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        driver_id: driverId,
                        pin: pin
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
                sessionToken = data.session_token;
                activeRoute = null;

                localStorage.setItem(
                    'currentDriver',
                    JSON.stringify(currentDriver)
                );
                localStorage.setItem('sessionToken', sessionToken);

                localStorage.removeItem('activeRoute');

                pinInput.value = '';

                showApp();
            } catch (err) {
                console.error('Loginfejl:', err);

                currentDriver = null;
                sessionToken = null;
                activeRoute = null;

                localStorage.removeItem('currentDriver');
                localStorage.removeItem('sessionToken');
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
        function logoutDriver() {
            stopLocationUpdates();
            if (sessionToken) {
                fetch('/api/auth/logout', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${sessionToken}` }
                }).catch(() => {});
            }
            localStorage.clear();
            currentDriver = null;
            sessionToken = null;
            activeRoute = null;
            window.location.reload();
        }

//#endregion Driver session and authentication

//#region Route and stop loading

        // Fetches the driver's routes and renders them as selectable cards.
        async function loadRoutes() {
            document.getElementById('routeSelectView').classList.remove('hidden');
            document.getElementById('stopsView').classList.add('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryEventView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.add('hidden');
            document.getElementById('hdrRouteInfo').textContent = "Ingen tur valgt";

            try {
                const container = document.getElementById('routesList');
                container.innerHTML = '<p>Henter ture...</p>';

                const res = await fetch(`/api/routes/${currentDriver.driver_id}`);
                const routes = await res.json();

                container.innerHTML = '';

                if (routes.length === 0) {
                    container.innerHTML = '<p>Ingen ture fundet for denne chauffør.</p>';
                    return;
                }

                // Builds one selectable route card for each route returned by the API.
                routes.forEach(r => {
                    const rDate = new Date(r.route_date).toLocaleDateString('da-DK');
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

        // Activates a route, optionally saves it locally, and loads its delivery stops.
        function selectRoute(route, save = true) {
            activeRoute = route;
            if (save) {
                localStorage.setItem('activeRoute', JSON.stringify(route));
            }

            const rDate = new Date(route.route_date).toLocaleDateString('da-DK');
            document.getElementById('hdrRouteInfo').textContent = `Aktiv Tur #${route.route_id} (${rDate})`;

            document.getElementById('routeSelectView').classList.add('hidden');
            document.getElementById('stopsView').classList.remove('hidden');
            document.getElementById('deliveryDetailView').classList.add('hidden');
            document.getElementById('deliveryActionsView').classList.add('hidden');

            loadStops(route.route_id);
            updateLocation();
        }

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

        // Renders the checklist of delivery actions and the final complete button.
        function renderDeliveryActions(stop) {
            const deliveryId = stop.delivery_id || stop.id;
            const hasPhoto = Boolean(stop.photo_url);
            const hasScannedBarcode = Boolean(scannedDeliveries[deliveryId]) || (
                Number(stop.package_count || 0) > 0 &&
                Number(stop.package_count || 0) === Number(stop.package_scanned_count || 0)
            );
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

//#region Package scanning compatibility handlers

        // Opens the package scan view for one delivery stop.
        async function showPackageScan(deliveryId) {
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop) return;

            stopPackageCameraScan();
            document.getElementById('deliveryActionsView').classList.add('hidden');
            document.getElementById('deliveryPackageScanView').classList.remove('hidden');

            const container = document.getElementById('deliveryPackageScanContainer');
            container.innerHTML = '<div class="card"><p>Henter pakker...</p></div>';

            try {
                const packages = await getPackages(deliveryId);
                renderPackageScan(stop, packages, '');
            } catch (err) {
                console.error(err);
                container.innerHTML = `<div class="card"><p style="color:red;">Fejl ved indlæsning af pakker</p><button class="btn btn-back" onclick="showDeliveryActions(${deliveryId})">‹</button></div>`;
            }
        }

        // Renders expected packages and scan/manual controls.
        function renderPackageScan(stop, packages, message, isError = false, foundBarcode = '') {
            const deliveryId = stop.delivery_id || stop.id;
            const offlineSet = offlinePackageChecks[deliveryId] || {};
            const renderedPackages = packages.map(item => {
                const isChecked = String(item.status).toUpperCase() === 'SCANNED' || Boolean(offlineSet[item.package_id]);
                const manualButton = navigator.onLine
                    ? ''
                    : `<button class="btn btn-reset" onclick="manualCheckPackage(${deliveryId}, ${item.package_id})">Manuel</button>`;

                return `
                    <div class="package-item ${isChecked ? 'scanned' : ''}">
                        <div><strong>${item.barcode}</strong><br><span>Pakke ${item.package_no}</span></div>
                        <div>${isChecked ? '<span class="package-status">✓</span>' : manualButton}</div>
                    </div>
                `;
            }).join('');

            document.getElementById('deliveryPackageScanContainer').innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>Stop ${stop.stop_order}</span>
                    </div>
                    <h3>Scan stregkode</h3>
                    <p style="margin-top: 6px; color: #07566d;">${stop.customer_name}</p>
                    <input class="scan-input" id="scanInput-${deliveryId}" placeholder="Indtast stregkode manuelt" autocomplete="off">
                    <div class="scan-actions">
                        <button class="btn btn-complete" onclick="scanPackage(${deliveryId})">OK</button>
                        <button class="btn btn-detail" onclick="startCameraScan(${deliveryId})">Scan med kamera</button>
                    </div>
                    <video class="scanner-video hidden" id="scannerVideo-${deliveryId}" playsinline muted></video>
                    <p style="margin-top: 8px; color: #07566d;"><strong>Fundet ID:</strong> <span id="foundBarcode-${deliveryId}">${foundBarcode || '-'}</span></p>
                    <div class="scan-message ${isError ? 'error' : 'success'}">${message || ''}</div>
                    <div class="package-list">${renderedPackages}</div>
                    <div class="event-footer">
                        <button class="btn btn-back" onclick="closePackageScan(${deliveryId})">‹</button>
                        <button class="btn btn-complete" onclick="closePackageScan(${deliveryId})">Luk</button>
                    </div>
                </div>
            `;

            const scanInput = document.getElementById(`scanInput-${deliveryId}`);
            scanInput.addEventListener('keydown', function(event) {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    scanPackage(deliveryId);
                }
            });
            scanInput.focus();
        }

        // Sends a scanned package barcode to the backend for validation.
        async function scanPackage(deliveryId, scannedBarcode = null) {
            const input = document.getElementById(`scanInput-${deliveryId}`);
            const barcode = scannedBarcode || (input ? input.value.trim() : '');
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!barcode || !stop) return;

            stopPackageCameraScan();

            try {
                const res = await fetch(`/api/deliveries/${deliveryId}/packages/scan`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        barcode,
                        route_id: activeRoute ? activeRoute.route_id : null,
                        driver_id: currentDriver ? currentDriver.driver_id : null
                    })
                });
                const data = await res.json();

                if (!res.ok || !data.valid) {
                    renderPackageScan(stop, data.packages || await getPackages(deliveryId), data.message || data.error || 'Forkert pakke', true, barcode);
                    return;
                }

                if (data.all_scanned) {
                    scannedDeliveries[deliveryId] = true;
                    if (activeRoute) await loadStops(activeRoute.route_id);
                    showDeliveryActions(deliveryId);
                    return;
                }

                renderPackageScan(stop, data.packages, 'Pakke scannet', false, barcode);
            } catch (err) {
                console.error(err);
                renderPackageScan(stop, await getPackages(deliveryId), 'Netværksfejl ved scanning', true, barcode);
            }
        }

        // Opens the phone camera and scans one barcode. ZXing supports iPhone browsers;
        // BarcodeDetector is kept as a native fallback where available.
        async function startCameraScan(deliveryId) {
            const video = document.getElementById(`scannerVideo-${deliveryId}`);
            const message = document.querySelector('#deliveryPackageScanContainer .scan-message');

            try {
                stopPackageCameraScan();
                packageScannerBusy = false;

                if (window.ZXingBrowser && window.ZXingBrowser.BrowserMultiFormatReader) {
                    video.classList.remove('hidden');
                    packageCodeReader = new window.ZXingBrowser.BrowserMultiFormatReader();

                    await packageCodeReader.decodeFromVideoDevice(
                        null,
                        video,
                        async function(result, error, controls) {
                            if (!result || packageScannerBusy) return;

                            packageScannerBusy = true;
                            controls.stop();
                            packageCodeReader = null;
                            await scanPackage(deliveryId, result.getText());
                        }
                    );
                    return;
                }

                if (!('BarcodeDetector' in window)) {
                    if (message) {
                        message.textContent = 'Kamerascanning understøttes ikke i denne browser. Brug manuel indtastning.';
                        message.className = 'scan-message error';
                    }
                    return;
                }

                packageScannerStream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: 'environment'
                    },
                    audio: false
                });

                video.srcObject = packageScannerStream;
                video.classList.remove('hidden');
                await video.play();

                const detector = new BarcodeDetector({
                    formats: [
                        'code_128',
                        'code_39',
                        'ean_13',
                        'ean_8',
                        'qr_code'
                    ]
                });

                async function detectFrame() {
                    if (!packageScannerStream || packageScannerBusy) return;

                    try {
                        const barcodes = await detector.detect(video);
                        if (barcodes.length > 0) {
                            packageScannerBusy = true;
                            await scanPackage(deliveryId, barcodes[0].rawValue);
                            return;
                        }
                    } catch (err) {
                        console.error('Stregkodescanning fejlede:', err);
                    }

                    packageScannerFrameId = requestAnimationFrame(detectFrame);
                }

                detectFrame();
            } catch (err) {
                console.error('Kamerafejl:', err);
                if (message) {
                    message.textContent = 'Kamera kunne ikke startes. Brug manuel indtastning.';
                    message.className = 'scan-message error';
                }
            }
        }

        // Stops any active package camera scanner.
        function stopPackageCameraScan() {
            if (packageCodeReader && packageCodeReader.reset) {
                packageCodeReader.reset();
                packageCodeReader = null;
            }

            if (packageScannerFrameId) {
                cancelAnimationFrame(packageScannerFrameId);
                packageScannerFrameId = null;
            }

            if (packageScannerStream) {
                packageScannerStream.getTracks().forEach(track => track.stop());
                packageScannerStream = null;
            }

            packageScannerBusy = false;
        }

        // Returns from package scan view to the delivery actions checklist.
        function closePackageScan(deliveryId) {
            stopPackageCameraScan();
            showDeliveryActions(deliveryId);
        }

        // Loads packages for a delivery.
        async function getPackages(deliveryId) {
            const res = await fetch(`/api/deliveries/${deliveryId}/packages`);
            if (!res.ok) return [];
            return res.json();
        }

        // Allows offline manual package checking when the browser is offline.
        async function manualCheckPackage(deliveryId, packageId) {
            if (navigator.onLine) return;
            offlinePackageChecks[deliveryId] = offlinePackageChecks[deliveryId] || {};
            offlinePackageChecks[deliveryId][packageId] = true;

            const packages = await getPackages(deliveryId);
            const allChecked = packages.every(item => (
                String(item.status).toUpperCase() === 'SCANNED' ||
                Boolean(offlinePackageChecks[deliveryId][item.package_id])
            ));

            if (allChecked) {
                scannedDeliveries[deliveryId] = true;
                showDeliveryActions(deliveryId);
                return;
            }

            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            renderPackageScan(stop, packages, 'Pakke markeret manuelt offline');
        }

        // Completes a delivery from the detail workflow when required steps are checked.
        async function completeDeliveryFromDetail(deliveryId) {
            const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
            if (!stop || !stop.photo_url || !scannedDeliveries[deliveryId]) {
                alert('Scan stregkode og tilføj billede før levering udføres');
                return;
            }

            await markDeliveredOnly(deliveryId);
        }

//#endregion Package scanning compatibility handlers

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
                const res = await fetch(`/api/deliveries/${deliveryId}/comments`);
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

        // Renders backend comments and a textarea for adding a new comment.
        function renderDeliveryComments(stop, comments) {
            const deliveryId = stop.delivery_id || stop.id;
            const commentItems = comments.length
                ? comments.map(comment => {
                    const createdAt = new Date(comment.created_at).toLocaleString('da-DK');
                    return `<div class="event-item">${comment.comment_text}<span class="event-time">${createdAt}</span></div>`;
                }).join('')
                : '<p>Ingen kommentarer endnu.</p>';

            document.getElementById('deliveryCommentContainer').innerHTML = `
                <div class="card">
                    <div class="stop-brand">
                        <div><span class="bft-logo">BFT</span><span class="bft-subtitle">TRANSPORT OG LOGISTIK</span></div>
                        <span>Stop ${stop.stop_order}</span>
                    </div>
                    <h3>Kommentar</h3>
                    <p style="margin-top: 6px; color: #07566d;">${stop.customer_name}</p>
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
                    const res = await fetch(`/api/deliveries/${deliveryId}/comments`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            driver_id: currentDriver ? currentDriver.driver_id : null,
                            comment_text: commentText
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
