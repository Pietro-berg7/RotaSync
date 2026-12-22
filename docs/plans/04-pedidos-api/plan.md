# 04 — Pedidos, estoque e dashboard na API — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T07`). Cada tarefa lista dependências, arquivos exatos, contratos, verificações e sugestão de commit no padrão Conventional Commits. Não altere o comportamento já entregue das Etapas 01–03 além das evoluções explícitas de `version` (`xmin`) e `AuditLog` em `Product`.

**Objetivo:** Implementar o ciclo completo de pedidos idempotentes (`POST /api/orders` com `(SellerId, ClientRequestId)` e sequence PostgreSQL), transições transacionais com baixa/devolução de estoque (`Order` + `StockDomainService`), controle otimista via `xmin` exposto como `version` (`uint`) em `Order` e `Product`, auditoria transacional (`AuditLog`), isolamento entre vendedores, dashboard SQL com **Dapper** (`GET /api/dashboard/summary`) e seed idempotente de 25 pedidos coerente com o estoque.

**Arquitetura:** Clean Architecture com DDD leve e **Service + Repository** (sem CQRS/MediatR e sem `Result<T>`, conforme `docs/specs/referencia.md`). Escritas e migrations usam **EF Core 10 + Npgsql**; leituras agregadas do dashboard usam **Dapper** com SQL explícito parametrizado. Erros de negócio continuam usando exceções de domínio mapeadas para ProblemDetails (RFC 7807), diferenciando conflitos de estoque (`INSUFFICIENT_STOCK`), transição inválida (`INVALID_ORDER_TRANSITION`) e concorrência otimista (`VERSION_CONFLICT`) via campo `code` nas extensões do ProblemDetails (`409`).

**Stack tecnológica:** .NET 10, EF Core 10 + Npgsql (`xmin` / `SEQUENCE` / índice único composto), **Dapper**, FluentValidation, ASP.NET Core Web API (`AdminOnly`, `SellerOrAdmin`), xUnit + FluentAssertions + Moq + `Testcontainers.PostgreSql` + `NetArchTest.Rules`.

## Restrições Globais

- Código, identificadores, rotas e commits em **inglês**; documentação do plano e textos do seed em **português do Brasil**.
- `Order` herda de `SoftDeletableEntity` (`Id`, `CreatedAt`, `UpdatedAt`, `IsDeleted`); `OrderItem` e `AuditLog` herdam de `Entity` (sem soft delete, conforme `docs/specs/referencia.md`).
- `SellerId` na criação do pedido vem **sempre** da identidade autenticada (`ICurrentUser.UserId`), nunca do corpo da requisição.
- Preço unitário e totais são **sempre** calculados no servidor a partir do catálogo (`Product.Price`).
- Cliente válido para pedido = existente e `!IsDeleted`; produto válido = existente, `!IsDeleted` e `IsActive`.
- Concorrência otimista `xmin` exposta como `version` (`uint`) em `ProductDto` e `OrderDto`, e validada em `PUT /api/products/{id}`, `POST /api/products/{id}/stock-adjustments` e `POST /api/orders/{id}/{approve|invoice|cancel}`.
- `AuditLog` é gravado **na mesma transação** da operação auditável (rollback não pode deixar log de sucesso).
- `Dapper` é usado **somente** nas leituras de `GET /api/dashboard/summary`.

---

## 1. Objetivo e Escopo

- **Etapa:** `04 — Pedidos, estoque e dashboard na API`
- **Documentos de origem:**
  - `docs/specs/04-pedidos-api.md`
  - `docs/specs/referencia.md`
  - `docs/README.md`
- **Resultado observável:**
  - `POST /api/orders` cria pedido `Pending` (`201 Created`) com número sequencial (sequence PostgreSQL) e preços/totais do servidor, sem baixar estoque.
  - Repetir o mesmo `clientRequestId` pelo mesmo vendedor (em série ou em paralelo) resulta em **uma única linha**, um `201` e um `200` com o mesmo pedido e número; outro vendedor com o mesmo `clientRequestId` cria seu próprio pedido isolado.
  - Transições `approve`, `invoice` e `cancel` respeitam exatamente a tabela de estados e estoque, dentro de transação com gravação de `AuditLog` e validação de `version` (`xmin`).
  - Conflitos de estoque, transição inválida e versão desatualizada retornam `409 Conflict` ProblemDetails com `extensions["code"]` distintos para a UI web.
  - `Seller` enxerga apenas os próprios pedidos na listagem (mesmo se passar `sellerId` alheio), recebe `403` no detalhe de pedido alheio e `403` nas transições e no dashboard.
  - `GET /api/dashboard/summary` (Admin) retorna `totalSales`, `orderCount`, `averageTicket` (`0` quando sem vendas), `topProducts` (top 5) e `salesByDay` via Dapper SQL escrito à mão, filtrando `Order.CreatedAt` em UTC (`YYYY-MM-DD`, limites inclusivos) e considerando apenas `Approved` e `Invoiced`.
  - Seed idempotente cria 25 pedidos variados nos últimos 30 dias, coerente com o estoque.
- **Fora do escopo desta etapa:**
  - Telas web de pedidos/dashboard (Etapas 05 e 06).
  - SQLite, fila offline e sync mobile (Etapas 07 e 08).
  - GitHub Actions e Playwright (Etapa 09).

---

## 2. Estado Atual e Pré-requisitos

### Estado verificado no repositório (`c:\Workspaces\RotaSync`)

| Caminho | Estado atual | Ação nesta etapa |
| --- | --- | --- |
| `apps/api/Directory.Packages.props` | Não possui `Dapper` | Adicionar `Dapper` (`2.1.66`) e referenciar em `RotaSync.Infrastructure.csproj` |
| `apps/api/src/RotaSync.Domain/Common/Exceptions/ConflictException.cs` | Possui `(string message)` | Adicionar propriedade opcional `string? Code { get; }` para diferenciar `INSUFFICIENT_STOCK`, `INVALID_ORDER_TRANSITION` e `VERSION_CONFLICT` no ProblemDetails `409` |
| `apps/api/src/RotaSync.Domain/Products/Entities/Product.cs` | `Update` sem `StockQty`, `AdjustStock(int delta)` lançando `422` | Adicionar propriedade `uint Version { get; private set; }` (mapeada ao `xmin`) e método `DebitStock` / `CreditStock` usado pelo `StockDomainService` (onde falta de saldo na aprovação retorna `409` com `INSUFFICIENT_STOCK`) |
| `apps/api/src/RotaSync.Application/Features/Products/` | `ProductDto`, `UpdateProductRequest`, `AdjustStockRequest`, `ProductService` | Adicionar `Version` (`uint`) em `ProductDto`, `Version?` (opcional ou obrigatório; obrigatório quando enviado para validação de concorrência otimista, mantendo retrocompatibilidade controlada e validando sempre no `ProductService` quando informado) e gravar `AuditLog` em `AdjustStockAsync` |
| `apps/api/src/RotaSync.Infrastructure/Persistence/Context/ApplicationDbContext.cs` | Contém `Users`, `RefreshTokens`, `Customers`, `Products` | Adicionar `DbSet<Order>`, `DbSet<OrderItem>`, `DbSet<AuditLog>`, sequence `order_number_seq`, `xmin` em `Product` e `Order` |
| `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/DatabaseSeeder.cs` | Executa `UserSeeder` → `CatalogSeeder` | Acrescentar `OrderSeeder` (25 pedidos nos últimos 30 dias, coerente com estoque) |
| `apps/api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs` | Mapeia `ConflictException` → `409` | Incluir `extensions["code"]` quando `ConflictException.Code != null` e mapear `DbUpdateConcurrencyException` → `409` (`VERSION_CONFLICT`) |
| 5 projetos de teste (`apps/api/tests/*`) | `135/135` testes passando via `make test-all` | Atualizar testes de `Product` para enviar `version` e adicionar suítes de `Order`, `StockDomainService`, `AuditLog` e `Dashboard` |

### Verificação antes de iniciar a implementação

```bash
git status
docker info --format '{{.ServerVersion}}'
make test-all
```

**Critério de prontidão:** working tree limpa, Docker Desktop ativo e `make test-all` com `135/135` testes passando.

---

## 3. Desenho Técnico

### 3.1 Modelo de dados (`Order`, `OrderItem`, `AuditLog` e `xmin`)

#### `Order` (`apps/api/src/RotaSync.Domain/Orders/Entities/Order.cs` : `SoftDeletableEntity`)
- `Number`: `int` (gerado pela sequence PostgreSQL `order_number_seq`, valor inicial `1001`, incremento `1`, índice único).
- `ClientRequestId`: `Guid`, obrigatório.
  - **Índice único composto:** `ux_orders_seller_client_request` em `(SellerId, ClientRequestId)` (sem filtro de soft delete ou com `WHERE "IsDeleted" = false` — usar **sem filtro** ou com filtro consistente; recomendado `WHERE "IsDeleted" = false` alinhado às demais entidades soft-deletable).
- `CustomerId`: `Guid`, obrigatório, FK para `customers(id)` (`DeleteBehavior.Restrict`).
- `SellerId`: `Guid`, obrigatório, FK para `users(id)` (`DeleteBehavior.Restrict`).
- `Status`: `OrderStatus` (`Pending`, `Approved`, `Invoiced`, `Canceled`), armazenado como `varchar(20)`.
- `Notes`: `string?`, `MaxLength(500)`.
- `Total`: `decimal(12,2)`.
- `CreatedAtDevice`: `DateTime` (UTC).
- `SyncedAt`: `DateTime` (UTC).
- `Version`: `uint` (mapeado para coluna de sistema `xmin` do PostgreSQL via `HasColumnName("xmin").HasColumnType("xid").IsRowVersion()`).
- `Items`: coleção `IReadOnlyCollection<OrderItem>`.

#### `OrderItem` (`apps/api/src/RotaSync.Domain/Orders/Entities/OrderItem.cs` : `Entity`)
- `OrderId`: `Guid`, obrigatório, FK para `orders(id)` (`DeleteBehavior.Cascade`).
- `ProductId`: `Guid`, obrigatório, FK para `products(id)` (`DeleteBehavior.Restrict`).
- `Quantity`: `int` (`1..9999`).
- `UnitPrice`: `decimal(12,2)` (definido pelo servidor).
- `Total`: `decimal(12,2)` (`Quantity * UnitPrice`).
- Índice único composto `(OrderId, ProductId)` garantindo sem produto repetido no banco.

#### `AuditLog` (`apps/api/src/RotaSync.Domain/Auditing/Entities/AuditLog.cs` : `Entity`)
- `UserId`: `Guid`, obrigatório (autor).
- `Entity`: `string`, `MaxLength(60)` (ex.: `"Order"`, `"Product"`).
- `EntityId`: `Guid`, obrigatório.
- `Action`: `string`, `MaxLength(40)` (ex.: `"Approve"`, `"Invoice"`, `"Cancel"`, `"StockAdjustment"`).
- `Before`: `string` (`jsonb`).
- `After`: `string` (`jsonb`).
- `CreatedAt`: `DateTime` (UTC).
- Índice `(Entity, EntityId, CreatedAt)`.

#### `Product` (evolução da Etapa 03)
- Adicionar `uint Version { get; private set; }` mapeado para `xmin` (`HasColumnName("xmin").HasColumnType("xid").IsRowVersion()`).
- **Concorrência otimista explícita:**
  - `ApplicationDbContext` compara `OriginalValue` de `Version` (`xmin`) quando o caller informa `version`.
  - Se `expectedVersion != currentEntity.Version`, lança imediatamente `new ConflictException("The resource was modified by another user. Please refresh and try again.", ConflictCodes.VersionConflict)` (`409`).
  - Se ocorrer corrida no `SaveChangesAsync` (`DbUpdateConcurrencyException`), `UnitOfWork` (e/ou `GlobalExceptionHandler`) converte para `ConflictException(..., ConflictCodes.VersionConflict)` (`409`).

### 3.2 Tabela de transições, estoque, auditoria e códigos de conflito

| Origem | Ação (Admin) | Destino | Efeito no estoque (`StockDomainService`) | AuditLog (mesma transação) | Conflito `409` (`code`) |
| --- | --- | --- | --- | --- | --- |
| `Pending` | `approve` | `Approved` | **Baixa** todos os itens (`DebitStock`) | `Entity="Order"`, `Action="Approve"` (+ `Before`/`After` JSON) | `INSUFFICIENT_STOCK` ou `VERSION_CONFLICT` |
| `Pending` | `cancel` | `Canceled` | Nenhum | `Entity="Order"`, `Action="Cancel"` | `VERSION_CONFLICT` |
| `Approved` | `invoice` | `Invoiced` | Nenhum | `Entity="Order"`, `Action="Invoice"` | `VERSION_CONFLICT` |
| `Approved` | `cancel` | `Canceled` | **Devolve** todos os itens (`CreditStock`) | `Entity="Order"`, `Action="Cancel"` | `VERSION_CONFLICT` |
| `Invoiced` | `cancel` | `Canceled` | **Devolve** todos os itens (`CreditStock`) | `Entity="Order"`, `Action="Cancel"` | `VERSION_CONFLICT` |
| Qualquer outra | qualquer | — | Nenhum (sem alterações parciais) | Nenhum | `INVALID_ORDER_TRANSITION` |
| Produto (manual) | `stock-adjustments` | — | Soma `delta` (negativo → `422`) | `Entity="Product"`, `Action="StockAdjustment"` (inclui `reason`) | `VERSION_CONFLICT` |

> **Atomicidade:** cada transição e cada ajuste de estoque executa dentro de `IUnitOfWork.ExecuteInTransactionAsync`. Se faltar saldo no **2º item** de um pedido, toda a transação sofre rollback: o 1º item mantém o saldo anterior, o pedido continua `Pending` e nenhum `AuditLog` é gravado.

### 3.3 Contratos HTTP

| Método e Rota | Política | Request / Query | Resposta | Erros |
| --- | --- | --- | --- | --- |
| `POST /api/orders` | `SellerOrAdmin` | `CreateOrderRequest { clientRequestId, customerId, createdAtDevice, notes?, items: [{ productId, quantity }] }` | **`201 Created`** (primeira vez) ou **`200 OK`** (idempotente) com `OrderDto` | `400` validação/cliente/produto indisponível, `401` |
| `GET /api/orders` | `SellerOrAdmin` | Query: `status?`, `from?`, `to?`, `sellerId?`, `page=1`, `pageSize=20` | `200 OK` `PagedResult<OrderDto>` | `400`, `401` |
| `GET /api/orders/{id}` | `SellerOrAdmin` | Route: `Guid id` | `200 OK` `OrderDto` (inclui `items`, `version`, nomes) | `401`, **`403`** (se `Seller` acessar pedido alheio), `404` |
| `POST /api/orders/{id}/approve` | `AdminOnly` | Body: `{ version }` (`uint`) | `200 OK` `OrderDto` | `401`, `403`, `404`, **`409`** (`INVALID_ORDER_TRANSITION` / `INSUFFICIENT_STOCK` / `VERSION_CONFLICT`) |
| `POST /api/orders/{id}/invoice` | `AdminOnly` | Body: `{ version }` (`uint`) | `200 OK` `OrderDto` | `401`, `403`, `404`, **`409`** |
| `POST /api/orders/{id}/cancel` | `AdminOnly` | Body: `{ version }` (`uint`) | `200 OK` `OrderDto` | `401`, `403`, `404`, **`409`** |
| `GET /api/dashboard/summary` | `AdminOnly` | Query: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`) | `200 OK` `DashboardSummaryDto` | `400` (`from > to` ou formato inválido), `401`, `403` |

- **Idempotência de `POST /api/orders`:**
  - `sellerId = ICurrentUser.UserId`.
  - Consulta prévia por `(sellerId, request.ClientRequestId)`: se existir → retorna `200 OK` com o pedido existente (mesmo `Number`, sem alterar nada).
  - Em corrida paralela: `SaveChangesAsync` captura `PostgresException { SqlState: "23505" }` na constraint `ux_orders_seller_client_request` → reconsulta `(sellerId, request.ClientRequestId)` em estado limpo e retorna `200 OK` com o mesmo pedido!
  - Se **outro vendedor** enviar o mesmo `clientRequestId`, a chave composta é distinta → cria um segundo pedido isolado (`201 Created`) sem vazamento nem colisão.
- **Isolamento de `Seller` em `GET /api/orders` e `GET /api/orders/{id}`:**
  - Na listagem: se `role == Seller`, ignora qualquer `sellerId` externo e força `effectiveSellerId = currentUser.UserId` (nunca expõe pedidos alheios).
  - No detalhe `GET /api/orders/{id}`: se `role == Seller && order.SellerId != currentUser.UserId` → lança `ForbiddenException` (`403`).

### 3.4 Consultas Dapper do Dashboard (`GET /api/dashboard/summary`)

Parâmetros SQL em UTC:
- `fromUtc = DateTime.SpecifyKind(from.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc)` (`>=`)
- `toExclusiveUtc = DateTime.SpecifyKind(to.AddDays(1).ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc)` (`<`) — equivale ao intervalo **inclusivo** `from 00:00:00.000` até `to 23:59:59.999...` em UTC sobre `o."CreatedAt"`.
- Status considerados: `o."Status" IN ('Approved', 'Invoiced')` e `o."IsDeleted" = false`.

1. **Resumo (`totalSales`, `orderCount`, `averageTicket`):**
   ```sql
   SELECT
       COALESCE(SUM(o."Total"), 0) AS TotalSales,
       COUNT(*)::int AS OrderCount,
       CASE WHEN COUNT(*) = 0 THEN 0 ELSE ROUND(SUM(o."Total") / COUNT(*), 2) END AS AverageTicket
   FROM orders o
   WHERE o."IsDeleted" = false
     AND o."Status" IN ('Approved', 'Invoiced')
     AND o."CreatedAt" >= @FromUtc
     AND o."CreatedAt" < @ToExclusiveUtc;
   ```
2. **Top 5 produtos (`topProducts`):**
   ```sql
   SELECT
       p."Id" AS ProductId,
       p."Sku" AS Sku,
       p."Name" AS Name,
       SUM(oi."Quantity")::int AS QuantitySold,
       SUM(oi."Total") AS TotalAmount
   FROM order_items oi
   INNER JOIN orders o ON o."Id" = oi."OrderId"
   INNER JOIN products p ON p."Id" = oi."ProductId"
   WHERE o."IsDeleted" = false
     AND o."Status" IN ('Approved', 'Invoiced')
     AND o."CreatedAt" >= @FromUtc
     AND o."CreatedAt" < @ToExclusiveUtc
   GROUP BY p."Id", p."Sku", p."Name"
   ORDER BY TotalAmount DESC, QuantitySold DESC, p."Sku" ASC
   LIMIT 5;
   ```
3. **Série diária (`salesByDay`):**
   ```sql
   SELECT
       (o."CreatedAt" AT TIME ZONE 'UTC')::date AS Date,
       SUM(o."Total") AS TotalSales,
       COUNT(*)::int AS OrderCount
   FROM orders o
   WHERE o."IsDeleted" = false
     AND o."Status" IN ('Approved', 'Invoiced')
     AND o."CreatedAt" >= @FromUtc
     AND o."CreatedAt" < @ToExclusiveUtc
   GROUP BY (o."CreatedAt" AT TIME ZONE 'UTC')::date
   ORDER BY Date ASC;
   ```
   *(Formatar `Date` como `YYYY-MM-DD` no DTO `SalesByDayDto`.)*

### 3.5 Seed de 25 pedidos (`OrderSeeder`)

- Idempotente: verifica por `ClientRequestId` determinísticos (UUIDs fixos `seed-order-01`..`25` derivados de namespace/GUID fixo).
- **25 pedidos** distribuídos nos **últimos 30 dias** (usando `TimeProvider.GetUtcNow().UtcDateTime`), associados ao `seller@rotasync.dev` e clientes/produtos ativos do `CatalogSeeder`:
  - `Pending`: **6 pedidos** (sem baixa de estoque)
  - `Approved`: **7 pedidos** (com baixa de estoque aplicada)
  - `Invoiced`: **8 pedidos** (com baixa de estoque aplicada)
  - `Canceled`: **4 pedidos** (sem impacto líquido de estoque)
- Como `CatalogSeeder` cria produtos com estoques iniciais generosos, a baixa dos 15 pedidos `Approved`/`Invoiced` mantém todos os saldos `>= 0` e **100% coerentes**.

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Pacote Dapper e Domínio (`Order`, `OrderItem`, `AuditLog`, `StockDomainService`, `ConflictCodes`)

#### [ ] T01: Adicionar `Dapper`, evoluir `ConflictException`/`Product` e criar `Order`, `OrderItem`, `AuditLog` e `StockDomainService`
- **Dependências:** Etapa 03 concluída
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/Directory.Packages.props` (`Dapper` `2.1.66`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj` (`<PackageReference Include="Dapper" />`)
  - Alterar: `apps/api/src/RotaSync.Domain/Common/Exceptions/ConflictException.cs` (adicionar `string? Code`)
  - Criar: `apps/api/src/RotaSync.Domain/Common/Exceptions/ConflictCodes.cs` (`InsufficientStock`, `InvalidOrderTransition`, `VersionConflict`)
  - Alterar: `apps/api/src/RotaSync.Domain/Products/Entities/Product.cs` (adicionar `uint Version`, `SetVersion(uint)` para testes se necessário, `DebitStock(int quantity)` lançando `ConflictException(..., InsufficientStock)`, `CreditStock(int quantity)`)
  - Criar: `apps/api/src/RotaSync.Domain/Orders/Enums/OrderStatus.cs`
  - Criar: `apps/api/src/RotaSync.Domain/Orders/Entities/Order.cs` (métodos `Create`, `AddItem`, `Approve`, `Invoice`, `Cancel`, `AssignNumber`, `SetSyncedAt`)
  - Criar: `apps/api/src/RotaSync.Domain/Orders/Entities/OrderItem.cs`
  - Criar: `apps/api/src/RotaSync.Domain/Orders/Services/StockDomainService.cs` (`DebitForOrder(Order, IReadOnlyDictionary<Guid, Product>)`, `RestoreForOrder(Order, IReadOnlyDictionary<Guid, Product>)`)
  - Criar: `apps/api/src/RotaSync.Domain/Auditing/Entities/AuditLog.cs`
  - Criar: `apps/api/tests/RotaSync.Domain.UnitTests/Orders/OrderAndStockDomainServiceTests.cs`
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Domain.UnitTests` e `RotaSync.ArchitectureTests`.
- **Resultado esperado:** todas as 5 transições válidas e todas as transições inválidas cobertas; falta de saldo em um item lança `ConflictException` (`INSUFFICIENT_STOCK`) sem alterar itens anteriores.
- **Commit sugerido:** `feat(domain): add Order, OrderItem, AuditLog, StockDomainService, and ConflictCodes`

---

### Entrega 2 — Camada de Aplicação (Orders, Audit, Dashboard e `Version` em Product)

#### [ ] T02: Implementar abstrações, DTOs, validadores e services (`OrderService`, `DashboardService`) e evoluir `ProductService` com `Version` + `AuditLog`
- **Dependências:** `T01`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IOrderRepository.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IAuditLogRepository.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IDashboardReadRepository.cs`
  - Alterar: `apps/api/src/RotaSync.Application/Features/Products/DTOs/ProductDtos.cs` (expor `uint Version` em `ProductDto`; adicionar `uint? Version = null` em `UpdateProductRequest` e `AdjustStockRequest`)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Products/ProductService.cs` (validar `Version` quando informada, e gravar `AuditLog` na mesma transação em `AdjustStockAsync` com `Before`/`After` JSON e `reason`)
  - Criar: `apps/api/src/RotaSync.Application/Features/Orders/DTOs/OrderDtos.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Orders/Validators/OrderValidators.cs` (itens não vazios, sem produto repetido, qty `1..9999`, notes `<= 500`)
  - Criar: `apps/api/src/RotaSync.Application/Features/Orders/IOrderService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Orders/OrderService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Dashboard/DTOs/DashboardDtos.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Dashboard/IDashboardService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Dashboard/DashboardService.cs`
  - Alterar: `apps/api/src/RotaSync.Application/DependencyInjection.cs` (registrar `StockDomainService`, `IOrderService`, `IDashboardService`)
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Orders/OrderValidatorAndServiceTests.cs`
  - Atualizar: `apps/api/tests/RotaSync.Application.UnitTests/Products/ProductValidatorAndServiceTests.cs` (mockar `IAuditLogRepository`, `IUnitOfWork`, `ICurrentUser`, `TimeProvider` e validar `Version`)
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Application.UnitTests`.
- **Resultado esperado:** todos os testes unitários passam (incluindo validações, isolamento de vendedor, `AuditLog` e `VersionConflict`).
- **Commit sugerido:** `feat(application): implement OrderService, DashboardService, and Product version/audit`

---

### Entrega 3 — Infraestrutura (EF Configurations, Sequence, `xmin`, Dapper, Repositórios, `OrderSeeder` e Migration)

#### [ ] T03: Criar configurations, migration `AddOrdersAndAuditLog`, repositórios EF + Dapper e `OrderSeeder`
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Products/ProductConfiguration.cs` (configurar `xmin` → `Version`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Orders/OrderConfiguration.cs` (tabela `orders`, sequence `order_number_seq`, `ux_orders_seller_client_request`, `xmin` → `Version`, `Status` string)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Orders/OrderItemConfiguration.cs` (tabela `order_items`, índice único `(OrderId, ProductId)`, `numeric(12,2)`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Auditing/AuditLogConfiguration.cs` (tabela `audit_logs`, `Before`/`After` `jsonb`, índice `(Entity, EntityId, CreatedAt)`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Context/ApplicationDbContext.cs` (adicionar `Orders`, `OrderItems`, `AuditLogs`, `HasSequence<int>("order_number_seq").StartsAt(1001).IncrementsBy(1)`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Transactions/UnitOfWork.cs` (mapear `DbUpdateConcurrencyException` → `ConflictException(..., ConflictCodes.VersionConflict)` e manter `23505` → `ConflictException`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/OrderRepository.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/AuditLogRepository.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/DashboardReadRepository.cs` (**Dapper SQL**)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/OrderSeeder.cs` (25 pedidos determinísticos nos últimos 30 dias coerente com estoque)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/DatabaseSeeder.cs` (executar `OrderSeeder` após `CatalogSeeder`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/DependencyInjection.cs`
  - Gerar via `dotnet ef`: `apps/api/src/RotaSync.Infrastructure/Persistence/Migrations/<timestamp>_AddOrdersAndAuditLog.cs`
  - Criar: `apps/api/tests/RotaSync.Infrastructure.IntegrationTests/Persistence/OrderDashboardAndAuditIntegrationTests.cs`
  - Atualizar: `apps/api/tests/RotaSync.Infrastructure.IntegrationTests/Persistence/UserAndSeedIntegrationTests.cs` e `CatalogRepositoryAndSeedTests.cs` (passar `OrderSeeder` ao `DatabaseSeeder`)
- **Verificação:** inspecionar migration (`order_number_seq`, `ux_orders_seller_client_request`, `audit_logs` com `jsonb`, `xmin` sem criar coluna física) e rodar `dotnet test apps/api/tests/RotaSync.Infrastructure.IntegrationTests`.
- **Resultado esperado:** seed 2x mantém 25 pedidos; Dapper bate com cálculo LINQ independente; `xmin` e `sequence` funcionam no PostgreSQL 17 real.
- **Commit sugerido:** `feat(infra): add Orders, AuditLog, xmin, Dapper dashboard repository, and OrderSeeder`

---

### Entrega 4 — API (`OrdersController`, `DashboardController`, `GlobalExceptionHandler`) e Testes HTTP

#### [ ] T04: Atualizar `GlobalExceptionHandler` (`code` + `DbUpdateConcurrencyException`) e criar `OrdersController` e `DashboardController`
- **Dependências:** `T03`
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs` (expor `extensions["code"]` para `ConflictException` quando definido; mapear `DbUpdateConcurrencyException` → `409` `VERSION_CONFLICT`)
  - Criar: `apps/api/src/RotaSync.Api/Controllers/OrdersController.cs` (`POST` retorna `201` ou `200` conforme `IsCreated`)
  - Criar: `apps/api/src/RotaSync.Api/Controllers/DashboardController.cs` (`GET /api/dashboard/summary` `AdminOnly`)
  - Atualizar: `apps/api/tests/RotaSync.Api.IntegrationTests/Foundation/GlobalExceptionHandlerTests.cs`
- **Verificação:** `dotnet build apps/api/RotaSync.sln` e `dotnet test apps/api/tests/RotaSync.ArchitectureTests`.
- **Resultado esperado:** build limpo (`0 Erro(s)`) e testes de arquitetura verdes.
- **Commit sugerido:** `feat(api): add Orders and Dashboard controllers with conflict code mapping`

#### [ ] T05: Implementar testes de integração HTTP completos de Pedidos, Idempotência, `xmin`, Auditoria e Dashboard (`CA01`–`CA09`)
- **Dependências:** `T04`
- **Arquivos a criar:**
  - `apps/api/tests/RotaSync.Api.IntegrationTests/Orders/OrdersEndpointsTests.cs`
  - `apps/api/tests/RotaSync.Api.IntegrationTests/Dashboard/DashboardEndpointsTests.cs`
- **Cenários obrigatórios sobre PostgreSQL 17 real (Testcontainers):**
  1. **`CA01`:** pedido válido nasce `Pending` (`201`), número sequencial, totais recalculados pelo servidor ignorando preço adulterado enviado no JSON, estoque intacto.
  2. **`CA02`:** rejeitar cliente excluído, produto excluído/inativo, lista vazia, produto repetido, qty `0` ou `10000` e notes `> 500` chars (`400`).
  3. **`CA03`:** repetir `clientRequestId` em série e em paralelo (`Task.WhenAll`) pelo mesmo vendedor gera 1 única linha, um `201` e um `200` com mesmo pedido/número; **outro vendedor** com o mesmo `clientRequestId` cria seu próprio pedido isolado (`201`).
  4. **`CA04`:** exercitar **todas as 5 linhas** da tabela de transições (`Pending→Approved`, `Pending→Canceled`, `Approved→Invoiced`, `Approved→Canceled`, `Invoiced→Canceled`) conferindo saldos exatos antes/depois.
  5. **`CA05`:** transição inválida (`Canceled→Approved`, `Invoiced→Approved`, etc.) → `409` (`INVALID_ORDER_TRANSITION`); falta de saldo no 2º item → `409` (`INSUFFICIENT_STOCK`) sem alterações parciais no 1º item nem no status.
  6. **`CA06`:** duas gravações com a mesma `version` em `Order` e em `Product` (`PUT` e `stock-adjustments`) retornam `409` (`VERSION_CONFLICT`) para a gravação desatualizada.
  7. **`CA07`:** cada operação auditável bem-sucedida grava `AuditLog` com `UserId`, `Entity`, `EntityId`, `Action`, `CreatedAt`, `Before` e `After` JSON; operação revertida (`409`/`422`) não grava sucesso.
  8. **`CA08`:** `Seller` não vê pedidos alheios na lista/filtro (`sellerId` alheio), recebe **`403`** no detalhe de pedido alheio, e **`403`** em `approve`/`invoice`/`cancel` e `/api/dashboard/summary`.
  9. **`CA09`:** conferir `totalSales`, `orderCount`, `averageTicket`, `topProducts` (top 5) e `salesByDay` contra cálculo independente sobre os 25 pedidos do seed nos últimos 30 dias (excluindo `Pending` e `Canceled`), e validar retorno zerado (`averageTicket: 0`) em período sem vendas (ex.: `2020-01-01`..`2020-01-07`).
- **Verificação:** `make test-all`.
- **Resultado esperado:** todos os testes das Etapas 01, 02, 03 e 04 passam (`0` falhas).
- **Commit sugerido:** `test(api): add integration tests for orders, idempotency, xmin, audit, and dashboard`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`04-pedidos-api.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| E01 | `Order` e `OrderItem`, número sequencial por sequence do PostgreSQL | T01, T03 | `AddOrdersAndAuditLog` + `OrdersEndpointsTests` | Sequence `order_number_seq` incrementa sem repetição |
| E02 | `POST /orders` idempotente `(SellerId, ClientRequestId)`, corrida, preço do servidor e validações | T01, T02, T03, T05 | `OrdersEndpointsTests` | 1 linha por `(SellerId, ClientRequestId)`; `201` + `200`; preços do servidor |
| E03 | `Order` + `StockDomainService`, `xmin` → `version` em `Order` e `Product`, `AuditLog`, filtros `status`/`from`/`to`/`sellerId` | T01, T02, T03, T04, T05 | `OrderAndStockDomainServiceTests`, `OrdersEndpointsTests` | `version` exposto/validado; `audit_logs` gravado na mesma transação |
| E04 | Transições `approve`, `invoice`, `cancel` com estoque em transação | T01, T02, T04, T05 | `OrdersEndpointsTests` | Todas as 5 linhas validadas atomicamente |
| E05 | Isolamento de `Seller` (lista + `403` no detalhe alheio); `Admin` vê todos | T02, T04, T05 | `OrdersEndpointsTests` | `Seller` só lista os próprios; `403` em pedido alheio |
| E06 | `GET /dashboard/summary` com Dapper SQL sobre `Order.CreatedAt` UTC inclusivo | T02, T03, T04, T05 | `OrderDashboardAndAuditIntegrationTests`, `DashboardEndpointsTests` | KPIs, top 5 e série diária exatos; `averageTicket: 0` vazio |
| E07 | Seed de 25 pedidos variados coerente com estoque | T03, T05 | `OrderDashboardAndAuditIntegrationTests`, `make seed` 2x | 25 pedidos idempotentes (6 Pending, 7 Approved, 8 Invoiced, 4 Canceled) |
| CA01 | Pedido válido `Pending` `201`, sequencial, total do servidor, estoque intacto | T01, T02, T05 | `OrdersEndpointsTests` | Preço adulterado ignorado; estoque igual |
| CA02 | Rejeitar cliente/produto indisponível, lista vazia, duplicado, qty `0`/`10000`, notes `> 500` | T02, T05 | `OrderValidatorAndServiceTests`, `OrdersEndpointsTests` | `400` ProblemDetails em todos os casos |
| CA03 | Repetição serial e paralela (mesmo vendedor) e isolamento entre vendedores distintos | T03, T05 | `OrdersEndpointsTests` | 1 linha, `201` + `200`; outro vendedor gera novo pedido `201` |
| CA04 | Todas as linhas da tabela de transições | T01, T05 | `OrdersEndpointsTests` | Baixa 1x na aprovação, preserva no faturamento, devolve só se baixado |
| CA05 | Transição inválida ou falta de saldo → `409` sem alteração parcial | T01, T02, T05 | `OrdersEndpointsTests` | `409` com `code` distinto e rollback completo |
| CA06 | Duas gravações mesma versão de `Order` ou `Product` → `409` | T02, T03, T04, T05 | `OrdersEndpointsTests` | `409` (`VERSION_CONFLICT`) na gravação desatualizada |
| CA07 | `AuditLog` em sucesso; rollback não grava | T02, T03, T05 | `OrdersEndpointsTests` | Autor, alvo, ação, data, before/after; 0 linhas em falha |
| CA08 | `Seller` sem acesso a alheios (`403` no detalhe, transições e dashboard) | T02, T04, T05 | `OrdersEndpointsTests`, `DashboardEndpointsTests` | `403` confirmado em todos os pontos |
| CA09 | Dashboard bate com seed dos últimos 30 dias e retorna `averageTicket: 0` vazio | T03, T05 | `DashboardEndpointsTests` | Valores conferidos contra cálculo independente |

---

## 6. Validação Final

| Ordem | Comando | Pré-condição | Sinal de sucesso |
| --- | --- | --- | --- |
| 1 | `make test-all` | Docker ativo | Todos os testes (Etapas 01–04) nos 5 projetos passam com `0` falhas |
| 2 | `make reset` | Docker ativo | Aplica `AddOrdersAndAuditLog` e executa seed completo (`2` usuários, `30` clientes, `40` produtos, `25` pedidos) |
| 3 | `make seed && make seed` | Passo 2 | Idempotente: mantém exatamente `25` pedidos |
| 4 | `GET /api/dashboard/summary?from=<30d>&to=<hoje>` (Admin) | Passo 2 | `200 OK` com `totalSales`, `orderCount`, `averageTicket`, `topProducts` (5) e `salesByDay` |
| 5 | `GET /api/orders` (Seller e Admin) + `GET /api/dashboard/summary` (Seller → `403`) | Passo 2 | Isolamento confirmado |
| 6 | `GET /health` e `GET /scalar/v1` | Passo 2 | `200 OK` com rotas `/api/orders` e `/api/dashboard/summary` no Scalar |

### Bloqueios / Atenções
- Nenhum bloqueio: `Dapper` será adicionado em `Directory.Packages.props` na `T01`.
- Docker Desktop ativo necessário para `make test-all` e `make reset`.
