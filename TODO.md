# Transport App Roadmap

## Offline Support (High Priority - Phase 1)

### Service Worker & Background Synchronization
- [x] Cache same-origin app-shell GET requests in `frontend/service-worker.js`; leave API requests network-only
- [x] Register the Service Worker from the driver app
- [x] Detect `navigator.onLine` changes and show a translated offline header indicator
- [x] Trigger supported-action synchronization on reconnect and authenticated app startup
- [ ] Handle graceful degradation when offline (show "Lagret offline" messages)
   - [x] Mark pending deliveries with a small indicator; store photos without an offline confirmation popup

### IndexedDB & Persistent Storage
- [x] Create `frontend/offline-db.js` module for IndexedDB operations
- [x] Cache each driver's route list in IndexedDB, partitioned by driver
- [x] Store delivery stops in IndexedDB as backup (prevents loss on page reload)
- [ ] Prefetch and cache stops and packages for relevant assigned routes while online after login, so routes need not be opened before offline use
- [x] Prepare delivery package caches when the selected route opens online, with bounded requests and cache freshness checks
- [x] Store delivery photos as blobs in IndexedDB when offline
- [x] Store signatures as PNG blobs in IndexedDB when offline
- [x] Retain confirmed signature PNGs after sync and cache existing server signatures for offline viewing
- [x] Store pending delivery completion/reset (LEVERET/VENTER) in offline queue
- [x] Store pending package scans in offline queue after cached-barcode validation
- [x] Store pending comments and events in offline queue
- [x] Store timestamped location samples in the driver-scoped offline queue
- [x] Remove a supported queue item only after a successful 2xx response

### Offline Queue Management
- [x] Add driver-scoped IndexedDB pending-action storage with Blob payload support
- [x] Create `frontend/sync-manager.js` for sequential media/package/event/comment/status/location synchronization
- [x] Implement queue structure with driver, delivery, action data, timestamp, and retry metadata
- [x] Retry media/package network, 408, 429, and 5xx failures with exponential backoff (up to five retries)
- [ ] Batch upload multiple deliveries in a single sync cycle
- [x] Keep remaining actions queued when a sync cycle fails partway through
- [x] Persist queue across browser sessions in IndexedDB
- [x] Clear supported completed items from queue after 2xx confirmation

### Frontend Integration (Minimal Changes)
- [ ] Modify `frontend/app.js` to catch network errors and queue data offline
   - [x] Camera photo upload → persist the selected file on offline/network failure
   - [x] Signature canvas upload → persist the PNG Blob on offline/network failure
   - [x] Comment and fixed-event writes → persist text and idempotency key on offline/network failure
   - [x] `markDeliveredOnly()` and `markNotDelivered()` → queue completion/reset
   - [x] Location updates → preserve capture time and key on offline/network/transient failure
- [x] Modify `frontend/scanner.js` to support offline package scans
   - [x] Cache package list in IndexedDB on load
   - [x] Persist manual offline checks in IndexedDB, partitioned by driver and delivery
   - [x] Validate barcode scans against cached package data when offline
   - [x] Queue barcode scans and explicit manual checks for server validation on reconnect
- [ ] Add user feedback for offline state
   - [ ] Indicate which routes are fully downloaded for offline use; do not mark partial downloads as ready
   - [ ] Replace generic stop-loading errors for uncached offline routes with a translated "Turen er ikke hentet til offlinebrug" message
   - [x] Show an offline indicator in the header when `navigator.onLine = false`
   - [x] Show translated pending-sync messages when media, scans, comments, or events are queued
   - [x] Show "Synkroniserer..." while supported actions are syncing
   - [x] Show "Synkroniseret" after queued media/scans sync successfully
   - [x] Replace global sync-failure text with a per-delivery pending/partial-sync indicator; keep delivery usable
- [ ] Update delivery action checklist to work offline
   - [x] Photo upload → can take photo, stored locally if offline
   - [x] Show local photo checkmarks/previews immediately and after reload; allow local completion while sync is pending
   - [x] Signature → can draw, stored locally if offline
   - [x] Show queued signature checkmarks/previews in detail and signature views, including after offline reload
   - [x] Package scan → validate cached barcode or queue explicit manual check offline

### Backend API Changes (Minimal)
- [ ] Add optional `offline_queue_id` to delivery completion requests
  - Helps track which offline items were synced
- [ ] Implement idempotency keys on POST endpoints (prevent duplicate uploads)
   - [x] Make delivery photo/status requests idempotent by driver and key, with payload conflict rejection
   - [x] Make signature uploads idempotent by driver and key, with payload conflict rejection
   - [x] Make package scans idempotent by driver and key, including manual intent
   - [x] Make fixed events and comments idempotent by driver and key
   - [x] Make location samples idempotent by session driver/key with payload conflicts and route ownership checks
- [ ] Return sync-success metadata to frontend after batch uploads
- [ ] Handle out-of-order updates (don't overwrite newer delivery status with older)

### Testing & Validation
- [x] Test complete offline workflow on deployed test backend: scans, text, photo/signature, status, and GPS → offline reload → automatic reconnect sync
- [x] Test browser reload while offline (data should persist)
- [x] Test that the app shell reloads while offline
- [x] Test that package lists and manual checks survive an ordinary browser reload
- [x] Test route and stop cache fallback after reload when API calls fail
- [ ] Test login to route list, enable airplane mode, and open a never-before-opened route; verify prefetched stops/packages and clear feedback if preparation was interrupted
- [x] Test queued Blob persistence and driver isolation across reload
- [x] Test offline signature capture, persistence, and queued replay with its original key
- [x] Test cached barcode/manual package queueing and sync key/manual-intent preservation
- [x] Test event/comment offline queueing and same-key replay
- [x] Test camera photo queueing on offline/network failure and rejected uploads; preserve original keys
- [x] Test camera-file copying before input reset, byte-preserving multipart replay, concrete photo errors, and bounded recovery after exhausted retries
- [x] User confirmed photo synchronization and server image visibility after an online reload
- [x] Browser-test mobile/desktop local photo checks/previews, nonblocking sync failures, continued delivery, reload persistence, and successful sync recovery
- [x] Browser-test automatic package caching before the scanner is opened and visible drawn signatures offline, across reload and subsequent sync
- [x] Test empty-queue offline signature viewing after sync/reload and preserve queued data during IndexedDB v3-to-v4 upgrade
- [x] Make the completed-stop list button navigation-only; preserve photo/status/queue offline and after confirmed online delivery
- [x] Test same-key replay, payload conflicts, and driver-scoped idempotency
- [x] Integration-test the photo endpoint on disposable PostgreSQL: replay, 409 conflict, one audit row, one upload file
- [x] Integration-test the signature endpoint on disposable PostgreSQL: replay, 409 conflict, one audit row, one upload file
- [x] Integration-test package scan replay, changed-barcode conflict, and manual registration on disposable PostgreSQL
- [x] Integration-test event/comment replay, changed-text conflict, session author, and 401/403 access on disposable PostgreSQL
- [x] Run `init.sql` on fresh PostgreSQL and verify seeded counts (3 drivers, 30 routes, 900 stops, 2700 packages)
- [x] Test location IndexedDB persistence across reload, driver isolation, and original-key/timestamp replay
- [x] Test location failure retention and driver switching during geolocation
- [x] Integration-test location replay/conflicts, concurrent deduplication, timestamp ordering, and 401/403 access on disposable PostgreSQL
- [x] Apply migrations 005/006 to the active test database after a verified database/uploads backup
- [x] Verify same-key replay and no duplicate database effects in deployed offline acceptance test
- [x] Preserve FIFO for equal-millisecond actions; test reversed UUID order, concurrent writes, reload, and reset/completion ordering
- [ ] Test network interruption mid-upload (queue should survive)
- [x] Test re-connection and automatic queued-action sync trigger
- [ ] Test concurrent offline actions (multiple deliveries marked offline)
- [x] Test transient photo sync failure and retry behavior
- [ ] Test with varying network speeds (slow 3G, no signal zones)

---

## iPhone API parity

- [x] Inspect the iPhone app's authentication flow and API endpoints.
- [x] Inventory the 21 BFT API operations, plus the external SMS operation, recording client-observed methods, paths, payloads, responses, and auth requirements in `docs/iphone-api-contract.md`; production-side behavior remains to be verified.
- [ ] Verify whether production supports browser CORS and a secure login/session flow; if not, decide whether production can be changed or a server-side adapter is required.
- [x] Define a secure HTML auth flow: POST credentials, issue an expiring HttpOnly session cookie, and never persist passwords or bearer tokens in browser storage.
- [ ] Configure the frontend API origin per deployment; use same-origin `/api/` proxying where available, otherwise configure explicit production CORS. Do not depend on `rahrnet.duckdns.org` in production.
- [x] Smoke-test the simulation HTML login and route-loading flow; protect route list/stops with session and driver-ownership checks.
- [x] Capture source-derived `User/SignIn` expectations and the sanitized `Rute/Get` simulation shape in `docs/iphone-api-contract.md`.
- [x] Implement the simulation login and route-loading slice, preserving route-stop fields while using the secure HTML auth flow.
- [x] Test the first slice with a non-production account through the local HTTPS frontend and API proxy.
- [ ] Test the first slice through the production deployment path after its origin and authentication requirements are confirmed.
- [x] Implement and test iPhone-style comment read/write routes using `delivery_comments`, session identity, and delivery ownership checks.
- [x] Implement and test historic route list/details using the existing routes and deliveries data, with session and driver-ownership checks.
- [x] Add an HTML history view that consumes the simulator history endpoints and follows the iPhone history workflow.
- [ ] Design pause persistence and implement pause read/write routes after database changes are resumed.
- [x] Implement and test iPhone package list/status operations using existing package and audit fields; require session and driver ownership on package reads/scans.
- [x] Implement and test secure iPhone-style barcode delivery lookup using the existing package/route/delivery data.
- [x] Implement and test secure iPhone-style delivery measurement updates using audit metadata and barcode lookup.
- [x] Enforce session ownership on the existing delivery completion/status endpoint.
- [x] Implement and test secure delivery-header read/update with audit-backed values and hub statuses `61`/`62`.
- [x] Implement and test the session-protected simulator delivery-status catalog; its IDs/flags are explicitly synthetic.
- [x] Implement and test simulator package/delivery completion transitions for source-observed status IDs and the local status catalog; close the parent delivery only after all packages complete.
- [ ] Verify the production status IDs and requirement policies before cutover; simulator IDs `101`-`106` are synthetic.
- [x] Persist pick-list detail visibility and close state in audit metadata without adding database fields.
- [x] Implement and test session-protected photo/signature uploads and audit-only SMS/advisory stubs; the simulation never sends real SMS.
- [ ] Add contract tests for all 21 BFT API operations and run the same HTML workflows against the simulator and the production API path.
- [ ] Keep upstream TLS certificate validation enabled, redact credentials from logs, and keep provider/signing secrets out of source control; rotate any credentials exposed in the iPhone source.

## Pluk liste (truck-loading pick list)

- [x] Add a route-wide HTML view showing every package for the selected trip.
- [x] Use descending stop order so the last-delivered packages load first, matching the iPhone app.
- [x] Support route-wide barcode/HID scan, persisted detail hiding, and package damage photo/status actions.
- [x] Reuse the same package scan state as the per-stop `Scan stregkode` checklist.
- [x] Record damage outcomes and retain scan state; exception statuses requiring comments save them to delivery comments.
- [ ] Add warehouse-admin authentication/confirmation before enabling the `Mangler` package status; it is currently disabled in HTML and rejected by the API.

## Package scanning

- [ ] Decide the barcode format and whether every package barcode is globally unique.
- [x] Add a `packages` table linked to `deliveries`.
- [x] Store one row per physical package with barcode, status, and scan time.
- [x] Add seed data with fictional package barcodes for development.
- [x] Add a database migration for existing installations.
- [x] Add `GET /api/deliveries/:deliveryId/packages` to load the package checklist.
- [x] Add `POST /api/deliveries/:deliveryId/packages/scan` to validate and complete one package scan.
- [x] Verify the package belongs to the active route and selected delivery.
- [x] Reject already delivered packages without changing database state.
- [x] Mark the parent delivery as `LEVERET` only when all its packages are delivered.
- [x] Recalculate the parent route status after the delivery status changes.
- [x] Make package scans transactional so a failed validation cannot partially update data.

## Driver interface

- [x] Use the browser `BarcodeDetector` API where supported.
- [x] Add a ZXing-based fallback for browsers without `BarcodeDetector`.
- [x] Display every package with a clear scan/delivery status in the route-wide pick list.
- [x] Tick off a package immediately after a successful scan.
- [x] Show a clear error when a package belongs to another delivery or route.
- [x] Add a manual barcode fallback for devices where camera scanning is unavailable.
- [x] Replace the temporary `Scan stregkode` checkmark with backend package validation.
- [x] Keep scan view open for multiple package scans and close it when all packages are scanned.
- [ ] Test scanning with an external Bluetooth (HID keyboard-wedge) barcode scanner and confirm the Enter-terminated input works end to end; verify behavior if the scanner's terminator is Tab instead of Enter.
- [x] Allow local manual package checks when the browser is offline.

## Future background location tracking

- [ ] Keep the current browser-based location tracking as the initial solution.
- [ ] Evaluate packaging the driver frontend as a Capacitor or equivalent native mobile app.
- [ ] Add a maintained native background-location service that can report positions while Google Maps is open or the phone is locked.
- [ ] Configure Android and iOS background location permissions, foreground-service behavior, and battery-management settings.
- [ ] Queue location updates while offline and retry them when connectivity returns.
- [ ] Secure location updates with authenticated driver sessions instead of trusting a client-supplied `driver_id`.
- [ ] Define location consent, retention, privacy-policy, and customer-visibility requirements.
- [ ] Prepare signed Android and iOS builds and decide between public app stores, private distribution, or managed company deployment.

## Delivery details

- [ ] Define how delivery photos, comments, events, and signatures are retained and protected.
- [ ] Decide whether a delivery can be completed manually when package scanning is required.
- [x] Add an audit log for package scans, resets, and delivery completion changes.

## Quality and operations

- [ ] Add backend tests for valid, invalid, duplicate, wrong-route, and wrong-delivery scans.
- [ ] Add frontend tests for scanner success, scanner failure, and partial delivery states.
- [x] Add a database backup and migration procedure for production.
- [x] Move development credentials and database passwords from `docker-compose.yml` to environment files or secrets.
- [x] Protect uploaded delivery images from public access.
- [ ] Add CI checks for JavaScript syntax, backend tests, and Docker builds.
- [x] Fix the demo delivery seed in `init.sql`; include the seeded customer phone column.

## Offline Architecture Notes

### Implemented and tested
- The Service Worker caches only the versioned same-origin app shell. API requests, cross-origin requests, and non-GET requests are network-only; there are no fake success responses or background uploads after the browser closes.
- IndexedDB schema version 3 stores per-driver route lists, route stops, package lists, manual package checks, and Blob-capable pending actions.
- Route/stop/package reads fall back to IndexedDB on network failure or HTTP 5xx. HTTP 401 never uses stale data and instead expires the driver session.
- Manual package checks survive reload as non-authoritative local state; successful replay validates package/route ownership and records the manual-check flag.
- Camera photos and canvas signatures are queued with stable UUID keys; cached barcode/manual checks, events, and comments are queued with their action-specific payloads and keys.
- Media, package-scan, event, and comment replay starts on authenticated app startup and reconnect. It is sequential, deletes an action only after endpoint success, retains 401/permanent 4xx failures, and retries network/408/429/5xx failures with exponential backoff.
- Backend photo, signature, package-scan, event, and comment idempotency were integration-tested against disposable PostgreSQL with migration 005; payload conflicts returned 409 and session ownership was verified.

### Deployment and remaining work
- Migration `backend/migrations/005_delivery_idempotency_keys.sql` is not applied to the running application database. Apply and retest it in the target environment before deploying media/package replay.
- The full offline workflow is not complete: delivery completion/reset and location updates are not queued.
- A fresh-database run of `init.sql` now succeeds and seeds 3 drivers, 30 routes, 900 stops, and 2700 packages.
- Browser storage is not encrypted. Driver-scoped keys are an application-level separation, not a security boundary for a shared browser profile. Define managed-device and local-data retention/clearing policies before production use.
- A full acceptance test must cover browser reload with the network removed, queued media/package replay against the deployed schema, interrupted uploads, multiple queued actions, authentication expiry, and permanent API errors.

---

## Completed

- [x] Driver login and session persistence
- [x] Route selection and route status display
- [x] Delivery stop data and customer information
- [x] Customer phone numbers, navigation, and SMS logging placeholder
- [x] Delivery photo upload
- [x] Mark delivered with or without a photo
- [x] Reset a mistaken delivery completion
- [x] Delivery detail view matching the BFT-style reference screen
- [x] Temporary `Scan stregkode` checkmark action in the detail workflow
- [x] Photo-only upload from the `Billeder` action
- [x] Detail workflow completion gated by barcode and photo checkmarks
- [x] Delivery event view with backend persistence
- [x] Delivery comment view with backend persistence
- [x] Delivery signature capture and image upload
- [x] Photo, no-photo delivery, customer call, SMS, navigation, comments, and signature actions available in the detail workflow
- [x] Frontend split into `index.html`, `styles.css`, and `app.js`
- [x] Backend split into route, service, utility, config, and database modules
- [x] Project README
