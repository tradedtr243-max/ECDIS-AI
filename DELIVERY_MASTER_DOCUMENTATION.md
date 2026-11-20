# ECDIS.AI — Intelligent Maritime Navigation & AI Decision Support Platform
## Master Delivery Documentation, Security Audit, API Reference & Release Guide

---

## 1. REGULATORY & SAFETY CLASSIFICATION (SECTION 13)
**ECDIS.AI** is classified as an **Intelligent Maritime Navigation Assistance and Decision-Support Platform**.
- It is **NOT** a SOLAS-certified primary Electronic Chart Display and Information System (ECDIS) under IMO Resolution MSC.232(82) / IEC 61174.
- It must **never** replace approved bridge navigation equipment, official hydrographic paper/ENC publications, visual lookout (COLREG Rule 5), or the Master's overriding authority and judgment.

---

## 2. OWNER ADMINISTRATION GUIDE (SECTION 6)
- **Designated Owner Account**:
  - Default Email: `owner@ecdis.ai` (configurable via `OWNER_EMAIL` in `.env`)
  - Role: `owner` (`isOwner = true`)
  - Entitlement: Permanent `owner_entitlement` independent of Google Play Billing.
- **Administrative Capabilities**:
  1. Open the **Owner Authority** console in the top navigation bar.
  2. **Authorize Users & RBAC**: Create accounts and assign roles (`Administrator`, `Navigation Officer`, `Viewer`, or `Custom Role` with granular permission codes: `navigation:view`, `voyage:manage`, `charts:manage`, `alerts:acknowledge`, `ai:query`, `users:manage`, `system:configure`).
  3. **Privilege Escalation Protection**: The server strictly blocks any attempt to create a second Owner, downgrade/suspend/delete the Owner account, or escalate another user to Owner.
  4. **Public Registration Lock**: Public self-registration is disabled by default (`allow_public_registration = false`). Only the Owner can toggle this setting.

---

## 3. USER GUIDE (NAVIGATION, CHARTS, ROUTES, AIS, WEATHER, AI & OFFLINE)
1. **Interactive S-52 Nautical Chart Workspace**:
   - Pan and zoom across 4 hydrographic ENC cells (`ENC-SUZ-101` Suez Approach, `ENC-GIB-204` Strait of Gibraltar, `ENC-HOR-302` Strait of Hormuz, `ENC-RED-401` Bab el-Mandeb).
   - Toggle hydrographic layers: Depth Soundings (m), Safety Contours (`10m/15m/20m`), IALA Region A Buoys & Lighthouses, Restricted/Reef Hazard Polygons, and TSS Lanes.
   - Activate **EBL/VRM** to measure True Bearing (`°T`), Magnetic Bearing (`°M`), and Range (`NM`) from Own Ship to any cursor coordinate.
2. **GPS & Data Provenance**:
   - Click the GPS status badge in the top HUD to switch between **Live Hardware GPS** (`navigator.geolocation.watchPosition`) and explicitly labeled **Simulated Bridge Telemetry**.
3. **Voyage & Route Planning**:
   - Select or create voyages, edit waypoints, or click **Plot WP** on the chart to add waypoints interactively.
   - Click **Save & Verify Route**: The server checks every waypoint and route leg against ENC chart coverage bounds, chart freshness (`up_to_date` vs `outdated`), shallow soundings vs. vessel safety contour (`15.0m`), and restricted polygons. Routes with hazards are strictly flagged as `UNVERIFIED`.
   - Export routes to **GPX 1.1 XML** or import routes from **GPX / CSV**.
4. **Offline Autonomous Mode**:
   - Cache ENC chart packages with SHA-256 verification in the **ENC Chart Manager**.
   - Toggle **Offline Mode** in the top bar: Live AIS and online weather are explicitly disabled while cached charts, routes, and local GPS logging continue operating and synchronize automatically when online connectivity returns.

---

## 4. API DOCUMENTATION
- `GET / POST /api/auth`: PBKDF2-SHA512 login, session validation, logout, password change, GDPR JSON data export, and non-owner account deletion.
- `GET / POST /api/workspace`: Loads vessel profile, ENC charts, offline packages, voyages/waypoints, AIS targets, weather, alerts, and syncs offline GPS queues.
- `POST /api/voyages`: Saves, activates, deletes, imports (GPX/CSV), and runs hydrographic hazard verification (`verifyRouteSafety`) on routes.
- `POST /api/charts`: Caches SHA-256 offline chart packages and applies Notice to Mariners updates.
- `POST /api/weather`: Queries live Open-Meteo Marine & WMO GFS weather forecasts and stores records in PostgreSQL.
- `POST /api/alerts`: Acknowledges and records bridge navigation alarms across all 10 alert categories.
- `POST /api/ai`: Bilingual (AR/EN) AI decision-support engine returning strictly separated `verifiedFactsJson` and `aiAnalysisText`.
- `GET / POST /api/subscriptions`: Server-side Google Play Billing verification boundary (`ecdis_pro_3m` / `pro-3m-usd-499`, USD 4.99 / 3 months) and purchase restoration.
- `GET / POST /api/admin`: Owner RBAC management, account suspension, system settings, and immutable security audit logs.
- `GET /api/qa-suite`: Executes 10 live automated verification checks across database, security, math, route hazards, GPX, and i18n.

---

## 5. SECURITY AUDIT REPORT (SECTION 8)
- **Authentication**: 100,000-iteration PBKDF2-SHA512 with 128-bit per-user random salt and `crypto.timingSafeEqual`.
- **Brute-Force Protection**: Automatic 15-minute account lockout after 5 consecutive failed password attempts, logged in `audit_logs`.
- **Session Security**: 256-bit cryptographically random session tokens stored as SHA-256 hashes in PostgreSQL with `httpOnly` and `sameSite=lax` cookies.
- **Database & Injection Protection**: Parameterized queries via Drizzle ORM across all 17 PostgreSQL tables; XML entity escaping on GPX exports.
- **Secrets Management**: Zero hardcoded API keys or credentials; all external keys read exclusively from `process.env`.

---

## 6. GOOGLE PLAY RELEASE CHECKLIST & REMAINING EXTERNAL CREDENTIALS
- **Target Subscription**:
  - Product ID: `ecdis_pro_3m`
  - Base Plan ID: `pro-3m-usd-499`
  - Price: `USD 4.99` every 3 months
- **External Credentials Inventory & Blockers**:
  1. `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`: Required in production `.env` to enable live Google Play Developer API cryptographic purchaseToken verification. Until provided, `/api/subscriptions` holds submitted tokens in `pending_verification` and never fakes payment activation.
  2. `AISSTREAM_API_KEY` / `MARINETRAFFIC_API_KEY`: Required to switch from explicitly labeled `SIMULATED DEMO AIS TARGETS` to live satellite/terrestrial AIS feeds.
  3. **Official S-63 Encrypted ENC Permits**: Requires hydrographic office user permit keys if commercial encrypted S-63 cells are loaded in addition to public S-57/OpenSeaMap hydrographic data.
