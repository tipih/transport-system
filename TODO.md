# Transport App Roadmap

## Package scanning

- [ ] Decide the barcode format and whether every package barcode is globally unique.
- [ ] Add a `packages` table linked to `deliveries`.
- [ ] Store one row per physical package with barcode, status, scan time, and delivery time.
- [ ] Add seed data with fictional package barcodes for development.
- [ ] Add a database migration for existing installations.
- [ ] Add `GET /api/deliveries/:deliveryId/packages` to load the package checklist.
- [ ] Add `POST /api/packages/validate-scan` to validate and complete one package scan.
- [ ] Verify the package belongs to the active route and selected delivery.
- [ ] Reject already delivered packages without changing database state.
- [ ] Mark the parent delivery as `LEVERET` only when all its packages are delivered.
- [ ] Recalculate the parent route status after the delivery status changes.
- [ ] Make package scans transactional so a failed validation cannot partially update data.

## Driver interface

- [ ] Add a delivery detail view matching the BFT-style reference screen.
- [ ] Add a `Scan stregkode` action that opens the device camera.
- [ ] Use the browser `BarcodeDetector` API where supported.
- [ ] Add a ZXing-based fallback for browsers without `BarcodeDetector`.
- [ ] Display every package with a clear `VENTER` or `LEVERET` state.
- [ ] Tick off a package immediately after a successful scan.
- [ ] Show a clear error when a package belongs to another delivery or route.
- [ ] Keep photo delivery, no-photo delivery, customer call, SMS, navigation, comments, and signature actions available.
- [ ] Add a manual barcode fallback for devices where camera scanning is unavailable.

## Delivery details

- [ ] Add persistence for comments.
- [ ] Add signature capture and storage.
- [ ] Define how delivery photos, comments, and signatures are retained and protected.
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
- [x] Delivery event view with backend persistence
- [x] Delivery comment view with backend persistence
- [x] Delivery signature capture and image upload
- [x] Frontend split into `index.html`, `styles.css`, and `app.js`
- [x] Backend split into route, service, utility, config, and database modules
- [x] Project README
