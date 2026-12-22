# 04 — Pedidos, estoque e dashboard na API — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 04](../../specs/04-pedidos-api.md) · [Plano](plan.md) · [Checklist de testes manuais](manual-tests.md)

## Visão geral

A **Etapa 04** entregou o núcleo comercial da API do **RotaSync**: criação idempotente de pedidos com `(SellerId, ClientRequestId)` e sequence PostgreSQL, transições de status transacionais com baixa/devolução de estoque (`Order` + `StockDomainService`), concorrência otimista via `xmin` (`version` em `Order` e `Product`), auditoria transacional (`AuditLog` em `jsonb`), isolamento estrito entre vendedores, dashboard agregado via **Dapper SQL** e seed idempotente de **25 pedidos** coerente com o estoque.

---

## Principais entregas

- **Domínio (`RotaSync.Domain`):**
  - `ConflictCodes` (`INSUFFICIENT_STOCK`, `INVALID_ORDER_TRANSITION`, `VERSION_CONFLICT`) e `ConflictException` com `Code`.
  - `Product` evoluído com `Version` (`uint`), `DebitStock` e `CreditStock`.
  - `OrderStatus`, `Order`, `OrderItem`, `AuditLog` e `StockDomainService`.
- **Aplicação (`RotaSync.Application`):**
  - `IOrderRepository`, `IAuditLogRepository`, `IDashboardReadRepository`.
  - `OrderService` (preços do servidor, idempotência com captura de corrida `23505`, isolamento de `Seller`, transições transacionais com `AuditLog` e `version`).
  - `DashboardService` (validação `from <= to`).
  - `ProductService` atualizado com validação de `Version` e gravação de `AuditLog` na mesma transação do ajuste de estoque.
- **Infraestrutura (`RotaSync.Infrastructure`):**
  - `xmin` configurado em `Product` e `Order`, sequence `order_number_seq` (`StartsAt(1001)`), índice único composto `ux_orders_seller_client_request` (`WHERE "IsDeleted" = false`) e tabela `audit_logs` (`jsonb`).
  - Migration `20261222015108_AddOrdersAndAuditLog.cs`.
  - `UnitOfWork` convertendo `DbUpdateConcurrencyException` em `ConflictException(..., VERSION_CONFLICT)`.
  - `DashboardReadRepository` com **Dapper** e SQL escrito à mão (usando `::date::text` para compatibilidade com Npgsql 10).
  - `OrderSeeder` idempotente (25 pedidos nos últimos 30 dias: `6 Pending`, `7 Approved`, `8 Invoiced`, `4 Canceled`).
- **API (`RotaSync.Api`):**
  - `GlobalExceptionHandler` expondo `extensions["code"]` para conflitos e mapeando `DbUpdateConcurrencyException → 409 VERSION_CONFLICT`.
  - `OrdersController` (`/api/orders`, `POST` retornando `201` ou `200`, transições `approve`/`invoice`/`cancel` `AdminOnly`).
  - `DashboardController` (`GET /api/dashboard/summary` `AdminOnly`).

---

## Resultados dos testes automatizados (`make test-all`)

| Projeto | Tipo | Resultado |
| --- | --- | --- |
| `RotaSync.Domain.UnitTests` | Unidade | **62/62 passaram** |
| `RotaSync.Application.UnitTests` | Unidade | **45/45 passaram** |
| `RotaSync.ArchitectureTests` | Arquitetura (`NetArchTest`) | **3/3 passaram** |
| `RotaSync.Infrastructure.IntegrationTests` | Integração (PostgreSQL 17 Testcontainers) | **14/14 passaram** |
| `RotaSync.Api.IntegrationTests` | Unidade + Integração HTTP (PostgreSQL 17 Testcontainers) | **52/52 passaram** |
| **Total** | | **176/176 passaram (0 falhas)** |

---

## Validação ao vivo no Docker Compose

- `make reset` + `make seed` **2x**: `users=2`, `customers=30`, `products=40`, `orders=25` (`7 Approved`, `4 Canceled`, `8 Invoiced`, `6 Pending`).
- `GET /api/orders`: `totalCount = 25`.
- `GET /api/dashboard/summary` (Admin): `orderCount = 15`, `totalSales = 783.90`, `averageTicket = 52.26`, `topProducts = 5`, `salesByDay = 13`.
- `GET /api/dashboard/summary` (Seller): `403 Forbidden`.
- Regressões: `GET /health` → `200 OK`, `GET /scalar/v1` → `200 OK`.
