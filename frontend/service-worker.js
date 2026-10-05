/*
 * Driver application shell cache.
 *
 * Precaches the versioned HTML, styles, and scripts so the driver interface can
 * open again without a network connection. Serves same-origin GET assets from
 * cache first and removes older shell caches when a new version becomes active.
 * API requests, non-GET requests, and cross-origin traffic remain network-only.
 * Business data and queued writes belong to offline-db.js and sync-manager.js;
 * this worker never invents successful API responses or replays delivery actions.
 */
const CACHE_NAME = 'transport-driver-shell-v21';
const APP_SHELL_URLS = [
    '/',
    '/index.html',
    '/styles.css?v=delivery-events-7',
    '/i18n.js?v=frontend-i18n-11',
    '/offline-db.js?v=offline-db-5',
    '/state.js?v=frontend-state-1',
    '/location.js?v=frontend-location-3',
    '/sync-manager.js?v=sync-manager-9',
    '/app.js?v=delivery-events-29',
    '/scanner.js?v=frontend-scanner-6'
];

// Preloads the versioned driver shell before this worker becomes active.
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_SHELL_URLS))
            .then(() => self.skipWaiting())
    );
});

// Removes older app-shell caches and takes control of existing same-origin tabs.
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(cacheNames => Promise.all(
                cacheNames
                    .filter(cacheName => cacheName.startsWith('transport-driver-shell-') && cacheName !== CACHE_NAME)
                    .map(cacheName => caches.delete(cacheName))
            ))
            .then(() => self.clients.claim())
    );
});

// Serves same-origin GET assets from cache first while leaving API writes untouched.
self.addEventListener('fetch', event => {
    const request = event.request;
    const requestUrl = new URL(request.url);

    if (request.method !== 'GET' || requestUrl.origin !== self.location.origin || requestUrl.pathname.startsWith('/api/')) {
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedResponse = await cache.match(request);
        if (cachedResponse) return cachedResponse;

        try {
            const response = await fetch(request);
            if (response.ok) {
                await cache.put(request, response.clone());
            }
            return response;
        } catch (error) {
            const fallbackResponse = request.mode === 'navigate'
                ? await cache.match('/index.html')
                : null;
            return fallbackResponse || Response.error();
        }
    })());
});
