# Transport App Roadmap

## Offline Support (High Priority - Phase 1)

### Service Worker & Background Synchronization
- [ ] Create `frontend/service-worker.js` to intercept all fetch requests
- [ ] Implement Service Worker registration in `frontend/index.html`
- [ ] Add `navigator.onLine` detection for offline/online state changes
- [ ] Implement automatic synchronization when internet connectivity returns
- [ ] Handle graceful degradation when offline (show "Lagret offline" messages)

### IndexedDB & Persistent Storage
- [ ] Create `frontend/offline-db.js` module for IndexedDB operations
- [ ] Store delivery stops in IndexedDB as backup (prevents loss on page reload)
- [ ] Store delivery photos as blobs in IndexedDB when offline
- [ ] Store signatures as PNG blobs in IndexedDB when offline
- [ ] Store pending deliveries (marked as LEVERET) in offline queue
- [ ] Store pending package scans in offline queue with barcode validation data
- [ ] Store pending comments and events in offline queue
- [ ] Implement queue deletion after successful server upload

### Offline Queue Management
- [ ] Create `frontend/sync-manager.js` module for batch synchronization
- [ ] Implement queue structure: { deliveryId, action, data, timestamp, retries }
- [ ] Auto-retry failed uploads with exponential backoff (3-5 retries)
- [ ] Batch upload multiple deliveries in a single sync cycle
- [ ] Handle partial sync failures (some items succeed, some fail)
- [ ] Persist queue across browser sessions in IndexedDB
- [ ] Clear completed items from queue after confirmation

### Frontend Integration (Minimal Changes)
- [ ] Modify `frontend/app.js` to catch network errors and queue data offline
  - `markDeliveredOnly()` → catch errors → save to queue
  - `markNotDelivered()` → catch errors → save to queue
  - Location updates → catch errors → save to queue
- [ ] Modify `frontend/scanner.js` to support offline package scans
  - Cache package list in IndexedDB on load
  - Store manual offline checks in persistent queue
  - Validate barcodes against cached package data when offline
- [ ] Add user feedback for offline state
  - Show "🔴 Offline" indicator in header when `navigator.onLine = false`
  - Show "⏳ Synkronisering..." when batch upload is in progress
  - Show "✓ Synkroniseret" after successful upload
- [ ] Update delivery action checklist to work offline
  - Photo upload → can take photo, stored locally if offline
  - Signature → can draw, stored locally if offline
  - Package scan → can use manual mode if camera fails

### Backend API Changes (Minimal)
- [ ] Add optional `offline_queue_id` to delivery completion requests
  - Helps track which offline items were synced
- [ ] Implement idempotency keys on POST endpoints (prevent duplicate uploads)
- [ ] Return sync-success metadata to frontend after batch uploads
- [ ] Handle out-of-order updates (don't overwrite newer delivery status with older)

### Testing & Validation
- [ ] Test complete offline workflow: take photo → mark delivered → no internet → sync when online
- [ ] Test browser reload while offline (data should persist)
- [ ] Test network interruption mid-upload (queue should survive)
- [ ] Test re-connection and automatic sync trigger
- [ ] Test concurrent offline actions (multiple deliveries marked offline)
- [ ] Test sync failure and retry behavior
- [ ] Test with varying network speeds (slow 3G, no signal zones)

---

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
- [ ] Display every package with a clear `VENTER` or `LEVERET` state.
- [x] Tick off a package immediately after a successful scan.
- [x] Show a clear error when a package belongs to another delivery or route.
- [x] Add a manual barcode fallback for devices where camera scanning is unavailable.
- [x] Replace the temporary `Scan stregkode` checkmark with backend package validation.
- [x] Keep scan view open for multiple package scans and close it when all packages are scanned.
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

## Architecture Notes: Offline Support Implementation

### Current State (Limitations)
- ✅ **Works offline:** View cached stops, take photos, draw signatures, manual package checks
- ❌ **Doesn't work offline:** Upload photos, mark deliveries, validate packages, comments/events
- ❌ **Data persistence:** Browser reload while offline loses all local changes
- ❌ **Auto-sync:** No automatic synchronization when internet returns

### Why Service Worker is Needed
A Service Worker is a background JavaScript process that:
1. **Intercepts all fetch() requests** from the app
2. **Transparently stores data** in IndexedDB when offline
3. **Returns fake success responses** so UI doesn't break
4. **Automatically syncs** when internet reconnects
5. **Works even when browser is closed** (background sync)

### Architecture After Implementation
```
Frontend (app.js)
    ↓ fetch('/api/deliveries/42/photo')
Service Worker (service-worker.js)
    ├─ Online? → Send to backend ✓
    └─ Offline? → Store in IndexedDB, return fake 200 ✓
IndexedDB (offline-db.js)
    ├─ Photos (blobs)
    ├─ Signatures (PNG blobs)
    ├─ Pending deliveries (status changes)
    ├─ Package scans (barcodes)
    └─ Comments/events (text)
Sync Manager (sync-manager.js)
    └─ When online: Batch upload all pending items to backend
```

### Files to Create (No Existing Code Needs Deletion)
1. **`frontend/service-worker.js`** (~200 lines)
   - Fetch event listener
   - Online/offline detection
   - Queue storage logic
   - Background sync trigger

2. **`frontend/offline-db.js`** (~150 lines)
   - IndexedDB initialization
   - CRUD operations for queue items
   - Photo/signature blob storage
   - Query pending uploads

3. **`frontend/sync-manager.js`** (~100 lines)
   - Batch upload orchestration
   - Retry logic with exponential backoff
   - Sync progress tracking
   - Error handling and logging

### Files to Modify (Minimal Changes)
1. **`frontend/index.html`** (+5 lines)
   - Add Service Worker registration script

2. **`frontend/app.js`** (+50 lines)
   - Wrap fetch() calls in try/catch
   - Call `db.saveOfflineAction()` on error
   - Show appropriate user feedback

3. **`frontend/scanner.js`** (+20 lines)
   - Support offline package validation
   - Queue pending scans

### No Backend Changes Required
- ✅ Existing `/api/deliveries/:id/photo` endpoint works
- ✅ Existing `/api/deliveries/:id/signature` endpoint works
- ✅ Existing `/api/deliveries/:id/packages/scan` endpoint works
- ✅ Existing `/api/deliveries/:id/events` endpoint works
- ✅ Existing `/api/deliveries/:id/comments` endpoint works

### Docker Setup (No Changes)
- ✅ `docker-compose.yml` unchanged
- ✅ Backend and database unchanged
- ✅ Service Worker loaded directly by browser

### Expected User Experience After Implementation
1. Driver online: everything works normally
2. Internet drops:
   - Driver can still navigate, take photos, draw signatures
   - Clicking "Levér ordre" shows: "✓ Lagret offline"
   - Data stored in IndexedDB (survives browser reload)
3. Internet returns:
   - Service Worker automatically starts uploading
   - Header shows: "⏳ Synkronisering..."
   - After completion: "✓ Synkroniseret"
4. Driver sees no confusion: system handles it transparently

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
