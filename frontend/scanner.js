/*
 * Package scanning workflow.
 *
 * This file owns package loading, manual barcode validation, offline checks, and
 * camera scanning. It intentionally keeps classic global functions because the
 * rendered controls use inline handlers today.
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