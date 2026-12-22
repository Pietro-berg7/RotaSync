# 07b — Permissões por vendedor e pedidos na web — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 07b](../../specs/07b-permissoes-vendedor.md) · [Plano](plan.md) · [Testes manuais](manual-tests.md)

## O que foi entregue

- **Domínio, Persistência e Migration (`apps/api`):**
  - Value Objects `ResourcePermissions` e `UserPermissions` (`DefaultSeller`, `FullAccess`, `None`, validação de dependências e `Allows`).
  - `User.Permissions` persistido em coluna `jsonb` na tabela `users` via migration `AddUserPermissionsAndOrderIdempotencyIndex` (backfill único para usuários existentes; seed preserva alterações).
  - Remoção do filtro parcial de `ux_orders_seller_client_request` garantindo unicidade permanente de `(SellerId, ClientRequestId)` mesmo após exclusão lógica.
  - `Order.UpdatePending(...)` (substituição atômica de itens, recálculo de total e atualização de `UpdatedAt`) e `.ValueGeneratedNever()` em `OrderItem.Id`.
- **Autorização Dinâmica e Pedidos `Pending` (`apps/api`):**
  - `PermissionAuthorizationHandler` consultando `IUserRepository.GetByIdAsync` a cada requisição (bloqueio imediato mesmo com JWT antigo).
  - DTOs de permissão com `[JsonUnmappedMemberHandling(Disallow)]` (`400` para grupos/ações desconhecidos); `permissions` retornado em `login`, `refresh`, `me` e `sellers`.
  - `SyncService` devolvendo `[]` para recursos sem `read` mantendo `serverTime`; `ProductService.CreateAsync` forçando `stockQty = 0` para `Seller`.
  - `PUT /api/orders/{id}` e `DELETE /api/orders/{id}?version=...` para pedidos próprios `Pending` com `xmin`, auditoria (`OrderUpdated`/`OrderDeleted`), sem movimentar estoque e `409 ORDER_DELETED` em reenvio de chave excluída.
  - Mantidos estritamente `AdminOnly`: `sellers`, `stock-adjustments`, `approve`/`invoice`/`cancel` e `dashboard`.
- **Web (`apps/web`):**
  - `permissions.ts`, `auth-store` (`can`, `refreshPermissions` em bootstrap, `focus`, `visibilitychange` e `403` com remoção de cache do TanStack Query), `PermissionGuard` e `NoAccessPage` (`/no-access` sem loop).
  - Matriz acessível de 12 caixas em `SellerModal` (dependências visíveis, validação em tempo real, cancelar descarta).
  - `OrderFormPage` reutilizada em `/orders/new` e `/orders/:id/edit` com UUID (`clientRequestId`) estável em retries, `Editar`/`Excluir` para `Pending` em `OrderDetailsPage` e controles individuais em `CustomersPage` / `ProductsPage` / `ProductModal`.
- **Mobile (`apps/mobile`):**
  - `permissions.ts`, `UserIdentity.permissions`, `onForbidden` no `http-client`, `clearCustomersTable`/`clearProductsTable` (sem tocar `orders`/`order_items`), isolamento de contas no `login`, atualização em bootstrap/`AppState`/`403` e estados de acesso negado em `CustomersScreen`/`ProductsScreen`.

## Validação automatizada

- **API (`dotnet test apps/api/RotaSync.sln`):** **271/271** (`Domain` 97, `Application` 76, `Architecture` 3, `Infrastructure` 14, `Api` 81)
- **Web (`npm --prefix apps/web test`):** **55/55** (11 arquivos) + `tsc -b && vite build` limpo
- **Mobile (`npm --prefix apps/mobile test`):** **30/30** (6 suítes) + `typecheck` limpo
- **Total:** **356/356 testes verdes**.
