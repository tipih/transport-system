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
  |                     |-- /uploads/* --> Express upload directory
    |
    v
PostgreSQL database
```

Nginx is the only public web entry point for the frontend deployment. It terminates
TLS using the mounted certificate, serves the static single-page application, and
redirects unknown frontend paths to `index.html` for client-side view handling. It
also reverse-proxies API and upload requests to the backend while forwarding the
original host, client IP, and HTTPS protocol headers. The frontend container is
built from `nginx:alpine`; it does not run application logic or connect directly to
PostgreSQL.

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

The development driver accounts are configured in `docker-compose.yml`:

| Driver | ID | Development PIN |
|---|---:|---:|
| Lars Jensen | 1 | 1234 |
| Mette Hansen | 2 | 2345 |
| Anders Nielsen | 3 | 3456 |

These values are development credentials. Change them before using the application in a real environment.

## Frontend structure

The frontend remains a single-page application, but its responsibilities are separated into files:

- `frontend/index.html`: application markup and the login, route, and stop containers.
- `frontend/styles.css`: layout, responsive styling, route cards, stop cards, buttons, and BFT-style branding.
- `frontend/app.js`: application bootstrap, authentication, route loading, delivery rendering, navigation, customer calls, SMS logging, photo uploads, and delivery status changes.
- `frontend/state.js`: shared browser session and scanner state.
- `frontend/location.js`: browser geolocation and periodic location reporting.
- `frontend/scanner.js`: barcode loading, manual checks, camera scanning, package validation, and delivery completion (`completeDeliveryFromDetail`).

`index.html` loads `app.js` before `scanner.js` (both `defer`). Because classic
scripts share one global scope, a function defined in both files would let
`scanner.js`'s copy silently win. Package scanning and completion logic must
live only in `scanner.js`; `app.js` must not redefine those function names.
- `frontend/track.html`, `frontend/track.css`, and `frontend/track.js`: the token-only customer tracking page.
- `frontend/monitor.html`, `frontend/monitor.css`, and `frontend/monitor.js`: the token-protected operations monitor.
- `frontend/nginx.conf`: HTTP redirect, HTTPS/TLS configuration, static file serving, API proxying, upload proxying, cache-control (`no-cache, must-revalidate` on all responses so driver devices always get the latest deploy), and an explicit UTF-8 charset for `text/css`/JavaScript responses.
- `frontend/Dockerfile`: packages the frontend files into an Nginx image.

The app is intentionally kept as vanilla HTML, CSS, and JavaScript. This avoids a build-toolchain dependency while the number of views is still small.

The backend now issues a server session at login. Delivery photos and signatures
are served through session-protected API endpoints; direct `/uploads/` access is
disabled.

Sensitive delivery actions are written to the internal `delivery_audit_log` table,
including package scans, delivery status changes, uploads, and protected media
views. The audit log has no public API endpoint.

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
Database passwords, driver PINs, and the monitor token are read from `.env`,
which is ignored by Git. The metrics endpoint rejects requests without the
`X-Monitor-Token` header.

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

### Health

`GET /api/health`

Returns backend and database health information.

### Authentication

`POST /api/auth/login`

Request JSON:

```json
{
  "driver_id": 1,
  "pin": "1234"
}
```

Returns the authenticated driver's ID, name, and a server-issued session token.
The frontend stores the token locally for the current driver session. Existing
browser sessions without a token must log in again.

`POST /api/auth/logout`

Invalidates the current session token sent in the `Authorization: Bearer <token>`
header. Upload authorization will use this session in the next security step.

### Locations

`POST /api/locations`

Request JSON:

```json
{
  "driver_id": 1,
  "route_id": 1,
  "latitude": 55.6419,
  "longitude": 12.0803,
  "accuracy_m": 15
}
```

The frontend sends a location when the app starts, when the route changes, when the page becomes visible again, and approximately every two minutes.

`GET /api/locations/driver/:driverId/latest`

Returns the latest stored GPS position for one driver. If no position has been recorded yet, the backend returns `404`.

### Routes

`GET /api/routes/:driverId`

Returns routes assigned to a driver. Route status is calculated from delivery progress:

- `PLANLAGT`: no deliveries completed and no other started status overrides it.
- `I GANG`: at least one but not all stops are delivered.
- `AFSLUTTET`: all stops are delivered.

The backend also supports the compatibility endpoint `GET /api/routes/driver/:driverId`.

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

This is currently a placeholder endpoint. It does not send an SMS. It writes the contact attempt to the backend log and returns success.

Request JSON:

```json
{
  "message": "Chaufføren forsøger at kontakte kunden"
}
```

A real SMS provider can be connected to this endpoint later.

### Delivery events

`GET /api/deliveries/:deliveryId/events`

Returns all saved events for one delivery stop, newest first.

`POST /api/deliveries/:deliveryId/events`

Stores a new event for one delivery stop.

Request JSON:

```json
{
  "driver_id": 1,
  "event_text": "Kunden var ikke hjemme"
}
```

Events belong to the selected delivery through `delivery_id`, so each stop has its own event history.

### Delivery comments

`GET /api/deliveries/:deliveryId/comments`

Returns all saved comments for one delivery stop, newest first.

`POST /api/deliveries/:deliveryId/comments`

Stores a new comment for one delivery stop.

Request JSON:

```json
{
  "driver_id": 1,
  "comment_text": "Kunden ønsker levering ved bagdør"
}
```

Comments belong to the selected delivery through `delivery_id`, so each stop has its own comment history.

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

Returns the package checklist for one delivery stop.

`POST /api/deliveries/:deliveryId/packages/scan`

Validates one scanned package barcode against the selected delivery stop. If the barcode belongs to the stop, the backend marks that package as `SCANNED` and returns the updated package list. If the barcode belongs to another stop or does not exist, the backend returns an error and no package is checked.

Request JSON:

```json
{
  "barcode": "PKG-1-01"
}
```

The frontend can scan with the phone camera through the browser `BarcodeDetector` API. Manual barcode entry stays available as a fallback for unsupported browsers. The scan view stays open for multiple scans and closes automatically when all packages for the stop are scanned. When the browser is offline, the UI allows temporary manual package checks locally.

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

## Uploads

Delivery photos are stored in the backend upload directory and exposed through `/uploads/`. Docker persists them in the named `uploads` volume.

The backend accepts JPEG, PNG, WebP, HEIC, and HEIF images up to 20 MB. Nginx is configured with the same `client_max_body_size 20M` limit.

Uploaded images are stored in the persistent `uploads` volume and are not served
through a public URL. Access requires the assigned driver's server session.

## TLS and Nginx

`frontend/nginx.conf`:

- Redirects port 80 to HTTPS.
- Serves the frontend from `/usr/share/nginx/html`.
- Falls back to `index.html` for the single-page application.
- Proxies `/api/` to `backend:3000`.
- Proxies `/uploads/` to `backend:3000`.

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

- The backend uses environment variables for database connection settings and driver PINs.
- The frontend stores the current driver and active route in browser `localStorage`.
- Geolocation requires HTTPS in most mobile browsers, except for localhost development.
- Route status is kept in sync when delivery status changes and is also recalculated when routes are listed.
- Customer names and phone numbers currently contain fictional demo data.
- Do not use the demo credentials, placeholder SMS logging, or public upload URLs in production without additional security work.
