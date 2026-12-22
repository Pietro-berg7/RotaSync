# 03 — Clientes, produtos e estoque — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 03](../../specs/03-catalogo.md) · [Plano](plan.md) · [Checklist de testes manuais](manual-tests.md)

## Visão geral

A **Etapa 03** disponibilizou o catálogo completo de clientes e produtos, o ajuste manual de estoque e o endpoint de snapshot offline (`GET /api/sync/snapshot`), com leitura para `Admin` e `Seller` e escrita restrita a `Admin`. Inclui validação matemática de CPF/CNPJ (módulo 11), validação das 27 UFs brasileiras, índices únicos parciais (`WHERE "IsDeleted" = false`) com tratamento de corrida (`23505 → 409`), proteção contra edição direta de `StockQty` via `PUT`, erro `422` para saldo negativo e seed idempotente de **30 clientes e 40 produtos** (38 ativos e 2 inativos).

---

## Principais entregas

- **Domínio (`RotaSync.Domain`):**
  - `UnprocessableEntityException` (`422`).
  - `BrazilianDocument` (normalização e dígito verificador de CPF e CNPJ).
  - `BrazilianStates` (normalização e validação das 27 UFs brasileiras).
  - `Customer : SoftDeletableEntity` (sem `IsActive`, conforme decisão do roteiro).
  - `Product : SoftDeletableEntity` (`Update` preservando `StockQty`; `AdjustStock` lançando `UnprocessableEntityException` quando o saldo resultante seria negativo).
- **Aplicação (`RotaSync.Application`):**
  - `PagedResult<T>`, abstrações `ICustomerRepository` e `IProductRepository`.
  - DTOs, validadores FluentValidation e services (`CustomerService`, `ProductService`, `SyncService`).
- **Infraestrutura (`RotaSync.Infrastructure`):**
  - `CustomerConfiguration` (`ux_customers_document_active` `WHERE "IsDeleted" = false`) e `ProductConfiguration` (`numeric(12,2)`, `ux_products_sku_active` `WHERE "IsDeleted" = false`).
  - Migration `20261222011635_AddCatalogEntities.cs`.
  - `UnitOfWork` convertendo `PostgresException` `23505` em `ConflictException` (`409`).
  - `CustomerRepository` e `ProductRepository` com `EF.Functions.ILike`, `onlyActive` e consultas completas de snapshot.
  - `CatalogSeeder` idempotente (30 clientes + 40 produtos: 38 ativos, 2 inativos) integrado ao `DatabaseSeeder`.
- **API (`RotaSync.Api`):**
  - `GlobalExceptionHandler` mapeando `UnprocessableEntityException` → `422`.
  - `CustomersController` (`/api/customers`, `/{id}` em PUT/DELETE).
  - `ProductsController` (`/api/products`, `/{id}` em PUT/DELETE, `POST /api/products/{id}/stock-adjustments`).
  - `SyncController` (`GET /api/sync/snapshot`).
  - `AuthenticationExtensions`: `LifetimeValidator` explícito usando `TimeProvider` para alinhar validação de expiração de JWT com `TestTimeProvider` nos testes.

---

## Resultados dos testes automatizados (`make test-all`)

| Projeto | Tipo | Resultado |
| --- | --- | --- |
| `RotaSync.Domain.UnitTests` | Unidade | **53/53 passaram** |
| `RotaSync.Application.UnitTests` | Unidade | **34/34 passaram** |
| `RotaSync.ArchitectureTests` | Arquitetura (`NetArchTest`) | **3/3 passaram** |
| `RotaSync.Infrastructure.IntegrationTests` | Integração (PostgreSQL 17 Testcontainers) | **9/9 passaram** |
| `RotaSync.Api.IntegrationTests` | Unidade + Integração HTTP (PostgreSQL 17 Testcontainers) | **36/36 passaram** |
| **Total** | | **135/135 passaram (0 falhas)** |

---

## Validação ao vivo no Docker Compose

- `make reset` + `make seed` executado **2 vezes**: **2** usuários, **30** clientes, **40** produtos (**38** ativos e **2** inativos).
- `GET /api/customers?page=1&pageSize=10`: `totalCount = 30`.
- `GET /api/products?onlyActive=true&page=1&pageSize=10`: `totalCount = 38`.
- `GET /api/sync/snapshot` (Seller): `30` clientes, `38` produtos ativos, `serverTime` UTC.
- `POST /api/products` (Seller): `403 Forbidden`.
- Regressões: `GET /health` → `200 OK`, `GET /scalar/v1` → `200 OK`.
