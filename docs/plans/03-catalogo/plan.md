# 03 — Clientes, produtos e estoque — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T07`). Cada tarefa lista dependências, arquivos exatos, contratos, mudanças concretas, verificações e sugestão de commit no padrão Conventional Commits. Não antecipe entidades de pedidos (`Order`, `OrderItem`), auditoria (`AuditLog`), `xmin`/`version` (Etapa 04) nem telas web/mobile (Etapas 05–08).

**Objetivo:** Disponibilizar o catálogo de clientes e produtos, ajuste manual de estoque e snapshot completo para sincronização offline (`GET /api/sync/snapshot`), com leitura para `Admin` e `Seller` e escrita restrita a `Admin`, validações de CPF/CNPJ e 27 UFs, índices únicos parciais no PostgreSQL e seed idempotente de 30 clientes e 40 produtos fictícios.

**Arquitetura:** Clean Architecture com DDD leve e **Service + Repository** (sem CQRS, sem MediatR e sem `Result<T>`, conforme `docs/specs/referencia.md`), utilizando a estrutura modular em `apps/api/src/*` e os 5 projetos de teste em `apps/api/tests/*`. Erros de negócio continuam usando exceções de domínio mapeadas para ProblemDetails (RFC 7807), adicionando `UnprocessableEntityException` (`422`) para saldo negativo em ajuste de estoque.

**Stack tecnológica:** .NET 10, EF Core 10 + Npgsql (`EF.Functions.ILike`, índices únicos parciais), FluentValidation, ASP.NET Core Web API (`AdminOnly`, `SellerOrAdmin`), xUnit + FluentAssertions + Moq + `Testcontainers.PostgreSql` + `NetArchTest.Rules`.

## Restrições Globais

- Código, identificadores, rotas e commits em **inglês**; documentação do plano e mensagens/dados fictícios de seed em **português do Brasil**.
- `Customer` e `Product` herdam de `SoftDeletableEntity` (`Id`, `CreatedAt`, `UpdatedAt`, `IsDeleted` com filtro global automático).
- `Customer` **não** possui `IsActive` (decisão fechada em `docs/README.md`: cliente disponível = existente e `!IsDeleted`).
- `POST` atua na coleção (`/api/customers`, `/api/products`); `PUT` e `DELETE` atuam por ID (`/api/customers/{id}`, `/api/products/{id}`).
- `PUT /api/products/{id}` **não** altera `StockQty` (estoque pós-criação muda apenas por `POST /api/products/{id}/stock-adjustments` nesta etapa, e pelo ciclo de pedidos na Etapa 04).
- Índices únicos em `customers.Document` e `products.Sku` devem ser **parciais** (`WHERE "IsDeleted" = false`) para permitir recadastro após soft delete.
- Não antecipar `Order`, `OrderItem`, `AuditLog` nem controle otimista `xmin`/`version` (reservados para a Etapa 04).

---

## 1. Objetivo e Escopo

- **Etapa:** `03 — Clientes, produtos e estoque`
- **Documentos de origem:**
  - `docs/specs/03-catalogo.md`
  - `docs/specs/referencia.md`
  - `docs/README.md`
- **Resultado observável:**
  - `Admin` cria, consulta, atualiza e exclui (soft delete) clientes e produtos e executa ajustes manuais de estoque.
  - `Seller` consulta clientes, produtos e `GET /api/sync/snapshot`, mas recebe `403 Forbidden` em todas as rotas de escrita (inclusive `stock-adjustments`).
  - CPF/CNPJ válidos são aceitos e persistidos somente com dígitos; dígitos verificadores incorretos, UF fora das 27 UFs brasileiras, preço `<= 0` ou campos acima do limite retornam `400 Bad Request` (ProblemDetails com `errors`).
  - Documento ou SKU duplicado (inclusive em condição de corrida) retorna `409 Conflict`; após soft delete, o mesmo documento ou SKU pode ser recadastrado.
  - Busca `search` ignora maiúsculas/minúsculas (nome/documento em clientes; nome/SKU em produtos), `onlyActive` filtra produtos, paginação começa em `page = 1` com `pageSize <= 100` e `totalCount` reflete os filtros.
  - Ajuste de estoque com `delta == 0` ou `reason` vazio retorna `400`; saldo resultante negativo retorna `422 Unprocessable Entity` sem alterar o estoque.
  - `GET /api/sync/snapshot` retorna lista completa (sem paginação) de clientes não excluídos, produtos ativos e não excluídos, e `serverTime` em UTC.
  - Seed idempotente popula 30 clientes e 40 produtos fictícios com CPFs/CNPJs válidos e dados de várias cidades brasileiras.
- **Fora do escopo desta etapa:**
  - `Order`, `OrderItem`, `StockDomainService`, `AuditLog`, `xmin`/`version` e `GET /api/dashboard/summary` com Dapper (Etapa 04).
  - Telas web de catálogo e ajuste de estoque (Etapa 05).
  - SQLite e sincronização mobile (Etapas 07 e 08).

---

## 2. Estado Atual e Pré-requisitos

### Estado verificado no repositório (`c:\Workspaces\RotaSync`)

| Caminho | Estado atual | Ação nesta etapa |
| --- | --- | --- |
| `apps/api/Directory.Packages.props` | Contém todos os pacotes necessários (EF Core 10.0.4, Npgsql 10.0.3, FluentValidation 11.11.0, xUnit, FluentAssertions, Moq, Testcontainers) | Nenhum pacote novo necessário |
| `apps/api/src/RotaSync.Domain/Common/Entities/` | `Entity`, `AuditableEntity`, `SoftDeletableEntity` prontos | Reutilizar `SoftDeletableEntity` em `Customer` e `Product` |
| `apps/api/src/RotaSync.Domain/Common/Exceptions/` | `DomainException`, `UnauthorizedException`, `ForbiddenException`, `NotFoundException`, `ConflictException` | Adicionar `UnprocessableEntityException` (`422`) |
| `apps/api/src/RotaSync.Api/Authorization/AuthorizationPolicies.cs` | Políticas `AdminOnly` e `SellerOrAdmin` prontas | Aplicar nos novos controllers (`CustomersController`, `ProductsController`, `SyncController`) |
| `apps/api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs` | Mapeia `400` (Domain/Validation), `401`, `403`, `404`, `409`, `500` | Adicionar mapeamento de `UnprocessableEntityException` → `422` |
| `apps/api/src/RotaSync.Infrastructure/Persistence/Context/ApplicationDbContext.cs` | Contém `Users` e `RefreshTokens` | Adicionar `DbSet<Customer>` e `DbSet<Product>` + migration `AddCatalogEntities` |
| `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/DatabaseSeeder.cs` | Orquestra `UserSeeder` | Acrescentar `CatalogSeeder` (30 clientes + 40 produtos, idempotente) |
| 5 projetos de teste (`apps/api/tests/*`) | `56/56` testes passando via `make test-all` | Expandir com testes unitários, validadores, infraestrutura e integração HTTP |

### Verificação antes de iniciar a implementação

Executar na raiz do repositório (`c:\Workspaces\RotaSync`):

```bash
git status
docker info --format '{{.ServerVersion}}'
make test-all
```

**Critério de prontidão:** working tree limpa, Docker Desktop ativo e `make test-all` com `56/56` testes passando.

---

## 3. Desenho Técnico

### 3.1 Matriz completa de rotas, papéis, DTOs, validações e erros

| Método e Rota | Política | Request / Query | Sucesso | Erros previstos |
| --- | --- | --- | --- | --- |
| `GET /api/customers` | `SellerOrAdmin` | Query: `search?`, `page=1`, `pageSize=20` | `200 OK` `PagedResult<CustomerDto>` | `400` (`page < 1` ou `pageSize` fora de `1..100`), `401` |
| `GET /api/customers/{id}` | `SellerOrAdmin` | Route: `Guid id` | `200 OK` `CustomerDto` | `401`, `404` |
| `POST /api/customers` | `AdminOnly` | Body: `CreateCustomerRequest` | `201 Created` (`Location` + `CustomerDto`) | `400`, `401`, `403`, `409` (document duplicado) |
| `PUT /api/customers/{id}` | `AdminOnly` | Route: `Guid id`, Body: `UpdateCustomerRequest` | `200 OK` `CustomerDto` | `400`, `401`, `403`, `404`, `409` |
| `DELETE /api/customers/{id}` | `AdminOnly` | Route: `Guid id` | `204 No Content` | `401`, `403`, `404` |
| `GET /api/products` | `SellerOrAdmin` | Query: `search?`, `onlyActive?`, `page=1`, `pageSize=20` | `200 OK` `PagedResult<ProductDto>` | `400`, `401` |
| `GET /api/products/{id}` | `SellerOrAdmin` | Route: `Guid id` | `200 OK` `ProductDto` | `401`, `404` |
| `POST /api/products` | `AdminOnly` | Body: `CreateProductRequest` (`Sku`, `Name`, `Price`, `StockQty`, `IsActive`) | `201 Created` (`Location` + `ProductDto`) | `400`, `401`, `403`, `409` (SKU duplicado) |
| `PUT /api/products/{id}` | `AdminOnly` | Route: `Guid id`, Body: `UpdateProductRequest` (`Sku`, `Name`, `Price`, `IsActive` — **sem `StockQty`**) | `200 OK` `ProductDto` | `400`, `401`, `403`, `404`, `409` |
| `DELETE /api/products/{id}` | `AdminOnly` | Route: `Guid id` | `204 No Content` | `401`, `403`, `404` |
| `POST /api/products/{id}/stock-adjustments` | `AdminOnly` | Route: `Guid id`, Body: `AdjustStockRequest` (`Delta`, `Reason`) | `200 OK` `ProductDto` | `400` (`Delta == 0` ou `Reason` vazio/>250), `401`, `403`, `404`, **`422`** (saldo negativo) |
| `GET /api/sync/snapshot` | `SellerOrAdmin` | — | `200 OK` `CatalogSnapshotDto { Customers, Products, ServerTime }` | `401` |

- **Paginação (`PagedResult<T>`):** `{ items, page, pageSize, totalCount }`. Valores padrão: `page = 1`, `pageSize = 20`. Limite máximo: `pageSize <= 100`. `page < 1` ou `pageSize < 1` ou `pageSize > 100` retorna `400 Bad Request`.

### 3.2 Normalização, validação de CPF/CNPJ, 27 UFs e duplicidade concorrente

- **Documento brasileiro (`BrazilianDocument` helper no Domínio):**
  - Normalização: remove apenas separadores comuns (`.`, `-`, `/`, espaços). Se após isso houver qualquer caractere não numérico, é inválido.
  - Validação: aceita exatamente `11` dígitos (**CPF**) ou `14` dígitos (**CNPJ**), rejeita sequências de todos os dígitos iguais (`000...`, `111...`, etc.) e valida os dois dígitos verificadores pelo algoritmo padrão módulo 11.
  - Persistência: sempre salvo **somente com dígitos** (`11` ou `14` chars).
- **Estados brasileiros (`BrazilianStates` no Domínio):**
  - Quando `State` for informado (não nulo/vazio), normaliza com `Trim().ToUpperInvariant()` e valida contra o conjunto exato das 27 UFs (`AC, AL, AP, AM, BA, CE, DF, ES, GO, MA, MT, MS, MG, PA, PB, PR, PE, PI, RJ, RN, RS, RO, RR, SC, SP, SE, TO`).
- **SKU:** normalizado com `Trim().ToUpperInvariant()`, obrigatório, `MaxLength(40)`.
- **Limites de campos (espelhando `referencia.md`):**
  - `Customer`: `Name` (obrigatório, até 150), `Document` (obrigatório, 11 ou 14 dígitos), `Email?` (e-mail válido se preenchido, até 160), `Phone?` (até 30), `City?` (até 100), `State?` (UF válida, 2 letras).
  - `Product`: `Sku` (obrigatório, até 40), `Name` (obrigatório, até 150), `Price` (`decimal(12,2)`, `> 0`), `StockQty` (`int`, `>= 0` na criação), `IsActive` (`bool`, padrão `true`).
  - `AdjustStockRequest`: `Delta` (`!= 0`), `Reason` (obrigatório, até 250).
- **Índices únicos parciais + tratamento de corrida (duplicidade concorrente):**
  - `customers`: `ux_customers_document_active` em `Document` com `HasFilter("\"IsDeleted\" = false")`.
  - `products`: `ux_products_sku_active` em `Sku` com `HasFilter("\"IsDeleted\" = false")`.
  - Além da verificação prévia (`ExistsByDocumentAsync` / `ExistsBySkuAsync`), `UnitOfWork.SaveChangesAsync` (ou o service) captura `DbUpdateException` cuja `InnerException` seja `PostgresException { SqlState: PostgresErrorCodes.UniqueViolation }` (`23505`) e converte em `ConflictException` (`409`). Assim, requisições simultâneas com o mesmo CPF/CNPJ ou SKU retornam `409` de forma determinística, nunca `500`.
  - **Recadastro pós-exclusão:** ao fazer `DELETE` (soft delete), `IsDeleted` passa para `true`; o índice parcial libera imediatamente o mesmo `Document` ou `Sku` para novo `POST` (`201 Created`), preservando a linha antiga no banco (`IgnoreQueryFilters()`).

### 3.3 Estoque inicial, edição sem `StockQty` e ajuste manual

- **Criação (`POST /api/products`):** define `StockQty` inicial (`>= 0`, padrão `0`).
- **Edição (`PUT /api/products/{id}`):** recebe `UpdateProductRequest(Sku, Name, Price, IsActive)` — **não expõe `StockQty`**. Mesmo que um payload JSON inclua `"stockQty": 999`, o campo é ignorado e `Product.Update(...)` preserva o saldo atual.
- **Ajuste manual (`POST /api/products/{id}/stock-adjustments`):**
  - Valida `Delta != 0` e `Reason` obrigatório (`400` se inválido).
  - Executa `product.AdjustStock(request.Delta)`: se `StockQty + delta < 0`, lança `UnprocessableEntityException("Stock quantity cannot become negative.")` (`422`) **sem alterar `StockQty`** nem chamar `SaveChangesAsync`.
  - Caso válido, atualiza `StockQty` e persiste.

### 3.4 Consultas paginadas vs Snapshot completo e gancho para a Etapa 04

- **Consultas paginadas (`GET /api/customers`, `GET /api/products`):**
  - Usam `AsNoTracking()` e filtro global de soft delete (`!IsDeleted`).
  - Busca case-insensitive via `EF.Functions.ILike`:
    - Clientes: `EF.Functions.ILike(c.Name, pattern)` ou `EF.Functions.ILike(c.Document, digitsPattern)`.
    - Produtos: `EF.Functions.ILike(p.Name, pattern)` ou `EF.Functions.ILike(p.Sku, pattern)`, combinando com `if (onlyActive == true) query = query.Where(p => p.IsActive)`.
  - `totalCount` calculado **após** aplicar todos os filtros e **antes** de `Skip`/`Take`. Ordenação estável por `Name`, `Id`.
- **Snapshot completo (`GET /api/sync/snapshot`):**
  - Consulta direta sem paginação (`AsNoTracking()`, ordenado por `Name`):
    - `customers`: todos os clientes não excluídos (`!IsDeleted`, via filtro global).
    - `products`: somente produtos **ativos e não excluídos** (`p.IsActive`, somado ao filtro global `!IsDeleted`).
    - `serverTime`: `TimeProvider.GetUtcNow().UtcDateTime` (UTC).
- **Gancho explícito para a Etapa 04 (sem antecipar pedidos):**
  - Toda alteração de `Product` passa pelos métodos de domínio `Product.Update(...)` e `Product.AdjustStock(delta)` e por `ProductService`.
  - Na Etapa 04, será possível acrescentar sem refatoração disruptiva:
    1. `xmin` em `ProductConfiguration` (`IsRowVersion()`) + campo `uint Version` em `ProductDto`, `UpdateProductRequest` e `AdjustStockRequest`.
    2. Gravação de `AuditLog` (`Before`/`After` em JSON com `ICurrentUser.UserId` e `reason`) dentro de `IUnitOfWork.ExecuteInTransactionAsync` em `ProductService.AdjustStockAsync`.
    3. `StockDomainService` reutilizando `Product.AdjustStock` (ou métodos dedicados de baixa/devolução) para transições de pedido (`409` em estoque insuficiente na aprovação).

### 3.5 Seed idempotente do catálogo (`CatalogSeeder`)

- **30 clientes fictícios** com nomes comerciais originais, e-mails, telefones, cidades/UFs distribuídas por várias regiões do Brasil e **documentos (CPFs e CNPJs) matematicamente válidos** gerados deterministicamente por helper de módulo 11.
- **40 produtos fictícios** com SKUs únicos (`ROT-001` a `ROT-040`), nomes originais de catálogo comercial, preços positivos variados (`decimal(12,2)`) e estoques positivos coerentes — incluindo **38 produtos ativos e 2 produtos inativos** (ou configurável) para que o próprio seed já exercite `onlyActive=true` e o filtro de ativos do snapshot (`30` clientes e `38` produtos ativos no snapshot, enquanto `GET /api/products` sem `onlyActive` lista os `40` produtos).
- **Idempotência:** `CatalogSeeder` consulta `Document` (clientes) e `Sku` (produtos) com `IgnoreQueryFilters()` antes de inserir; rodar `make seed` duas vezes mantém exatamente 30 clientes e 40 produtos.

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Domínio (`Customer`, `Product`, `UnprocessableEntityException` e Validadores de Domínio)

#### [ ] T01: Criar `UnprocessableEntityException`, `BrazilianDocument`, `BrazilianStates`, `Customer` e `Product` com testes unitários
- **Dependências:** Etapa 02 concluída
- **Arquivos a criar:**
  - `apps/api/src/RotaSync.Domain/Common/Exceptions/UnprocessableEntityException.cs`
  - `apps/api/src/RotaSync.Domain/Customers/Validation/BrazilianDocument.cs`
  - `apps/api/src/RotaSync.Domain/Customers/Validation/BrazilianStates.cs`
  - `apps/api/src/RotaSync.Domain/Customers/Entities/Customer.cs`
  - `apps/api/src/RotaSync.Domain/Products/Entities/Product.cs`
  - `apps/api/tests/RotaSync.Domain.UnitTests/Customers/BrazilianDocumentAndCustomerTests.cs`
  - `apps/api/tests/RotaSync.Domain.UnitTests/Products/ProductTests.cs`
- **Interfaces:**
  - Produz:
    - `UnprocessableEntityException : DomainException`
    - `BrazilianDocument.Normalize(string? input)` e `BrazilianDocument.IsValid(string? input)`
    - `BrazilianStates.Normalize(string? state)` e `BrazilianStates.IsValid(string? state)`
    - `Customer : SoftDeletableEntity` (`Create(...)`, `Update(...)`)
    - `Product : SoftDeletableEntity` (`Create(sku, name, price, stockQty, isActive)`, `Update(sku, name, price, isActive)` — **sem `stockQty`**, `AdjustStock(int delta)`)
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Domain.UnitTests` e `RotaSync.ArchitectureTests`.
- **Resultado esperado:** testes unitários validando CPF/CNPJ válidos/inválidos (dígitos verificadores e sequências repetidas), 27 UFs, `Product.Update` preservando `StockQty`, `Product.AdjustStock` alterando saldo e lançando `UnprocessableEntityException` em saldo negativo.
- **Commit sugerido:** `feat(domain): add Customer, Product, BrazilianDocument, and UnprocessableEntityException`

---

### Entrega 2 — Camada de Aplicação (Paginação, Abstrações, Validadores e Services)

#### [ ] T02: Criar `PagedResult<T>`, repositórios de catálogo, validadores FluentValidation e services (`CustomerService`, `ProductService`, `SyncService`)
- **Dependências:** `T01`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Application/Common/Models/PagedResult.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/ICustomerRepository.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IProductRepository.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Customers/DTOs/CustomerDtos.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Customers/Validators/CustomerValidators.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Customers/ICustomerService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Customers/CustomerService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Products/DTOs/ProductDtos.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Products/Validators/ProductValidators.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Products/IProductService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Products/ProductService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Sync/DTOs/CatalogSnapshotDto.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Sync/ISyncService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Sync/SyncService.cs`
  - Alterar: `apps/api/src/RotaSync.Application/DependencyInjection.cs` (registrar `ICustomerService`, `IProductService`, `ISyncService`)
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Customers/CustomerValidatorAndServiceTests.cs`
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Products/ProductValidatorAndServiceTests.cs`
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Sync/SyncServiceTests.cs`
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Application.UnitTests`.
- **Resultado esperado:** validadores e services 100% cobertos (CPF/CNPJ, UF, limites de tamanho, preço `<= 0`, `delta == 0`, `reason` obrigatório, saldo negativo `422`, duplicidade `409`, `page`/`pageSize` inválidos, snapshot com `ServerTime` via `MutableTimeProvider`).
- **Commit sugerido:** `feat(application): implement Customer, Product, StockAdjustment, and Sync services`

---

### Entrega 3 — Infraestrutura (EF Configurations, Migration, Repositórios, Tratamento de 23505 e `CatalogSeeder`)

#### [ ] T03: Criar configurations EF Core, repositórios de catálogo, tratamento de violação única (`23505` → `409`), `CatalogSeeder` e migration `AddCatalogEntities`
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Customers/CustomerConfiguration.cs` (tabela `customers`, `ux_customers_document_active` `WHERE "IsDeleted" = false`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Products/ProductConfiguration.cs` (tabela `products`, `Price` `numeric(12,2)`, `ux_products_sku_active` `WHERE "IsDeleted" = false`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Context/ApplicationDbContext.cs` (adicionar `DbSet<Customer>`, `DbSet<Product>`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Transactions/UnitOfWork.cs` (capturar `DbUpdateException` com `PostgresException.SqlState == "23505"` e lançar `ConflictException`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/CustomerRepository.cs` (`GetPagedAsync` com `ILike`, `GetAllActiveAsync` para snapshot, `ExistsByDocumentAsync`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/ProductRepository.cs` (`GetPagedAsync` com `ILike` + `onlyActive`, `GetAllActiveForSnapshotAsync` filtrando `IsActive`, `ExistsBySkuAsync`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/CatalogSeeder.cs` (30 clientes + 40 produtos: 38 ativos e 2 inativos, documentos válidos, idempotente)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/DatabaseSeeder.cs` (chamar `CatalogSeeder` após `UserSeeder`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/DependencyInjection.cs` (registrar repositórios e `CatalogSeeder`)
  - Gerar via `dotnet ef`: `apps/api/src/RotaSync.Infrastructure/Persistence/Migrations/<timestamp>_AddCatalogEntities.cs`
  - Criar: `apps/api/tests/RotaSync.Infrastructure.IntegrationTests/Persistence/CatalogRepositoryAndSeedTests.cs`
- **Mudanças concretas nos testes de infraestrutura:**
  - Rodar `DatabaseSeeder.SeedAsync()` 2x → confirmar 30 clientes e 40 produtos (38 ativos + 2 inativos).
  - Validar índice único parcial em `Document` e `Sku`: duplicidade ativa lança `ConflictException`; após `MarkAsDeleted`, novo cadastro com mesmo `Document`/`Sku` funciona e `IgnoreQueryFilters()` mostra ambas as linhas.
  - Validar `GetPagedAsync` com `ILike` e `onlyActive` sobre PostgreSQL real.
- **Verificação:** inspecionar migration gerada e rodar `dotnet test apps/api/tests/RotaSync.Infrastructure.IntegrationTests`.
- **Resultado esperado:** migration contém índices parciais `WHERE "IsDeleted" = false` e todos os testes de infraestrutura passam.
- **Commit sugerido:** `feat(infra): add Customer and Product EF configs, repositories, CatalogSeeder, and migration`

---

### Entrega 4 — API (Handler `422`, Controllers e Testes de Integração HTTP)

#### [ ] T04: Atualizar `GlobalExceptionHandler` (`422`) e criar `CustomersController`, `ProductsController` e `SyncController`
- **Dependências:** `T03`
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs` (mapear `UnprocessableEntityException` → `422 Unprocessable Entity`)
  - Criar: `apps/api/src/RotaSync.Api/Controllers/CustomersController.cs`
  - Criar: `apps/api/src/RotaSync.Api/Controllers/ProductsController.cs`
  - Criar: `apps/api/src/RotaSync.Api/Controllers/SyncController.cs`
  - Alterar: `apps/api/tests/RotaSync.Api.IntegrationTests/Foundation/GlobalExceptionHandlerTests.cs` (adicionar caso `UnprocessableEntityException` → `422`)
- **Verificação:** `dotnet build apps/api/RotaSync.sln` e `dotnet test apps/api/tests/RotaSync.ArchitectureTests`.
- **Resultado esperado:** build limpo (`0 Erro(s)`) e testes de arquitetura verdes.
- **Commit sugerido:** `feat(api): add Customers, Products, StockAdjustments, and Sync Snapshot controllers`

#### [ ] T05: Implementar testes de integração HTTP completos do catálogo, estoque e snapshot (`CA01`–`CA07`)
- **Dependências:** `T04`
- **Arquivos a criar:**
  - `apps/api/tests/RotaSync.Api.IntegrationTests/Customers/CustomersEndpointsTests.cs`
  - `apps/api/tests/RotaSync.Api.IntegrationTests/Products/ProductsAndStockEndpointsTests.cs`
  - `apps/api/tests/RotaSync.Api.IntegrationTests/Sync/SyncSnapshotEndpointsTests.cs`
- **Cenários obrigatórios cobertos sobre PostgreSQL 17 real (Testcontainers):**
  1. **Papéis (`CA01`):** `Admin` cria (`201`), consulta (`200`), atualiza (`200`) e exclui (`204`) clientes e produtos + ajusta estoque (`200`); `Seller` lê clientes, produtos e snapshot (`200`), e recebe `403` em `POST`/`PUT`/`DELETE` e `stock-adjustments`.
  2. **Validações (`CA02`):** aceita CPF e CNPJ válidos (com e sem máscara, retornando só dígitos); rejeita dígitos verificadores inválidos, UF inválida (`XX`), preço `0` ou negativo e campos acima do limite (`400` ProblemDetails).
  3. **Duplicidade e recadastro (`CA03`):** documento ou SKU duplicado retorna `409`; chamadas concorrentes (`Task.WhenAll`) com mesmo documento/SKU produzem um `201` e um `409`; após soft delete, o mesmo documento ou SKU pode ser recadastrado (`201`).
  4. **Busca e paginação (`CA04`):** `search` case-insensitive encontra nome, documento ou SKU; `onlyActive=true` exclui produtos inativos; `page=1`, `pageSize=100` aceito, `page=0` ou `pageSize=101` retorna `400`; `totalCount` reflete os filtros.
  5. **Soft delete e proteção de `StockQty` (`CA05`):** exclusão remove da listagem e do snapshot, mas `IgnoreQueryFilters()` confirma permanência na base; `PUT /api/products/{id}` (inclusive enviando `stockQty` extra no JSON) **não** altera `StockQty`.
  6. **Ajuste de estoque (`CA06`):** ajuste positivo/negativo válido altera saldo; `delta == 0` ou `reason` vazio retorna `400`; saldo resultante negativo retorna `422` sem alterar o saldo no banco.
  7. **Snapshot (`CA07`):** após seed inicial, `GET /api/sync/snapshot` retorna `30` clientes, apenas os `38` produtos ativos (excluindo os `2` inativos) e `serverTime` UTC; inativar ou excluir um registro remove-o imediatamente do snapshot.
- **Verificação:** `make test-all`.
- **Resultado esperado:** todos os testes das Etapas 01, 02 e 03 passam (`0` falhas).
- **Commit sugerido:** `test(api): add HTTP integration tests for customers, products, stock adjustments, and snapshot`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`03-catalogo.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| E01 | Entidades, migration (índices únicos parciais `Document` e `Sku`), repositórios, services e controllers (`/{id}` em PUT/DELETE) | T01, T02, T03, T04 | `AddCatalogEntities` + `CatalogRepositoryAndSeedTests` + controllers | Tabelas `customers` e `products` com índices parciais; rotas corretas |
| E02 | FluentValidation: CPF/CNPJ normalizado + DV válido, unicidade (`409`), SKU único, preço `> 0`, 27 UFs, tamanhos | T01, T02, T03, T05 | `BrazilianDocumentAndCustomerTests`, `CustomerValidatorAndServiceTests`, `CustomersEndpointsTests` | Aceita válidos (só dígitos); rejeita inválidos com `400` e duplicados com `409` |
| E03 | `search` case-insensitive + paginação; soft delete; `PUT /products/{id}` não altera `StockQty` | T01, T02, T03, T05 | `CustomersEndpointsTests`, `ProductsAndStockEndpointsTests` | `ILike` funcional; linha mantida em `IgnoreQueryFilters()`; `StockQty` inalterado em `PUT` |
| E04 | `POST /products/{id}/stock-adjustments`: `delta != 0`, `reason` obrigatório, saldo negativo → `422` | T01, T02, T04, T05 | `ProductTests`, `ProductValidatorAndServiceTests`, `ProductsAndStockEndpointsTests` | `400` para delta 0/sem motivo; `422` para saldo negativo sem alterar estoque |
| E05 | `GET /api/sync/snapshot` para ambos papéis: `customers` (!IsDeleted), `products` (ativos e !IsDeleted), `serverTime` | T02, T03, T04, T05 | `SyncServiceTests`, `SyncSnapshotEndpointsTests` | Lista completa sem paginação, omitindo inativos e excluídos |
| E06 | Seed completo: 30 clientes e 40 produtos fictícios com documentos válidos e várias cidades | T03, T05 | `CatalogRepositoryAndSeedTests`, `SyncSnapshotEndpointsTests`, `make seed` 2x | 30 clientes + 40 produtos (38 ativos, 2 inativos) idempotentes |
| CA01 | Admin CRUD + ajuste; Seller lê ambos e recebe `403` nas escritas e ajuste | T04, T05 | `CustomersEndpointsTests`, `ProductsAndStockEndpointsTests` | `200`/`201`/`204` para Admin; `200` leitura e `403` escrita para Seller |
| CA02 | Aceitar CPF/CNPJ válidos; rejeitar DV incorreto, UF inválida, preço `<= 0` e limites | T01, T02, T05 | Unitários + `CustomersEndpointsTests` + `ProductsAndStockEndpointsTests` | `201` nos válidos; `400` ProblemDetails nos inválidos |
| CA03 | Documento/SKU duplicado → `409`; recadastro após soft delete permitido | T03, T05 | `CatalogRepositoryAndSeedTests`, `CustomersEndpointsTests`, `ProductsAndStockEndpointsTests` | `409` em duplicado/concorrência; `201` após soft delete |
| CA04 | `search` ignora caixa; `onlyActive` filtra produtos; `page >= 1`, `pageSize <= 100`, `totalCount` exato | T02, T03, T05 | `CustomersEndpointsTests`, `ProductsAndStockEndpointsTests` | Filtros e contagens exatas em todas as combinações |
| CA05 | Exclusão remove da listagem e snapshot mantendo linha no DB; `PUT` não altera `StockQty` | T01, T03, T05 | `ProductsAndStockEndpointsTests`, `SyncSnapshotEndpointsTests` | `IgnoreQueryFilters()` confirma registro; `StockQty` preservado |
| CA06 | Ajuste válido altera saldo; delta 0 ou sem motivo falha (`400`); negativo → `422` sem alterar | T01, T02, T04, T05 | `ProductsAndStockEndpointsTests` | Saldo atualizado no válido; intacto no `400` e `422` |
| CA07 | Após seed inicial, snapshot contém 30 clientes, apenas produtos ativos e `serverTime` | T03, T05 | `SyncSnapshotEndpointsTests` + validação ao vivo | 30 clientes, 38 produtos ativos, `serverTime` UTC |
| R-Extra 1 | Regressão das Etapas 01 e 02 (`/health`, `/scalar`, `/api/auth/*`, `ArchitectureTests`) | T01–T05 | `make test-all` | Todos os 56 testes anteriores continuam verdes |

---

## 6. Validação Final

Executar a partir da raiz do repositório (`c:\Workspaces\RotaSync`) com o **Docker Desktop ativo**:

| Ordem | Comando | Disponível após | Pré-condição | Sinal de sucesso |
| --- | --- | --- | --- | --- |
| 1 | `make test-all` | T05 | Docker ativo | Todos os testes (Etapas 01 + 02 + 03) nos 5 projetos passam com `0` falhas |
| 2 | `make reset` | T04 | Docker ativo | Reconstrói API, aplica `AddCatalogEntities` e executa seed completo (usuários + 30 clientes + 40 produtos) |
| 3 | `make seed && make seed` | T04 | Passo 2 | Idempotente: mantém exatamente 2 usuários, 30 clientes e 40 produtos |
| 4 | Login como `admin@rotasync.dev` + `GET /api/customers?page=1&pageSize=10` e `GET /api/products?onlyActive=true` | T04 | Passo 2 | `200 OK` com `totalCount: 30` (clientes) e `totalCount: 38` (produtos ativos) |
| 5 | `GET /api/sync/snapshot` com token de `seller@rotasync.dev` | T04 | Passo 2 | `200 OK` com 30 clientes, 38 produtos ativos e `serverTime` |
| 6 | `POST /api/products` com token de `seller@rotasync.dev` | T04 | Passo 2 | `403 Forbidden` |
| 7 | `GET /health` e `GET /scalar/v1` | Etapa 01 | Passo 2 | `200 OK` com novas rotas `/api/customers`, `/api/products` e `/api/sync/snapshot` no Scalar |
| 8 | `git status && git log --oneline -n 10` | T05 | Todos os commits feitos | Working tree limpa; commits pequenos no padrão Conventional Commits |

### Checklist de conclusão da Etapa 03

- [ ] `CA01` a `CA07` validados por `make test-all` e conferência ao vivo no Docker Compose.
- [ ] Índices únicos parciais (`ux_customers_document_active` e `ux_products_sku_active`) e tratamento de corrida (`23505` → `409`) validados sobre PostgreSQL 17 real.
- [ ] Seed idempotente validado (30 clientes + 40 produtos com CPFs/CNPJs válidos).
- [ ] Regressões das Etapas 01 e 02 (`56` testes anteriores) 100% verdes.

### Bloqueios / Atenções

- Nenhum bloqueio de arquitetura ou pacote: todas as bibliotecas necessárias (`FluentValidation`, `Npgsql`, `Testcontainers`, `NetArchTest`) já estão configuradas em `Directory.Packages.props`.
- Docker Desktop deve estar em execução para `make test-all` e `make reset`.
