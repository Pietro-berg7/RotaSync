# 07b — Permissões por vendedor e pedidos na web — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T09`). Cada tarefa possui escopo fechado, contratos exatos, testes automatizados e sugestão de commit no padrão Conventional Commits. Esta etapa substitui a exclusividade de criação de pedidos no app (Etapa 06) e as restrições fixas por papel em cadastros (Etapas 03 e 05). Não antecipe a fila offline de envio de pedidos (Etapa 08).

**Objetivo:** Permitir que o `Admin` configure permissões granulares (`read`, `create`, `update`, `delete`) por vendedor para `orders`, `products` e `customers` em **Vendedores → Editar → Permissões**, aplicar essas permissões dinamicamente a cada requisição na API (inclusive com JWT antigo), habilitar criação, edição e exclusão lógica de pedidos `Pending` na API e na Web, atualizar permissões em tempo real nas sessões Web e Mobile (limpando dados revogados sem apagar pedidos locais) e manter exclusivas do `Admin` todas as operações administrativas.

**Arquitetura:** Mantém Clean Architecture + Service/Repository na API (`apps/api`) com Value Object `UserPermissions` persistido em `jsonb` na tabela `users`, `IAuthorizationHandler` consultando permissões persistidas a cada requisição e controle otimista com `xmin` em `PUT`/`DELETE /api/orders/{id}`; Feature-Based Architecture na Web (`apps/web`) com `PermissionGuard`, `OrderFormPage` reutilizada em `/orders/new` e `/orders/:id/edit` e matriz acessível em `SellerModal`; e sincronização de permissões + invalidação seletiva do SQLite no Mobile (`apps/mobile`).

**Stack tecnológica:** .NET 10, EF Core 10 + Npgsql (`jsonb` + `xmin`), FluentValidation, Dapper, xUnit + FluentAssertions + Moq + `Testcontainers.PostgreSql`; React 19, TypeScript, Tailwind CSS v4 (Slate Navy), React Router v7, TanStack Query v5, React Hook Form + Zod, Vitest + Testing Library; Expo SDK 52, Expo Router, `expo-sqlite`, `expo-secure-store`, Jest + `sql.js`.

## Restrições Globais

- Código, rotas, classes, JSON e commits em **inglês**; textos de interface em **português do Brasil**.
- **Sem `packages/api-contracts` gerado:** `packages/api-contracts/` contém apenas `.gitkeep`; os tipos continuam definidos localmente em `apps/web` e `apps/mobile` espelhando os DTOs da API.
- **Permissões iniciais padrão** (para vendedores existentes via migration, novos vendedores e seed):
  - `orders`: `read: true, create: true, update: false, delete: false`
  - `products`: `read: true, create: false, update: false, delete: false`
  - `customers`: `read: true, create: false, update: false, delete: false`
- **Regras de dependência da matriz:**
  - `create`, `update` ou `delete` em qualquer recurso exige `read = true` no mesmo recurso.
  - `orders.create` ou `orders.update` exige também `customers.read = true` e `products.read = true`.
  - Remover todas as permissões (`false` nas 12 células) é permitido.
  - Grupos ou ações desconhecidos no JSON de `PUT /api/sellers/{id}` devem ser rejeitados com `400 Bad Request`.
- **Exclusivo de `Admin` (inalterável por qualquer permissão):** gestão de vendedores (`/api/sellers*`, `/sellers`), transições de pedido (`approve`, `invoice`, `cancel`), ajustes de estoque (`POST /api/products/{id}/stock-adjustments`), dashboard (`/api/dashboard/summary`, `/dashboard`) e saldo inicial de produto (`Seller` criando produto sempre grava `StockQty = 0`; edição nunca altera `StockQty`).
- **Isolamento de pedidos:** mesmo com todas as permissões, `Seller` só consulta, edita ou exclui pedidos próprios (`SellerId == currentUser.UserId`); editar e excluir exigem `Status == Pending`.
- **Exclusão lógica de pedido:** nunca altera `Status` para `Canceled`, nunca movimenta estoque e preserva `(SellerId, ClientRequestId)` bloqueado (`409 Conflict` ao reenviar a chave pelo mesmo vendedor).
- **Mobile na 07b:** não criar manutenção (CRUD) de clientes/produtos no app e não antecipar a fila de envio da Etapa 08.

---

## 1. Objetivo e Escopo

- **Etapa:** `07b — Permissões por vendedor e pedidos na web`
- **Documentos de origem:** `docs/specs/07b-permissoes-vendedor.md`, `docs/README.md`, `docs/specs/referencia.md`, `docs/specs/08-mobile-pedidos.md`, `docs/plans/06b-sellers-and-demo-login/plan.md`.
- **Resultado observável:**
  1. Vendedor de demonstração entra na Web, vê **Novo pedido** em Pedidos, cria um pedido `Pending` (reutilizando o mesmo `clientRequestId` em retries), visualiza o detalhe e não consegue aprovar/faturar/cancelar nem alterar estoque.
  2. Admin abre **Vendedores → Editar → Permissões**, marca/desmarca a matriz de 12 caixas com feedback de dependências, salva, reabre confirmando persistência e executa `make seed` sem perder a configuração.
  3. Revogar uma permissão bloqueia imediatamente a próxima chamada da API mesmo usando o JWT anterior, atualiza a sessão Web/Mobile sem loop de redirecionamento e limpa os dados revogados (inclusive tabela correspondente no SQLite do app, preservando `orders`/`order_items` locais).
  4. Edição (`PUT /api/orders/{id}`) e exclusão lógica (`DELETE /api/orders/{id}?version=...`) de pedidos `Pending` funcionam com controle de concorrência `xmin` (mesmo quando apenas os itens mudam), sem movimentar estoque e protegendo contra corrida com aprovação.
- **Fora do escopo desta etapa:**
  - Fila offline de envio de pedidos, criação de pedidos no mobile e tela `Meus pedidos` no mobile (Etapa 08).
  - CRUD de clientes/produtos no aplicativo móvel.
  - Geração automática em `packages/api-contracts`.

---

## 2. Estado Atual e Pré-requisitos

### Caminhos verificados no repositório
- **API (`apps/api`):**
  - `apps/api/src/RotaSync.Domain/Users/Entities/User.cs` — possui `Name`, `Email`, `PasswordHash`, `Role`, `IsActive`; **não possui** `Permissions`.
  - `apps/api/src/RotaSync.Domain/Orders/Entities/Order.cs` — `SoftDeletableEntity` com `Version` (`xmin`), `Approve()`, `Invoice()`, `Cancel()`; **não possui** método de edição (`UpdatePending`) nem `ConflictCodes.OrderDeleted`.
  - `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Orders/OrderConfiguration.cs` — **ponto crítico verificado:** o índice `ux_orders_seller_client_request` possui `.HasFilter("\"IsDeleted\" = false")`, o que hoje permitiria recriar uma chave após soft delete; precisa passar a ser único **incondicional** em `(SellerId, ClientRequestId)`.
  - `apps/api/src/RotaSync.Infrastructure/Persistence/Migrations/` — 4 migrations atuais (`InitialCreate`, `AddUsersAndRefreshTokens`, `AddCatalogEntities`, `AddOrdersAndAuditLog`).
  - `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/UserSeeder.cs` — idempotente por e-mail (`IgnoreQueryFilters()`), não altera registros existentes.
  - `apps/api/src/RotaSync.Api/Authorization/AuthorizationPolicies.cs` e `Extensions/AuthorizationExtensions.cs` — apenas `AdminOnly` e `SellerOrAdmin`.
  - `apps/api/src/RotaSync.Api/Controllers/CustomersController.cs`, `ProductsController.cs`, `OrdersController.cs`, `SellersController.cs`, `SyncController.cs`, `DashboardController.cs`.
  - `apps/api/src/RotaSync.Application/Features/Sync/SyncService.cs` — hoje retorna sempre todos os clientes e produtos ativos sem filtrar por permissão.
  - `apps/api/src/RotaSync.Application/Features/Products/ProductService.cs` — hoje aceita `request.StockQty` sem forçar `0` para `Seller`.
  - `apps/api/src/RotaSync.Application/Features/Orders/OrderService.cs` — possui `CreateAsync`, `GetPagedAsync`, `GetByIdAsync`, `ApproveAsync`, `InvoiceAsync`, `CancelAsync`; falta `UpdateAsync`, `DeleteAsync` e tratamento de `ClientRequestId` já excluído (`409`).
- **Web (`apps/web`):**
  - `apps/web/src/features/auth/auth-store.tsx` — possui `user`, `isAdmin`, bootstrap via `refreshRequest` + `meRequest`; não possui `permissions`, `can()`, nem atualização em `focus`/`visibilitychange`/`403`.
  - `apps/web/src/app/layout.tsx` e `router.tsx` — filtram sidebar e rotas apenas por `adminOnly` / `AdminGuard`; `HomeRedirect` envia `Seller` fixo para `/orders`.
  - `apps/web/src/features/sellers/seller-modal.tsx` — possui `CreateSellerForm` e `EditSellerForm` sem matriz de permissões.
  - `apps/web/src/features/customers/customers-page.tsx` e `products/products-page.tsx` — escondem toda escrita usando `isAdmin`.
  - `apps/web/src/features/orders/orders-page.tsx` e `order-details-page.tsx` — não possuem criação, edição nem exclusão de pedidos.
- **Mobile (`apps/mobile`):**
  - `apps/mobile/src/features/auth/types.ts` (`UserIdentity`), `auth-context.tsx`, `core/api/http-client.ts`, `features/sync/catalog-sync-service.ts`, `features/customers/screens/customers-screen.tsx`, `features/products/screens/products-screen.tsx`.
- **Contratos compartilhados (`packages/`):**
  - `packages/api-contracts/.gitkeep` (vazio por decisão do projeto até esta etapa).
- **Testes anteriores impactados (a revisar na implementação):**
  - `apps/api/tests/RotaSync.Api.IntegrationTests/Customers/CustomersEndpointsTests.cs` e `Products/ProductsEndpointsTests.cs` (testes que assumem `Seller` sempre recebendo `403` em escrita continuarão válidos com padrão inicial, e novos testes parametrizados cobrirão escrita permitida/negada).
  - `apps/web/src/testing/customers-products.test.tsx` e `orders-page.test.tsx` (ajustar mocks de `UserIdentity` para incluir `permissions` e atualizar expectativas onde `Seller` agora vê `Novo pedido` por padrão).

### Pré-requisitos para começar
1. Stack Docker ativa (`docker compose ps` → `rotasync-db` healthy).
2. Baseline verde: `make test-all` (`264/264`: API `203`, Web `37`, Mobile `24`).

---

## 3. Desenho Técnico

### 3.1. Matriz de Autorização (Antes × Depois)

| Recurso / Rota | Política Atual | Nova Política / Regra | Isolamento / Restrição Extra |
| --- | --- | --- | --- |
| `GET /api/customers`, `/customers/{id}` | `SellerOrAdmin` | `Perm:customers.read` | Admin sempre autorizado |
| `POST /api/customers` | `AdminOnly` | `Perm:customers.create` | Requer `customers.read` na matriz |
| `PUT /api/customers/{id}` | `AdminOnly` | `Perm:customers.update` | Requer `customers.read` na matriz |
| `DELETE /api/customers/{id}` | `AdminOnly` | `Perm:customers.delete` | Soft delete |
| `GET /api/products`, `/products/{id}` | `SellerOrAdmin` | `Perm:products.read` | Admin sempre autorizado |
| `POST /api/products` | `AdminOnly` | `Perm:products.create` | **Se `Seller`: `StockQty` forçado para `0`** |
| `PUT /api/products/{id}` | `AdminOnly` | `Perm:products.update` | Nunca altera `StockQty` |
| `DELETE /api/products/{id}` | `AdminOnly` | `Perm:products.delete` | Soft delete |
| `POST /api/products/{id}/stock-adjustments` | `AdminOnly` | **`AdminOnly` (mantido)** | Nunca concedido por permissão |
| `GET /api/orders`, `/orders/{id}` | `SellerOrAdmin` | `Perm:orders.read` | `Seller` só vê os próprios (`403` em alheio) |
| `POST /api/orders` | `SellerOrAdmin` | `Perm:orders.create` | `SellerId = currentUser.UserId`; `Pending`; sem baixar estoque |
| `PUT /api/orders/{id}` *(novo)* | — | `Perm:orders.update` | Próprio se `Seller`; `Pending`; `xmin` obrigatório (`409`) |
| `DELETE /api/orders/{id}?version=` *(novo)* | — | `Perm:orders.delete` | Próprio se `Seller`; `Pending`; `xmin` obrigatório (`409`); soft delete |
| `POST /api/orders/{id}/approve\|invoice\|cancel` | `AdminOnly` | **`AdminOnly` (mantido)** | Nunca concedido por permissão |
| `GET /api/sellers*`, `POST/PUT/DELETE /api/sellers*` | `AdminOnly` | **`AdminOnly` (mantido)** | Nunca concedido por permissão |
| `GET /api/dashboard/summary` | `AdminOnly` | **`AdminOnly` (mantido)** | Nunca concedido por permissão |
| `GET /api/sync/snapshot` | `SellerOrAdmin` | `SellerOrAdmin` + filtro dinâmico | Devolve `[]` para `customers`/`products` sem `read`; mantém `serverTime` |

**Como funciona a verificação com JWT antigo (sem depender de claims estáticas):**
- Criar `PermissionRequirement(string Resource, string Action)` e `PermissionAuthorizationHandler` (scoped) registrados em `AuthorizationExtensions.cs`.
- A cada requisição protegida por `PermissionPolicies.*`:
  1. Extrai `sub` (`UserId`) do principal autenticado.
  2. Consulta `IUserRepository.GetByIdAsync(userId)` (leitura leve `AsNoTracking` ou método dedicado `GetAuthStateByIdAsync` retornando `Role`, `IsActive`, `Permissions`).
  3. Se usuário não existir ou `!IsActive` → `context.Fail()` (`403`).
  4. Se `Role == UserRole.Admin` → `context.Succeed(requirement)`.
  5. Se `Role == UserRole.Seller` → avalia `user.Permissions.Allows(resource, action)`: se `true` → `Succeed`, senão `Fail` (`403 Forbidden`, antes de qualquer mutação de dados!).

### 3.2. Modelo de Domínio, Persistência, Migration e Validação da Matriz

- **Value Objects em `RotaSync.Domain/Users/ValueObjects/`:**
  - `ResourcePermissions(bool Read, bool Create, bool Update, bool Delete)`
  - `UserPermissions(ResourcePermissions Orders, ResourcePermissions Products, ResourcePermissions Customers)`
  - Métodos estáticos: `UserPermissions.DefaultSeller()`, `UserPermissions.FullAccess()`, `UserPermissions.None()`.
  - Método `ValidateDependencies()` (retorna lista de violações ou lança `DomainException`):
    - Para cada recurso: `(Create || Update || Delete) && !Read` → inválido.
    - `(Orders.Create || Orders.Update) && (!Customers.Read || !Products.Read)` → inválido.
  - Método `Allows(string resource, string action): bool`.
- **Entidade `User`:**
  - Propriedade `public UserPermissions Permissions { get; private set; }` (inicializada no `User.Create`: `Admin` → `FullAccess()`, `Seller` → `DefaultSeller()`).
  - Método `UpdatePermissions(UserPermissions permissions)` (valida dependências; só aplicável a `Seller`).
- **EF Core + Migration `AddUserPermissionsAndOrderIdempotencyIndex`:**
  - Em `UserConfiguration.cs`: mapear `Permissions` como coluna `jsonb` (`HasColumnType("jsonb")`, serializado com `System.Text.Json` em camelCase: `{"orders":{"read":true,"create":true,"update":false,"delete":false},"products":{...},"customers":{...}}`).
  - Na migration:
    1. `AddColumn("Permissions", "users", type: "jsonb", nullable: true)`.
    2. `Sql(...)`: popula `Admin` com `FullAccess` JSON e `Seller` existentes com `DefaultSeller` JSON (uma única vez!).
    3. `AlterColumn("Permissions", "users", type: "jsonb", nullable: false)`.
    4. `DropIndex("ux_orders_seller_client_request", "orders")` + `CreateIndex("ux_orders_seller_client_request", "orders", new[] { "SellerId", "ClientRequestId" }, unique: true)` (sem filtro `WHERE "IsDeleted" = false`!).
- **DTOs e rejeição de chaves desconhecidas (`400`):**
  - `ResourcePermissionsDto` e `UserPermissionsDto` decorados com `[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]` — qualquer grupo ou ação desconhecido no corpo de `PUT /api/sellers/{id}` falha na desserialização retornando **`400 Bad Request`** (ProblemDetails).
  - `UpdateSellerRequest` inclui `UserPermissionsDto? Permissions = null`. Se `null` (omitido), preserva `seller.Permissions` intacto. Se presente, valida que `Orders`, `Products` e `Customers` não são nulos e cumprem todas as dependências.
  - `SellerDto` e `UserIdentityDto` (usado em `login`, `refresh` e `me`) expõem `UserPermissionsDto Permissions`.

### 3.3. Edição Transacional e Exclusão Lógica de Pedidos `Pending` na API

- **Novos contratos em `OrdersController`:**
  - `PUT /api/orders/{id:guid}` (`[Authorize(Policy = PermissionPolicies.OrdersUpdate)]`)
    - Body `UpdateOrderRequest`: `{ customerId: Guid, notes?: string, version: uint, items: [{ productId: Guid, quantity: int }] }`
    - Retorno: `200 OK` `OrderDto` (com a nova `version` após commit).
  - `DELETE /api/orders/{id:guid}?version={uint}` (`[Authorize(Policy = PermissionPolicies.OrdersDelete)]`)
    - Query `[FromQuery] uint? version` (obrigatória; se ausente → `400 Bad Request`).
    - Retorno: `204 No Content`.
- **Garantia de `xmin` quando apenas os itens mudam e concorrência com aprovação:**
  - Em `Order.cs`, adicionar `UpdatePending(Guid customerId, string? notes, IReadOnlyList<(Guid ProductId, int Quantity, decimal UnitPrice)> items, DateTime updatedAtUtc)`:
    - Exige `Status == OrderStatus.Pending` (senão `ConflictException(..., ConflictCodes.InvalidOrderTransition)`).
    - Substitui `_items` pelos novos itens, recalcula `Total = _items.Sum(i => i.Total)` e atualiza `CustomerId`, `Notes` e **`UpdatedAt = updatedAtUtc`** (forçando mudança na linha da tabela `orders` mesmo se `CustomerId`, `Notes` e `Total` coincidirem!).
  - Em `OrderRepository` / `ApplicationDbContext`: método `SetExpectedVersion(Order order, uint expectedVersion)` que define `Entry(order).Property(o => o.Version).OriginalValue = expectedVersion` e marca `Entry(order).State = EntityState.Modified` (ou `UpdatedAt` modificado).
  - Dentro de `unitOfWork.ExecuteInTransactionAsync`:
    - O EF Core emite `UPDATE orders SET ... WHERE "Id" = @id AND xmin = @expectedVersion` junto com a remoção/inserção dos `order_items` e inserção do `AuditLog` (`OrderUpdated`).
    - Se uma aprovação (`ApproveAsync`) concorrente tiver alterado o pedido, o `UPDATE` falha com `DbUpdateConcurrencyException` → convertido em `ConflictException` (`409`, `VERSION_CONFLICT`) + rollback total da transação (nenhum item, status ou estoque fica parcialmente alterado).
    - Se o `PUT` vencer, o PostgreSQL incrementa `xmin` na tabela `orders` e retorna a nova `Version` no `OrderDto`.
- **Exclusão lógica e idempotência de chave excluída:**
  - `DELETE /api/orders/{id}?version=...`:
    - Valida `orders.delete`, proprietário (`403`), `Status == Pending` (`409` `INVALID_ORDER_TRANSITION`), `version` (`409` `VERSION_CONFLICT`).
    - Dentro de `ExecuteInTransactionAsync`: `SetExpectedVersion(order, version)`, `order.MarkAsDeleted(nowUtc)` (mantém `Status = Pending`, **não** cancela e **não** mexe em estoque), registra `AuditLog` (`OrderDeleted`), `SaveChangesAsync`.
  - Em `OrderService.CreateAsync`:
    - Trocar a checagem de idempotência para `orderRepository.GetBySellerAndClientRequestIdIncludingDeletedAsync(sellerId, request.ClientRequestId, ct)` (que usa `IgnoreQueryFilters()` filtrando estritamente `o.SellerId == sellerId && o.ClientRequestId == clientRequestId`).
    - Se `existing is not null`:
      - Se `existing.IsDeleted` → lança `ConflictException("This order request was previously deleted and cannot be recreated.", ConflictCodes.OrderDeleted)` (`409 Conflict`), sem recriar e sem vazar pedidos de outro vendedor!
      - Se `!existing.IsDeleted` → retorna `200 OK` com o pedido original (idempotência normal).
  - Verificar `DashboardReadRepository.cs`: confirmar que todas as queries Dapper filtram `o."IsDeleted" = false`.

### 3.4. Web — Permissões, Matriz Acessível, Pedidos e Sincronização de Sessão

- **Helper de permissões (`apps/web/src/features/auth/permissions.ts`):**
  - Tipos `ResourcePermissions`, `UserPermissions`, `PermissionResource = 'orders' | 'products' | 'customers'`, `PermissionAction = 'read' | 'create' | 'update' | 'delete'`.
  - `hasPermission(user, resource, action)`: retorna `true` para `Admin`, senão `Boolean(user?.permissions?.[resource]?.[action])`.
  - `getFirstAllowedPath(user)`: `Admin` → `/dashboard`; `Seller` → `/orders` (se `orders.read`) → `/customers` (se `customers.read`) → `/products` (se `products.read`) → `/no-access`.
  - `validatePermissionDependencies(matrix)` para feedback instantâneo no formulário.
- **Atualização de sessão e invalidação de cache (`auth-store.tsx` + `http-client.ts`):**
  - `refreshUser()` chama `GET /api/auth/me`, compara `permissions` anteriores vs novas e, se alguma permissão `read` foi revogada, remove os dados do cache com `queryClient.removeQueries({ queryKey: [resource] })`.
  - Disparadores: bootstrap inicial, eventos `window.focus` / `document.visibilitychange` (com debounce/throttle de 2 s) e callback `onForbidden` no interceptor do `http-client.ts` ao receber `403`.
- **Proteção de rotas e menus (`guards.tsx`, `router.tsx`, `layout.tsx`):**
  - Novo `PermissionGuard({ resource, action })`: se não permitido, redireciona para `getFirstAllowedPath(user)` (se já estiver em `/no-access`, renderiza `NoAccessPage` com botão `Atualizar permissões` e `Sair`, eliminando qualquer risco de loop!).
  - Sidebar exibe cada item conforme `hasPermission` (mantendo `Dashboard` e `Vendedores` exclusivos de `Admin`).
- **Matriz em `SellerModal` (`apps/web/src/features/sellers/seller-modal.tsx`):**
  - Seção **Permissões** no `EditSellerForm` (e opcionalmente visível com defaults no `CreateSellerForm` ou dedicada à edição como na spec **Vendedores → Editar → Permissões** — manter na edição conforme spec, com 12 checkboxes em `<table>` acessível com `aria-label` por célula, foco visível e navegação por teclado).
  - Exibe legenda clara das dependências; ao marcar ação dependente, oferece/ativa automaticamente a pré-condição com aviso textual (ou bloqueia envio exibindo erro acessível se inválida). Cancelar descarta alterações sem salvar.
- **Criação, edição e exclusão de pedidos na Web:**
  - `OrdersPage`: exibe botão **Novo pedido** (`/orders/new`) quando `can('orders', 'create')`.
  - `OrderFormPage` (`apps/web/src/features/orders/order-form-page.tsx`) usada em `/orders/new` (`PermissionGuard orders.create`) e `/orders/:id/edit` (`PermissionGuard orders.update`):
    - Seleciona cliente (busca sobre `listCustomers`), adiciona/remove produtos ativos (`listProducts({ onlyActive: true })`), ajusta quantidades (`>= 1`), campo `Observações` (até 500 chars), exibe **Total estimado** calculado no cliente.
    - Na criação, gera `clientRequestId = crypto.randomUUID()` uma única vez em `useRef` e reutiliza o mesmo UUID em retries após erro.
    - No sucesso, invalida `['orders']` e navega para `/orders/{id}` exibindo o total confirmado pela API.
  - `OrderDetailsPage`: exibe **Editar** (`/orders/:id/edit`) quando `can('orders', 'update') && order.status === 'Pending'` e **Excluir** (com modal de confirmação enviando `version`) quando `can('orders', 'delete') && order.status === 'Pending'`. Botões `Aprovar`, `Faturar` e `Cancelar` permanecem **exclusivos de `Admin`**.
- **Catálogo na Web (`CustomersPage`, `ProductsPage`, `ProductModal`):**
  - Habilitar `Novo`, `Editar` e `Excluir` individualmente por `can('customers'|'products', 'create'|'update'|'delete')`.
  - `Ajustar estoque` permanece estritamente `isAdmin`.
  - Em `ProductModal`, se `!isAdmin` na criação, fixar `stockQty = 0` e ocultar/desabilitar edição do saldo inicial.

### 3.5. Mobile — Atualização de Permissões, Invalidação Seletiva no SQLite e Ponte para Etapa 08

- **Escopo exato na 07b (sem CRUD móvel de catálogo e sem fila de pedidos da 08):**
  - Adicionar `permissions?: UserPermissions` em `UserIdentity` (`apps/mobile/src/features/auth/types.ts`), persistido no `SecureStore` (`rotasync.user`).
  - Helper `hasPermission(user, resource, action)` em `apps/mobile/src/features/auth/permissions.ts` (se `user.permissions` ausente por cache antigo, assume `DefaultSeller` até o próximo `/auth/me`).
  - Em `AuthContext` (`apps/mobile/src/features/auth/auth-context.tsx`):
    - `refreshPermissions()`: quando online, chama `GET /api/auth/me`, atualiza `user` no estado e no `SecureStore`. Se `customers.read` passou para `false`, executa `DELETE FROM customers` no SQLite; se `products.read` passou para `false`, executa `DELETE FROM products` no SQLite — **nunca toca em `orders` nem `order_items`**!
    - Disparado em: restauração da sessão online, retomada do app (`AppState` → `'active'`) e callback `onForbidden` (`403`) no `http-client.ts`.
    - Isolamento de contas: no `login()`, se havia `userId` anterior diferente salvo no `SecureStore` ou dados locais de outro usuário, limpa o banco local antes de salvar a nova sessão.
  - Em `CustomersScreen` e `ProductsScreen`: se `!hasPermission(user, 'customers'|'products', 'read')`, exibe estado claro `"Você não tem permissão para consultar clientes/produtos."` sem mostrar dados antigos.
  - **Integração futura com a Etapa 08:** `hasPermission(user, 'orders', 'create')` e `hasPermission(user, 'orders', 'read')` ficam prontos no `AuthContext` para a Etapa 08 habilitar/desabilitar a criação local e a fila de envio offline, que será revalidada pela API na reconexão (`403` → `refreshPermissions()`).

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Domínio, Persistência e Migration de Permissões + Índice de Pedidos (`apps/api`)

#### [ ] T01: Criar Value Objects `UserPermissions` / `ResourcePermissions`, atualizar `User` e `Order`, criar migration EF Core e testes de domínio
- **Dependências:** Etapas 01–07 concluídas.
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Domain/Users/ValueObjects/ResourcePermissions.cs` e `UserPermissions.cs` (`DefaultSeller()`, `FullAccess()`, `None()`, `ValidateDependencies()`, `Allows(resource, action)`)
  - Alterar: `apps/api/src/RotaSync.Domain/Users/Entities/User.cs` (adicionar `Permissions` e `UpdatePermissions`)
  - Alterar: `apps/api/src/RotaSync.Domain/Common/Exceptions/ConflictCodes.cs` (adicionar `OrderDeleted = "ORDER_DELETED"`)
  - Alterar: `apps/api/src/RotaSync.Domain/Orders/Entities/Order.cs` (adicionar `UpdatePending(customerId, notes, items, updatedAtUtc)` e suporte para substituir `_items` recalculando `Total`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Users/UserConfiguration.cs` (coluna `Permissions` `jsonb` com value converter + comparer)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Orders/OrderConfiguration.cs` (remover `.HasFilter("\"IsDeleted\" = false")` de `ux_orders_seller_client_request`)
  - Criar migration: `dotnet ef migrations add AddUserPermissionsAndOrderIdempotencyIndex` (incluindo SQL de backfill único de `Permissions` para usuários existentes antes de `NOT NULL`)
  - Criar: `apps/api/tests/RotaSync.Domain.UnitTests/Users/UserPermissionsTests.cs` e ampliar `OrderTests.cs` (cobrir `UpdatePending` em `Pending` vs `Approved`/`Invoiced`/`Canceled` e dependências da matriz)
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Domain.UnitTests` e `RotaSync.Infrastructure.IntegrationTests`.
- **Commit sugerido:** `feat(domain): add UserPermissions value object, Order.UpdatePending, and EF migration`

---

### Entrega 2 — Autorização Dinâmica, Sessão e Gestão de Permissões na API (`apps/api`)

#### [ ] T02: Implementar `PermissionAuthorizationHandler` (leitura no banco a cada requisição), expor `permissions` em Auth/Sellers, validar matriz estrita e filtrar `SyncService` e `ProductService`
- **Dependências:** `T01`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Application/Features/Users/DTOs/UserPermissionsDtos.cs` (`ResourcePermissionsDto`, `UserPermissionsDto` com `[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]`, extensões de mapeamento)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Auth/DTOs/AuthDtos.cs` (`UserIdentityDto` inclui `UserPermissionsDto Permissions`)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Auth/AuthService.cs` (retornar `Permissions` em `Login`, `Refresh`, `Me`)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Sellers/DTOs/SellerDtos.cs`, `Validators/SellerValidators.cs`, `SellerService.cs` (`SellerDto` com `Permissions`; `UpdateSellerRequest` com `Permissions?` opcional preservando anterior se omitido e validando dependências se informado)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Sync/SyncService.cs` (injetar `ICurrentUser` + `IUserRepository`; retornar `[]` para `customers`/`products` sem `read`, mantendo `serverTime`)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Products/ProductService.cs` (em `CreateAsync`, forçar `stockQty = 0` quando `currentUser` for `Seller`)
  - Criar: `apps/api/src/RotaSync.Api/Authorization/PermissionPolicies.cs`, `PermissionRequirement.cs`, `PermissionAuthorizationHandler.cs`
  - Alterar: `apps/api/src/RotaSync.Api/Extensions/AuthorizationExtensions.cs` (registrar as 12 políticas + `PermissionAuthorizationHandler`)
  - Alterar: `apps/api/src/RotaSync.Api/Controllers/CustomersController.cs`, `ProductsController.cs`, `OrdersController.cs` (trocar atributos `[Authorize]` para as políticas granulares, mantendo `AdminOnly` em `stock-adjustments`, `approve`/`invoice`/`cancel`, `sellers` e `dashboard`)
  - Atualizar/Criar testes unitários em `RotaSync.Application.UnitTests` (`SellerValidatorAndServiceTests`, `SyncServiceTests`, `ProductServiceTests`)
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Application.UnitTests` e `RotaSync.ArchitectureTests`.
- **Commit sugerido:** `feat(api): add dynamic per-seller permission authorization and snapshot filtering`

---

### Entrega 3 — Edição (`PUT`) e Exclusão Lógica (`DELETE`) de Pedidos `Pending` na API (`apps/api`)

#### [ ] T03: Implementar `PUT /api/orders/{id}`, `DELETE /api/orders/{id}?version=...`, concorrência `xmin`, idempotência de chave excluída (`409`) e testes de integração completos
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Alterar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IOrderRepository.cs` e `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/OrderRepository.cs` (`GetBySellerAndClientRequestIdIncludingDeletedAsync`, `SetExpectedVersion`, `ReplaceItems` / remoção explícita de `OrderItem` antigos)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Orders/DTOs/OrderDtos.cs` (`UpdateOrderRequest`) e `Validators/` (`UpdateOrderRequestValidator`)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Orders/IOrderService.cs` e `OrderService.cs` (`UpdateAsync`, `DeleteAsync`, e atualização de `CreateAsync` para retornar `409` `ORDER_DELETED` em chave excluída)
  - Alterar: `apps/api/src/RotaSync.Api/Controllers/OrdersController.cs` (`[HttpPut("{id:guid}")]` e `[HttpDelete("{id:guid}")]`)
  - Verificar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/DashboardReadRepository.cs` (garantir filtro `o."IsDeleted" = false` em todas as queries Dapper)
  - Criar: `apps/api/tests/RotaSync.Api.IntegrationTests/Permissions/SellerPermissionsEndpointsTests.cs` (testes parametrizados `[Theory]` das 12 ações permitidas e negadas, JWT emitido antes da revogação, dependências `400`, chaves JSON desconhecidas `400`, autoatribuição `403`, isolamento entre dois vendedores, seed preservando alterações, `Seller` criando produto com `stockQty = 0`, `snapshot` com listas vazias)
  - Criar/Ampliar: `apps/api/tests/RotaSync.Api.IntegrationTests/Orders/OrderUpdateAndDeleteTests.cs` (`PUT` recalculando totais e incrementando `xmin` mesmo mudando só itens, corrida concorrente `PUT`/`DELETE` vs `Approve`, `DELETE` soft delete ocultando das consultas sem cancelar nem mexer em estoque, reenvio da chave retornando `409` sem recriar, rejeição em `Approved`/`Invoiced`/`Canceled`)
- **Verificação:** `dotnet test apps/api/RotaSync.sln` (100% verde).
- **Commit sugerido:** `feat(orders): add transactional PUT and soft DELETE for Pending orders with xmin concurrency`

---

### Entrega 4 — Web: Sessão com Permissões, `PermissionGuard` e Matriz em `SellerModal` (`apps/web`)

#### [ ] T04: Integrar `permissions` na sessão web (`auth-store`, atualização em `focus`/`visibilitychange`/`403`, invalidação de cache), criar `PermissionGuard` / `NoAccessPage` e matriz acessível em `SellerModal`
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/web/src/features/auth/permissions.ts` (tipos, `hasPermission`, `getFirstAllowedPath`, `validatePermissionDependencies`, `DEFAULT_SELLER_PERMISSIONS`)
  - Alterar: `apps/web/src/shared/types/api.types.ts` e `apps/web/src/features/sellers/types.ts` (adicionar `permissions` em `UserIdentity`, `SellerDto`, `UpdateSellerPayload`)
  - Alterar: `apps/web/src/shared/api/http-client.ts` (callback `onForbidden` ao receber `403`)
  - Alterar: `apps/web/src/features/auth/types.ts` e `auth-store.tsx` (expor `can(resource, action)`, `refreshPermissions()`, ouvir `focus`/`visibilitychange`/`403` e chamar `queryClient.removeQueries` para recursos revogados)
  - Criar: `apps/web/src/features/auth/no-access-page.tsx`
  - Alterar: `apps/web/src/app/guards.tsx` (`PermissionGuard`), `router.tsx` (proteger `/orders`, `/orders/:id`, `/orders/new`, `/orders/:id/edit`, `/customers`, `/products`, adicionar `/no-access`, `HomeRedirect` usando `getFirstAllowedPath`) e `layout.tsx` (filtrar sidebar por `can(...)`)
  - Alterar: `apps/web/src/features/sellers/seller-modal.tsx` (adicionar matriz de 12 checkboxes acessíveis em **Editar → Permissões**, mensagens de dependência, cancelar descarta alterações, salvar envia `permissions` preservando demais dados)
  - Criar/Atualizar testes Vitest: `apps/web/src/testing/seller-permissions-modal.test.tsx`, `apps/web/src/testing/permission-guards.test.tsx` (incluindo usuário sem nenhuma permissão sem loop de redirecionamento)
- **Verificação:** `npm.cmd --prefix apps/web test -- seller-permissions-modal permission-guards` e `npm.cmd --prefix apps/web run build`.
- **Commit sugerido:** `feat(web): add per-seller permissions in auth store, route guards, and SellerModal matrix`

---

### Entrega 5 — Web: Formulário de Pedidos (Criar/Editar), Exclusão e Catálogo Granular (`apps/web`)

#### [ ] T05: Implementar `OrderFormPage` (criar/editar com UUID persistente em retries), exclusão em `OrderDetailsPage` e controles granulares em `CustomersPage` / `ProductsPage` / `ProductModal`
- **Dependências:** `T03`, `T04`
- **Arquivos a criar/alterar:**
  - Alterar: `apps/web/src/features/orders/types.ts` e `orders-api.ts` (`createOrder`, `updateOrder`, `deleteOrder`)
  - Criar: `apps/web/src/features/orders/order-form-page.tsx` (busca de cliente, busca/seleção de produtos ativos, adicionar/remover itens, validação de quantidades `>= 1`, observação até 500 chars, revisão de total estimado, `clientRequestId` preservado em retries na criação, modo edição carregando pedido `Pending` + `version`, tratamento de `409`/`403`)
  - Alterar: `apps/web/src/features/orders/orders-page.tsx` (botão **Novo pedido** condicional a `can('orders', 'create')`)
  - Alterar: `apps/web/src/features/orders/order-details-page.tsx` (botões **Editar** e **Excluir** com modal de confirmação para `Pending` conforme `orders.update`/`orders.delete`; manter `Aprovar`/`Faturar`/`Cancelar` estritamente `isAdmin`)
  - Alterar: `apps/web/src/features/customers/customers-page.tsx` (habilitar `Novo`, `Editar`, `Excluir` individualmente via `can('customers', ...)`)
  - Alterar: `apps/web/src/features/products/products-page.tsx` e `product-modal.tsx` (habilitar `Novo`, `Editar`, `Excluir` via `can('products', ...)`; manter `Ajustar estoque` estritamente `isAdmin`; para `!isAdmin` na criação de produto, fixar `stockQty = 0`)
  - Criar/Atualizar testes Vitest: `apps/web/src/testing/order-form-page.test.tsx`, `apps/web/src/testing/order-details-page.test.tsx`, `apps/web/src/testing/orders-page.test.tsx`, `apps/web/src/testing/customers-products.test.tsx`
- **Verificação:** `npm.cmd --prefix apps/web test` e `npm.cmd --prefix apps/web run build`.
- **Commit sugerido:** `feat(web): add web order create/edit/delete flow and granular catalog permissions`

---

### Entrega 6 — Mobile: Atualização de Permissões, Invalidação Seletiva no SQLite e Isolamento de Contas (`apps/mobile`)

#### [ ] T06: Propagar `permissions` na sessão mobile, atualizar via `/auth/me` (bootstrap, `AppState` e `403`), limpar apenas tabelas revogadas preservando pedidos locais e proteger telas de catálogo
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/mobile/src/features/auth/permissions.ts` (`UserPermissions`, `hasPermission`, `DEFAULT_SELLER_PERMISSIONS`)
  - Alterar: `apps/mobile/src/features/auth/types.ts` (adicionar `permissions?: UserPermissions` em `UserIdentity`)
  - Alterar: `apps/mobile/src/core/api/http-client.ts` (adicionar callback `onForbidden` em `HttpAuthConfig`)
  - Alterar: `apps/mobile/src/core/database/clear-database.ts` (adicionar `clearCustomersTable(db)` e `clearProductsTable(db)` — **nunca** tocando em `orders`/`order_items`)
  - Alterar: `apps/mobile/src/features/auth/session-service.ts` (garantir isolamento ao logar com conta diferente; adicionar `syncPermissionsFromServer()`)
  - Alterar: `apps/mobile/src/features/auth/auth-context.tsx` (expor `can(resource, action)` e `refreshPermissions()`; disparar no bootstrap online, mudança de `AppState` para `'active'` e `onForbidden`; limpar tabela revogada preservando `orders`/`order_items`)
  - Alterar: `apps/mobile/src/features/customers/screens/customers-screen.tsx` e `products/screens/products-screen.tsx` (exibir mensagem de acesso não permitido quando `!can(..., 'read')`)
  - Criar/Atualizar testes Jest: `apps/mobile/src/testing/permissions-sync.test.ts` (revogar `customers.read` limpa `customers` no SQLite mas preserva `orders`/`order_items`; restaurar permite recarregar via snapshot; offline mantém últimas permissões conhecidas; troca de conta isola dados) e atualizar `session-service.test.ts` / `screens.test.tsx`
- **Verificação:** `npm.cmd --prefix apps/mobile test` e `npm.cmd --prefix apps/mobile run typecheck`.
- **Commit sugerido:** `feat(mobile): sync per-seller permissions and invalidate revoked catalog tables`

---

### Entrega 7 — Documentação, Rebuild Docker e Validação End-to-End

#### [ ] T07: Atualizar `docs/specs/referencia.md` e `docs/README.md` (se aplicável), rodar `make test-all`, reconstruir Docker Compose e validar ao vivo
- **Dependências:** `T01`–`T06`
- **Arquivos a criar/alterar:**
  - Alterar: `docs/specs/referencia.md` (documentar `PUT /orders/{id}`, `DELETE /orders/{id}?version=...`, campo `permissions` em `/auth/login`, `/auth/me` e `/sellers/{id}`)
  - Criar: `docs/plans/07b-permissoes-vendedor/summary.md` e `docs/plans/07b-permissoes-vendedor/manual-tests.md`
- **Verificação:** `make test-all`, `docker compose up -d --build api web`, validação com `agent-browser` na Web e checklist manual com Admin e 2 vendedores.
- **Commit sugerido:** `docs: document 07b permissions and web orders contract`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`07b-permissoes-vendedor.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| **E01** | Persistir `orders`/`products`/`customers` (`read/create/update/delete`), migrar existentes uma vez, seed preserva alterações, retornar `permissions` em seller/login/me, `PUT /sellers/{id}` omisso preserva e rejeita chaves desconhecidas | `T01`, `T02` | `UserPermissionsTests`, `SellerPermissionsEndpointsTests` | Migration popula padrões; seed não sobrescreve; JSON desconhecido retorna `400` |
| **E02** | Verificar permissões persistidas a cada request (inclusive JWT antigo), mapear GET/POST/PUT/DELETE, `403` antes de alterar dados, filtro por vendedor mantido, snapshot retorna `[]` para recursos sem `read` | `T02`, `T03` | `SellerPermissionsEndpointsTests` | Mesmo JWT bloqueado após revogação; snapshot retorna `[]` + `serverTime` |
| **E03** | Reutilizar `POST /orders`; adicionar `PUT /orders/{id}` e `DELETE /orders/{id}?version=…` para `Pending` com `xmin` inclusive mudando só itens; `409` em conflito/estado/chave excluída; sem mexer em estoque | `T01`, `T03` | `OrderUpdateAndDeleteTests` | `200` com nova versão; `204` soft delete; `409` em corrida com aprovação e em reenvio de chave excluída |
| **E04** | Matriz de 12 caixas acessível em `seller-modal.tsx`, dependências claras, cancelar descarta, salvar preserva demais dados | `T04` | `seller-permissions-modal.test.tsx` + `agent-browser` | Navegação teclado, persistência ao reabrir, cancelar descarta |
| **E05** | `Novo pedido` na web, busca cliente/produtos ativos, itens/quantidades/observação/total estimado, mesmo UUID em retries, reutilizar form na edição, confirmar exclusão, controles individuais em Produtos/Clientes, proteção de menus/rotas sem loop | `T04`, `T05` | `order-form-page.test.tsx`, `permission-guards.test.tsx`, `customers-products.test.tsx` | Fluxo completo + URL direta protegida + `/no-access` sem loop |
| **E06** | Atualizar permissões ao restaurar sessão, retomar app/aba e receber `403`; invalidar dados revogados inclusive no SQLite preservando pedidos locais; isolamento de contas; offline respeita últimas permissões | `T04`, `T06` | `permissions-sync.test.ts`, `permission-guards.test.tsx` | `DELETE FROM customers`/`products` sem tocar `orders`/`order_items`; conta isolada |
| **CA01** | Vendedor demo vê `Novo pedido`, cria `Pending` com própria identidade, vê detalhe e repete envio sem duplicar nem baixar estoque | `T03`, `T05` | `OrderUpdateAndDeleteTests` + `order-form-page.test.tsx` + manual | `201` depois `200`, mesmo número, estoque inalterado |
| **CA02** | Migration e cadastro aplicam padrões; editar matriz, reabrir, editar só nome e repetir seed preservam matriz; outro vendedor inalterado | `T01`, `T02`, `T04` | `SellerPermissionsEndpointsTests` + manual | Matriz preservada após editar nome e `make seed` |
| **CA03** | Testes parametrizados para cada ação dos 3 recursos (permitida e negada), dependências, cancelar modal e rejeição de autoatribuição | `T02`, `T03`, `T04` | `[Theory]` em `SellerPermissionsEndpointsTests` + `seller-permissions-modal.test.tsx` | 24 casos (12 permitidos + 12 negados) verdes; `403` em autoatribuição |
| **CA04** | Revogar ação bloqueia próxima chamada com mesmo JWT; URL direta, formulário aberto e usuário sem nenhuma consulta sem loop | `T02`, `T04`, `T05` | `SellerPermissionsEndpointsTests` + `permission-guards.test.tsx` | `403` imediato; redirect para primeira rota permitida ou `/no-access` |
| **CA05** | Mesmo com todas permissões, Seller não vê/modifica pedidos alheios, não altera saldo, não administra vendedores nem executa ações Admin | `T02`, `T03`, `T05` | `SellerPermissionsEndpointsTests` + `order-details-page.test.tsx` | `403` em todos os cenários; produto criado por Seller tem `stockQty = 0` |
| **CA06** | Edição recalcula totais, preserva identidade, altera `xmin`; corrida com aprovação não deixa estado parcial | `T03` | `OrderUpdateAndDeleteTests` | Rollback completo em corrida; nova versão retornada |
| **CA07** | Excluir `Pending` oculta das consultas sem cancelar nem mexer no saldo; reenvio da chave retorna `409`; demais status rejeitam | `T03` | `OrderUpdateAndDeleteTests` | `204`, `404` no GET, `409` no reenvio e em `Approved`/`Invoiced`/`Canceled` |
| **CA08** | Revogar consulta remove recurso do snapshot e das telas sem apagar pedidos locais; restaurar permite recarregar | `T02`, `T06` | `SellerPermissionsEndpointsTests` + `permissions-sync.test.ts` | Snapshot vazio + SQLite limpo seletivamente + pedidos preservados |
| **CA09** | Domínio, integração HTTP Postgres, Web, Mobile e `make test-all` verdes; testes antigos atualizados | `T01`–`T07` | `make test-all` | 0 falhas em todas as suítes |

---

## 6. Validação Final

### Comandos por diretório (executar na ordem)
1. **API (`apps/api`):**
   - `dotnet test apps/api/RotaSync.sln` → 100% verde (incluindo `SellerPermissionsEndpointsTests` e `OrderUpdateAndDeleteTests` com `Testcontainers.PostgreSql`).
2. **Web (`apps/web`):**
   - `npm.cmd --prefix apps/web run build` → `tsc -b && vite build` com exit `0`.
   - `npm.cmd --prefix apps/web test` → 100% verde.
3. **Mobile (`apps/mobile`):**
   - `npm.cmd --prefix apps/mobile run typecheck` → exit `0`.
   - `npm.cmd --prefix apps/mobile test` → 100% verde (incluindo `permissions-sync.test.ts`).
4. **Suíte unificada (raiz `c:\Workspaces\RotaSync`):**
   - `make test-all` → API + Web + Mobile 100% verdes.
5. **Rebuild Docker + Seed (raiz):**
   - `docker compose up -d --build api web`
   - `make seed` (confirmar que não sobrescreve matriz alterada).

### Roteiro manual com Admin e dois vendedores (Web + Mobile)
1. **Admin:** logar em `http://localhost:3000`, ir em **Vendedores**, criar um segundo vendedor (`Vendedor B`), abrir **Editar → Permissões** do `Vendedor RotaSync` (`Vendedor A`), habilitar `orders.update`, `orders.delete` e `products.create`, salvar e confirmar que `Vendedor B` manteve os padrões. Reexecutar `make seed` e reabrir `Vendedor A` confirmando matriz preservada.
2. **Vendedor A:** logar na Web, clicar em **Novo pedido**, criar pedido `Pending`, editar adicionando/trocando itens (confirmar total recalculado pelo servidor), criar produto (confirmar saldo inicial `0` e ausência de botão `Ajustar estoque`), tentar acessar `/sellers` e `/dashboard` (redirecionado).
3. **Vendedor B:** logar em outra aba/sessão, confirmar que não vê os pedidos do `Vendedor A` (nem por URL direta `/orders/{idDoA}`), cria seu próprio pedido `Pending` e não vê botões `Editar`/`Excluir`.
4. **Revogação ao vivo:** Admin revoga `customers.read` e `orders.create` do `Vendedor A`. Sem relogar, `Vendedor A` volta à aba (ou tenta ação) → recebe atualização automática de permissões, `Clientes` some do menu e `Novo pedido` some. Em seguida Admin remove todas as permissões de `Vendedor B` → `Vendedor B` cai em `/no-access` sem loop de redirecionamento.
5. **App Mobile (emulador Android):** logar como `Vendedor A` (com `customers.read` revogado), retomar o app / sincronizar → confirmar `customers` vazio no SQLite enquanto pedidos locais (se houver) são preservados; restaurar `customers.read` no Admin → retomar e sincronizar → clientes reaparecem.

### Riscos e bloqueios reais identificados
- **Testes existentes que pressupõem criação exclusiva no app ou escrita exclusiva de Admin:** precisam ser auditados e atualizados em `T03` e `T05` (`orders-page.test.tsx`, `customers-products.test.tsx`).
- **Migration do índice único `ux_orders_seller_client_request`:** só falha se já existirem no banco local dois pedidos com mesmo `(SellerId, ClientRequestId)` sendo um excluído — no ambiente limpo/seedado não existem duplicatas.
- **Emulador Android:** validação manual do item 5 depende do emulador aberto com `make mobile-android` e API rodando no Docker.

### Checklist de conclusão
- [ ] `T01`–`T07` implementadas e commitadas em Conventional Commits.
- [ ] `make test-all` 100% verde (API + Web + Mobile).
- [ ] Docker Compose (`api` + `web`) reconstruído e validado com `agent-browser` na Web.
- [ ] Roteiro manual com Admin e 2 vendedores validado.
