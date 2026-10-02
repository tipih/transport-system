# iPhone API Contract Inventory

This inventory is derived from the iPhone client's active call sites. Paths are
relative to `ApiModel.URI` unless an absolute host is shown. It describes what
the client sends and what it expects to receive; it is not a verified server
specification. Production response schemas, status codes, and authorization
rules still need confirmation against documentation or a safe test environment.

The client currently configures `ApiModel.URI` as the legacy BFT API base. The
21 BFT entries below are unique HTTP-method/path pairs. The external SMS vendor
call is listed separately, making 22 network operations in total.

## BFT API

| # | Method and path | Request observed in client | Auth sent by client | Response handling observed |
|---:|---|---|---|---|
| 1 | `GET User/SignIn` | Query: `username`, `password` | Credentials in query; no Authorization header | JSON `User`; HTTP 200 and a deserializable user mean sign-in succeeded. Also used to confirm warehouse-admin access. |
| 2 | `GET Rute/Get` | Query: `username`, `password` | Credentials in query; no Authorization header | JSON array of `RouteStop`; used to populate route data. |
| 3 | `GET Rute/GetComments` | Query: `username`, `password`, `deliveryid` | Credentials in query; no Authorization header | JSON array of `CommentModel`, sorted newest first. |
| 4 | `GET Pause/Get` | Query: `username`, `password`, `routeId` | Credentials in query; no Authorization header | JSON array of `PauseModel`; client uses the first item. |
| 5 | `POST Pause/Save` | JSON fields: `Username`, `Password`, `RouteId`, `PauseStartTicks`, `PauseEndTicks` | Credentials in JSON body | Response body/status are not checked; client returns success after the request completes. |
| 6 | `POST Rute/WriteComment` | JSON fields: `Username`, `Password`, `Comment`, `DeliveryId` | Credentials in JSON body | Response body/status are not checked; client returns success after the request completes. |
| 7 | `GET historicroute/GetHistoricRoutes` | Query: `userId` | Basic Authorization header | JSON array of `HistoricRoute`. |
| 8 | `GET historicroute/GetHistoricRouteDetails` | Query: `actualRouteid` | Basic Authorization header | JSON array of `HistoricRouteStop`. |
| 9 | `POST DeliveryHeader/UpdateHubAndRemark` | Serialized `DeliveryHeader` JSON | Basic Authorization header | Client reports success only for HTTP 200. |
| 10 | `GET delivery/getdelivery` | Query: `pakke_id` | Basic Authorization header | JSON `Delivery`; may also load delivery statuses. |
| 11 | `GET DeliveryHeader/GetHeaderFromPakkeId` | Query: `pakkeId` | Basic Authorization header | JSON `DeliveryHeader`. |
| 12 | `GET v1/deliverystatus/get` | No query/body | Basic Authorization header | JSON array of `DeliveryStatusModel`. |
| 13 | `POST Pakke/UploadFile/` | Multipart file plus `deliveryId` and `imageType` (`IMG` for photo, `SIG` for signature) | No Authorization header is attached in these client call sites | JSON string containing the uploaded file URL; photo and signature use the same endpoint. |
| 14 | `POST v1/pakkestatus/insert` | JSON `DeliveryPakkeStatus` | Basic Authorization header | Client's boolean result appears inverted: non-200 returns `true`, HTTP 200 returns `false`. Verify server behavior and fix in the simulator contract. |
| 15 | `PUT Delivery/Update/` | JSON `Delivery` | Basic Authorization header | Client reports success only for HTTP 200. |
| 16 | `GET v2/plukliste/get` | Query: `actualrouteId` | Basic Authorization header | JSON array of `Plukliste`. |
| 17 | `GET v2/plukliste/updateshowdetails` | Query: `pakkeId`, `hideDetails` | Basic Authorization header | On HTTP 200 returns the requested boolean; otherwise returns its inverse. |
| 18 | `GET v2/plukliste/close` | Query: `actualrouteId`, `bruger` | Basic Authorization header | Client reports success only for HTTP 200. |
| 19 | `GET v2/plukliste/getleveringsstatus` | Query: `actualrouteId` | Basic Authorization header | JSON integer status. |
| 20 | `POST DeliveryHeader/SendSMSAndUpdate` | JSON `SMSModel` | Basic Authorization header | Client reports success only for HTTP 200. |
| 21 | `GET DeliveryHeader/UpdateAdviseringTime` | Query: `deliveryId` | Basic Authorization header | Client reports success only for HTTP 200. |

## External SMS Provider

| Method and path | Request observed in client | Auth sent by client | Response handling observed |
|---|---|---|---|
| `GET https://www.cpsms.dk/sms/` | Query includes recipient, sender, message, and UTF-8 flag | Provider username/password are in the query string in source; secret intentionally omitted here | Client treats HTTP 200 as success. Simulator must stub this operation and must never send a real SMS. |

## First Compatibility Slice

1. `GET User/SignIn`: the iPhone sends username/password in the query and expects a `User`. The HTML simulator intentionally does not reproduce that credential transport; it uses the secure login described below. Production user-response fields remain to be confirmed.
2. `GET Rute/Get`: the iPhone expects a route-stop array. The simulator preserves the route-stop shape for the fields used by route overview while authorizing from the secure browser session.

## Local Simulation Contract

- `POST /api/auth/login` accepts JSON `driver_id` and `pin`, verifies the PIN against the stored bcrypt hash, and returns `success` plus the driver ID/name. It sets the opaque session only in a `Secure; HttpOnly; SameSite=Lax` cookie with an eight-hour lifetime; it does not return the token in JSON.
- `GET /api/Rute/Get` requires that session cookie and returns only the authenticated driver's routes as an array of iPhone-shaped route-stop rows. It does not accept credentials in the query string.
- `GET /api/Rute/GetComments?deliveryid=...` and `POST /api/Rute/WriteComment` use the existing `delivery_comments` table and require the same session cookie. The POST accepts `DeliveryID` and `Comment`; the author is taken from the session, not request data. Both operations verify that the delivery belongs to the driver.
- `GET /api/historicroute/GetHistoricRoutes` and `GET /api/historicroute/GetHistoricRouteDetails?actualRouteid=...` require the session cookie and enforce driver ownership. They project the existing `routes` and `deliveries` rows into `HistoricRoute` and `HistoricRouteStop` fields; no history-specific table is added.
- `GET /api/v2/plukliste/get?actualrouteId=...` returns package rows in descending stop order using the existing `delivery_packages` table. `ArtID` and `PakkeID` are package barcodes; unavailable hide-details state defaults to `false` because that field is not persisted.
- `GET /api/v2/plukliste/updateshowdetails?pakkeId=...&hideDetails=...` records the boolean in audit metadata and the list endpoint returns the latest value. This avoids a schema field while retaining the state across reloads.
- `GET /api/v2/plukliste/close?actualrouteId=...` records a driver-owned route close; `GET /api/v2/plukliste/getleveringsstatus?actualrouteId=...` returns `5` after close and `0` before close. The supplied `bruger` query value is ignored; identity comes from the session.
- The HTML route-wide pick-list view uses descending stop order, the existing scan status route, and the upload/status routes for damage photos. The missing-package status `9` is rejected until warehouse-admin authorization exists; the UI keeps that action disabled.
- `POST /api/v1/pakkestatus/insert` requires a session and package ownership. Status `91` marks a package scanned; statuses `19`/`20` and simulator terminal statuses `101`/`102`/`105` record per-package completion. The parent delivery becomes `LEVERET` only after every package has a completion event, then route status is recalculated and tracking is revoked. Simulator exception statuses `103`/`104`/`106` require a comment, which is saved in `delivery_comments`, and remain nonterminal; other source-observed package codes are audited without replacing scan state. `LastStatusId` is a simulator extension. IDs `101`-`106` and their policies are synthetic pending production verification.
- `GET /api/delivery/getdelivery?pakke_id=...` returns the iPhone `Delivery` fields from the package, route, and delivery rows. `Hub` and `MappeNavn` are `null` because the simulator does not store those values.
- `PUT /api/Delivery/Update/` requires the session cookie and package ownership. It stores `Weight` and `Volume` as an append-only `DELIVERY_MEASUREMENTS_UPDATED` audit record; barcode lookup returns the latest recorded values. Other submitted DTO fields are not persisted.
- `GET /api/DeliveryHeader/GetHeaderFromPakkeId?pakkeId=...` and `POST /api/DeliveryHeader/UpdateHubAndRemark` require session ownership. Header values are stored in audit JSON; only hub planning statuses `61` and `62` are accepted. No header columns are added.
- `GET /api/v1/deliverystatus/get` requires a session and returns six simulator delivery actions with IDs `101`-`106`. These IDs and requirement flags are local simulation policy, not values verified from production.
- `POST /api/Pakke/UploadFile/` accepts one validated multipart image with `deliveryId` and `imageType` (`IMG` or `SIG`), requires session ownership, stores it through the protected upload pipeline, and returns a protected API media path as a JSON string.
- `POST /api/DeliveryHeader/SendSMSAndUpdate` and `GET /api/DeliveryHeader/UpdateAdviseringTime?deliveryId=...` are simulation-only audit stubs. They verify ownership, return `simulated: true`, and never call the external SMS provider or store message text/phone in audit metadata.
- The existing `GET /api/deliveries/:deliveryId/packages` and package scan endpoint also require a session and verify driver ownership. The scan endpoint rejects cross-driver route requests.
- The existing `POST /api/deliveries/:deliveryId/photo` completion/status endpoint verifies delivery ownership before changing status or media.
- History fields without simulator data are placeholders: `LaveringsStatus` is `0`, and unavailable historic stop values such as customer order reference/address line 2 are null. The list currently includes all routes assigned to the driver; production's exact historical filtering is unverified.
- Route rows include `Date`, `DeliveryID`, `Colli`, `StopNrTekst`, `pakke_indhold`, `DestName`, `DestTelephone_Mob`, `DestAdr`, `DestZip`, `DestCity`, `DelTime`, `DeliveryStatus`, `Planning_Status`, `StopNr`, `RouteRef`, `ActualRouteId`, `Actual`, `Vægt`, `Volumen`, and `DeliveryText`.
- The HTML groups those rows by `ActualRouteId` for route cards. `Planning_Status` uses the simulator's effective route-status calculation, matching the existing route API.
- Route, stop, comment, history, and package endpoints require a session and enforce driver ownership. Local checks confirmed anonymous requests receive `401` and cross-driver operations receive `403`.

## Verification Notes

- Authentication requirements above describe headers/body/query values sent by the client, not server authorization policy.
- The iPhone `Pakke/UploadFile/` call sites omit an Authorization header; the simulator intentionally requires its secure browser session and checks delivery ownership.
- The iPhone client concatenates several query strings directly. The simulator should accept properly encoded values; do not copy unsafe URL construction into the HTML client.
- No production credentials or live API calls were used to produce this inventory.