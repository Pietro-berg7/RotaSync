# 08 — Pedidos offline e sincronização — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 08](../../specs/08-mobile-pedidos.md) · [Plano](plan.md) · [Testes manuais](manual-tests.md)

## O que foi entregue

- **Evolução do SQLite (Migration v2) e `OrderRepository` (`apps/mobile/src/core/database/`, `features/orders/`):**
  - `002-orders-sync-columns.ts` adiciona `orders.owner_user_id`, `orders.last_error_code`, `order_items.product_sku` e índice `idx_orders_owner_sync` de forma idempotente, preservando dados existentes.
  - `generateUuidV4()` e `calculateOrderTotal` / `calculateItemTotal` em centavos inteiros (`2 × 12.50 + 1 × 5.00 = 30.00` exato).
  - `OrderRepository` com gravação atômica de pedido+itens, `updateFailedOrder` preservando `clientRequestId` e `createdAtDevice` (bloqueando edição em `ORDER_DELETED`), filtros por `ownerUserId`/`syncStatus`/`serverStatus` e `upsertServerOrders` (nunca sobrescreve `pending`/`failed`).
- **Fila sequencial, pós-lote e `SyncEngine` (`apps/mobile/src/features/sync/`):**
  - `orders-api.ts` (`POST /api/orders`, `GET /api/orders`).
  - `OrderSyncService`: envia pedidos `pending` em ordem FIFO (`created_at_device ASC`), trata `200`/`201` (grava `serverNumber` e `serverStatus`), rede/`5xx` (mantém `pending` e para lote), `401` (mantém `pending` e para), `403` (atualiza permissões, mantém `pending` com mesmo UUID e pausa), `409 ORDER_DELETED` (marca `failed` bloqueado e avança) e outros `4xx` (marca `failed` editável e avança).
  - `OrderStatusSyncService`: pagina `GET /api/orders` (`pageSize = 100`) e atualiza `serverStatus` dos pedidos sincronizados.
  - `SyncEngine`: trava single-flight (`activeSync`) liberada em `finally`, executando Fila → Snapshot (`stock_qty` atualizado só pelo servidor) → Status Comerciais.
- **Auto-sync, `syncRevision` e Navegação (`AuthContext`, `_layout.tsx`):**
  - Disparo automático de `triggerSync()` na transição `NetInfo` (`offline → online`).
  - `syncRevision` compartilhado atualizando `Clientes` e `Produtos` (incluindo label `Última sincronização`) imediatamente após qualquer sincronização.
  - Nova aba **`Pedidos`** e rotas `/create-order` e `/orders/[id]`.
- **Telas e Logout Protegido:**
  - `OrderSyncBadge` e `OrderServerStatusBadge` visualmente distintos.
  - `OrderFormScreen` (criar offline e editar `failed`), `OrdersScreen` (**Meus pedidos** com filtros por `syncStatus`/`serverStatus` e guardas da 07b) e `OrderDetailsScreen`.
  - `SyncScreen` atualizada com **`Sincronizar`** completo e modal de logout com **`Sincronizar antes de sair`** (com fallback se falhar), **`Descartar e sair`** e **`Cancelar`**.

## Validação automatizada

- **Mobile (`npm --prefix apps/mobile test`):** **53/53** (9 suítes com SQLite real `sql.js`) + `typecheck` limpo.
- **API (`dotnet test apps/api/RotaSync.sln`):** **271/271** (inalterada nesta etapa).
- **Web (`npm --prefix apps/web test`):** **55/55** (inalterada nesta etapa).
- **Total no monorepo:** **379/379 testes verdes**.
