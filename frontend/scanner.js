/*
 * Package scanning workflow.
 *
 * This file owns package loading, manual barcode validation, offline checks, and
 * camera scanning. It intentionally keeps classic global functions because the
 * rendered controls use inline handlers today.
 * Reads driver-scoped package caches offline and queues scan/manual intent for
 * server confirmation. Uses app.js's local presentation for delivery completion.
 */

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
        const savedChecks = await OfflineDB.getManualChecks(currentDriver.driver_id, deliveryId)
            .catch(error => {
                console.warn('Offline package checks could not be loaded:', error);
                return {};
            });
        offlinePackageChecks[deliveryId] = {
            ...savedChecks,
            ...(offlinePackageChecks[deliveryId] || {})
        };
        const hasOfflineChecks = Object.keys(offlinePackageChecks[deliveryId]).length > 0;
        renderPackageScan(stop, packages, hasOfflineChecks ? 'Pakke markeret manuelt offline' : '');
    } catch (err) {
        console.error(err);
        const message = navigator.onLine ? 'Fejl ved indlæsning af pakker' : 'Pakkelisten er ikke hentet til offlinebrug';
        container.innerHTML = `<div class="card"><p style="color:red;">${message}</p><button class="btn btn-back" onclick="showDeliveryActions(${deliveryId})">‹</button></div>`;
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

// Persists one validated cached-package action and its local pending check.
async function enqueueOfflinePackageScan(stop, packageItem, manuallyRegistered, idempotencyKey) {
    if (!currentDriver) throw new Error('Chaufføren er ikke logget ind');

    const deliveryId = stop.delivery_id || stop.id;
    const actionId = await OfflineDB.enqueueAction({
        driverId: currentDriver.driver_id,
        deliveryId,
        actionType: 'package-scan',
        idempotencyKey,
        data: {
            barcode: packageItem.barcode,
            packageId: packageItem.package_id,
            routeId: activeRoute ? activeRoute.route_id : null,
            manuallyRegistered
        }
    });

    try {
        await OfflineDB.saveManualCheck(currentDriver.driver_id, deliveryId, packageItem.package_id);
    } catch (error) {
        await OfflineDB.removePendingAction(currentDriver.driver_id, actionId);
        throw error;
    }

    offlinePackageChecks[deliveryId] = offlinePackageChecks[deliveryId] || {};
    offlinePackageChecks[deliveryId][packageItem.package_id] = true;
    return actionId;
}

// Validates a scanned barcode online or against cached packages before queueing offline.
async function scanPackage(deliveryId, scannedBarcode = null) {
    const input = document.getElementById(`scanInput-${deliveryId}`);
    const barcode = scannedBarcode || (input ? input.value.trim() : '');
    const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
    if (!barcode || !stop) return;

    stopPackageCameraScan();
    const idempotencyKey = crypto.randomUUID();

    if (!navigator.onLine) {
        let packages;
        try {
            packages = await getPackages(deliveryId);
        } catch (error) {
            console.error('Cached package list is unavailable:', error);
            renderPackageScan(stop, [], 'Kunne ikke hente pakker', true, barcode);
            return;
        }

        const packageItem = packages.find(item => String(item.barcode) === barcode);
        if (!packageItem) {
            renderPackageScan(stop, packages, 'Forkert pakke', true, barcode);
            return;
        }
        if (
            String(packageItem.status).toUpperCase() === 'SCANNED' ||
            offlinePackageChecks[deliveryId]?.[packageItem.package_id]
        ) {
            renderPackageScan(stop, packages, 'Pakken er allerede scannet', true, barcode);
            return;
        }

        try {
            await enqueueOfflinePackageScan(stop, packageItem, false, idempotencyKey);
            renderPackageScan(stop, packages, 'Pakke gemt offline og venter på synkronisering', false, barcode);
        } catch (error) {
            console.error('Offline package scan could not be saved:', error);
            renderPackageScan(stop, packages, 'Offline-scanning kunne ikke gemmes', true, barcode);
        }
        return;
    }

    try {
        const res = await fetch(`/api/deliveries/${deliveryId}/packages/scan`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': idempotencyKey
            },
            body: JSON.stringify({
                barcode,
                route_id: activeRoute ? activeRoute.route_id : null,
                manually_registered: false
            })
        });
        const data = await res.json();

        if (!res.ok || !data.valid) {
            renderPackageScan(stop, data.packages || await getPackages(deliveryId), data.message || data.error || 'Forkert pakke', true, barcode);
            return;
        }

        if (data.all_scanned) {
            scannedDeliveries[deliveryId] = true;
            delete offlinePackageChecks[deliveryId];
            await OfflineDB.clearManualChecks(currentDriver.driver_id, deliveryId)
                .catch(error => console.warn('Confirmed offline package checks could not be cleared:', error));
            if (activeRoute) await loadStops(activeRoute.route_id);
            showDeliveryActions(deliveryId);
            return;
        }

        const updatedPackages = Array.isArray(data.packages) ? data.packages : await getPackages(deliveryId);
        const confirmedPackageIds = updatedPackages
            .filter(item => String(item.status).toUpperCase() === 'SCANNED')
            .map(item => item.package_id);
        for (const confirmedPackageId of confirmedPackageIds) {
            if (offlinePackageChecks[deliveryId]) delete offlinePackageChecks[deliveryId][confirmedPackageId];
            await OfflineDB.clearManualCheck(currentDriver.driver_id, deliveryId, confirmedPackageId)
                .catch(error => console.warn('Confirmed offline package check could not be cleared:', error));
        }
        renderPackageScan(stop, updatedPackages, 'Pakke scannet', false, barcode);
    } catch (error) {
        console.error(error);
        let packages;
        try {
            packages = await getPackages(deliveryId);
        } catch (cacheError) {
            console.error('Cached package list is unavailable:', cacheError);
            renderPackageScan(stop, [], 'Kunne ikke hente pakker', true, barcode);
            return;
        }

        try {
            const packageItem = packages.find(item => String(item.barcode) === barcode);
            if (!packageItem) {
                renderPackageScan(stop, packages, 'Forkert pakke', true, barcode);
                return;
            }
            await enqueueOfflinePackageScan(stop, packageItem, false, idempotencyKey);
            renderPackageScan(stop, packages, 'Pakke gemt offline og venter på synkronisering', false, barcode);
        } catch (queueError) {
            console.error('Offline package scan could not be saved:', queueError);
            renderPackageScan(stop, packages, 'Offline-scanning kunne ikke gemmes', true, barcode);
        }
    }
}

// Opens the phone camera and scans one barcode using ZXing or BarcodeDetector.
async function startCameraScan(deliveryId) {
    const video = document.getElementById(`scannerVideo-${deliveryId}`);
    const message = document.querySelector('#deliveryPackageScanContainer .scan-message');

    try {
        stopPackageCameraScan();
        packageScannerBusy = false;

        if (window.ZXingBrowser && window.ZXingBrowser.BrowserMultiFormatReader) {
            video.classList.remove('hidden');
            packageCodeReader = new window.ZXingBrowser.BrowserMultiFormatReader();

            await packageCodeReader.decodeFromVideoDevice(null, video, async function(result, error, controls) {
                if (!result || packageScannerBusy) return;

                packageScannerBusy = true;
                controls.stop();
                packageCodeReader = null;
                await scanPackage(deliveryId, result.getText());
            });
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
            video: { facingMode: 'environment' },
            audio: false
        });

        video.srcObject = packageScannerStream;
        video.classList.remove('hidden');
        await video.play();

        const detector = new BarcodeDetector({
            formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code']
        });

        // Repeats detection until one valid barcode is submitted or scanning stops.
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
    const driverId = currentDriver && currentDriver.driver_id;
    if (!navigator.onLine && driverId) {
        const cachedPackages = await OfflineDB.getPackages(driverId, deliveryId);
        if (cachedPackages !== null) return cachedPackages;
        throw new Error('Pakkelisten er ikke hentet til offlinebrug');
    }
    let response;

    try {
        response = await fetch(`/api/deliveries/${deliveryId}/packages`);
        if (response.status === 401) {
            handleSessionExpired();
            throw new Error('Sessionen er udløbet');
        }
        if (!response.ok) throw new Error('Kunne ikke hente pakker');

        const packages = await response.json();
        try {
            await OfflineDB.savePackages(driverId, deliveryId, packages);
        } catch (storageError) {
            console.warn('Package list could not be cached offline:', storageError);
        }
        return packages;
    } catch (error) {
        if (response && response.status < 500) throw error;
        if (!driverId) throw error;

        try {
            const cachedPackages = await OfflineDB.getPackages(driverId, deliveryId);
            if (cachedPackages !== null) return cachedPackages;
        } catch (storageError) {
            console.warn('Cached package list could not be loaded:', storageError);
        }

        throw error;
    }
}

// Allows offline manual package checking when the browser is offline.
async function manualCheckPackage(deliveryId, packageId) {
    if (navigator.onLine) return;

    const stop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
    if (!stop || !currentDriver) return;

    let packages;
    try {
        packages = await getPackages(deliveryId);
    } catch (error) {
        console.error('Cached package list is unavailable:', error);
        renderPackageScan(stop, [], 'Fejl ved indlæsning af pakker', true);
        return;
    }

    const packageExists = packages.some(item => String(item.package_id) === String(packageId));
    if (!packageExists) return;

    const packageItem = packages.find(item => String(item.package_id) === String(packageId));
    if (!packageItem || String(packageItem.status).toUpperCase() === 'SCANNED') return;

    try {
        await enqueueOfflinePackageScan(stop, packageItem, true, crypto.randomUUID());
    } catch (error) {
        console.error('Offline package check could not be saved:', error);
        renderPackageScan(stop, packages, 'Offline-markering kunne ikke gemmes', true);
        return;
    }

    const allChecked = packages.length > 0 && packages.every(item => (
        String(item.status).toUpperCase() === 'SCANNED' ||
        Boolean(offlinePackageChecks[deliveryId][item.package_id])
    ));

    if (allChecked) {
        showDeliveryActions(deliveryId);
        return;
    }

    renderPackageScan(stop, packages, 'Pakke markeret manuelt offline');
}

// Completes a delivery from the detail workflow when required steps are checked.
async function completeDeliveryFromDetail(deliveryId) {
    await refreshPendingDeliveryState();
    const serverStop = currentStops.find(item => Number(item.delivery_id || item.id) === Number(deliveryId));
    const stop = serverStop ? deliveryPresentation(serverStop) : null;
    if (!stop || !stop.photo_url || !isBarcodeScanned(stop)) {
        alert('Scan stregkode og tilføj billede før levering udføres');
        return;
    }

    await markDeliveredOnly(deliveryId);
}