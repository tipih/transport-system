const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { File } = require('node:buffer');
const crypto = require('node:crypto');

const frontendPath = path.join(__dirname, '..', 'frontend');
const syncSource = fs.readFileSync(path.join(frontendPath, 'sync-manager.js'), 'utf8');

function createReplay(action, response) {
    const requests = [];
    const removed = [];
    const failures = [];
    const events = [];
    const timers = [];
    const signatures = [];
    const context = vm.createContext({
        Blob,
        FormData,
        navigator: { onLine: true },
        CustomEvent: class {
            constructor(name, options) {
                this.name = name;
                this.detail = options.detail;
            }
        },
        window: {
            dispatchEvent(event) { events.push(event); },
            setTimeout(callback) { timers.push(callback); return timers.length; },
            clearTimeout() {}
        },
        localStorage: { getItem() { return null; } },
        OfflineDB: {
            async saveSignatureCache(driverId, deliveryId, signature, sourceUrl) {
                signatures.push({ driverId, deliveryId, signature, sourceUrl });
            },
            async getPendingActions() { return [action]; },
            async removePendingAction(driverId, id) { removed.push({ driverId, id }); },
            async incrementPendingActionRetry(driverId, id, error) {
                failures.push({ driverId, id, error });
                return { retries: action.retries + 1 };
            }
        },
        async fetch(url, options) {
            requests.push({ url, options });
            return response;
        }
    });
    vm.runInContext(syncSource, context);
    return { sync: () => context.window.SyncManager.syncPendingActions(7), requests, removed, failures, events, timers, signatures };
}

function photoAction(retries = 0) {
    return {
        id: 'queued-photo',
        deliveryId: 42,
        actionType: 'delivery-photo',
        idempotencyKey: '9e8b6829-9b45-42cb-86f0-d3f98e76ea12',
        retries,
        data: {
            photo: new File([new Uint8Array([255, 216, 255, 1, 2, 3])], 'camera.jpg', { type: 'image/jpeg' }),
            status: 'FOTO',
            routeId: 12
        }
    };
}

test('camera bytes remain readable after resetting the file input', async () => {
    const source = fs.readFileSync(path.join(frontendPath, 'app.js'), 'utf8');
    const start = source.indexOf("document.getElementById('camera-input').addEventListener('change'");
    const end = source.indexOf('// Persists a status change', start);
    assert.ok(start >= 0 && end > start);
    let handler;
    let queued;
    let invalidated = false;
    const selectedFile = photoAction().data.photo;
    const readBytes = selectedFile.arrayBuffer.bind(selectedFile);
    selectedFile.arrayBuffer = async () => {
        if (invalidated) throw new Error('Camera file reference expired');
        return readBytes();
    };
    const input = { files: [selectedFile], set value(value) { invalidated = value === ''; } };
    const context = vm.createContext({
        File, Blob, FormData,
        crypto: crypto.webcrypto,
        currentStopId: 42,
        navigator: { onLine: false },
        document: { getElementById() { return { addEventListener(event, listener) { handler = listener; } }; } },
        async enqueueDeliveryPhoto(file, deliveryId, key) { queued = { file, deliveryId, key }; },
        async showDeliveryActions() {},
        alert() {},
        console: { error() {} }
    });
    vm.runInContext(source.slice(start, end), context);
    await handler({ target: input });
    assert.equal(invalidated, true);
    assert.equal(queued.deliveryId, 42);
    assert.ok(queued.key);
    assert.notEqual(queued.file, selectedFile);
    assert.equal(queued.file.type, selectedFile.type);
    assert.deepEqual(Buffer.from(await queued.file.arrayBuffer()), Buffer.from(await readBytes()));
});

test('photo replay preserves bytes, MIME type, filename, and the original key', async () => {
    const action = photoAction();
    const replay = createReplay(action, { ok: true, status: 200 });
    assert.equal((await replay.sync()).sent, 1);
    const request = replay.requests[0];
    const file = request.options.body.get('photo');
    assert.equal(file.type, action.data.photo.type);
    assert.equal(file.name, action.data.photo.name);
    assert.equal(request.options.headers['Idempotency-Key'], action.idempotencyKey);
    assert.equal(request.options.body.get('status'), 'FOTO');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(await action.data.photo.arrayBuffer()));
    assert.equal(replay.removed.length, 1);
});

test('rejected and unreadable photos stay queued with an actionable error', async () => {
    const action = photoAction();
    const replay = createReplay(action, {
        ok: false, status: 400,
        async json() { return { error: 'Unexpected end of form' }; }
    });
    assert.equal((await replay.sync()).state, 'blocked');
    assert.equal(replay.removed.length, 0);
    assert.equal(replay.failures[0].error, 'HTTP 400: Unexpected end of form');
    assert.equal(replay.events.find(event => event.detail.state === 'failed').detail.error,
        'HTTP 400: Unexpected end of form');
    action.data.photo.arrayBuffer = async () => new ArrayBuffer(0);
    const unreadable = createReplay(action, { ok: true, status: 200 });
    assert.equal((await unreadable.sync()).state, 'blocked');
    assert.equal(unreadable.requests.length, 0);
    assert.equal(unreadable.removed.length, 0);
    assert.ok(unreadable.failures[0].error);
});

test('a new sync trigger retries an exhausted photo without an unlimited automatic loop', async () => {
    const action = photoAction(9);
    const success = createReplay(action, { ok: true, status: 200 });
    assert.equal((await success.sync()).sent, 1);
    const failure = createReplay(action, { ok: false, status: 503, async json() { return {}; } });
    assert.equal((await failure.sync()).state, 'retry');
    assert.equal(failure.requests.length, 1);
    assert.equal(failure.removed.length, 0);
    assert.equal(failure.timers.length, 0);
    assert.equal(failure.events.find(event => event.detail.state === 'failed').detail.retrying, false);
});

test('queued signatures are presented locally and release preview URLs after sync', async () => {
    const source = fs.readFileSync(path.join(frontendPath, 'app.js'), 'utf8');
    const start = source.indexOf('let pendingDeliveryActions');
    const end = source.indexOf('// Shows the offline badge', start);
    const actions = [{ id: 'signature', deliveryId: 42, actionType: 'delivery-signature',
        data: { signature: new Blob(['signature'], { type: 'image/png' }) } }];
    const context = vm.createContext({
        Blob, URL, currentDriver: { driver_id: 7 }, currentStops: [],
        OfflineDB: { async getPendingActions() { return actions; }, async getSignatureCache() { return null; } },
        I18n: { translate: value => value }
    });
    vm.runInContext(source.slice(start, end), context);
    const stop = { delivery_id: 42, signature_url: null };
    await context.refreshPendingDeliveryState();
    assert.ok(context.deliveryPresentation(stop).signature_url.startsWith('blob:'));
    assert.equal(stop.signature_url, null);
    actions.length = 0;
    await context.refreshPendingDeliveryState();
    assert.equal(vm.runInContext('pendingSignatureUrls.size', context), 0);
});

test('confirmed signature bytes remain available after their queue item is removed', async () => {
    const action = photoAction();
    action.actionType = 'delivery-signature';
    action.data = { signature: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), routeId: 12 };
    const replay = createReplay(action, { ok: true, status: 200 });
    assert.equal((await replay.sync()).sent, 1);
    assert.equal(replay.removed.length, 1);
    const cached = replay.signatures[0];
    assert.equal(cached.driverId, '7');
    assert.equal(cached.deliveryId, 42);
    assert.equal(cached.sourceUrl, '/api/deliveries/42/signature');
    assert.deepEqual(Buffer.from(await cached.signature.arrayBuffer()), Buffer.from([1, 2, 3, 4]));
});

test('route preparation caches packages once with bounded parallel reads', async () => {
    const source = fs.readFileSync(path.join(frontendPath, 'app.js'), 'utf8');
    const scanner = fs.readFileSync(path.join(frontendPath, 'scanner.js'), 'utf8');
    const cache = new Map();
    let requests = 0;
    let active = 0;
    let maximum = 0;
    let packageStatus = 'VENTER';
    const context = vm.createContext({
        currentDriver: { driver_id: 7 }, navigator: { onLine: true }, console,
        OfflineDB: {
            async getPackages(driverId, id) { return cache.get(String(id)) ?? null; },
            async savePackages(driverId, id, packages) { cache.set(String(id), packages); }
        },
        async fetch(url) {
            requests += 1;
            active += 1;
            maximum = Math.max(maximum, active);
            await Promise.resolve();
            active -= 1;
            const id = Number(url.split('/')[3]);
            return { status: 200, ok: true, async json() { return [{ package_id: id, barcode: `PKG-${id}`, status: packageStatus }]; } };
        }
    });
    const start = source.indexOf('const routePackagePreparation');
    vm.runInContext(source.slice(start, source.indexOf('// Fetches a route', start)), context);
    const stops = Array.from({ length: 6 }, (unused, index) => ({ delivery_id: index + 1, package_count: 1, package_scanned_count: 0 }));
    await Promise.all([context.prepareRoutePackages(7, 12, stops), context.prepareRoutePackages(7, 12, stops)]);
    assert.equal(requests, 6);
    assert.ok(maximum <= 3);
    await context.prepareRoutePackages(7, 12, stops);
    assert.equal(requests, 6);
    stops[0].package_scanned_count = 1;
    packageStatus = 'SCANNED';
    await context.prepareRoutePackages(7, 12, stops);
    assert.equal(requests, 7);
    assert.equal(cache.get('1')[0].status, 'SCANNED');
    context.navigator.onLine = false;
    const readStart = scanner.indexOf('async function getPackages(');
    vm.runInContext(scanner.slice(readStart, scanner.indexOf('// Allows offline manual', readStart)), context);
    assert.equal((await context.getPackages(1))[0].barcode, 'PKG-1');
    assert.equal(requests, 7);
    await assert.rejects(context.getPackages(99), /ikke hentet/);
});

test('offline delivery UI supports packages, signatures, and continued delivery after failed sync', {
    skip: process.env.RUN_BROWSER_TESTS !== '1',
    timeout: 90000
}, async () => {
    const http = require('node:http');
    const { chromium } = require('playwright');
    const stop = {
        route_id: 71, delivery_id: 42, stop_order: 1,
        customer_name: 'Offline UI test', address: 'Testvej 1',
        status: 'VENTER', photo_url: null,
        package_count: 1, package_scanned_count: 1,
        event_count: 0, comment_count: 0
    };
    const secondStop = {
        ...stop, delivery_id: 43, stop_order: 2,
        signature_url: '/api/deliveries/43/signature',
        photo_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII='
    };
    let allowUploads = false;
    let packageFetches = 0;
    const signatureImages = new Map();
    const server = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/')) {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            if (request.method === 'GET' && pathname.endsWith('/signature')) {
                const deliveryId = pathname.includes('/42/') ? 42 : 43;
                const image = signatureImages.get(deliveryId);
                if (!image) {
                    response.statusCode = 404;
                    response.end();
                    return;
                }
                response.setHeader('Content-Type', 'image/png');
                response.setHeader('ETag', `"${crypto.createHash('sha256').update(image).digest('hex')}"`);
                response.end(image);
                return;
            }
            response.setHeader('Content-Type', 'application/json');
            if (pathname === '/api/auth/login') {
                response.end(JSON.stringify({ success: true, driver: { driver_id: 1, name: 'Lars Jensen', language: 'da' } }));
            } else if (pathname === '/api/routes/1') {
                response.end(JSON.stringify([{ route_id: 71, route_date: new Date().toISOString().slice(0, 10), status: 'PLANLAGT' }]));
            } else if (pathname === '/api/routes/71/stops') {
                response.end(JSON.stringify([stop, secondStop]));
            } else if (pathname.endsWith('/packages')) {
                packageFetches += 1;
                const deliveryId = pathname.includes('/42/') ? 42 : 43;
                response.end(JSON.stringify([{ package_id: deliveryId, delivery_id: deliveryId,
                    package_no: 1, barcode: `PKG-${deliveryId}`, status: 'SCANNED' }]));
            } else if (pathname.endsWith('/photo') || pathname.endsWith('/signature')) {
                if (allowUploads) {
                    const target = pathname.includes('/42/') ? stop : secondStop;
                    if (request.headers['content-type']?.startsWith('application/json')) {
                        target.status = JSON.parse(Buffer.concat(chunks).toString()).status;
                    } else if (pathname.endsWith('/signature')) {
                        target.signature_url = `/api/deliveries/${target.delivery_id}/signature`;
                    } else {
                        target.photo_url = secondStop.photo_url;
                    }
                    response.end(JSON.stringify({ success: true }));
                } else {
                    response.statusCode = pathname.includes('/42/') ? 400 : 503;
                    response.end(JSON.stringify({ error: 'Test upload unavailable' }));
                }
            } else {
                response.end(JSON.stringify([]));
            }
            return;
        }
        const filename = path.join(frontendPath, pathname === '/' ? 'index.html' : pathname.slice(1));
        if (!filename.startsWith(frontendPath + path.sep) || !fs.existsSync(filename)) {
            response.statusCode = 404;
            response.end();
            return;
        }
        response.setHeader('Content-Type', filename.endsWith('.js') ? 'application/javascript' :
            filename.endsWith('.css') ? 'text/css' : 'text/html');
        response.end(fs.readFileSync(filename));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({ headless: true });
    try {
        for (const [name, viewport] of [
            ['mobile', { width: 393, height: 852 }],
            ['desktop', { width: 1280, height: 900 }]
        ]) {
            allowUploads = false;
            packageFetches = 0;
            stop.status = 'VENTER';
            stop.photo_url = null;
            stop.signature_url = null;
            secondStop.status = 'VENTER';
            signatureImages.clear();
            signatureImages.set(43, Buffer.from(secondStop.photo_url.split(',')[1], 'base64'));
            const context = await browser.newContext({ viewport });
            await context.route('https://unpkg.com/**', route => route.abort());
            await context.addInitScript(() => {
                window.testAlerts = [];
                window.testSyncFailed = false;
                window.testSyncSucceeded = false;
                window.alert = message => testAlerts.push(message);
                window.addEventListener('offline-sync-state', event => {
                    if (event.detail.state === 'failed') window.testSyncFailed = true;
                    if (event.detail.state === 'synced') window.testSyncSucceeded = true;
                });
                navigator.geolocation.getCurrentPosition = (resolve, reject) => reject({ code: 2 });
            });
            const page = await context.newPage();
            const pageErrors = [];
            page.on('pageerror', error => pageErrors.push(error.message));
            try {
                await page.goto(`http://127.0.0.1:${server.address().port}/upgrade-fixture`, { waitUntil: 'domcontentloaded' });
                await page.evaluate(() => new Promise((resolve, reject) => {
                    const request = indexedDB.open('transport-driver-offline', 3);
                    request.onupgradeneeded = () => {
                        const database = request.result;
                        for (const [name, keyPath] of [
                            ['routeLists', 'driverKey'], ['routeStops', 'routeKey'],
                            ['packageLists', 'deliveryKey'], ['manualPackageChecks', 'deliveryKey']
                        ]) database.createObjectStore(name, { keyPath });
                        const pending = database.createObjectStore('pendingActions', { keyPath: 'id' });
                        pending.createIndex('driverId', 'driverId');
                        pending.createIndex('createdAt', 'createdAt');
                        pending.put({ id: 'upgrade-sentinel', driverId: '99', createdAt: 1 });
                    };
                    request.onsuccess = () => { request.result.close(); resolve(); };
                    request.onerror = () => reject(request.error);
                }));
                await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
                await page.evaluate(async () => {
                    document.getElementById('pinInput').value = 'test-only';
                    await loginDriver();
                    stopLocationUpdates();
                    selectRoute({ route_id: 71, route_date: new Date().toISOString().slice(0, 10) });
                    await loadStops(71);
                    testAlerts.length = 0;
                    await navigator.serviceWorker.ready;
                });
                await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
                assert.equal(await page.evaluate(async () => (await OfflineDB.getPendingActions(99))[0].id), 'upgrade-sentinel');
                assert.equal(await page.evaluate(async () => OfflineDB.getSignatureCache(99, 43)), null);
                assert.equal(packageFetches, 2);
                await page.locator('[data-delivery-id="42"] .btn-detail').click();
                await page.locator('#deliveryDetailView').waitFor({ state: 'visible' });
                await page.locator('#deliveryDetailContainer .btn-complete').click();
                await page.locator('#deliveryActionsView').waitFor({ state: 'visible' });
                await page.evaluate(() => { currentStopId = 42; });
                await context.setOffline(true);
                await page.evaluate(async () => { await showDeliveryDetail(43); });
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .signature-preview');
                    return image?.complete && image.naturalWidth > 0 && image.src.startsWith('blob:');
                });
                assert.equal(await page.evaluate(async () => (await OfflineDB.getPendingActions(1)).length), 0);
                await page.evaluate(async () => { await showDeliveryDetail(42); await showDeliveryActions(42); });
                await page.locator('#deliveryActionsContainer .detail-action-row').nth(0).click();
                await page.locator('#deliveryPackageScanContainer .package-item').waitFor();
                assert.ok((await page.locator('#deliveryPackageScanContainer').textContent()).includes('PKG-42'));
                assert.equal(packageFetches, 2);
                await page.locator('#deliveryPackageScanContainer .event-footer .btn-complete').click();
                await page.locator('#deliveryActionsView').waitFor({ state: 'visible' });
                const encoded = await page.evaluate(() => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 320;
                    canvas.height = 200;
                    const drawing = canvas.getContext('2d');
                    drawing.fillStyle = '#008080';
                    drawing.fillRect(0, 0, 320, 200);
                    return canvas.toDataURL('image/jpeg').split(',')[1];
                });
                await page.locator('#camera-input').setInputFiles({
                    name: 'offline-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(encoded, 'base64')
                });
                await page.locator('#deliveryActionsContainer .detail-action-row').nth(2)
                    .locator('.circle.checked').waitFor();
                assert.equal(await page.locator('#deliveryActionsContainer .btn-complete').isEnabled(), true);
                assert.equal(await page.locator('#deliveryActionsContainer .delivery-sync-marker').count(), 1);
                assert.equal(await page.evaluate(() => testAlerts.length), 0);
                await page.locator('#deliveryActionsContainer .detail-action-row').nth(4).click();
                await page.locator('#deliverySignatureView').waitFor({ state: 'visible' });
                const drawingArea = await page.locator('#signatureCanvas-42').boundingBox();
                await page.mouse.move(drawingArea.x + 15, drawingArea.y + 25);
                await page.mouse.down();
                await page.mouse.move(drawingArea.x + 80, drawingArea.y + 55);
                await page.mouse.move(drawingArea.x + 130, drawingArea.y + 20);
                await page.mouse.up();
                await page.locator('#deliverySignatureContainer .signature-actions .btn-green').click();
                await page.locator('#deliveryActionsView').waitFor({ state: 'visible' });
                await page.locator('#deliveryActionsContainer .detail-action-row').nth(4).locator('.circle.checked').waitFor();
                const originalSignatureBytes = await page.evaluate(async () => {
                    const action = (await OfflineDB.getPendingActions(1)).find(item => item.actionType === 'delivery-signature');
                    return Array.from(new Uint8Array(await action.data.signature.arrayBuffer()));
                });
                assert.equal(await page.evaluate(() => testAlerts.length), 0);
                await page.locator('#deliveryActionsContainer .detail-action-row').nth(4).click();
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliverySignatureContainer .signature-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                assert.ok(await page.evaluate(() => {
                    const image = document.querySelector('#deliverySignatureContainer .signature-preview');
                    const canvas = document.createElement('canvas');
                    canvas.width = image.naturalWidth;
                    canvas.height = image.naturalHeight;
                    const drawing = canvas.getContext('2d');
                    drawing.drawImage(image, 0, 0);
                    return drawing.getImageData(0, 0, canvas.width, canvas.height).data
                        .some((value, index) => index % 4 === 3 && value > 0);
                }));
                if (process.env.UI_SCREENSHOT_DIR) {
                    fs.mkdirSync(process.env.UI_SCREENSHOT_DIR, { recursive: true });
                    await page.screenshot({ path: path.join(process.env.UI_SCREENSHOT_DIR, `${name}-offline-signature.png`), fullPage: true });
                }
                await page.locator('#deliverySignatureContainer .event-footer .btn-back').click();
                await page.locator('#deliveryActionsView').waitFor({ state: 'visible' });
                if (process.env.UI_SCREENSHOT_DIR) {
                    fs.mkdirSync(process.env.UI_SCREENSHOT_DIR, { recursive: true });
                    await page.screenshot({ path: path.join(process.env.UI_SCREENSHOT_DIR, `${name}-offline-checklist.png`), fullPage: true });
                }
                await page.locator('#deliveryActionsContainer .btn-back').click();
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .photo-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                assert.equal(await page.locator('#deliveryDetailContainer .photo-preview').getAttribute('src').then(source => source.startsWith('blob:')), true);
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .signature-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                assert.equal(await page.locator('#deliveryDetailContainer .signature-preview').getAttribute('src').then(source => source.startsWith('blob:')), true);
                if (process.env.UI_SCREENSHOT_DIR) {
                    await page.screenshot({ path: path.join(process.env.UI_SCREENSHOT_DIR, `${name}-offline-preview.png`), fullPage: true });
                }
                await page.evaluate(async () => { await showDeliveryActions(42); });
                await page.locator('#deliveryActionsContainer .btn-complete').click();
                await page.locator('#stopsView').waitFor({ state: 'visible' });
                assert.equal(await page.locator('[data-delivery-id="42"]').getAttribute('class').then(value => value.includes('stop-completed')), true);
                assert.equal(await page.locator('[data-delivery-id="42"] .delivery-sync-marker').count(), 1);
                const beforeOpen = await page.evaluate(async () => (await OfflineDB.getPendingActions(1)).map(action => ({
                    id: action.id, type: action.actionType, status: action.data.status
                })));
                await page.locator('[data-delivery-id="42"] .btn-reset').click();
                await page.locator('#deliveryDetailView').waitFor({ state: 'visible' });
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .photo-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                assert.equal(await page.locator('#deliveryDetailContainer .card.stop-completed').count(), 1);
                assert.deepEqual(await page.evaluate(async () => (await OfflineDB.getPendingActions(1)).map(action => ({
                    id: action.id, type: action.actionType, status: action.data.status
                }))), beforeOpen);
                await page.locator('#deliveryDetailContainer .btn-back').click();
                await page.locator('#stopsView').waitFor({ state: 'visible' });
                await context.setOffline(false);
                await page.waitForFunction(() => testSyncFailed);
                assert.equal(await page.locator('#connectivityStatus').isVisible(), false);
                await page.locator('[data-delivery-id="43"] .btn-detail').click();
                await page.locator('#deliveryDetailView').waitFor({ state: 'visible' });
                await page.locator('#deliveryDetailContainer .btn-complete').click();
                await page.locator('#deliveryActionsView').waitFor({ state: 'visible' });
                await page.locator('#deliveryActionsContainer .btn-complete').click();
                await page.locator('#stopsView').waitFor({ state: 'visible' });
                assert.equal(await page.locator('[data-delivery-id="43"]').getAttribute('class').then(value => value.includes('stop-completed')), true);
                assert.equal(await page.locator('[data-delivery-id="43"] .delivery-sync-marker').count(), 1);
                const pending = await page.evaluate(async () => (await OfflineDB.getPendingActions(1))
                    .map(action => ({ id: action.id, type: action.actionType, delivery: action.deliveryId })));
                assert.equal(pending.length, 4);
                assert.equal(await page.evaluate(() => testAlerts.length), 0);
                await context.setOffline(true);
                await page.reload({ waitUntil: 'load' });
                await page.locator('[data-delivery-id="42"] .delivery-sync-marker').waitFor();
                const restored = await page.evaluate(async () => (await OfflineDB.getPendingActions(1))
                    .map(action => ({ id: action.id, type: action.actionType, delivery: action.deliveryId })));
                assert.deepEqual(restored, pending);
                await page.evaluate(async () => { await showDeliveryDetail(42); });
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .photo-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .signature-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                signatureImages.set(42, Buffer.from(originalSignatureBytes));
                allowUploads = true;
                await context.setOffline(false);
                await page.waitForFunction(() => testSyncSucceeded);
                await page.waitForFunction(() => !document.querySelector('#deliveryDetailContainer .delivery-sync-marker'));
                assert.equal(await page.locator('#deliveryDetailView').isVisible(), true);
                assert.equal(await page.locator('#deliveryDetailContainer .photo-preview').getAttribute('src').then(source => source.startsWith('blob:')), false);
                assert.equal(await page.evaluate(() => pendingPhotoUrls.size), 0);
                assert.equal(await page.evaluate(() => pendingSignatureUrls.size), 0);
                assert.equal(await page.evaluate(async () => (await OfflineDB.getPendingActions(1)).length), 0);
                assert.deepEqual(await page.evaluate(async () => {
                    const cached = await OfflineDB.getSignatureCache(1, 42);
                    return Array.from(new Uint8Array(await cached.signature.arrayBuffer()));
                }), originalSignatureBytes);
                await page.evaluate(async () => { await showStopsList(); });
                const confirmedStatus = stop.status;
                const confirmedPhoto = stop.photo_url;
                let writesDuringOpen = 0;
                const trackWrites = request => {
                    if (request.method() !== 'GET') writesDuringOpen += 1;
                };
                page.on('request', trackWrites);
                await page.locator('[data-delivery-id="42"] .btn-reset').click();
                await page.locator('#deliveryDetailView').waitFor({ state: 'visible' });
                page.off('request', trackWrites);
                assert.equal(writesDuringOpen, 0);
                assert.equal(stop.status, confirmedStatus);
                assert.equal(stop.photo_url, confirmedPhoto);
                assert.equal(await page.evaluate(async () => (await OfflineDB.getPendingActions(1)).length), 0);
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .photo-preview');
                    return image?.complete && image.naturalWidth > 0;
                });
                await context.setOffline(true);
                await page.reload({ waitUntil: 'load' });
                await page.locator('[data-delivery-id="42"]').waitFor();
                await page.evaluate(async () => { await showDeliveryDetail(42); });
                await page.waitForFunction(() => {
                    const image = document.querySelector('#deliveryDetailContainer .signature-preview');
                    return image?.complete && image.naturalWidth > 0 && image.src.startsWith('blob:');
                });
                assert.equal(await page.locator('#deliveryDetailContainer .delivery-sync-marker').count(), 0);
                assert.equal(await page.evaluate(async () => (await OfflineDB.getPendingActions(1)).length), 0);
                if (process.env.UI_SCREENSHOT_DIR) {
                    await page.screenshot({ path: path.join(process.env.UI_SCREENSHOT_DIR, `${name}-synced-signature-offline.png`), fullPage: true });
                }
                assert.deepEqual(pageErrors, []);
            } finally {
                await context.close();
            }
        }
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});