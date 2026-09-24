# Transport App Roadmap

## Package scanning

- [ ] Decide the barcode format and whether every package barcode is globally unique.
- [x] Add a `packages` table linked to `deliveries`.
- [x] Store one row per physical package with barcode, status, and scan time.
- [x] Add seed data with fictional package barcodes for development.
- [x] Add a database migration for existing installations.
- [x] Add `GET /api/deliveries/:deliveryId/packages` to load the package checklist.
- [x] Add `POST /api/deliveries/:deliveryId/packages/scan` to validate and complete one package scan.
- [ ] Verify the package belongs to the active route and selected delivery.
- [ ] Reject already delivered packages without changing database state.
- [ ] Mark the parent delivery as `LEVERET` only when all its packages are delivered.
- [ ] Recalculate the parent route status after the delivery status changes.
- [ ] Make package scans transactional so a failed validation cannot partially update data.

## Driver interface

- [x] Use the browser `BarcodeDetector` API where supported.
- [ ] Add a ZXing-based fallback for browsers without `BarcodeDetector`.
- [ ] Display every package with a clear `VENTER` or `LEVERET` state.
- [ ] Tick off a package immediately after a successful scan.
- [ ] Show a clear error when a package belongs to another delivery or route.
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
- [ ] Add an audit log for package scans, resets, and delivery completion changes.

## Quality and operations

- [ ] Add backend tests for valid, invalid, duplicate, wrong-route, and wrong-delivery scans.
- [ ] Add frontend tests for scanner success, scanner failure, and partial delivery states.
- [ ] Add a database backup and migration procedure for production.
- [ ] Move development credentials and database passwords from `docker-compose.yml` to environment files or secrets.
- [ ] Protect uploaded delivery images from public access.
- [ ] Add CI checks for JavaScript syntax, backend tests, and Docker builds.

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
