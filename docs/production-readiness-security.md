# Production Integration and Security Readiness

**Status:** planning document, 2026-10-02
**Scope:** production integration requirements and security risks visible from the iPhone client source. This is not a source-code audit of the real backend.

## Evidence and Limits

The iPhone app configures its BFT API base as `https://appapi.bftlogistik.dk/api/` in `BFTAPP/BFTAPP/Model/ApiModel.cs`. Its request patterns and client-side security behavior can be inspected, but the production API implementation, database, IIS configuration, logs, and network controls are not in this repository.

No production credentials or authenticated production requests were used. A credential-free CORS preflight to `Rute/Get` from the current development origin (`https://rahrnet.duckdns.org`) returned `405 Allow: POST` and no `Access-Control-Allow-Origin` header when requesting `GET` with `Authorization`. This is evidence that direct browser use from that development origin is not established; it does **not** determine policy for the future production frontend origin.

Potential backend findings below are explicitly marked unknown unless the iPhone source proves the client behavior. The simulation backend in this repository is not treated as the production backend.

## Required Production Shape

The frontend must use its **new production origin**, not `rahrnet.duckdns.org`. Keep API calls on a relative `/api/` path where possible:

```text
Driver browser
  -> https://<production-frontend-domain>/
  -> same-origin /api/ reverse proxy or backend-for-frontend
  -> real BFT API at its approved internal/HTTPS address
  -> production database (API-side access only)
```

The API proxy/adapter must be deployed with the production environment and reachable through the new frontend domain. Changing the frontend domain alone does not adapt the different APIs or login methods. Do not point browser code at the development host.

### Production deployment prerequisites

- Select the production frontend hostname, configure DNS, and install a valid certificate for that hostname. Replace the development `server_name` and certificate mounts in `frontend/nginx.conf` for the production deployment.
- Prefer a same-origin `/api/` proxy to the production API or to a server-side adapter. Do not expose an adapter credential or upstream password in HTML, JavaScript, query parameters, or `localStorage`.
- If the browser must call a separate API origin directly, the API owner must enable CORS for the exact production origin, required methods, and headers. Credentialed cookie requests additionally require an explicit origin (not `*`), `Access-Control-Allow-Credentials`, compatible cookie attributes, and CSRF/origin protection.
- Agree on a browser-safe authentication contract. Preferred: `POST` login and an expiring server session in a `Secure; HttpOnly; SameSite` cookie, or a short-lived token not derived from a reusable password. If the real API remains legacy-only, put its credential exchange in a controlled server-side adapter and keep upstream credentials server-side.
- Confirm and document the production route/status IDs, response fields, upload behavior, and all 21 BFT method/path operations. The simulator's delivery-status IDs `101`-`106` are synthetic and must not be sent to production as if they were authoritative.
- Confirm how production represents pause data, warehouse-admin confirmation, driver roles, and package fields. The web integration must support the iPhone pause workflow, while replacing `User/SignIn`'s credential-bearing GET with a browser-safe POST/session or server-side adapter.
- Keep photo/signature downloads behind driver authorization. Configure equivalent upload size, image-content validation, malware/content handling, retention, and ownership checks on the production path.
- Route SMS through an approved server-side provider integration using managed secrets. The simulator's SMS/advisory handlers are audit-only and never send messages.
- Keep PostgreSQL private to the API tier. Do not publish database or internal API ports to the public internet. Configure production backups, tested restore, monitoring, alerting, audit retention, and incident ownership.
- Run the same frontend workflows against a production-like staging environment with non-production accounts before cutover. Include anonymous, wrong-driver, expired-session, upload, status-transition, and logout tests.

## Risks Evidenced by the iPhone Client

These findings describe client behavior in the checked-in iPhone source. A correctly designed server may mitigate some consequences, but that cannot be verified from this repository.

| Finding | Evidence in client | Production risk / required action |
|---|---|---|
| TLS certificate validation is disabled | `BFTAPP/BFTAPP/Helper/RestCertHelper.cs` sets `ServerCertificateCustomValidationCallback` to always return `true`. | The app can accept an invalid or attacker-controlled certificate, enabling interception of credentials and delivery data. Remove the callback and verify the production certificate chain on every platform. |
| Login password is sent in a GET query | `UserHelper.SignIn` calls `User/SignIn?username=...&password=...`; `BFTHelper.Hash` currently returns the input unchanged. | URLs can be retained in web-server/proxy logs, diagnostics, and telemetry. Replace with a POST-based credential exchange and redact historical/current query logging. |
| Reusable credentials are persisted on device | `BFTAPP/BFTAPP/Data/BftSettings.cs` stores `Password` and `BasicAuthHeader` through MAUI `Preferences`. | A device/app-data compromise exposes reusable credentials. Prefer expiring server sessions and platform secure storage only when client storage is unavoidable; support revocation and rotation. |
| Basic auth is reused across API calls | Helpers attach the saved Basic Authorization header. | Base64 is encoding, not encryption; protection depends entirely on correctly validated TLS. Migrate to scoped, expiring sessions/tokens and enforce object ownership server-side. |
| SMS provider credentials are embedded in app source and query parameters | `BFTAPP/BFTAPP/Helper/SMSHelper.cs` builds a provider URL with username/password/message query fields. | Credentials can be extracted from the app and requests can leak through URL logs. Revoke/rotate exposed credentials, remove them from the app, and send SMS only through a server-side service with redacted logs. |
| A live-labelled payment key is embedded in source | `BFTAPP/BFTAPP/Helper/Constants.cs` contains a QuickPay API key marked `LIVE`. | Treat it as exposed: verify its scope/use, revoke or rotate it, and move payment secrets to a managed server-side secret store. |
| Android signing secrets and signing keys are in the app project | `BFTAPP/BFTAPP/BFTAPP.csproj` contains signing passwords; keystore files are present in the project tree. | Anyone with the source/build artifact may be able to sign releases. Rotate exposed signing credentials and follow the platform's key-rotation/continuity procedure; move secrets to protected CI signing configuration. |
| Upload call sites omit Authorization headers | `PakkeHelper.UploadPhoto` and `UploadSignature` send multipart requests without adding the Basic Authorization header. | The real API must independently authenticate and authorize each upload against the assigned driver/delivery; do not assume obscurity of a delivery/package ID is access control. |
| A development tunnel is configured for the TnT service | `ApiModel.TnTUri` points to a `devtunnels.ms` hostname. | Confirm this is not used by production builds; replace with an approved production endpoint and prevent dev-tunnel URLs from shipping. |

Secrets found in source are intentionally not reproduced in this document. Rotate credentials that may have been committed or distributed, and assess repository history and released app packages when deciding exposure scope.

## Production Backend Questions to Verify

Because the production server source is unavailable, these are open verification items, not confirmed server vulnerabilities:

- Does every endpoint require authentication? Does every route, delivery, package, comment, and upload operation verify that the resource belongs to the authenticated driver?
- Can callers forge a `driver_id` or `userId` in a body/query to read locations, create tracking links, post events, or change delivery state?
- Are credentials, Authorization headers, SMS content, tokens, and personal data redacted from IIS, reverse-proxy, application, error, and analytics logs?
- Is login rate-limited and protected against PIN/password guessing? Are lockout/alerting policies appropriate for driver accounts?
- What are session/token lifetime, revocation, logout, and concurrent-session rules? Are authorization decisions server-side?
- What CORS policy applies to the **actual production frontend origin**? Does the real server support the HTTP methods and preflight required by the browser? Resolve the observed iPhone GET versus preflight `Allow: POST` discrepancy.
- Are delivery photos/signatures private by default, size/type validated by content, access-audited, and deleted according to a retention policy?
- Are APIs and SQL reachable only through approved network paths? Are backups encrypted, access-controlled, and restoration-tested?
- What status IDs and flags require comments, photos, signatures, or warehouse-admin confirmation? Confirm these from the production API contract, not the simulator's synthetic catalog.

## Suggested Cutover Order

1. Obtain the production frontend hostname, API owner/contact, staging URL, and authoritative API/auth documentation.
2. Decide whether production will gain a secure browser-compatible API or whether a server-side adapter will bridge the legacy API.
3. Resolve CORS/method behavior and the login/session contract in staging before configuring the production frontend.
4. Rotate/remove exposed mobile-app secrets and require strict certificate validation in any future native build.
5. Complete endpoint contract and authorization tests in staging; only then switch the production deployment's `/api/` upstream.