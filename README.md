# RotaSync

[![CI](https://github.com/Pietro-berg7/RotaSync/actions/workflows/ci.yml/badge.svg)](https://github.com/Pietro-berg7/RotaSync/actions/workflows/ci.yml)

[English version](README.en.md) · [Roteiro de implementação](docs/README.md) · [ADRs](docs/decisions/) · [Coleção da API](docs/api/rotasync.http)

**RotaSync** é uma plataforma completa de força de vendas (**Sales Force Automation**) construída como projeto de portfólio, reunindo:

- **API (`.NET 10` + `PostgreSQL 17`)**: autenticação JWT com rotação de refresh tokens (`FamilyId`), permissões granulares por vendedor em `jsonb`, clientes, produtos, ajustes de estoque, pedidos idempotentes com concorrência otimista (`xmin`), auditoria transacional e dashboard analítico com **Dapper**.
- **Painel Administrativo Web (`React 19` + `Vite` + `Tailwind CSS v4`)**: dashboard com indicadores e gráficos (Recharts), acompanhamento e aprovação/faturamento/cancelamento de pedidos, criação/edição/exclusão lógica de pedidos `Pending`, gestão de clientes, produtos, estoque e matriz de permissões por vendedor.
- **Aplicativo Móvel Offline-First (`Expo SDK 52` + `Expo Router` + `SQLite` + `NativeWind`)**: catálogo offline sincronizado em transação atômica, criação de pedidos em modo avião, fila FIFO com trava single-flight, auto-sync na reconexão (`NetInfo`), atualização de status comerciais e logout protegido contra descarte acidental de pendências.

---

## Capturas de tela

### Painel Web

| Login | Dashboard |
| :---: | :---: |
| ![Login Web](docs/screenshots/web-login.png) | ![Dashboard Web](docs/screenshots/web-dashboard.png) |

| Pedidos | Vendedores e Permissões |
| :---: | :---: |
| ![Pedidos Web](docs/screenshots/web-orders.png) | ![Permissões Web](docs/screenshots/web-sellers-permissions.png) |

### Aplicativo Mobile (Android / Expo Go)

| Login | Clientes (Offline) | Pedidos (Modo Avião) | Pedidos Sincronizados | Sincronização |
| :---: | :---: | :---: | :---: | :---: |
| ![Login Mobile](docs/screenshots/mobile-login.png) | ![Clientes Mobile](docs/screenshots/mobile-customers.png) | ![Pedidos Offline](docs/screenshots/mobile-orders-offline.png) | ![Pedidos Sincronizados](docs/screenshots/mobile-orders-synced.png) | ![Sincronização Mobile](docs/screenshots/mobile-sync.png) |

---

## Arquitetura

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
  API -- "EF Core 10 (Escrita / Migrations / xmin)" --> DB
  API -- "Dapper (Leitura Analítica Dashboard)" --> DB
```

### Fluxo de sincronização offline e idempotência

```mermaid
sequenceDiagram
  actor Vendedor
  participant App as Mobile App (SQLite)
  participant API as RotaSync.Api
  participant DB as PostgreSQL

  Vendedor->>App: Cria pedido em Modo Avião
  App->>App: Salva orders + order_items (pending + UUID v4)
  Note over App: Rede volta (NetInfo offline -> online)
  App->>API: POST /api/orders (clientRequestId)
  API->>DB: INSERT com UNIQUE(SellerId, ClientRequestId)
  DB-->>API: Pedido #10xx (Pending)
  API-->>App: 201 Created (ou 200 OK em retry idempotente)
  App->>App: Marca synced + grava server_number e server_status
  App->>API: GET /api/sync/snapshot + GET /api/orders
  API-->>App: Estoque atualizado + status comerciais
```

---

## Como subir o ambiente

### Pré-requisitos

- Docker e Docker Compose
- GNU Make (no Windows, via **Git Bash**, **WSL2** ou `make.exe`)
- Node.js 22+ e .NET 10 SDK (opcionais para rodar suítes localmente fora do Docker)

### Subida rápida

```bash
make setup
make seed
```

- **Painel Web:** `http://localhost:3000`
- **API Health check:** `http://localhost:5000/health`
- **OpenAPI / Scalar:** `http://localhost:5000/scalar`

### Usuários de demonstração

| Perfil | E-mail | Senha |
| --- | --- | --- |
| **Administrador** | `admin@rotasync.dev` | `Admin@123` |
| **Vendedor** | `seller@rotasync.dev` | `Seller@123` |

*(Na tela de login da Web e do App há botões de preenchimento rápido para ambos os perfis.)*

### Como abrir o app no Expo Go

1. Copie `apps/mobile/.env.example` para `apps/mobile/.env`.
2. Ajuste `EXPO_PUBLIC_API_URL` conforme seu ambiente:
   - **Emulador Android:** `http://10.0.2.2:5000`
   - **Simulador iOS:** `http://localhost:5000`
   - **Aparelho físico (mesmo Wi-Fi):** `http://<IP-LOCAL-DA-MAQUINA>:5000`
3. Rode `make mobile` (ou `make mobile-android` com um emulador aberto).

---

## Comandos úteis

```bash
make help            # Lista todos os alvos disponíveis
make test            # Testes da API (.NET + Testcontainers)
make e2e             # Testes E2E Playwright contra o Docker Compose ativo
make test-all        # API + Web (Vitest) + Mobile (Jest) + Playwright E2E
make web             # Inicia o painel web em dev (Vite)
make mobile          # Inicia o Expo Dev Server
make mobile-android  # Abre diretamente no emulador Android
make logs            # Acompanha logs dos containers
make down            # Para os containers preservando volumes
make reset           # DESTRUTIVO: apaga volumes do banco e recria do zero
```

---

## Decisões técnicas principais

Os ADRs completos estão em [`docs/decisions/`](docs/decisions/):

1. **[ADR-001 — EF Core 10 + Dapper](docs/decisions/ADR-001-ef-core-and-dapper.md):** EF Core conduz comandos transacionais, migrations e concorrência otimista (`xmin`), enquanto Dapper executa as agregações SQL do dashboard sobre a mesma conexão do `ApplicationDbContext`.
2. **[ADR-002 — Rotação de Refresh Token e Permissões Dinâmicas](docs/decisions/ADR-002-jwt-refresh-rotation-and-permissions.md):** JWT curto (15 min) + refresh opaco (64 bytes, hash SHA-256) com detecção de reuso por `FamilyId`, somado a um `PermissionAuthorizationHandler` que consulta permissões `jsonb` persistidas a cada requisição (revogação vale mesmo com JWT antigo).
3. **[ADR-003 — Offline-First com SQLite e Idempotência](docs/decisions/ADR-003-offline-first-sqlite-and-idempotency.md):** 5 tabelas SQLite sem FK rígida de pedidos para catálogo, troca transacional de snapshot atualizando `sync_meta.serverTime` apenas no fim, fila FIFO com trava single-flight (`SyncLock`) e índice único incondicional `(SellerId, ClientRequestId)` retornando `409 ORDER_DELETED` para chaves excluídas.

---

## Segurança

- CORS restrito via `CORS_ALLOWED_ORIGINS` (nunca `AllowAnyOrigin()`).
- Headers básicos aplicados na API e no Nginx (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) e `server_tokens off`.
- Nenhum segredo real versionado; `.env` ignorado e `.env.example` completo.
- Dependência transitiva `SSH.NET` atualizada para `2026.0.0` (zero alertas `NU1903` na solução .NET).

---

## Limitações conhecidas

- **Sincronização completa (snapshot):** não implementa sync incremental/delta por timestamp.
- **Sem deploy em nuvem configurado por padrão:** execução principal via Docker Compose local.
- **Sem push notifications, múltiplos depósitos, emissão fiscal, pagamento ou upload de imagens** (fora do escopo do portfólio).
- **CI remota:** o workflow `.github/workflows/ci.yml` executará no GitHub após `git push`.

## Documentação adicional

- [Roteiro completo](docs/README.md)
- [Referência técnica comum](docs/specs/referencia.md)
- [Coleção REST Client](docs/api/rotasync.http) · [Postman Collection v2.1](docs/api/rotasync.postman_collection.json)
- [Checklist de demonstração](docs/plans/09-finalizacao/demo-checklist.md)
