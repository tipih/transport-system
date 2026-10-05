# Transport Chauffør App

A mobile-friendly transport and delivery application for drivers. Drivers can log in, select an assigned route, view delivery stops, navigate to customers, contact customers, upload delivery photos, and mark deliveries as completed.

## Architecture

The project consists of three Docker services:

- **database**: PostgreSQL 16 database.
- **backend**: Node.js and Express API on port `3000`.
- **frontend**: Nginx serving the single-page driver application and acting as the public HTTPS gateway.

Request flow:

```text
Driver browser
    |
  | HTTP :80 or HTTPS :443
    v
Nginx frontend container
  |-- HTTP :80 ------> redirect to HTTPS
  |-- HTTPS :443 ----> serve frontend and proxy requests
  |                     |-- static files: HTML, CSS, and JavaScript
  |                     |-- /api/* ------> Express backend :3000
    |
    v
PostgreSQL database
```

Nginx serves the single-page application and proxies same-origin `/api/` requests
to Express. Delivery media is not exposed as static `/uploads/` content; it is
retrieved through session-protected API routes. The frontend container is built
from `nginx:alpine`; it does not run application logic or connect directly to
PostgreSQL. In this simulation Compose also publishes backend port `3000` on
loopback and the configured LAN address for development/debugging. Do not expose
that port to the public internet; production should reach the application through
the production frontend's HTTPS reverse proxy.

Related documentation: [architecture/security briefing](docs/architecture-security-briefing.html),
[production integration and security checklist](docs/production-readiness-security.md), and
[iPhone API contract inventory](docs/iphone-api-contract.md).

## Requirements

- Docker
- Docker Compose
- A browser with JavaScript enabled
- Browser geolocation permission for driver position reporting

## Start the application

From the repository root:

```bash
docker compose up -d --build
```

Check service status:

```bash
docker compose ps
```

The application is available at:

- HTTP: `http://localhost` or the configured domain
- HTTPS: `https://localhost` or the configured domain
- Backend health: `http://localhost:3000/api/health`

HTTP redirects to HTTPS when Nginx is configured with TLS certificates.

## Quick terminal commands

Each command below is a single line and can be run from the repository root:

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
curl http://localhost:3000/api/health
docker compose exec frontend nginx -t
bash scripts/backup.sh ./backups
docker compose exec database psql -U transport_user -d transport_test_db -c "SELECT audit_id,delivery_id,driver_id,action,created_at FROM delivery_audit_log ORDER BY created_at DESC LIMIT 50;"
docker compose exec -T database psql -U transport_user -d transport_test_db < backend/migrations/001_delivery_tracking_tokens.sql
docker compose exec -T database psql -U transport_user -d transport_test_db < backend/migrations/002_delivery_audit_log.sql
docker compose exec -T database psql -U transport_user -d transport_test_db < backend/migrations/003_driver_profile.sql
docker compose exec -T database psql -U transport_user -d transport_test_db < backend/migrations/004_driver_language_preference.sql
docker compose exec -T database psql -U transport_user -d transport_test_db < backend/migrations/005_delivery_idempotency_keys.sql
docker compose exec -T database psql -U transport_user -d transport_test_db < backend/migrations/006_driver_location_idempotency.sql
docker ps -q --filter ancestor=node:20-alpine | xargs -r docker stop
docker compose down
```

Run the gradual read-only load test as one command:

```bash
docker run --rm --network host -v "$PWD":/workspace -w /workspace node:20-alpine node scripts/ramp-load-test.js --url http://localhost:3000/api/health --start-rps 0.2 --step-rps 0.2 --stage-seconds 30 --max-rps 1 --duration 180
```

## Stop the application

```bash
docker compose down
```

This stops and removes the containers but preserves named Docker volumes. The PostgreSQL data volume is named `transport-system_pgdata` by default.

To also remove the database volume and start with an empty database:

```bash
docker compose down -v
docker compose up -d --build
```

Do this only when the existing database data is no longer needed.

## Driver login

The development driver accounts are seeded by `init.sql`:

| Driver | ID | Development PIN |
|---|---:|---:|
| Lars Jensen | 1 | 1234 |
| Mette Hansen | 2 | 2345 |
| Anders Nielsen | 3 | 3456 |

These values are development credentials only. Replace them and use a managed
secret source before any production deployment.

## Frontend structure

The frontend remains a single-page application, but its responsibilities are separated into files:

- `frontend/index.html`: application markup and the login, route, and stop containers.
- `frontend/styles.css`: layout, responsive styling, route cards, stop cards, buttons, and BFT-style branding.
- `frontend/app.js`: application bootstrap, cookie-based authentication, route/history/pick-list views, delivery rendering, navigation, comments, simulated SMS, uploads, and delivery actions.
- `frontend/state.js`: non-secret browser state for the driver display, active route, and scanners. The session credential is not stored in browser storage.
- `frontend/location.js`: browser geolocation, periodic reporting, and driver-scoped offline queueing of timestamped samples.
- `frontend/scanner.js`: barcode loading, manual checks, camera scanning, package validation, and delivery completion (`completeDeliveryFromDetail`).
- `frontend/offline-db.js`: driver-scoped IndexedDB storage for cached routes/stops/packages and pending action payloads.
- `frontend/sync-manager.js`: sequential, idempotent replay of queued photos, signatures, package scans, fixed events, comments, delivery status, and location samples after connectivity returns.
- `frontend/service-worker.js`: cache-first app-shell delivery with API requests kept network-only.

`index.html` loads `app.js` before `scanner.js` (both `defer`). Because classic
scripts share one global scope, a function defined in both files would let
`scanner.js`'s copy silently win. Package scanning and completion logic must
live only in `scanner.js`; `app.js` must not redefine those function names.
- `frontend/track.html`, `frontend/track.css`, and `frontend/track.js`: the token-only customer tracking page.
- `frontend/monitor.html`, `frontend/monitor.css`, and `frontend/monitor.js`: the token-protected operations monitor.
- `frontend/nginx.conf`: HTTP redirect, HTTPS/TLS configuration, static file serving, same-origin API proxying, cache-control (`no-cache, must-revalidate` on all responses so driver devices always get the latest deploy), and an explicit UTF-8 charset for `text/css`/JavaScript responses. Protected media is served through API routes, not a static upload path.
- `frontend/Dockerfile`: packages the frontend files into an Nginx image.

The app is intentionally kept as vanilla HTML, CSS, and JavaScript. This avoids a build-toolchain dependency while the number of views is still small.
The backend issues an eight-hour server-side session at login and sets it only in
a `Secure; HttpOnly; SameSite=Lax` cookie. The login response does not expose the
session token to JavaScript; the frontend stores only the driver's display data
and selected route in `localStorage`. Sessions are currently held in backend
memory, so restarts log drivers out and multiple backend replicas are not
supported without a shared session store. Delivery photos and signatures are
served through session-protected API endpoints; direct `/uploads/` access is
disabled.

Sensitive delivery actions are written to the internal `delivery_audit_log` table,
including package scans, delivery status changes, uploads, and protected media
views. The audit log has no public API endpoint.

## Offline support architecture

Offline support is intentionally incremental. The current implementation caches
the driver app shell, route/stop/package read data, manual package checks, and
photo/signature/package-scan actions, delivery completion/reset, and timestamped
location samples. Offline barcodes must match the cached package list before
queueing. Comments and fixed events are queued as text. A manual package check
records its intent but is non-authoritative until the server accepts the scan.

### Service Worker boundary

`frontend/service-worker.js` owns the browser cache named
`transport-driver-shell-vN`. Installation precaches the driver app shell: the
root/index page, styles, language module, offline database, state, location,
sync manager, app coordinator, and scanner scripts. Activation deletes only
older caches using the same `transport-driver-shell-` prefix and claims existing
clients. The worker uses cache-first behavior for same-origin `GET` assets and
falls back to cached `index.html` for navigation when the network fails.

The worker deliberately does not intercept `/api/` requests, cross-origin
requests, or non-GET requests. It never fabricates a successful API response.
API state is cached explicitly by the app in IndexedDB, and writes are either
sent to the server or kept in the pending-action queue.

### IndexedDB schema and functions

`frontend/offline-db.js` exposes `window.OfflineDB`. The database name is
`transport-driver-offline`; the current schema version is `4`. Its object stores
and keys are:

| Store | Key/index | Data and purpose |
|---|---|---|
| `routeLists` | `driverKey` | Last route-stop response, scoped to one driver. |
| `routeStops` | `routeKey` (`driverId:routeId`) | Last stop list for a driver's route. |
| `packageLists` | `deliveryKey` (`driverId:deliveryId`) | Last package list for a delivery. |
| `manualPackageChecks` | `deliveryKey` | Package IDs manually checked while offline. |
| `deliverySignatures` | `deliveryKey` (`driverId:deliveryId`) | Confirmed signature PNG Blob, source URL, ETag, cache ID, and timestamp; retained after sync. |
| `pendingActions` | `id`; indexes `driverId`, `createdAt` | Pending writes, including Blob payloads and retry metadata. |

The module's public functions are:

- `saveRoutes(driverId, routes)` / `getRoutes(driverId)`: write/read the driver's route list.
- `saveStops(driverId, routeId, stops)` / `getStops(driverId, routeId)`: write/read route stops.
- `savePackages(driverId, deliveryId, packages)` / `getPackages(driverId, deliveryId)`: write/read one delivery's cached packages.
- `saveSignatureCache` / `getSignatureCache`: write/read confirmed signature bytes independently of the pending queue.
- `saveManualCheck`, `getManualChecks`, `clearManualCheck`, `clearManualChecks`: persist or remove local package-check state.
- `enqueueAction(action)` / `getPendingActions(driverId)`: persist and chronologically list writes for one driver.
- `removePendingAction(driverId, actionId)`: remove only when the record belongs to that driver.
- `incrementPendingActionRetry(driverId, actionId, error)`: increment retry metadata and retain a short last-error string.

Pending-action records contain `id`, `driverId`, optional `deliveryId`,
`actionType`, `idempotencyKey`, structured `data`, `createdAt`, `retries`, and
`lastError`. A queued photo/signature stores its Blob in `data.photo` or
`data.signature`; a package scan stores its cached barcode, package ID, route ID,
and manual-registration flag; queued event/comment actions store selected event
or comment text. Manual checks are display state only until the API
confirms the scan. Driver-scoped keys prevent accidental cross-driver reads
through this API, but IndexedDB is not encrypted and this is not an OS-level
security boundary. Device/browser profile access can expose cached customer
and image data; use managed devices and clear browser data according to the
organization's retention policy.

### Read fallback and write synchronization

Route, stop, and package `GET` calls try the server first and refresh IndexedDB
on success. On network failure or an HTTP 5xx, the app may read that driver's
cached data. A `401` never falls back to stale data; it expires the driver
session. Route/package ownership checks remain server-side whenever online.

`frontend/sync-manager.js` currently supports `delivery-photo`,
`delivery-signature`, `package-scan`, `delivery-event`, and
`delivery-comment`, `delivery-status`, and `driver-location` records.
It starts after authenticated app startup and on the browser's `online` event,
processes supported actions in queue order. Media actions use multipart `photo`
plus `status=FOTO` or multipart `signature`; package scans send the cached barcode,
route ID, and manual-registration flag as JSON; events/comments send their text as
JSON. Status actions send `LEVERET` or `VENTER`; location actions send the original
coordinates, accuracy, route, and `recorded_at`. All use the record's `Idempotency-Key`. A queue entry is deleted only after
the endpoint's success status (`2xx` for media/scans and `201` for text actions).
A `401` keeps the record and
returns to login; other permanent 4xx responses keep it and stop the current pass. Network errors,
408, 429, and 5xx responses retain the record, store retry metadata, and retry
with exponential delays capped at 30 seconds and five automatic retries. If a
pass fails, already-confirmed media actions stay removed and later actions remain in
IndexedDB. Unsupported action types stop the pass and remain queued.

Camera photos are copied to an independent File before resetting the camera input;
media replay reads the queued bytes into a fresh Blob before building multipart
data. Unreadable or rejected uploads remain queued with concrete error metadata.
A new reconnect/startup trigger may retry an exhausted photo record, without
extending the automatic retry loop. The original key and bytes are preserved.
The user confirmed photo synchronization and server-image persistence after an
online reload on 2026-10-05. Focused regressions can be run with:

```bash
docker run --rm -v "$PWD:/workspace:ro" node:20-alpine node --test /workspace/scripts/test-offline-photo.js
```

Driver views overlay pending records on server/cached stops without altering the
stored server rows. A captured local photo or signature immediately checks its action and
can be previewed from its IndexedDB Blob, including after offline reload. Locally
scanned packages and the local photo permit completion; queued completion/reset is
shown locally with a small `!` on the affected delivery until all its actions sync.
Rejected photo/status requests remain queued instead of blocking the workflow.
Sync failures do not display a global error banner or move the driver to another
delivery. Photo capture uses no offline confirmation popup. Authentication checks
and server-side ownership rules are unchanged; no queued data is automatically discarded.

On the stop list, the completed-delivery button only opens the delivery detail;
it does not reset status or remove the photo. Explicit reset inside the delivery
detail remains a separate action.

Opening a route online now prepares its delivery package caches before displaying
the stop list. Preparation reuses valid cached lists, refreshes changed package/scan
counts, shares concurrent preparation passes, and runs at most three parallel
package requests. Package scanning reads the cache directly while offline; missing
data shows a specific offline-preparation message. Open the route online and let
the stop list load before enabling airplane mode. Downloading all assigned routes
immediately after login and offline support for the separate route-wide pick-list
workflow remain outside this change.

Signature bytes now remain in the separate driver-scoped cache after successful
direct uploads or queued replay. Existing protected server signatures are also
downloaded during online route loading; matching ETags avoid unnecessary cache
rewrites. Offline views therefore use a local Blob even when the pending queue is
empty, not a server URL that needs connectivity. The version-3 to version-4 upgrade
adds the signature store without deleting pending actions or existing caches.
Confirmed signatures remain until overwritten or browser storage is cleared;
device retention policy must cover this data. Browser regression tests verify
existing server signatures offline and sync followed by offline reload, with exact
PNG-byte preservation and upgrade-sentinel preservation.

Optional browser regressions cover mobile/desktop previews, failure recovery,
continued delivery, queue persistence, and marker removal after successful sync:

```bash
docker run --rm -v "$PWD:/workspace:ro" -e RUN_BROWSER_TESTS=1 mcr.microsoft.com/playwright:v1.51.1-noble sh -c 'npm install --prefix /tmp/ui-test playwright@1.51.1 && NODE_PATH=/tmp/ui-test/node_modules node --test /workspace/scripts/test-offline-photo.js'
```

The photo/status, signature, package-scan, event, and comment endpoints reserve keys by
`(driver_id, idempotency_key)` in `delivery_idempotency_keys`. Request fingerprints
bind media action type, delivery ID, and uploaded file's SHA-256 hash; photo/status
also binds status. Scan fingerprints bind delivery/route IDs, barcode, and the
manual-registration flag; event/comment fingerprints bind delivery ID and text.
Each data write and replayable response share one transaction. Actions that
update delivery/package state also commit audit effects atomically; photo/status
additionally recalculates route status and revokes tracking when required. The same key and payload replays the
stored response; the same key with another payload returns `409`. Apply
`backend/migrations/005_delivery_idempotency_keys.sql` before deploying these
endpoints or enabling queued replay. The migration is additive and is not applied
automatically by the backend container.

The photo, signature, package-scan, event, and comment endpoints were
integration-tested against a disposable PostgreSQL database with migration 005
applied. Same-key requests replayed the original response; changed payloads
returned 409. Media retries produced one audit row and one file; package scans
preserved manual intent; comments/events derived author identity from the session.
Anonymous reads returned 401 and cross-driver reads returned 403. These isolated
endpoint tests were followed by the deployed test-backend acceptance test below.

Location writes require a driver session and derive driver identity from it, not
from body fields. A supplied route must belong to that driver. Each sample keeps
its original capture timestamp and UUID across retries. Migration
`backend/migrations/006_driver_location_idempotency.sql` adds location key/hash
columns and a partial unique driver/key index. Same-key identical requests return
the original location (`200` replay, `201` insert); changed payloads return `409`.
Older queued points do not replace the newest position because latest reads order
by capture time. Traccar ingestion remains separate and unchanged.

Focused location tests passed against disposable PostgreSQL: session identity,
route ownership, capture timestamp, replay/conflicts, concurrent deduplication,
input validation, and protected/latest reads. A browser test confirmed actual
IndexedDB persistence across reload, driver isolation, and same-key/timestamp
replay before deletion. Failure-path checks retained points on 401/409/500 and
invalid success responses.

On 2026-10-03, migrations 005/006 were applied atomically to the active
`transport_test_db` after a verified database/uploads backup, and backend/frontend
were deployed. An isolated browser context over `https://rahrnet.duckdns.org/`
queued eight actions through the app's handlers: barcode/manual package scans,
event, comment, photo, signature, delivery status, and location. All survived a
real offline reload, synced automatically on reconnect, and replayed with their
original keys without duplicate database effects. Offline reset followed by
completion also passed with a deliberately frozen clock.

That acceptance test exposed equal-millisecond queue ordering: IndexedDB's UUID
order could reverse two status actions. `enqueueAction` now assigns strictly
increasing per-driver `createdAt` values inside the same write transaction.
The original GPS capture timestamp is unchanged. Regression checks covered equal
timestamps, reversed UUID order, concurrent transactions, and reload persistence.
The frontend shell cache is version 16. Dedicated test records/uploads were
removed; original counts remain 3 drivers, 30 routes, 900 stops, and 2700 packages.
Phone/device acceptance and native background GPS behavior remain separate checks.

## System monitoring

The internal monitor is available at `/monitor.html`. It reports backend CPU and
RAM usage, free space on the upload volume, PostgreSQL database size, active
database connections, and backend process uptime. The dashboard refreshes every
10 seconds.

Set a private monitor token before starting the services:

```bash
cp .env.example .env
# Edit .env and replace the example values.
docker compose up -d --build
```

Open `https://localhost/monitor.html` and enter the same token. The development
Compose default is `change-me-monitor-token`; replace it before production.
Database and monitor settings are read from `.env`, which is ignored by Git.
Demo driver PIN hashes are seeded in `init.sql`; they are not production
credentials. The metrics endpoint rejects requests without `X-Monitor-Token`.

### Gradual load test

The repository includes a conservative read-only ramp test for checking how the
backend behaves as request load increases. It starts at 1 request per second and
adds 1 request per second every 30 seconds, up to 10 requests per second:

```bash
docker run --rm --network host \
  -v "$PWD":/workspace \
  -w /workspace \
  node:20-alpine \
  node scripts/ramp-load-test.js
```

Use a different read-only endpoint or ramp settings when needed:

```bash
docker run --rm --network host \
  -v "$PWD":/workspace \
  -w /workspace \
  node:20-alpine \
  node scripts/ramp-load-test.js \
  --url http://localhost:3000/api/health \
  --start-rps 1 \
  --step-rps 2 \
  --stage-seconds 30 \
  --max-rps 20 \
  --duration 300
```

Run this from a trusted machine and only against endpoints that are safe to call
repeatedly. The script uses `GET` requests only and does not test delivery writes.

### Backups

Create a compressed PostgreSQL backup and a compressed upload-volume backup:

```bash
bash scripts/backup.sh ./backups
```

The script creates two archives and a SHA-256 checksum file. Keep the `backups/`
directory outside Git and copy it to separate storage. Test restoration regularly;
a backup that has never been restored is not yet verified.

## Customer tracking

The driver can use **Kopiér tracking-link** from a delivery detail view. The backend
creates a cryptographically random bearer token and returns a link to `track.html`.
The customer page requires no login and requests only the latest coordinates for
that token. It does not receive the driver's name, customer details, address, route
data, or delivery contents.

Tracking links are rejected after a delivery is completed or canceled. Issuing a
new link rotates the previous token. The public page polls approximately every 30
seconds and shows a generic status while no location has been received yet.

For existing installations, apply the tracking-token migration once:

```bash
docker compose exec -T database psql \
  -U transport_user \
  -d transport_test_db \
  < backend/migrations/001_delivery_tracking_tokens.sql
```

## Backend structure

The backend is split into small CommonJS modules:

- `backend/server.js`: Express bootstrap, middleware, route registration, error handling, and graceful shutdown.
- `backend/db.js`: PostgreSQL connection pool.
- `backend/routes/auth.js`: driver login endpoint, validates PIN against the bcrypt `password_hash` stored in the `drivers` table.
- `backend/middleware/driverSession.js`: validates server-issued driver sessions.
- `backend/routes/health.js`: healthcheck endpoint.
- `backend/routes/locations.js`: driver location endpoints.
- `backend/routes/routes.js`: route listing endpoints.
- `backend/routes/deliveries.js`: stop loading, SMS logging, photo upload, and delivery status endpoints.
- `backend/services/routeStatus.js`: route status calculation based on delivery progress.
- `backend/utils/ids.js`: shared ID parsing helper.
- `backend/utils/uploads.js`: upload directory, Multer setup, and failed-upload cleanup.

## Driver workflow

1. Select a driver and enter the PIN.
2. The frontend calls the login endpoint.
3. The driver selects a route.
4. The app loads the route's delivery stops.
5. The driver can:
   - Open Google Maps navigation for the stop address.
   - Call the customer using the phone number stored on the stop.
   - Log an SMS contact attempt.
   - Upload a delivery photo.
   - Mark a delivery as delivered without a photo.
   - Reset a mistaken delivery completion back to `VENTER`.
6. The browser periodically sends the driver's geolocation to the backend.

## API endpoints

### iPhone client network-operation inventory

The iPhone source makes 21 unique BFT method/path calls plus one external SMS
provider call: 22 network operations, not 22 local Express routes. This is a
client-observed contract, not proof that production implements the same
authorization or response behavior. The simulator's local implementation
status is shown for orientation; field-level request/response details and
uncertainties remain in [`docs/iphone-api-contract.md`](docs/iphone-api-contract.md).

| # | Method and path observed in iPhone client | Local simulator status |
|---:|---|---|
| 1 | `GET User/SignIn` | Replaced by secure `POST /api/auth/login`; legacy path not implemented. |
| 2 | `GET Rute/Get` | Implemented as session-owned `GET /api/Rute/Get`. |
| 3 | `GET Rute/GetComments` | Implemented as session-owned route comment read. |
| 4 | `GET Pause/Get` | Not implemented; pause persistence remains open. |
| 5 | `POST Pause/Save` | Not implemented; pause persistence remains open. |
| 6 | `POST Rute/WriteComment` | Implemented with session-derived author and ownership checks. |
| 7 | `GET historicroute/GetHistoricRoutes` | Implemented with session and driver ownership. |
| 8 | `GET historicroute/GetHistoricRouteDetails` | Implemented with session and driver ownership. |
| 9 | `POST DeliveryHeader/UpdateHubAndRemark` | Implemented; simulator accepts synthetic hub statuses 61/62. |
| 10 | `GET delivery/getdelivery` | Implemented as package-ID lookup. |
| 11 | `GET DeliveryHeader/GetHeaderFromPakkeId` | Implemented from existing data/audit values. |
| 12 | `GET v1/deliverystatus/get` | Implemented with synthetic simulator statuses 101–106. |
| 13 | `POST Pakke/UploadFile/` | Implemented for one validated, protected photo/signature upload. |
| 14 | `POST v1/pakkestatus/insert` | Implemented with package ownership and simulator status policy. |
| 15 | `PUT Delivery/Update/` | Implemented; measurements are stored in audit metadata. |
| 16 | `GET v2/plukliste/get` | Implemented for the route-wide package list. |
| 17 | `GET v2/plukliste/updateshowdetails` | Implemented; state is recorded in audit metadata. |
| 18 | `GET v2/plukliste/close` | Implemented as an audit-backed route close. |
| 19 | `GET v2/plukliste/getleveringsstatus` | Implemented; returns the simulator close state. |
| 20 | `POST DeliveryHeader/SendSMSAndUpdate` | Audit-only stub; it does not contact an SMS provider. |
| 21 | `GET DeliveryHeader/UpdateAdviseringTime` | Audit-only stub. |
| 22 | `GET https://www.cpsms.dk/sms/` | External provider operation; never called by the simulator. |

### Health

`GET /api/health`

Returns backend and database health information.

### Authentication

`POST /api/auth/login`

Request JSON:

```json
{
  "driver_id": 1,
  "pin": "1234",
  "language": "sv"
}
```

Returns the authenticated driver's ID and name and sets an opaque session in a
`Secure; HttpOnly; SameSite=Lax` cookie. It does not return a bearer token in
JSON. The driver's saved language is returned with the driver record. A supported
`language` value (`da`, `sv`, `pl`, or `ar`) may be included to update that preference
at login. Browser sessions are invalidated if the in-memory backend restarts.

`PATCH /api/auth/language`

Requires the authenticated driver's session and saves a supported language
preference for that driver.

`POST /api/auth/logout`

Invalidates the session identified by the cookie (or a Bearer token for
non-browser API clients) and clears the cookie.

### Locations

`POST /api/locations`

Request JSON:

```json
{
  "route_id": 1,
  "latitude": 55.6419,
  "longitude": 12.0803,
  "accuracy_m": 15,
  "recorded_at": "2026-10-03T10:00:00.000Z"
}
```

The frontend sends a location when the app starts, when the route changes, when the page becomes visible again, and approximately every two minutes.

Requires a valid driver session. The backend ignores any body `driver_id` and
checks route ownership. Offline samples use a UUID `Idempotency-Key` header and
must include `recorded_at`; requests without a key may omit the timestamp and
use server time. Coordinates must be JSON numbers. Network/transient server
failures queue the original point; permanent errors are not reported as success.

`GET /api/locations/driver/:driverId/latest`

Requires that driver's session (`401` without a session, `403` for another driver).
Returns the latest GPS position by capture timestamp, not insertion order. If no
position has been recorded yet, the backend returns `404`.

### Routes

`GET /api/routes/:driverId`

Requires a valid session whose driver ID matches `:driverId`. Returns routes
assigned to that driver. Route status is calculated from delivery progress:

- `PLANLAGT`: no deliveries completed and no other started status overrides it.
- `I GANG`: at least one but not all stops are delivered.
- `AFSLUTTET`: all stops are delivered.

The backend also supports the compatibility endpoint `GET /api/routes/driver/:driverId`.

The HTML route overview currently uses the iPhone-shaped `GET /api/Rute/Get`
response. It returns route-stop rows for the authenticated driver and uses the
same effective route-status calculation.

### Stops

`GET /api/routes/:routeId/stops`

Returns stops containing:

- Delivery ID and stop order
- Customer name and phone number
- Address, postal code, and city
- Package count, weight, and volume
- Contents and estimated arrival
- Delivery status and optional photo URL

### SMS logging

`POST /api/deliveries/:deliveryId/sms`

This is currently a placeholder endpoint. It does not send an SMS. It writes
the contact attempt to the backend log and returns success.

Request JSON:

```json
{
  "message": "Chaufføren forsøger at kontakte kunden"
}
```

No real SMS provider is connected in the simulation. The iPhone-compatible
`POST /api/DeliveryHeader/SendSMSAndUpdate` and
`GET /api/DeliveryHeader/UpdateAdviseringTime` are audit-only stubs and never
send external requests.

### Delivery events

`GET /api/deliveries/:deliveryId/events`

Returns all saved events for one delivery stop, newest first.

`POST /api/deliveries/:deliveryId/events`

Stores a new event for one delivery stop.

Request JSON:

```json
{
  "event_text": "Kunden var ikke hjemme"
}
```

Events belong to the selected delivery through `delivery_id`, so each stop has
its own event history.

Both routes require the driver session and verify delivery ownership. POST
derives the author from the session and accepts an optional `Idempotency-Key`;
the same key/text replays the original 201 response, while reusing the key with
different event text returns `409`.

### Delivery comments

`GET /api/deliveries/:deliveryId/comments`

Returns all saved comments for one delivery stop, newest first.

`POST /api/deliveries/:deliveryId/comments`

Stores a new comment for one delivery stop.

Request JSON:

```json
{
  "comment_text": "Kunden ønsker levering ved bagdør"
}
```

Comments belong to the selected delivery through `delivery_id`, so each stop
has its own comment history. The server derives the author from the authenticated
session; clients must not supply `driver_id` as the authority. POST accepts an
optional `Idempotency-Key` so offline retries replay the same comment instead of
creating duplicates; changed text with the same key returns `409`.

### Delivery signature

`POST /api/deliveries/:deliveryId/signature`

Stores or replaces the signature image for one delivery stop. Send `multipart/form-data` using the field `signature`. The frontend draws the signature on a canvas, converts it to PNG, and uploads it through this endpoint.

`GET /api/deliveries/:deliveryId/photo`

Returns the delivery photo only to the driver assigned to the delivery and only
with a valid server session.

`GET /api/deliveries/:deliveryId/signature`

Returns the delivery signature only to the assigned driver with a valid server
session.

### Delivery packages and scanning

`GET /api/deliveries/:deliveryId/packages`

Returns the package checklist for one delivery stop. Requires a valid session
and verifies that the delivery belongs to the authenticated driver.

`POST /api/deliveries/:deliveryId/packages/scan`

Validates one scanned package barcode against the selected delivery stop. If the barcode belongs to the stop, the backend marks that package as `SCANNED` and returns the updated package list. If the barcode belongs to another stop or does not exist, the backend returns an error and no package is checked.

Request JSON:

```json
{
  "barcode": "PKG-1-01",
  "route_id": 1
}
```

The frontend can scan with the phone camera through the browser `BarcodeDetector` API. Manual barcode entry stays available as a fallback for unsupported browsers. The scan view stays open for multiple scans and closes automatically when all packages for the stop are scanned. When the browser is offline, the UI allows temporary manual package checks locally.

### iPhone-compatible simulator API

The simulator implements a growing subset of the iPhone API contract using the
existing routes, deliveries, packages, comments, and audit tables. Browser calls
use the same-origin `/api/` path and the secure session cookie; the iPhone's
legacy username/password query parameters and Basic-auth storage are not copied.

Implemented simulator flows include:

- `GET /api/Rute/Get`, comments, and historic-route list/details.
- Route-wide `GET /api/v2/plukliste/get`, detail visibility, close/status, and
  package-status operations.
- Barcode-based `GET /api/delivery/getdelivery`, measurement `PUT
  /api/Delivery/Update/`, and delivery-header reads/updates.
- `POST /api/Pakke/UploadFile/` for validated photo/signature uploads.
- Audit-only SMS/advisory stubs. The simulator never calls the external SMS
  provider.

Status IDs `101`-`106` and their requirement flags are synthetic simulation
values. Source-observed status IDs `19`/`20` complete packages; the parent
delivery closes only after every package has a terminal completion event.
Status `9` (missing package) is rejected until a warehouse-admin authorization
flow exists. Pause endpoints and the legacy `User/SignIn` path are not
implemented; login uses `POST /api/auth/login` instead. See
[`docs/iphone-api-contract.md`](docs/iphone-api-contract.md) for request/response
details and [`docs/production-readiness-security.md`](docs/production-readiness-security.md)
for production integration prerequisites and known risks.

The route-wide HTML pick list shows packages in descending stop order, supports
HID/manual barcode scans, persists detail visibility, records damaged-package
photos, and closes the pick list. The `Mangler` action is disabled until a
warehouse-admin flow is available.

### Delivery completion and reset

`POST /api/deliveries/:deliveryId/photo`

With a photo, send `multipart/form-data` using the field `photo`. The backend stores the image and sets the delivery status to `LEVERET`.

Without a photo, send JSON:

```json
{
  "status": "LEVERET"
}
```

To undo a mistaken completion, send:

```json
{
  "status": "VENTER"
}
```

Resetting a delivery removes its stored photo and recalculates the parent route status.

## Database

The main tables are:

### `drivers`

Stores driver profile and security data:

- `first_name`, `last_name`
- `address`, `postal_code`, `city`
- `phone`, `email`
- `password_hash` (bcrypt hash of the driver's PIN, generated with pgcrypto's `crypt()`/`gen_salt('bf')`)
- `created_at`, `updated_at`

Existing installations can apply the profile migration, which backfills
`first_name`/`last_name` from the old `name` column and `password_hash` from
the old plaintext `pin` column before dropping both:

```bash
docker compose exec -T database psql \
  -U transport_user \
  -d transport_test_db \
  < backend/migrations/003_driver_profile.sql
```

### `routes`

Stores assigned routes, driver IDs, dates, and route statuses.

### `deliveries`

Stores delivery stops and customer data:

- `customer_name`
- `customer_phone`
- `address`
- `postal_code`
- `city`
- `packages_count`
- `weight_kg`
- `volume_m3`
- `contents`
- `estimated_arrival`
- `status`
- `photo_url`
- `signature_url`

### `delivery_events`

Stores event notes for individual delivery stops:

- `delivery_id`
- `event_text`
- `created_by_driver_id`
- `created_at`

### `delivery_comments`

Stores comments for individual delivery stops:

- `delivery_id`
- `comment_text`
- `created_by_driver_id`
- `created_at`

### `delivery_packages`

Stores one row per physical package attached to a delivery stop:

- `delivery_id`
- `package_no`
- `barcode`
- `status`
- `scanned_at`
- `manually_checked_at`
- `created_at`

`init.sql` creates the tables and demo data for a fresh database volume.

### `delivery_audit_log`

Stores internal delivery actions with delivery ID, driver ID, action name,
metadata, and timestamp. Existing installations can apply the audit migration:

```bash
docker compose exec -T database psql \
  -U transport_user \
  -d transport_test_db \
  < backend/migrations/002_delivery_audit_log.sql
```

### Existing database migrations

`init.sql` is only executed automatically when PostgreSQL initializes an empty data directory. For an existing database, apply schema changes manually, for example:

```bash
docker compose exec -T database psql \
  -U transport_user \
  -d transport_test_db \
  -c "ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30);"
```

Use the same pattern for any additional columns introduced later.

Existing installations must also apply the driver language preference migration:

```bash
docker compose exec -T database psql \
  -U transport_user \
  -d transport_test_db \
  < backend/migrations/004_driver_language_preference.sql
```

## Uploads

Delivery photos and signatures are stored in the backend upload directory.
Docker persists them in the named `uploads` volume and serves them only through
session-protected delivery media endpoints; there is no public static `/uploads/`
URL.

The backend accepts JPEG, PNG, WebP, HEIC, and HEIF images up to 20 MB. Nginx is configured with the same `client_max_body_size 20M` limit.

Uploaded images are stored in the persistent `uploads` volume and are not served
through a public URL. Access requires the assigned driver's server session.

## TLS and Nginx

`frontend/nginx.conf`:

- Redirects port 80 to HTTPS.
- Serves the frontend from `/usr/share/nginx/html`.
- Falls back to `index.html` for the single-page application.
- Proxies `/api/` to `backend:3000`.
- Does not expose the backend upload directory as a static path.

The Compose file mounts these certificate files:

```text
certs-letsencrypt/fullchain.pem
certs-letsencrypt/privkey.pem
```

Test the active Nginx configuration:

```bash
docker compose exec frontend nginx -t
```

## Updating the deployment

After changing backend code:

```bash
docker compose build backend
docker compose up -d --no-deps backend
```

After changing frontend files or Nginx image configuration:

```bash
docker compose build frontend
docker compose up -d --no-deps frontend
```

After changing `docker-compose.yml`, recreate the affected services:

```bash
docker compose up -d --build
```

## Logs and troubleshooting

View all service logs:

```bash
docker compose logs -f
```

View only backend logs:

```bash
docker compose logs -f backend
```

Check the backend directly:

```bash
curl http://localhost:3000/api/health
```

Check the HTTPS proxy:

```bash
curl -k https://localhost/api/health
```

If the stop list fails:

1. Check `docker compose ps`.
2. Check `docker compose logs backend`.
3. Call `/api/routes/:routeId/stops` directly.
4. Check that the `deliveries` table contains all columns selected by the backend.
5. Rebuild the backend after changing files in `backend/`.
6. Hard-refresh the browser after changing frontend assets.

## Development notes

- The backend uses environment variables for database connection settings and
  monitor/Traccar tokens. Demo PIN hashes are seeded in `init.sql`.
- The frontend stores the current driver and active route in browser `localStorage`.
- The authentication credential is an `HttpOnly` session cookie, not a value in
  `localStorage`.
- Geolocation requires HTTPS in most mobile browsers, except for localhost development.
- Route status is kept in sync when delivery status changes and is also recalculated when routes are listed.
- Customer names and phone numbers currently contain fictional demo data.
- Do not use the demo credentials or SMS simulation in production. Review
  [`docs/production-readiness-security.md`](docs/production-readiness-security.md)
  before selecting a production integration path.
