# Railora — Production-Grade Railway Reservation System

> **Live Demo:** [railora-frontend.vercel.app](https://railora-frontend.vercel.app)  
> **Tech Stack:** Java 21 · Spring Boot 4 · PostgreSQL (Neon) · Redis (Upstash) · React 18 · TypeScript · Tailwind CSS

Railora is a full-stack, concurrency-safe Indian Railways reservation platform built to handle **segment-based seat allocation**, **Tatkal virtual waiting rooms**, **idempotent payment lifecycles**, and **real-time station/train search** across **4,514 trains**, **8,994 stations**, and **283,416+ route stops**.

---

## 1. High-Level Design (HLD)

```mermaid
flowchart LR
    U[User Browser / Mobile] -->|HTTPS| V[Vercel CDN<br/>React + Vite + Tailwind]
    V -->|REST API + HttpOnly Cookies| R[Render Cloud<br/>Spring Boot 4 / Java 21]
    R -->|JPA / HikariCP| N[(Neon PostgreSQL<br/>Trains, Stops, Bookings, Outbox)]
    R -->|Cache & Distributed Locks| URedis[(Upstash Redis<br/>Search Cache & Tatkal Queue)]
    R -->|Webhooks / Checkout| RP[Razorpay Payment Gateway]
```

### Core Architectural Decisions
| Layer | Choice | Why |
| :--- | :--- | :--- |
| **Compute** | Spring Boot 4 (Java 21) | Strong typing, Spring Security JWT filter chain, JPA/Hibernate transactional guarantees. |
| **Database** | Neon Serverless PostgreSQL | ACID transactions for seat holds/bookings + `SELECT ... FOR UPDATE` row-level locking. |
| **Cache / Queue** | Upstash Redis | Sub-millisecond caching for hot train searches and atomic Tatkal queue admission. |
| **Frontend** | React 18 + TypeScript + Vite | Fast SPA with TanStack Query, dark/light theme, and 15-min inactivity auto-logout. |

---

## 2. Low-Level Design (LLD)

### A. Segment-Based Seat Allocation (Zero Double-Booking)
Unlike naive booking systems that lock an entire seat for the whole train journey, Railora allocates seats **per route segment** (`fromStopOrder` → `toStopOrder`):
- If Passenger 1 books `A → C` (stops 1–3) on Seat #6, Passenger 2 **can** book `C → E` (stops 3–5) on the same Seat #6.
- If Passenger 3 tries `B → D` (stops 2–4), the overlap check (`existing.from < req.to AND existing.to > req.from`) rejects it atomically inside a `@Transactional` boundary with pessimistic locking.

### B. Authentication & Session Security
- **Access Token (JWT, 15 min):** Stored in memory only (never `localStorage`), preventing XSS token theft.
- **Refresh Token:** Stored in an `HttpOnly`, `Secure`, `SameSite` cookie with token rotation and `logout-all` device revocation.
- **15-Min Inactivity Auto-Logout:** Frontend tracks user activity (`railora_last_activity_ms`) and automatically invalidates the session after 15 minutes of inactivity.

### C. Transactional Outbox & Payment Idempotency
- **Outbox Pattern:** Booking confirmation events are written to the `outbox_events` table in the **same DB transaction** as the booking, then published asynchronously — guaranteeing zero lost events even if the broker/network blips.
- **Payment Idempotency:** Razorpay webhooks and checkout confirmations enforce unique idempotency constraints (`003_add_payment_idempotency_constraint.sql`) so duplicate retries never double-charge or double-confirm.

### D. Key Database Tables
- `stations` (`station_id`, `station_code`, `station_name`, `city`, `state`) — indexed for fast prefix/substring autocomplete (`GET /api/stations/search?q=...`).
- `trains` & `train_stops` — stores train schedules, arrival/departure times, and stop sequence.
- `journeys`, `coaches`, `seats`, `seat_allocations` — manages per-date inventory and segment-level seat holds.
- `bookings`, `passengers`, `payments`, `outbox_events` — full booking lifecycle and auditability.

---

## 3. Running Locally

### Backend (Spring Boot)
```powershell
.\mvnw.cmd spring-boot:run
```
Runs on `http://localhost:8080`.

### Frontend (React + Vite)
```powershell
cd railora
npm install
npm run dev
```
Runs on `http://localhost:5173` (proxies `/api` to `http://localhost:8080`).
