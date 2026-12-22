# RotaSync

[![CI](https://github.com/Pietro-berg7/RotaSync/actions/workflows/ci.yml/badge.svg)](https://github.com/Pietro-berg7/RotaSync/actions/workflows/ci.yml)

[Versão em português](README.md) · [Implementation Roadmap](docs/README.md) · [ADRs](docs/decisions/) · [API Collection](docs/api/rotasync.http)

**RotaSync** is a full-stack **Sales Force Automation** portfolio platform composed of three applications:

- **API (`.NET 10` + `PostgreSQL 17`)**: JWT authentication with refresh-token rotation (`FamilyId` reuse detection), granular per-seller `jsonb` permissions, customers, products, stock adjustments, idempotent orders with optimistic concurrency (`xmin`), transactional audit logs, and an analytics dashboard powered by **Dapper**.
- **Web Admin Panel (`React 19` + `Vite` + `Tailwind CSS v4`)**: KPI dashboard with Recharts bar chart, order tracking and approve/invoice/cancel workflows, `Pending` order create/edit/soft-delete, customers & products CRUD, stock adjustments, and an accessible per-seller permission matrix.
- **Offline-First Mobile App (`Expo SDK 52` + `Expo Router` + `SQLite` + `NativeWind`)**: transactional offline catalog snapshot, airplane-mode order creation, FIFO sync queue with single-flight lock, automatic reconnect sync (`NetInfo`), commercial status updates, and guarded logout when local orders are pending or failed.

---

## Screenshots

### Web Admin Panel

| Login | Dashboard |
| :---: | :---: |
| ![Web Login](docs/screenshots/web-login.png) | ![Web Dashboard](docs/screenshots/web-dashboard.png) |

| Orders | Sellers & Permissions |
| :---: | :---: |
| ![Web Orders](docs/screenshots/web-orders.png) | ![Web Permissions](docs/screenshots/web-sellers-permissions.png) |

### Mobile App (Android / Expo Go)

| Login | Customers (Offline) | Orders (Airplane Mode) | Synced Orders | Sync |
| :---: | :---: | :---: | :---: | :---: |
| ![Mobile Login](docs/screenshots/mobile-login.png) | ![Mobile Customers](docs/screenshots/mobile-customers.png) | ![Mobile Orders Offline](docs/screenshots/mobile-orders-offline.png) | ![Mobile Orders Synced](docs/screenshots/mobile-orders-synced.png) | ![Mobile Sync](docs/screenshots/mobile-sync.png) |

---

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    Web["Web Admin (React + Vite + Nginx :3000)"]
    Mobile["Mobile App (Expo + SQLite Offline-First)"]
  end

  subgraph Backend
    API["RotaSync.Api (.NET 10 :5000)"]
    DB[("PostgreSQL 17 (:5432)")]
  end

  Web -- "HTTP/JSON (Proxy /api)" --> API
  Mobile -- "HTTP/JSON + Bearer JWT" --> API
  API -- "EF Core 10 (Writes / Migrations / xmin)" --> DB
  API -- "Dapper (Dashboard Read Queries)" --> DB
```

### Offline sync & idempotency flow

```mermaid
sequenceDiagram
  actor Seller
  participant App as Mobile App (SQLite)
  participant API as RotaSync.Api
  participant DB as PostgreSQL

  Seller->>App: Creates order in Airplane Mode
  App->>App: Persists orders + order_items (pending + UUID v4)
  Note over App: Network returns (NetInfo offline -> online)
  App->>API: POST /api/orders (clientRequestId)
  API->>DB: INSERT with UNIQUE(SellerId, ClientRequestId)
  DB-->>API: Order #10xx (Pending)
  API-->>App: 201 Created (or 200 OK on idempotent retry)
  App->>App: Marks synced + saves server_number & server_status
  App->>API: GET /api/sync/snapshot + GET /api/orders
  API-->>App: Updated stock + commercial statuses
```

---

## Getting Started

### Prerequisites

- Docker & Docker Compose
- GNU Make (on Windows, use **Git Bash**, **WSL2**, or `make.exe`)
- Node.js 22+ and .NET 10 SDK (optional for running test suites outside Docker)

### Quick start

```bash
make setup
make seed
```

- **Web Admin Panel:** `http://localhost:3000`
- **API Health check:** `http://localhost:5000/health`
- **OpenAPI / Scalar:** `http://localhost:5000/scalar`

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| **Admin** | `admin@rotasync.dev` | `Admin@123` |
| **Seller** | `seller@rotasync.dev` | `Seller@123` |

*(Both Web and Mobile login screens provide quick-fill buttons for demo credentials.)*

### Opening the app in Expo Go

1. Copy `apps/mobile/.env.example` to `apps/mobile/.env`.
2. Set `EXPO_PUBLIC_API_URL` according to your target:
   - **Android emulator:** `http://10.0.2.2:5000`
   - **iOS simulator:** `http://localhost:5000`
   - **Physical device (same Wi-Fi):** `http://<HOST-LAN-IP>:5000`
3. Run `make mobile` (or `make mobile-android` with an emulator open).

---

## Useful commands

```bash
make help            # List all available targets
make test            # API tests (.NET + Testcontainers)
make e2e             # Playwright E2E tests against running Docker Compose
make test-all        # API + Web (Vitest) + Mobile (Jest) + Playwright E2E
make web             # Start web panel in dev mode (Vite)
make mobile          # Start Expo Dev Server
make mobile-android  # Launch directly on Android emulator
make logs            # Follow container logs
make down            # Stop containers keeping volumes
make reset           # DESTRUCTIVE: wipe DB volume and rebuild from scratch
```

---

## Key technical decisions

See the full ADRs in [`docs/decisions/`](docs/decisions/):

1. **[ADR-001 — EF Core 10 + Dapper](docs/decisions/ADR-001-ef-core-and-dapper.md):** EF Core handles transactional commands, migrations, and `xmin` optimistic concurrency, while Dapper runs analytical dashboard SQL aggregations on the same `ApplicationDbContext` connection.
2. **[ADR-002 — Refresh Token Rotation & Dynamic Permissions](docs/decisions/ADR-002-jwt-refresh-rotation-and-permissions.md):** Short-lived HS256 JWT (15 min) + opaque 64-byte refresh token (SHA-256 hashed) with `FamilyId` reuse detection, paired with a `PermissionAuthorizationHandler` querying persisted `jsonb` permissions on every request.
3. **[ADR-003 — Offline-First SQLite & Idempotency](docs/decisions/ADR-003-offline-first-sqlite-and-idempotency.md):** 5 SQLite tables without rigid FKs from orders to catalog, transactional snapshot replacement updating `sync_meta.serverTime` last, FIFO sync queue guarded by a single-flight `SyncLock`, and non-partial unique index `(SellerId, ClientRequestId)` returning `409 ORDER_DELETED` for deleted keys.

---

## Security

- Restricted CORS via `CORS_ALLOWED_ORIGINS` (never `AllowAnyOrigin()`).
- Security headers applied on both API and Nginx (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) plus `server_tokens off`.
- No secrets committed; `.env` is gitignored and `.env.example` documents all variables.
- Transitive `SSH.NET` updated to `2026.0.0` (zero `NU1903` warnings across the .NET solution).

---

## Known limitations

- **Full snapshot sync:** incremental/delta sync by timestamp is out of scope.
- **Local Docker Compose by default:** no cloud deployment is pre-provisioned.
- **Out of scope:** push notifications, multiple warehouses, fiscal invoicing, payments, and image uploads.
- **Remote CI:** `.github/workflows/ci.yml` runs on GitHub once pushed.

## Additional documentation

- [Full roadmap](docs/README.md)
- [Shared technical reference](docs/specs/referencia.md)
- [REST Client file](docs/api/rotasync.http) · [Postman Collection v2.1](docs/api/rotasync.postman_collection.json)
- [Demo checklist](docs/plans/09-finalizacao/demo-checklist.md)
