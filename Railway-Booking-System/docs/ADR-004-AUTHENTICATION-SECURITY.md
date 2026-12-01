# ADR-004: Authentication Session Architecture, Cookie Security, and Migration Plan

- **Status:** Accepted — Ready for Phase C (Phase B.1 Review Revision)
- **Date:** 2026-11-28
- **Supersedes:** Prior unpersisted ADR-004 chat drafts (no `ADR-004*` file existed on disk prior to this document)
- **Baseline References:**
  - [RAILORA_AUTH_SESSION_REVIEW.md](file:///D:/railway_booking/docs/RAILORA_AUTH_SESSION_REVIEW.md)
  - [RAILORA_QA_TEST_PLAN.md](file:///D:/railway_booking/docs/RAILORA_QA_TEST_PLAN.md)
  - [RAILORA_STEP_15C_RENDER_DEPLOYMENT_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_15C_RENDER_DEPLOYMENT_REPORT.md)
  - [RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md)
  - [RAILORA_STEP_9_VERCEL_STATUS_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_9_VERCEL_STATUS_REPORT.md)
  - [RAILORA_STEP_16D_SECURITY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_16D_SECURITY_AUDIT.md)

---

## 1. Context & Architectural Decision

### 1.1 Current As-Built Gaps
Inspection of the current frontend and backend codebase confirms the following concrete vulnerabilities and functional gaps:
1. **Browser Token Persistence:** The frontend persists the full session (including `accessToken` and `refreshToken`) in `localStorage` under `railora_auth_session` ([session.ts](file:///D:/railway_booking/railora/src/features/auth/session.ts)), leaving long-lived refresh tokens readable by any script executing in the origin.
2. **Backend JSON Refresh Token Exposure:** `AuthController.refresh` ([AuthController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/AuthController.java#L127-L152)) and `AuthController.login` return `refreshToken` inside the `AuthResponse` JSON payload, asserted by existing tests ([AuthTokenRoleTests.java](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/AuthTokenRoleTests.java#L96), [UserSecurityAuthorizationTests.java](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/UserSecurityAuthorizationTests.java#L236) / [L254](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/UserSecurityAuthorizationTests.java#L254), [SecurityHardeningIntegrationTests.java](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/SecurityHardeningIntegrationTests.java#L176) / [L266](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/SecurityHardeningIntegrationTests.java#L266) / [L270](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/SecurityHardeningIntegrationTests.java#L270) / [L342](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/SecurityHardeningIntegrationTests.java#L342), and [AuthApi.test.ts](file:///D:/railway_booking/railora/src/test/AuthApi.test.ts)).
3. **Unused Silent Refresh & Missing Cross-Tab Coordination:** The response interceptor in [api-client.ts](file:///D:/railway_booking/railora/src/lib/api-client.ts#L35-L41) performs no `401` refresh recovery. Simply adding per-tab refresh rotation triggers false token reuse detection (`RefreshTokenService.rotateRefreshToken` calls `revokeAllForUser` when an already-revoked token is replayed in [RefreshTokenService.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/service/RefreshTokenService.java#L54-L73)).
4. **Over-Broad Logout Revocation:** `AuthController.logout` ([AuthController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/AuthController.java#L154-L165)) unconditionally invokes `refreshTokenService.revokeAllForUsername(authentication.getName())` whenever an authenticated principal is present, terminating active sessions across **all** devices on a single-tab sign-out.
5. **Unguarded / Inconsistent Registration Surface:**
   - `UserServiceImpl.registerUser` ([UserServiceImpl.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/service/UserServiceImpl.java#L36-L49)) throws raw `RuntimeException("Username already exists")` / `RuntimeException("Email already exists")` before BCrypt hashing, leaking field distinction, creating a timing oracle, and producing error-handling failures (`500`/`401` audit findings).
   - Two separate public registration endpoints exist in `SecurityConfig` ([SecurityConfig.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/config/SecurityConfig.java#L116-L118)): `POST /api/auth/register` ([AuthController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/AuthController.java#L67-L71)) and `POST /api/users/register` ([UserController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/UserController.java#L28-L31)), both calling `userService.registerUser(...)` without dedicated registration rate limiting.
   - `AuthController.resolveClientIp` trusts `X-Forwarded-For` header ordering directly, enabling trivial rate-limit bypass unless trusted-proxy extraction is enforced.
6. **Direct Cross-Origin Vercel → Render API Wiring:** Current production configuration points `VITE_API_BASE_URL` directly to `https://railora-backend-298b.onrender.com/api` ([RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md#L119)), and neither workspace currently defines a Vercel `/api/:path*` proxy rewrite.

### 1.2 Decision (Option A — Selected for Phase C)
Adopt **Short-Lived In-Memory Access Tokens + Host-Only `HttpOnly` Refresh Cookies via Same-Origin `/api` Proxy**, coordinated by:
- **In-memory `accessToken`** (`jwt.access-expiration-ms=900000`, 15 minutes in [application.properties](file:///D:/railway_booking/src/main/resources/application.properties#L12)) held solely in JS memory (`AuthContext` / `api-client.ts`) and sent explicitly via `Authorization: Bearer <token>`. Never persisted to `localStorage`, `sessionStorage`, or `IndexedDB`.
- **Host-only `HttpOnly; SameSite=Lax` refresh cookie** (`railora_refresh_token`, `Path=/api/auth`, `Max-Age=604800` matching `jwt.refresh-expiration-ms=604800000` in [application.properties](file:///D:/railway_booking/src/main/resources/application.properties#L13), `Secure` in HTTPS production) issued and consumed exclusively through same-origin `/api/auth/*` endpoints via Vercel rewrite in production and Vite dev proxy locally. No `Domain` attribute is emitted.
- **No `refreshToken` in JSON responses** (`AuthResponse` drops `refreshToken`).
- **Two-tier Refresh Coordination:** Per-tab single-flight Axios promise mutex + cross-tab Web Locks API (`navigator.locks.request`) + `BroadcastChannel` (`railora_auth_sync`) and non-secret metadata timestamp (`railora_refresh_meta`) to prevent parallel rotations and false reuse revocations.
- **Separated Logout Semantics:** Default `POST /api/auth/logout` revokes only the current session's refresh token; explicit `POST /api/auth/logout-all` revokes all refresh tokens for the authenticated user.

---

## 2. Verified Production Topology & Exact Backend URL

### 2.1 URL Verification Evidence (`railora-backend-298b.onrender.com` vs `railora-backend-298.onrender.com`)
Repository and deployment report inspection definitively resolves the backend hostname discrepancy:

| Artifact | Verified Value | Source Evidence |
| :--- | :--- | :--- |
| **Verified Production Backend URL** | **`https://railora-backend-298b.onrender.com`** | [RAILORA_STEP_15C_RENDER_DEPLOYMENT_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_15C_RENDER_DEPLOYMENT_REPORT.md#L7-L10) (`Production URL: https://railora-backend-298b.onrender.com`, Service Name: `railora-backend`, Service ID: `srv-dbm7ptuc6qcc73880cmg`, Deployment ID: `dep-dbrfanou01pc73b302kg`) |
| **Render Slug & Env Evidence** | `railora-backend-298b` / `https://railora-backend-298b.onrender.com/api` | [RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md#L119), [RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md#L145) |
| **Additional Report Confirmations** | `https://railora-backend-298b.onrender.com` | [RAILORA_STEP_15E_MEMORY_OPTIMIZATION_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_15E_MEMORY_OPTIMIZATION_REPORT.md), [RAILORA_STEP_15B_PUSH_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_15B_PUSH_REPORT.md), [RAILORA_STEP_16A_COMPLETE_SYSTEM_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_16A_COMPLETE_SYSTEM_AUDIT.md), [RAILORA_END_TO_END_TEST_RESULTS.md](file:///D:/railway_booking/RAILORA_END_TO_END_TEST_RESULTS.md), [RAILORA_MASTER_IMPLEMENTATION_PROGRESS.md](file:///D:/railway_booking/RAILORA_MASTER_IMPLEMENTATION_PROGRESS.md), [RAILORA_STEP_5_RELEASE_CANDIDATE.md](file:///D:/railway_booking/RAILORA_STEP_5_RELEASE_CANDIDATE.md) |
| **Status of `railora-backend-298.onrender.com`** | **Typo / Not Found** | Zero occurrences across inspected repository files and deployment reports. Must never be used in `vercel.json` or env configs. |
| **Verified Production Frontend URL** | **`https://railora-frontend.vercel.app`** | [RAILORA_STEP_9_VERCEL_STATUS_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_9_VERCEL_STATUS_REPORT.md#L3-L4) (Project: `railora-frontend`) |

### 2.2 Infrastructure Constraints & Deployment Config Gaps
- **Render Compute Profile:** Render Free Tier (`512 MB` RAM limit with historical OOM-kill risk, `0.1–0.2` shared vCPU; [RAILORA_STEP_15C_RENDER_DEPLOYMENT_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_15C_RENDER_DEPLOYMENT_REPORT.md), [RAILORA_STEP_15E_MEMORY_OPTIMIZATION_REPORT.md](file:///D:/railway_booking/RAILORA_STEP_15E_MEMORY_OPTIMIZATION_REPORT.md)) and **50–90 seconds** cold wake-up latency ([RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md#L171)).
- **CRITICAL REPOSITORY & VERCEL CONFIG GAP (Phase C Prerequisite):**
  - `D:\railway_booking` has no root `.git` repository; `D:\railway_booking\railora` is on branch `feature/railora-auth-ui` and currently has **no `vercel.json` file**.
  - Canonical git repository [D:\railway-github-check\Railway-Booking-System\railora\vercel.json](file:///D:/railway-github-check/Railway-Booking-System/railora/vercel.json#L1-L9) (on `main`) contains **only** the SPA catch-all rewrite `/(.*) -> /index.html` and **does not** yet proxy `/api/:path*`.
  - Meanwhile, [RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md#L119) records that Vercel environment variable `VITE_API_BASE_URL` currently points directly to `https://railora-backend-298b.onrender.com/api`.
  - **Required Phase C Fix:** Add `{ "source": "/api/:path*", "destination": "https://railora-backend-298b.onrender.com/api/:path*" }` **above** the SPA fallback rule in `railora/vercel.json`, synchronize repositories cleanly, and remove `VITE_API_BASE_URL` (or set `VITE_API_BASE_URL=/api`) in the Vercel Dashboard so [api-client.ts](file:///D:/railway_booking/railora/src/lib/api-client.ts#L14) routes all traffic same-origin via `/api`.

```text
Production Target Topology (After Phase C Cutover):
  Browser (https://railora-frontend.vercel.app)
     │  Same-origin XHR/Fetch -> /api/*
     │  - Sends host-only HttpOnly cookie on /api/auth/* (Path=/api/auth)
     │  - Sends explicit Authorization: Bearer <accessToken> on protected API calls
     ▼
  Vercel Edge Rewrite (railora-frontend.vercel.app/api/:path*)
     │  Rewrites BEFORE SPA fallback /(.*) -> /index.html
     │  Proxies to https://railora-backend-298b.onrender.com/api/:path*
     ▼
  Render Spring Boot Backend (srv-dbm7ptuc6qcc73880cmg)
     │  512 MB RAM / PostgreSQL (V1__initial_schema.sql)
     └─ Emits Set-Cookie (host-only, no Domain) + JSON { accessToken, ... }
```

---

## 3. Corrected XSS Threat Model & Defense-in-Depth

### 3.1 Rejection of Absolute Security Claims
No client-side web architecture is **"100% immune to XSS"** or immune to cross-browser cookie lifecycle heuristics (e.g., Safari ITP). All absolute claims are removed. Moving refresh tokens into an `HttpOnly` cookie changes **what an XSS payload can exfiltrate offline**, not **what XSS can execute online**:

1. **`HttpOnly` Boundary (What It Mitigates):**
   - `document.cookie` cannot read `railora_refresh_token`.
   - Eliminates trivial bulk token scraping from `localStorage` (`railora_auth_session`) for offline replay from an attacker's server after the victim leaves the page.
2. **Residual Same-Origin XSS Risks (What Remains Exploitable):**
   - **Active In-Session Token/Endpoint Abuse:** Because `POST /api/auth/refresh` is same-origin on `https://railora-frontend.vercel.app`, injected JavaScript executing in the browser can invoke `fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })`, let the browser attach the `HttpOnly` cookie automatically, **read the returned JSON `accessToken`**, and send authenticated booking, cancellation, or payment requests with `Authorization: Bearer <accessToken>` for as long as the attacker's script remains active.
   - **In-Memory Theft:** Injected JS executing in the page context can hook Axios interceptors, `window.fetch`, React state, or closure getters to read the live in-memory `accessToken` directly during the session.
   - **Destructive / Abuse Actions:** XSS can trigger `POST /api/auth/logout`, `POST /api/auth/logout-all`, or abuse permitted routes while the tab is open.

### 3.2 Mandatory XSS Defense-in-Depth Controls
Because `HttpOnly` cookies do **not** neutralize XSS impact, Phase C must enforce application-level XSS prevention alongside cookie hardening:
1. **Strict Content Security Policy (CSP):**
   - **Frontend (`railora/vercel.json` headers):** Currently [index.html](file:///D:/railway_booking/railora/index.html) loads Google Fonts (`https://fonts.googleapis.com` and `https://fonts.gstatic.com`). Enforce a strict CSP tailored to those exact font origins (or self-host fonts in Phase C to eliminate external font origins completely):
     - `default-src 'self'`
     - `script-src 'self'` (no `'unsafe-inline'`, no `'unsafe-eval'`)
     - `style-src 'self' https://fonts.googleapis.com` (prefer removing inline styles if present; tighten before `'unsafe-inline'`)
     - `font-src 'self' https://fonts.gstatic.com`
     - `connect-src 'self'` (assuming `/api` same-origin proxy + verify Razorpay checkout script/connect domains if inline checkout scripts are introduced later)
     - `img-src 'self' data:`
     - `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, `form-action 'self'`
   - **Backend API Responses ([SecurityConfig.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/config/SecurityConfig.java)):** Remediate `SEC-05` from [RAILORA_STEP_16D_SECURITY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_16D_SECURITY_AUDIT.md) by configuring `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` and enforcing standard anti-MIME-sniffing headers (`X-Content-Type-Options: nosniff`) on JSON API endpoints.
2. **Output Encoding & Safe DOM Hygiene:**
   - Rely exclusively on React JSX text interpolation auto-escaping.
   - Prohibit `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, and `new Function(...)` in code review and lint rules.
   - Enforce safe redirect validation on URL query parameters: [LoginPage.tsx](file:///D:/railway_booking/railora/src/features/auth/LoginPage.tsx#L30) validates `redirectParam`; ensure [RegisterPage.tsx](file:///D:/railway_booking/railora/src/features/auth/RegisterPage.tsx) applies the same open-redirect validation on `redirectParam` (allowing relative internal paths only).
3. **Dependency & Supply-Chain Hygiene:**
   - Commit deterministic `package-lock.json` (`npm ci` in CI per [ci.yml](file:///D:/railway-github-check/Railway-Booking-System/.github/workflows/ci.yml)), run automated `npm audit --audit-level=high` checks on PRs, and restrict runtime third-party scripts.

---

## 4. Same-Tab and Cross-Tab Refresh Coordination

### 4.1 Why Naive Approaches Fail Under Rotating Refresh Tokens
`RefreshTokenService.rotateRefreshToken` ([RefreshTokenService.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/service/RefreshTokenService.java#L54-L73)) locks the token row with `findByTokenForUpdate(tokenValue)`, revokes the submitted token (`T1`), and issues a replacement token (`T2`). If a second request subsequently arrives presenting `T1`, `refreshToken.isRevoked()` is `true`, so `rotateRefreshToken` invokes `revokeAllForUser(user)` — **destroying every active refresh token across all devices and logging the user out immediately**. (Note for Phase C: `rotateRefreshToken` lines `63–65` currently also call `revokeAllForUser` on natural expiry `getExpiresAt().isBefore(Instant.now())`; Phase C should consider deleting/rejecting only the expired token rather than terminating healthy sessions on other devices, reserving `revokeAllForUser` strictly for revoked-token reuse detection.)

- **Why a per-tab Axios mutex fails:** Each browser tab has an isolated JS heap. Two tabs hitting `401` simultaneously (or booting simultaneously from background sleep) each believe no refresh is in progress and concurrently fire `POST /api/auth/refresh` with cookie `T1`. Request 1 rotates `T1 -> T2`; Request 2 hits the database with `T1`, observes `isRevoked() == true`, triggers `revokeAllForUser`, and invalidates the fresh `T2` session!
- **Why `BroadcastChannel` alone fails:** `BroadcastChannel.postMessage` is asynchronous event delivery, **not** an atomic lock or compare-and-swap barrier. Two tabs invoking `401` handling within the same tick both inspect empty local state, both dispatch `/api/auth/refresh`, and both transmit `T1` before either processes the other's message.

### 4.2 Three-Layer Coordination Architecture
Phase C implements a deterministic three-layer pipeline:

1. **Layer 1 — Per-Tab Single-Flight Promise Mutex (`api-client.ts`):**
   - Multiple concurrent `401 Unauthorized` responses inside Tab A coalesce onto one shared `inFlightRefreshPromise`.
   - Replayed requests set an internal `_retry = true` flag so any individual request triggers refresh at most once.
   - **Infinite Loop Exclusion:** Requests to `/api/auth/login`, `/api/auth/register`, `/api/users/register`, `/api/auth/refresh`, `/api/auth/logout`, and `/api/auth/logout-all` **never** enter the `401` auto-refresh interceptor.
2. **Layer 2 — Cross-Tab Exclusive Web Lock (`navigator.locks`):**
   - Inside `runCoordinatedRefresh()`, Tab A acquires an exclusive browser lock via `navigator.locks.request('railora_auth_refresh', async () => { ... })`.
   - **Both** silent `401` recovery **and** initial mount hydration (`AuthContext` startup + one-time legacy migration) acquire `'railora_auth_refresh'` so two tabs opened together serialize cleanly.
   - **Critical Timeout Rule (Avoiding Premature-Abort Reuse Detection):** A short fixed `AbortController` (e.g., `8,000 ms`) inside the Web Lock is **unsafe** against Render's `50–90 s` cold-start profile: if Tab A aborts its client fetch at `8 s` while Render commits `T1 -> T2` at `12 s` before returning the HTTP response, the browser cookie jar still holds `T1`; when Tab B immediately acquires the released lock and replays `T1`, the server detects token reuse and wipes the user's sessions! Therefore:
     - Do **not** cancel and hand off the lock mid-flight on an `8 s` timer.
     - Use a cold-start-tolerant request timeout on `/api/auth/refresh` (e.g., `75,000–95,000 ms`, showing non-blocking "Restoring session / Waking server..." indicator during initial mount if > `3 s`) and hold the Web Lock until the HTTP response settles or the transport definitively fails.
3. **Layer 3 — Cross-Tab State Sync via `BroadcastChannel` + Non-Secret Metadata Check:**
   - Before Tab A releases `'railora_auth_refresh'` after a `200 OK` refresh:
     1. Tab A updates its in-memory `accessToken` and writes a **non-secret** metadata timestamp/generation object to `localStorage` under `railora_refresh_meta` (e.g., `{ refreshedAtMs, generation }` — **zero tokens or secrets stored**).
     2. Tab A posts `{ type: 'TOKEN_REFRESHED', accessToken, expiresInMs, generation, refreshedAtMs }` over `BroadcastChannel('railora_auth_sync')`. (Because `BroadcastChannel` is strictly same-origin memory messaging, it never touches persistent storage and stays within the same XSS trust boundary documented in Section 3.)
   - When Tab B subsequently enters the `'railora_auth_refresh'` Web Lock:
     - First, Tab B checks whether `BroadcastChannel` already updated Tab B's in-memory `accessToken` *during* the wait (e.g., `inMemoryExpiry > now + SKEW_MS` and token differs from the failed `401` bearer token). If so, Tab B **skips the network call** and replays its queued request immediately!
     - Second, even if Tab B missed an in-flight broadcast event (e.g., freshly opened tab checking `railora_refresh_meta` timestamp, or `accessToken` still stale in Tab B), Tab B waits on `POST /api/auth/refresh` **after** Tab A's HTTP response already committed `Set-Cookie: T2` to the shared browser cookie jar. Thus Tab B sends `T2` (rotates `T2 -> T3`), **never `T1`**, eliminating reuse-detection false positives.

### 4.3 Crash, Delay, and Browser Fallback Semantics
- **Tab Crash While Holding Lock:** The W3C Web Locks specification binds locks to the active execution context/document; if Tab A crashes or closes abruptly, the browser immediately releases `'railora_auth_refresh'`.
  - If Tab A crashed *before* Render rotated `T1`, Tab B's cookie `T1` is unrevoked and refreshes normally.
  - If Tab A crashed *after* Render committed `T1 -> T2` in PostgreSQL but *before* the browser stored `Set-Cookie: T2`, Tab B sends `T1`, triggers `revokeAllForUser`, receives `401`, clears in-memory auth state, broadcasts `LOGOUT`, and cleanly prompts the user to sign in again (fail-closed, zero deadlock).
- **Delayed Response / Transient `5xx` or Network Drop:** If `/api/auth/refresh` times out or returns `502`/`503`/`504` (e.g., Render cold-start stall or outage), **do not** treat transient failure as an instant logout wipe ([RAILORA_AUTH_SESSION_REVIEW.md](file:///D:/railway_booking/docs/RAILORA_AUTH_SESSION_REVIEW.md) Finding #4) and **do not** aggressively auto-loop retries with `T1`. Release the lock, reject pending queued calls cleanly with a retryable session error, and offer explicit user retry ("Reconnect / Sign in again") on protected views. Only definitive `401`/`403` clears active session state.
- **Browsers Without `navigator.locks`:** Modern Chromium, Firefox, and Safari (>= 15.4) support Web Locks. In legacy browsers where `'locks' in navigator` is false: `localStorage` writes are **not** atomic compare-and-swap operations, so do **not** advertise a fallback lease as race-free. `sync.ts` implements a best-effort `localStorage` (`railora_refresh_lock`) + `BroadcastChannel` lease that waits for active peer refreshes and fails closed on contention rather than silently executing parallel refreshes; sub-millisecond simultaneous startup races across tabs in browsers lacking `navigator.locks` remain an accepted residual risk requiring explicit re-login.

### 4.4 Sequence Diagrams

#### Diagram A — Same-Tab Concurrent `401` Requests (Single-Flight Mutex)
```mermaid
sequenceDiagram
    autonumber
    participant UI as Tab A Components
    participant API as api-client Interceptor
    participant Lock as Web Lock + Mutex
    participant Proxy as Vercel /api Proxy
    participant BE as Render AuthController

    par Request 1 and Request 2 expire accessToken
        UI->>API: GET /api/bookings (Bearer oldJWT)
        UI->>API: GET /api/users/me (Bearer oldJWT)
    end
    Proxy-->>API: 401 Unauthorized (Req 1)
    Proxy-->>API: 401 Unauthorized (Req 2)
    API->>Lock: Req 1 starts inFlightRefreshPromise + acquires Web Lock
    Note over API,Lock: Req 2 awaits same inFlightRefreshPromise (no 2nd HTTP call)
    Lock->>Proxy: POST /api/auth/refresh (Cookie T1, Origin)
    Proxy->>BE: Forward Cookie T1 + Origin
    BE->>BE: Validate Origin, lock T1 row, revoke T1, issue T2 + newJWT
    BE-->>Proxy: 200 OK (Set-Cookie T2 Host-Only) + JSON newJWT
    Proxy-->>Lock: 200 OK + Set-Cookie T2 + JSON newJWT
    Lock->>API: Store newJWT in memory, broadcast TOKEN_REFRESHED, release Lock
    par Replay once with _retry = true
        API->>Proxy: GET /api/bookings (Bearer newJWT)
        API->>Proxy: GET /api/users/me (Bearer newJWT)
    end
    Proxy-->>UI: 200 OK (Both requests succeed)
```

#### Diagram B — Cross-Tab Concurrent Refresh Coordination (Web Locks + BroadcastChannel)
```mermaid
sequenceDiagram
    autonumber
    participant TabA as Tab A Interceptor
    participant TabB as Tab B Interceptor
    participant WebLock as navigator.locks railora_auth_refresh
    participant Jar as Browser Cookie Jar
    participant BC as BroadcastChannel railora_auth_sync
    participant BE as Render Backend (/api proxy)

    Note over TabA,TabB: Both tabs receive 401 simultaneously for expired oldJWT
    TabA->>WebLock: request railora_auth_refresh
    TabB->>WebLock: request railora_auth_refresh (queued by browser)
    WebLock-->>TabA: Granted lock exclusively
    TabA->>TabA: Check fresh inMemoryJWT != oldJWT -> false
    TabA->>BE: POST /api/auth/refresh (Jar sends Cookie T1)
    BE->>BE: Rotate T1 -> T2, create newJWT_A
    BE-->>Jar: Set-Cookie railora_refresh_token=T2 (Path=/api/auth)
    BE-->>TabA: 200 OK + JSON newJWT_A
    TabA->>TabA: Set in-memory accessToken = newJWT_A
    TabA->>BC: postMessage TOKEN_REFRESHED newJWT_A + railora_refresh_meta
    TabA->>WebLock: Release lock
    BC-->>TabB: Receive TOKEN_REFRESHED -> update Tab B in-memory accessToken
    WebLock-->>TabB: Granted lock exclusively
    TabB->>TabB: Re-check inMemoryJWT != oldJWT && fresh -> true!
    TabB->>WebLock: Release lock WITHOUT calling /api/auth/refresh
    par Both tabs replay failed API requests
        TabA->>BE: Replay with Bearer newJWT_A -> 200 OK
        TabB->>BE: Replay with Bearer newJWT_A -> 200 OK
    end
```

---

## 5. Separated Logout Semantics (Single-Session vs All-Device)

Current `AuthController.logout` ([AuthController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/AuthController.java#L154-L165)) revokes all tokens globally whenever `Authentication` is resolved (`revokeAllForUsername`). Phase C must split this into two distinct operations:

### 5.1 Endpoint & Semantic Comparison

| Dimension | Default Sign-Out: `POST /api/auth/logout` (Modified) | Global Sign-Out: `POST /api/auth/logout-all` (Proposed Phase C) |
| :--- | :--- | :--- |
| **User Intent** | Normal header "Sign out" button — logs out **this browser only**. | Explicit security control ("Sign out all devices") — revokes **every session** for the user. |
| **Auth Requirement** | `permitAll()` (works even if `accessToken` already expired) + strict `Origin`/`Referer` check (`403` on failure). | Requires valid `Authorization: Bearer <accessToken>` (`@PreAuthorize("isAuthenticated()")`) + `Origin`/`Referer` check when cookie is present. |
| **Backend Revocation** | Reads `railora_refresh_token` cookie (or temporary optional body fallback only if cookie absent during migration); calls **`refreshTokenService.revokeToken(token)` ONLY**. **MUST NOT** call `revokeAllForUsername`. | Calls **`refreshTokenService.revokeAllForUsername(authentication.getName())`** (deletes all rows for user via `deleteByUser` in [RefreshTokenService.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/service/RefreshTokenService.java#L100-L109)). |
| **Idempotency** | Returns `200 OK` even if cookie is missing, malformed, or already expired/revoked, while still emitting cookie-clear `Set-Cookie`. | Returns `200 OK` and emits cookie-clear `Set-Cookie` for the calling browser. Returns `401` if unauthenticated. |
| **Cookie Clearing** | Exact attribute match (Section 5.2). | Exact attribute match (Section 5.2). |
| **Other Tabs (Same Browser)** | Frontend posts `{ type: 'LOGOUT' }` over `BroadcastChannel('railora_auth_sync')` -> all same-browser tabs clear in-memory `accessToken`, clear any `railora_auth_session`, and purge user caches. | Frontend posts `{ type: 'LOGOUT' }` over `BroadcastChannel` -> all same-browser tabs clear memory + user caches. |
| **Other Devices (Phone / Desktop)** | **Remain signed in.** Their independent `refresh_tokens` DB rows stay active and unrevoked. | **Refresh blocked immediately; access tokens expire in <= 15 min.** Other devices fail their next `/api/auth/refresh` with `401`; however, existing stateless JWTs on those devices remain accepted until `jwt.access-expiration-ms` (`15 min`) expires (no server-side JWT blocklist or `tokenVersion` column exists in `V1__initial_schema.sql`). |

### 5.2 Exact Cookie Creation vs Deletion Attribute Matching
Browsers ignore `Set-Cookie` deletion if the `Path` or host/domain scope does not match cookie creation identically. Phase C must centralize cookie construction in a single Spring utility so login, refresh, logout, and logout-all never drift:

| Attribute | Cookie Creation (`/login`, `/refresh`) | Cookie Clearing (`/logout`, `/logout-all`, invalid refresh cleanup) |
| :--- | :--- | :--- |
| **Name** | `railora_refresh_token` | `railora_refresh_token` |
| **Value** | `<opaque UUID/CSPRNG token>` | `""` (empty string) |
| **Domain** | **Omitted (strictly host-only)** | **Omitted (strictly host-only)** |
| **Path** | `/api/auth` | `/api/auth` (**must match creation identically**) |
| **HttpOnly** | `true` | `true` |
| **SameSite** | `Lax` | `Lax` |
| **Secure** | Configurable property (`true` in production HTTPS; `false` only in local HTTP dev) | Matches configurable property (`true` in production; `false` in local HTTP dev) |
| **Max-Age / Expires** | `Max-Age=604800` (from `jwt.refresh-expiration-ms`) | `Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT` |

### 5.3 Frontend Selective Cache Purge on Logout
When signing out (or receiving `LOGOUT` over `BroadcastChannel`), `AuthContext` clears:
- In-memory `accessToken` and user state
- Legacy `localStorage.removeItem('railora_auth_session')` (defensive cleanup)
- User-scoped TanStack Query caches (e.g., `['bookings']`, `['user']`, Tatkal booking state, and active query mutations) **without** blindly destroying non-PII public train schedule/search caches if already cached.

---

## 6. Registration Abuse Protection & Enumeration Analysis

### 6.1 Current Vulnerabilities Found in Code
1. **Unhandled Exceptions & Field-Specific Leakage:** `UserServiceImpl.registerUser` ([UserServiceImpl.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/service/UserServiceImpl.java#L36-L42)) throws raw `RuntimeException("Username already exists")` and `RuntimeException("Email already exists")`.
2. **Duplicate Unguarded Registration Endpoint:** Both `POST /api/auth/register` ([AuthController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/AuthController.java#L67-L71)) and `POST /api/users/register` ([UserController.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/UserController.java#L28-L31)) are configured `.permitAll()` in [SecurityConfig.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/config/SecurityConfig.java#L116-L118) and invoke `userService.registerUser(dto)` without registration throttling.
3. **Spoofable Client IP & Proxy Ambiguity:** `AuthController.resolveClientIp` trusts `X-Forwarded-For` blindly (`split(",")[0]`, bypassing IP rate limits via spoofed headers — tested inconsistently with [SecurityHardeningIntegrationTests.java](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/SecurityHardeningIntegrationTests.java#L186)). Note also that another worktree ([RAILORA_BACKEND_API_CONTRACT_PHASE_1.md](file:///D:/railora-backend-worktree/Railway-Booking-System/docs/RAILORA_BACKEND_API_CONTRACT_PHASE_1.md)) documents a `ClientIpResolver` / `RAILWAY_TRUSTED_PROXY_CIDRS` mechanism not present on this workspace's backend code.

### 6.2 Why Generic HTTP `409` Alone Does Not Prevent Account Enumeration
Returning a uniform message on HTTP `409 Conflict` prevents **field-specific disclosure** (`username` vs `email`), **not** account enumeration itself:
1. **HTTP Status Oracle (`201 Created` vs `409 Conflict`):** Automated attackers sending candidate usernames or emails immediately observe `201` (account did not exist) vs `409` (account already exists). Because Railora signup creates the account immediately with no email-link verification gate, uniform `200`/`202` masking is incompatible with synchronous `201 Created` API semantics unless the registration workflow itself changes to async email verification.
2. **BCrypt Timing Side-Channel Oracle:** In `UserServiceImpl.registerUser`, `existsByUsername` / `existsByEmail` execute fast indexed SQL queries (`~1–5 ms`) and return *before* `passwordEncoder.encode(dto.password())` (`~60–150+ ms` BCrypt cost factor on Render's `0.1–0.2` shared vCPU). Even without parsing response bodies, response-time delta cleanly leaks whether an identifier is already registered.

### 6.3 Phase C Hardening & Monitoring Plan
Because synchronous registration cannot mathematically eliminate `201` vs `409` enumeration without changing product onboarding to opaque async email verification, Phase C minimizes abuse velocity and oracle precision:

1. **Uniform Exception & Error Response (`DuplicateUserException` -> `409 Conflict`):**
   - Replace raw `RuntimeException` in `UserServiceImpl` with a single domain exception `DuplicateUserException` mapped in [GlobalExceptionHandler.java](file:///D:/railway_booking/src/main/java/in/yograj/learnspringboot/railway_booking/controller/GlobalExceptionHandler.java) to HTTP `409 Conflict` with generic message: `"Registration could not be completed with the provided details"`. Never state whether username or email collided.
   - Optionally check DB unique constraint violations (`DataIntegrityViolationException`) as a secondary guard mapped to the same `409` body to handle concurrent duplicate signups cleanly.
2. **Timing Oracle Mitigation (Defense-in-Depth):**
   - Execute one dummy `passwordEncoder.encode(...)` call in `UserServiceImpl.registerUser` when a duplicate username/email is detected so collision latency approximates the BCrypt CPU path (evaluate latency impact on Render's `0.1–0.2` vCPU under rate limits during staging tests). Acknowledge explicitly that timing equalization reduces side-channel leakage **only** when combined with status-agnostic flows or strict throttling; `201` vs `409` still differs by HTTP status code.
3. **Dedicated `RegistrationRateLimiter` Covering BOTH Endpoints:**
   - Apply strict IP-based throttling (e.g., max `5` registration requests per `15 minutes` per client IP -> HTTP `429 Too Many Requests` with `Retry-After`) to **both** `POST /api/auth/register` and `POST /api/users/register` (or deprecate/disable `/api/users/register` cleanly once [UserSecurityAuthorizationTests.java](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/UserSecurityAuthorizationTests.java#L215) is reviewed and updated).
   - **Memory Guard (Render 512 MB Limit):** Back rate-limiter state with a bounded cache/eviction policy (fixed max bucket count + TTL eviction, mirroring or bounding `LoginRateLimiter` memory growth) so high-cardinality IP attacks cannot OOM-kill the JVM.
   - **Trusted Proxy IP Resolution Prerequisite:** Fix `resolveClientIp` so spoofed client-supplied `X-Forwarded-For` values cannot bypass limits, while ensuring Vercel rewrite -> Render hop IPs are forwarded accurately (Section 9.2).
4. **Monitoring & Alerting:**
   - Emit Micrometer counters (`railora.auth.register.attempt` tagged by `outcome = created | conflict | rate_limited`) and structured WARN logs on `409`/`429` bursts (containing masked/hashed client IP metadata only — never raw passwords, emails, or tokens).
   - Configure alert thresholds for sustained `409` ratios or `429` spikes indicative of credential/enumeration stuffing.

---

## 7. CSRF Validation & Cookie Configuration (Production vs Local Dev)

### 7.1 Vercel Same-Origin Rewrite & `Set-Cookie` Passthrough
When the frontend sets `apiClient` `baseURL` to `/api` (matching [api-client.ts](file:///D:/railway_booking/railora/src/lib/api-client.ts#L14) with `VITE_API_BASE_URL` unset or `/api`) and sets `withCredentials: true`:
1. Browser requests to `https://railora-frontend.vercel.app/api/auth/*` are **same-origin**.
2. Vercel Edge rewrites `/api/:path*` -> `https://railora-backend-298b.onrender.com/api/:path*` **before** the SPA catch-all `/(.*) -> /index.html`.
3. Because the backend sets `railora_refresh_token` **without a `Domain` attribute** (strictly host-only), the `Set-Cookie` header proxied back through Vercel is accepted by the browser under host `railora-frontend.vercel.app` as a first-party cookie.

> [!IMPORTANT]
> **Unverified Live Runtime Behavior (Mandatory Phase C Gate):**
> While Vite local proxying (`localhost:5173/api` -> `localhost:8080/api`) can be verified locally, **Vercel Edge Network rewrite passthrough of `Set-Cookie` (including multiple/clearing headers), exact `Origin`/`Referer`/`X-Forwarded-For` header forwarding upstream to Render, and Vercel serverless/edge proxy timeout interaction with Render's 50–90 s cold starts have NOT been tested yet.** No claim of verified Vercel passthrough is valid until executed against a live Vercel Preview deployment in Phase C.

### 7.2 Mandatory `Origin` / `Referer` CSRF Defense for Cookie Endpoints
Even with `SameSite=Lax` (which already blocks cross-site subresource `POST` cookie transmission, though same-site sibling `*.vercel.app` subdomains or legacy clients remain a concern), `POST /api/auth/refresh`, `POST /api/auth/logout`, and `POST /api/auth/logout-all` (when cookie is present) **must** perform explicit application-layer origin validation on the backend:

1. **Allowed Origins Source:** Read allowlisted origins from `railway.security.cors.allowed-origins` (`CORS_ALLOWED_ORIGINS` = `https://railora-frontend.vercel.app` in [RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md](file:///D:/railway_booking/RAILORA_STEP_15A_PRE_PUSH_SAFETY_AUDIT.md#L190) / [application-production.properties](file:///D:/railway_booking/src/main/resources/application-production.properties#L30); `http://localhost:5173` locally).
2. **Validation Rules (`POST /api/auth/refresh`, `POST /api/auth/logout`, and cookie-bearing `POST /api/auth/logout-all`):**
   - Extract `Origin` header first; if absent, parse scheme + host + port from `Referer`.
   - **Compare exact origin (`scheme://host[:port]`)** against the allowlist. Reject non-matching origins with **HTTP `403 Forbidden`**.
   - **Missing both `Origin` and `Referer`:** Reject with **HTTP `403 Forbidden`** in production profile (never fail open for anonymous browser cookie requests; verify during Vercel Preview E2E that Vercel rewrites preserve `Origin` or `Referer` on `POST` XHR calls!).
   - **Optional Secondary Signal (`Sec-Fetch-Site`):** When present, if `Sec-Fetch-Site` equals `cross-site`, immediately reject with **HTTP `403 Forbidden`** (`same-origin` or `same-site` permitted, still gated by `Origin`/`Referer`). Note: never rely on `Sec-Fetch-Site` alone in case proxies/older browsers omit it.

### 7.3 Why Booking, Passenger, and Payment Mutations Remain CSRF-Safe
Protected domain mutations (`POST /api/bookings`, seat hold endpoints, passenger profile updates, and payment endpoints in `BookingController`, `UserController`, etc.) remain immune to classic CSRF **without** requiring `X-XSRF-TOKEN` double-submit headers because:
1. `JwtAuthenticationFilter` only authenticates requests carrying an explicit `Authorization: Bearer <accessToken>` header sourced from volatile JS memory.
2. Browsers **never** attach `Authorization` headers automatically on cross-site forms, images, or redirects.
3. `railora_refresh_token` is tightly path-scoped (`Path=/api/auth`), so the browser does not even send the refresh cookie to `/api/bookings/**`, `/api/payments/**`, or `/api/users/**`.

### 7.4 Production vs Local HTTP Development Cookie & Proxy Matrix

| Setting | Production (`vercel.app` -> Render) | Local HTTP Development (`vite` -> `localhost:8080`) |
| :--- | :--- | :--- |
| **Browser Origin** | `https://railora-frontend.vercel.app` | `http://localhost:5173` |
| **Frontend API Base URL** | `/api` (`VITE_API_BASE_URL` removed or `/api`) | `/api` (default fallback in [api-client.ts](file:///D:/railway_booking/railora/src/lib/api-client.ts#L14)) |
| **Proxy Layer** | `railora/vercel.json` rewrite (`/api/:path*` -> `https://railora-backend-298b.onrender.com/api/:path*`) | [vite.config.ts](file:///D:/railway_booking/railora/vite.config.ts#L16-L22) (`'/api'` -> `http://localhost:8080`, `changeOrigin: true`) |
| **Axios `withCredentials`** | `true` | `true` |
| **Cookie `Secure` Flag** | **`true`** (configurable Spring property, enforced in `production`) | **`false`** (HTTP dev profile only — `localhost` runs plain HTTP) |
| **Cookie `HttpOnly` & `SameSite`** | `HttpOnly; SameSite=Lax` | `HttpOnly; SameSite=Lax` |
| **Cookie `Path` & `Domain`** | `Path=/api/auth`; **`Domain` omitted (host-only)** | `Path=/api/auth`; **`Domain` omitted (host-only)** |
| **Allowed `Origin`/`Referer`** | `https://railora-frontend.vercel.app` (`CORS_ALLOWED_ORIGINS`) | `http://localhost:5173` (plus `http://127.0.0.1:5173` only if explicitly configured) |
| **TLS / Forwarded Headers** | HTTPS at Vercel & Render (`server.forward-headers-strategy=${SERVER_FORWARD_HEADERS_STRATEGY:none}` + explicit `RAILWAY_TRUSTED_PROXY_CIDRS` via `ClientIpResolver` in `application-production.properties`) | Plain HTTP (`server.forward-headers-strategy=${SERVER_FORWARD_HEADERS_STRATEGY:none}` + `ClientIpResolver` in `application.properties`) |

---

## 8. Migration Safety & Rollback Strategy

### 8.1 One-Time Legacy `localStorage` Exchange Flow
At Phase C cutover, authenticated users currently hold `{ accessToken, refreshToken, ... }` in `localStorage` (`railora_auth_session`). To migrate safely without permanently forcing immediate logout for every valid session—while maintaining strict token-rotation safety:

1. **Strict Backend Response Cutover:**
   - As of Phase C deployment, `POST /api/auth/login` and `POST /api/auth/refresh` **MUST NOT** return `refreshToken` in JSON responses (`AuthResponse`). Refresh tokens travel exclusively in the `HttpOnly` `Set-Cookie` header.
2. **Scoped Transitional Body Acceptance on `/api/auth/refresh`:**
   - Backend extracts the refresh token primarily from the `railora_refresh_token` cookie.
   - **Cookie Precedence Rule:** If a `railora_refresh_token` cookie is present, always use the cookie and ignore any body token.
   - **One-Time Migration Fallback (Temporary Release Window):** Only when the `railora_refresh_token` cookie is **absent**, `POST /api/auth/refresh` may accept optional `{ "refreshToken": "..." }` in the JSON body (`TokenRefreshRequest` becomes optional wrapper; `@Valid @RequestBody` nullable), validate `Origin`/`Referer`, rotate the token via `RefreshTokenService.rotateRefreshToken`, emit the new `HttpOnly` `Set-Cookie`, and return JSON `accessToken` **only** (never returning `refreshToken` in JSON!).
   - Define a finite deprecation sunset (e.g., 14 days > 7-day `jwt.refresh-expiration-ms` or one follow-up cleanup PR) after which request-body token support in `/api/auth/refresh` is removed completely.
3. **Web-Locked Frontend Bootstrap & Immediate Removal (`AuthContext`):**
   - On app startup (`AuthContext` mount), execute inside `navigator.locks.request('railora_auth_refresh', ...)`:
     1. Read legacy `localStorage.getItem('railora_auth_session')` inside the lock (so two simultaneously opening tabs never attempt duplicate migration of the same `T_legacy`).
     2. Also check whether `BroadcastChannel` or `railora_refresh_meta` already shows a peer tab refreshed during the wait.
     3. Call `POST /api/auth/refresh`: pass `{ refreshToken: legacyToken }` **only if** a legacy `refreshToken` was found locally; otherwise send empty `{}` (cookie-only check).
     4. **Immediate Cleanup on Any Definitive Outcome:** Immediately call `localStorage.removeItem('railora_auth_session')` as soon as the server returns `200 OK` **or** any definitive client/auth rejection (`400`, `401`, `403`).

### 8.2 Migration Failure & Edge-Case Matrix

| Scenario | Server Behavior | Frontend Behavior |
| :--- | :--- | :--- |
| **Valid `localStorage` token** | Rotates `T_legacy -> T2`, sets `HttpOnly` `Set-Cookie: T2`, returns `200` + new `accessToken` (no `refreshToken` in JSON). | Immediately deletes `railora_auth_session`, stores `accessToken` in memory, broadcasts `TOKEN_REFRESHED` + `railora_refresh_meta` before releasing Web Lock. Subsequent refreshes use cookie only. |
| **Expired legacy token** | `RefreshTokenService` detects expiry -> `revokeAllForUser` -> returns `401`. | Immediately deletes `railora_auth_session`, clears memory, triggers `LOGOUT` broadcast, prompts user to sign in. |
| **Already-rotated legacy token** (e.g., stale backup or intercepted prior race) | `RefreshTokenService` detects `isRevoked() == true` -> `revokeAllForUser` -> returns `401`. | Immediately deletes `railora_auth_session`, clears memory, notifies user session ended for security and prompts fresh login. |
| **Network timeout / `5xx` during migration exchange** | Either did not receive request, or committed `T_legacy -> T2` before socket closed (e.g., Render cold start interruption). | Wait up to cold-start-aware timeout (`75–95 s`). On transport error / `5xx`, **do not blindly background-retry loop** (retrying `T_legacy` after server commit would trigger reuse detection -> `401`). Surface retryable error state ("Unable to verify session — Retry or Sign In"); if retry returns `401`, delete `railora_auth_session` cleanly and prompt login. |
| **Two tabs launched simultaneously post-deploy** | Receives one request only (`Tab A`); once `Set-Cookie: T2` arrives, Tab B sees `TOKEN_REFRESHED` over `BroadcastChannel` / fresh metadata or uses cookie `T2`. | Guaranteed serialized by `'railora_auth_refresh'` Web Lock; Tab A removes `railora_auth_session` before lock release, so Tab B never submits `T_legacy`. |

> [!WARNING]
> **Migration Not Yet Tested:** Seamless legacy migration is **explicitly unverified** until tested under single-tab, multi-tab race, expired token, already-rotated token, and mid-flight network drop scenarios in Phase C. Do not assert migration works seamlessly prior to passing those test cases.

### 8.3 Honest Rollback Strategy
- **Why Frontend-Only Rollback Breaks Session Persistence:** Once Phase C backend code stops returning `refreshToken` in `AuthResponse` JSON and new frontends remove `railora_auth_session` from `localStorage`, rolling back *only* the frontend breaks cross-reload session persistence (legacy `session.ts` reads `localStorage`, which has been purged or never populated by `login`) and fails if old frontend expects JSON `refreshToken`.
- **Supported Production Rollback Procedure:**
  1. Perform a **coordinated rollback** of **both** Vercel frontend deployment (redeploy/promote prior build with prior `VITE_API_BASE_URL` if needed) **and** Render backend deployment (`srv-dbm7ptuc6qcc73880cmg`) to the pre-Phase-C commit.
  2. **Database Rollback Not Required:** Phase C reuses the existing `refresh_tokens` table in [V1__initial_schema.sql](file:///D:/railway_booking/src/main/resources/db/migration/V1__initial_schema.sql) with zero Flyway schema mutations.
  3. **Expected User Impact on Rollback:** Users who migrated to cookies (removing `localStorage`) simply perform one clean re-login after rollback; active legacy tokens still unrevoked in PostgreSQL require no DB reset.

---

## 9. Assumptions, Unresolved Risks & Implementation Prerequisites

### 9.1 Explicit Assumptions & Unresolved Risks
1. **Unverified Vercel Edge Proxy Behavior (HIGH RISK):** Whether `railora-frontend.vercel.app` forwards `Set-Cookie` headers cleanly from `railora-backend-298b.onrender.com`, preserves `Origin`/`Referer` and true client IP headers on rewritten `POST` requests, and avoids Vercel proxy timeouts shorter than Render's `50–90 s` cold start is **unverified**.
   - **Proxy Cold-Start Timeout Mitigation:** If Vercel Edge / Rewrite timeout caps upstream requests below `50–90 s`, cold starts will return `504` on first `/api/auth/refresh` or `/api/auth/login`. Phase C must benchmark Render cold-start latency through a live Vercel Preview deployment (or warm-up health probe before login/refresh) and confirm timeout ceilings.
2. **Client IP Spoofing & Shared Proxy IP Aggregation (HIGH RISK):**
   - `AuthController.resolveClientIp` currently takes `X-Forwarded-For.split(",")[0]` without verifying trusted proxy hops, conflicting with [SecurityHardeningIntegrationTests.java](file:///D:/railway_booking/src/test/java/in/yograj/learnspringboot/railway_booking/security/SecurityHardeningIntegrationTests.java#L186).
   - Once traffic transits **Browser → Vercel Edge → Render**, Render's direct socket peer is Vercel Edge. If Vercel overrides or appends client IP differently from direct Render ingress, naive IP rate limiting in `LoginRateLimiter` / `RegistrationRateLimiter` could either remain spoofable OR aggregate unrelated mobile/Vercel PoP users into one rate-limit bucket!
   - Phase C must verify exact forwarding headers (`X-Forwarded-For` / `X-Real-IP` / `Forwarded`) arriving at Render through Vercel Preview before finalizing IP extraction logic (aligning with `ClientIpResolver` / trusted proxy work if merged).
3. **Stateless Access Token Revocation Lag on `logout-all` (MEDIUM RISK):** Because `JwtAuthenticationFilter` does not query PostgreSQL per request, another device holding an un-expired `accessToken` retains API access for up to `jwt.access-expiration-ms` (`15 minutes`) after `POST /api/auth/logout-all`. Mitigated by keeping `access-expiration-ms` short (`900000 ms`); full instant kill requires a future schema/cache `tokenVersion` check.
4. **Render 512 MB RAM Limit (MEDIUM RISK):** In-memory rate limiter buckets (`LoginRateLimiter` and proposed `RegistrationRateLimiter`) must enforce bounded size + time-based eviction so high-volume IP churn cannot trigger OOM-kill (`RAILORA_STEP_15E`).
5. **Dual-Workspace Divergence (PROCESS RISK):** `D:\railway_booking\railora` (`feature/railora-auth-ui`) and `D:\railway-github-check\Railway-Booking-System` (`main`) currently diverge (`vercel.json` exists only in the canonical clone). Implementation and deployments must originate from a cleanly reconciled repository state.
6. **Pre-Existing JWT Secret Hygiene (Prerequisite Check):** Ensure production `JWT_SECRET` complies with validation requirements and is rotated outside git history before cutover.

### 9.2 Phase C Implementation Prerequisites (Checklist Before Cutover)
- [ ] Reconcile git branch / workspace so `railora/vercel.json`, frontend code, and Spring Boot backend changes live in the same reviewed branch before CI/deployment.
- [ ] Add `/api/:path*` -> `https://railora-backend-298b.onrender.com/api/:path*` rewrite **before** `/(.*) -> /index.html` in `railora/vercel.json`, and update Vercel env `VITE_API_BASE_URL` to `/api` (or unset).
- [ ] Configure `railora/vercel.json` CSP + security response headers accounting for Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`, or self-host fonts), and add API `Content-Security-Policy: default-src 'none'` on Render (`SEC-05`).
- [ ] Refactor `AuthController` + `RefreshTokenService` + `AuthResponse`: issue/clear host-only `HttpOnly; SameSite=Lax; Path=/api/auth` cookie with matching attributes, drop `refreshToken` from JSON responses, add `Origin`/`Referer` CSRF validation, split `/api/auth/logout` (single token via `revokeToken`) vs `/api/auth/logout-all` (`@PreAuthorize("isAuthenticated()")` via `revokeAllForUsername`), and add scoped cookie-absent migration fallback.
- [ ] Remediate `UserServiceImpl`, `GlobalExceptionHandler`, `AuthController`, and `UserController`: uniform `DuplicateUserException` -> `409 Conflict` (optionally timed with dummy BCrypt check), `RegistrationRateLimiter` with bounded memory across **both** `/api/auth/register` and `/api/users/register` (or remove duplicate `/api/users/register`), fix trusted-proxy IP resolution, and add registration metrics/alerting.
- [ ] Implement frontend `AuthContext` + `api-client.ts` (`withCredentials: true`, in-memory `accessToken`, single-flight mutex, Web Locks `navigator.locks.request('railora_auth_refresh', ...)`, `BroadcastChannel('railora_auth_sync')`, non-secret `railora_refresh_meta`, one-time migration cleanup, cold-start timeout handling, selective TanStack Query cache purge on logout) + sanitize `RegisterPage.tsx` redirect target.
- [ ] Update existing backend/frontend tests that assert JSON `refreshToken` or `/api/users/register` semantics, and pass the full revised test matrix (Section 10) **including** the live Vercel Preview verification gate before merging to `main` / production.

---

## 10. Revised Automated Test & Verification Matrix

### 10.1 Backend Integration & Unit Tests (MockMvc / Spring Boot Test)

| ID | Test Area | Assertions Required |
| :--- | :--- | :--- |
| **BE-01** | **Login Cookie Issuance & JSON Scrubbing** | `POST /api/auth/login` sets `Set-Cookie: railora_refresh_token=...; Path=/api/auth; HttpOnly; SameSite=Lax` (+ `Secure` in prod profile, omitted in dev profile, NO `Domain=`), and `AuthResponse` JSON contains `accessToken` and **no** `refreshToken` property. |
| **BE-02** | **Cookie Refresh Rotation & Reuse Detection** | `POST /api/auth/refresh` with valid cookie + allowed `Origin` rotates `T1 -> T2`, returns `200` with new `Set-Cookie: T2` and JSON `accessToken` (no `refreshToken`). Replaying `T1` revokes all user tokens (`revokeAllForUser`) and returns `401`. |
| **BE-03** | **Migration Body Exchange & Precedence** | With cookie absent, `POST /api/auth/refresh` with valid `{ "refreshToken": "T1" }` + valid `Origin` returns `200` + `Set-Cookie: T2` + JSON `accessToken` (no `refreshToken`). When both cookie `T2` and stale body `T1` are sent, server uses cookie `T2` and ignores body `T1` (does NOT false-trigger reuse detection). |
| **BE-04** | **CSRF `Origin` / `Referer` / `Sec-Fetch-Site` Validation** | `POST /api/auth/refresh`, `POST /api/auth/logout`, and cookie-bearing `/api/auth/logout-all` return `403` when `Origin` is `https://evil.example`, when `Referer` host mismatches allowlist, when `Sec-Fetch-Site: cross-site`, or when both `Origin` and `Referer` are missing in prod mode. Succeeds when `Origin` or `Referer` matches allowlist. |
| **BE-05** | **Single-Session Logout vs Global `logout-all`** | User signs in on Device A (`T_A`) and Device B (`T_B`). Calling `POST /api/auth/logout` with Device A cookie revokes `T_A` ONLY, emits clearing `Set-Cookie` matching exact `Path=/api/auth`, `HttpOnly`, `SameSite=Lax`, matching `Secure`, `Max-Age=0`, and **Device B `T_B` still refreshes (`200 OK`)**. Calling `POST /api/auth/logout-all` (without auth returns `401`; with valid Bearer returns `200`) revokes BOTH `T_A` and `T_B` so Device B refresh fails (`401`). |
| **BE-06** | **Registration Conflict Uniformity** | Duplicate username AND duplicate email on both `POST /api/auth/register` and `POST /api/users/register` (if retained) return HTTP `409` with identical generic message revealing neither username nor email. |
| **BE-07** | **Registration Rate Limiting & Bounded Cache** | Exceeding threshold from same client IP triggers `429 Too Many Requests` + `Retry-After` on `/api/auth/register` and `/api/users/register` (if retained). Spoofed `X-Forwarded-For` from untrusted peer cannot bypass IP bucket. |
| **BE-08** | **CSP & Security Headers** | JSON API endpoints emit `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (`SEC-05`). |

### 10.2 Frontend Automated Tests (Vitest / Playwright / MSW)

| ID | Test Area | Assertions Required |
| :--- | :--- | :--- |
| **FE-01** | **Zero Persistent Refresh Storage** | Login (`AuthContext`) keeps `accessToken` strictly in memory; `localStorage.getItem('railora_auth_session')`, `sessionStorage`, and `document.cookie` contain **zero** `refreshToken` or `accessToken` values. `apiClient` sends `withCredentials: true` on `/api/*`. |
| **FE-02** | **Same-Tab Single-Flight Mutex** | Dispatch 3 parallel API requests when access token yields `401`: `/api/auth/refresh` is invoked **once**, all 3 requests replay once (`_retry = true`) with the new Bearer token and resolve `200`. Auth endpoints (`/login`, `/refresh`, `/register`, `/logout`, `/logout-all`) never trigger recursive refresh on `401`. |
| **FE-03** | **Cross-Tab Web Locks & `BroadcastChannel` Sync** | Simulate 2 tabs receiving `401` simultaneously (with mock/real `navigator.locks` + `BroadcastChannel`): Tab A holds lock and executes **1** `/api/auth/refresh`; Tab B waits on lock, receives `TOKEN_REFRESHED`, updates in-memory `accessToken`, and skips duplicate refresh call. |
| **FE-04** | **Migration Flow & Failure Edge Cases** | Test with pre-populated legacy `localStorage` `railora_auth_session`: (a) `200` exchange removes `localStorage` immediately and sets memory token; (b) two-tab startup race calls migration once inside Web Lock; (c) `401` expired/rotated token removes `localStorage` immediately and prompts login; (d) `503`/network drop keeps non-destructive retryable error UI without blind retry storm. |
| **FE-05** | **Logout Cache Hygiene & Redirect Safety** | Single-session `logout` calls `/api/auth/logout`, clears user-scoped query caches (`['bookings']`, `['user']`), broadcasts `LOGOUT` to sibling tabs; `RegisterPage` rejects external/unsafe redirect parameters (such as `//evil.com` or `javascript:`) consistently with `LoginPage`. |

### 10.3 Mandatory Live Vercel Preview Smoke Gate (Before Production Cutover)
Because Vercel Edge rewrite interactions cannot be mocked locally:
1. Deploy Phase C branch to a **Vercel Preview URL** proxying `/api/:path*` to Render staging/target (`https://railora-backend-298b.onrender.com/api/:path*`).
2. Verify in real browser DevTools Network + Application panels:
   - `POST https://<preview>.vercel.app/api/auth/login` receives `Set-Cookie: railora_refresh_token=...; Path=/api/auth; HttpOnly; SameSite=Lax; Secure` stored under the **Vercel host** (`<preview>.vercel.app`), **NOT** `onrender.com`, and zero `refreshToken` in JSON response.
   - Page reload (`F5`) triggers `POST /api/auth/refresh` sending the cookie successfully (`200 OK`) and restores authenticated session.
   - Multi-tab simultaneous reload executes single/non-colliding refresh with zero reuse-detection logouts.
   - Verify exact headers forwarded by Vercel Edge (`Origin`, `Referer`, `X-Forwarded-For`) in Render logs so CSRF origin check and rate-limiter client IP resolution function without `403` false positives or shared-IP false lockouts.
   - Verify Render cold-start (`50–90 s`) behavior through Vercel proxy (document timeout ceiling or warm-up mitigation if Vercel proxy cuts off prematurely).
   - Verify normal logout revokes only the active browser while a second browser/incognito profile stays logged in, and `logout-all` invalidates refresh across both.

---

**Review Verdict:**

ACCEPTED — READY FOR PHASE C
