# Railora Frontend

> **Stage 1 — Scaffold & Design Foundation**

A professional railway booking web application powered by:
- **Backend:** Java 21 + Spring Boot 4.1.0 + PostgreSQL (port 8080)
- **Frontend:** React 18 + TypeScript + Vite (port 5173)

## Project structure

```
railora/
├── src/
│   ├── app/router.tsx           # Central React Router configuration
│   ├── components/layout/       # AppShell, Header, Footer
│   ├── lib/
│   │   ├── api-client.ts        # Centralized Axios instance (proxy → :8080)
│   │   ├── constants.ts         # Route paths, API paths, brand tokens
│   │   └── utils.ts             # cn, formatTime, formatCurrency
│   ├── pages/                   # HomePage, NotFoundPage
│   └── test/                    # Vitest + RTL test suite
├── tailwind.config.js           # Railora design tokens
├── vite.config.ts               # Dev server :5173, Vite proxy /api → :8080
└── index.html
```

## Commands

```bash
npm install       # Install dependencies
npm run dev       # Development server on http://localhost:5173
npm run build     # Type-check & production build (dist/)
npm run test      # Run Vitest test suite
npm run lint      # ESLint check
npm run typecheck # TypeScript type-check
```

## Development notes

- The Vite dev server proxies `/api/*` → `http://localhost:8080`. No CORS changes required.
- Authentication and train search are available; booking flows remain pending.
- All secrets are resolved from environment variables on the backend; no credentials in this repo.

## Authentication session behavior

- Short-lived `accessToken` JWTs are kept strictly in JavaScript memory and attached via `Authorization: Bearer <token>`; never persisted to `localStorage` or `sessionStorage`.
- Refresh credentials are managed as host-only `HttpOnly; SameSite=Lax` cookies (`railora_refresh_token`, `Path=/api/auth`) through the same-origin `/api` proxy (`vite.config.ts` locally, `vercel.json` rewrite in production).
- Silent `401` refresh and page-reload hydration are coordinated via a per-tab single-flight mutex, cross-tab `navigator.locks` (`railora_auth_refresh`, supported in modern Chrome, Edge, Firefox, and Safari >= 15.4), and `BroadcastChannel` (`railora_auth_sync`) to prevent rotating-token race revocations. When Web Locks are unavailable in legacy browsers, a best-effort `localStorage` (`railora_refresh_lock`) + `BroadcastChannel` lease waits for peer refreshes and fails closed on contention rather than dispatching parallel refreshes (with residual non-atomic sub-millisecond race risk documented in `docs/ADR-004-AUTHENTICATION-SECURITY.md`).
- Sign-out calls `POST /api/auth/logout` to revoke only the current browser's refresh token (and clears user-scoped query caches); `POST /api/auth/logout-all` revokes all active sessions for the authenticated user (proactively refreshing an expired access token before invocation and never reporting global sign-out as succeeded if refresh or server revocation fails).
