# 08 — Pedidos offline e sincronização — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T07`). Cada tarefa tem escopo fechado, contratos exatos, testes Jest (com SQLite real via `sql.js`) e sugestão de commit no padrão Conventional Commits. Não implemente CI, Playwright ou documentação de portfólio (escopo da Etapa 09).

**Objetivo:** Permitir que o vendedor crie pedidos offline no aplicativo móvel (`apps/mobile`) com persistência atômica no SQLite, envie a fila de pedidos `pending` em ordem de criação (manualmente ou ao reconectar a rede) com trava contra execuções paralelas e idempotência por `clientRequestId`, acompanhe estados de envio (`syncStatus`) e status comercial (`serverStatus`) na tela **Meus pedidos** (editando e reenviando pedidos `failed`), atualize catálogo e status comerciais após o lote, respeite as permissões da Etapa 07b (`403` e `409 ORDER_DELETED`) e ofereça **"Sincronizar antes de sair"** no logout com pendências.

**Arquitetura:** Feature-Based + Offline-First + Repository Pattern em `apps/mobile/src/`. A própria tabela `orders` no SQLite representa a fila persistente (sem tabela duplicada de fila). Um orquestrador `SyncEngine` com trava (`SyncLock`) coordena: (1) envio sequencial da fila (`OrderSyncService`), (2) download do snapshot (`CatalogSyncService`) e (3) atualização dos status comerciais via `GET /api/orders` paginado (`OrderStatusSyncService`). A reconexão automática (`NetInfo` `offline → online`) aciona o mesmo `SyncEngine`.

**Stack tecnológica:** Expo SDK 52, Expo Router v4, NativeWind v4 (Slate Navy), `expo-sqlite`, `expo-secure-store`, `@react-native-community/netinfo`, Axios, Jest + `jest-expo` + `@testing-library/react-native` + `sql.js`.

## Restrições Globais

- Código, rotas internas, colunas SQLite, tipos e commits em **inglês**; textos de interface em **português do Brasil**.
- **Sem cores literais nos componentes:** apenas tokens Slate Navy (`tailwind.config.js` / `tokens.ts`).
- **Mesmo `clientRequestId` em todas as tentativas:** gerado como UUID v4 no aparelho ao criar o pedido e preservado integralmente em retries e na edição de pedidos `failed`.
- **Nunca baixar estoque localmente:** o app exibe `stock_qty` vindo exclusivamente do último `GET /api/sync/snapshot` baixado após o lote.
- **Separação estrita de estados:**
  - `syncStatus` (envio local): `'pending' | 'synced' | 'failed'`
  - `serverStatus` (status comercial): `'Pending' | 'Approved' | 'Invoiced' | 'Canceled' | null`
- **Sem FK rígida entre pedidos e catálogo:** preservado da Etapa 07 (`orders`/`order_items` sobrevivem a qualquer atualização do snapshot).
- **Respeito integral às permissões 07b:** `orders.create`, `orders.read`, `customers.read`, `products.read`; `403` durante envio preserva o pedido como `pending` com o mesmo UUID, atualiza sessão e pausa a fila; `409 ORDER_DELETED` marca `failed` com `last_error_code = 'ORDER_DELETED'` e impede reenvio daquela chave.
- **Preservação na reautenticação sem vazamento entre contas:** `401` definitivo preserva `orders`/`order_items` (marcados com `owner_user_id`); login de outra conta limpa o banco local antes de salvar a nova sessão.

---

## 1. Objetivo e Escopo

- **Etapa:** `08 — Pedidos offline e sincronização`
- **Documentos de origem:** `docs/specs/08-mobile-pedidos.md`, `docs/specs/07b-permissoes-vendedor.md`, `docs/specs/referencia.md`, `docs/README.md`, `docs/plans/07-mobile-catalogo/plan.md`.
- **Resultado observável:**
  1. Em modo avião, o vendedor cria um pedido (escolhendo cliente do SQLite, adicionando produtos ativos com quantidades, revisando o total estimado em BRL e observação opcional), fecha e reabre o app e vê todos os dados preservados com `syncStatus = pending`.
  2. Ao tocar em **Sincronizar** ou ao desativar o modo avião (reconexão `NetInfo`), os pedidos `pending` são enviados em ordem de criação (`POST /api/orders`). Respostas `201`/`200` gravam `server_number` e `server_status` e marcam `synced`.
  3. Falha de rede, `5xx`, `401` (após refresh) ou `403` (revogação de `orders.create`) mantêm `pending` e interrompem o lote; erro `4xx` de validação grava mensagem em `failed` e deixa a fila continuar (permitindo editar e reenviar com o mesmo UUID); `409 ORDER_DELETED` exibe aviso e bloqueia reenvio daquela chave.
  4. Após o lote, o app baixa `GET /api/sync/snapshot` (atualizando estoque exibido) e consulta `GET /api/orders` paginado (atualizando status comerciais `Pending`/`Approved`/`Invoiced`/`Canceled` dos pedidos sincronizados).
  5. Tela **Meus pedidos** lista, filtra por status de envio/comercial, exibe badges distintos e permite editar/reenviar pedidos `failed`.
  6. Tentar sair com pedidos `pending` ou `failed` exibe alerta oferecendo **Sincronizar antes de sair** (com fallback se falhar), **Descartar e sair** ou **Cancelar**.
- **Fora do escopo desta etapa:**
  - Edição (`PUT /api/orders/{id}`) ou exclusão (`DELETE /api/orders/{id}`) de pedidos já sincronizados pelo mobile (fluxo web da 07b).
  - CRUD de clientes/produtos no mobile.
  - CI/CD GitHub Actions, Playwright E2E e auditoria final (Etapa 09).

---

## 2. Estado Atual e Pré-requisitos

### Caminhos verificados no repositório
- **API (`apps/api`):**
  - `POST /api/orders` (`OrdersController.cs` + `OrderService.cs`): aceita `{ clientRequestId, customerId, createdAtDevice, notes?, items: [{ productId, quantity }] }`, exige `Perm:orders.create`, retorna `201 Created` na primeira criação e `200 OK` com o mesmo número/pedido em reenvio idempotente por `(SellerId, ClientRequestId)`, e `409 Conflict` (`code: "ORDER_DELETED"`) se a chave pertencer a um pedido logicamente excluído do mesmo vendedor.
  - `GET /api/orders` (`page`, `pageSize` até 100): exige `Perm:orders.read`, filtra automaticamente `SellerId == currentUser.UserId` para `Seller`.
  - `GET /api/sync/snapshot`: devolve `{ customers, products, serverTime }` respeitando permissões `read`.
- **Mobile (`apps/mobile`):**
  - `apps/mobile/src/core/database/migrations/001-initial-schema.ts`: já possui as 5 tabelas (`customers`, `products`, `orders`, `order_items`, `sync_meta`) **sem FK rígida** entre pedidos e catálogo.
  - `apps/mobile/src/core/database/migrations/index.ts`: `SCHEMA_VERSION = 1` com controle em `sync_meta`.
  - `apps/mobile/src/core/database/clear-database.ts`: já possui `countPendingOrFailedOrders(db)`, `clearLocalDatabase(db)`, `clearCustomersTable(db)` e `clearProductsTable(db)`.
  - `apps/mobile/src/core/api/http-client.ts`: single-flight refresh, `onSessionExpired` (não limpa SQLite) e `onForbidden` (`403`).
  - `apps/mobile/src/features/auth/auth-context.tsx` e `session-service.ts`: `can(resource, action)`, `refreshPermissions()`, `logout({ forceDiscardPending })`, isolamento de contas ao logar com `user.id` diferente.
  - `apps/mobile/src/features/sync/catalog-sync-service.ts` e `screens/sync-screen.tsx`: sincronização transacional de catálogo e modal de logout com guarda de pendências (ainda sem o botão **"Sincronizar antes de sair"**).
  - `apps/mobile/src/app/(private)/(tabs)/_layout.tsx`: 3 abas atuais (`Clientes`, `Produtos`, `Sincronização`) — falta adicionar a aba **`Pedidos`** (`orders/index`) e rotas `/create-order` e `/orders/[id]`.
  - **Observação registrada no teste manual da 07b:** a label `Última sincronização` nas abas montadas (`Clientes`, `Produtos`) deve reagir a um contador `syncRevision` no `AuthContext` (ou `useFocusEffect`) para refletir imediatamente a última sincronização sem precisar reiniciar o app.

### Pré-requisitos para começar
1. `make test-all` 100% verde (`356/356`: API `271`, Web `55`, Mobile `30`).
2. `docker compose ps` com `rotasync-db` (healthy) e `rotasync-api` rodando em `http://localhost:5000/health`.

---

## 3. Desenho Técnico

### 3.1. Evolução do Schema SQLite (Migration v2 — preservando dados existentes)

Em `apps/mobile/src/core/database/migrations/002-orders-sync-columns.ts` (`SCHEMA_VERSION = 2`), executar apenas quando `currentVersion < 2`:

```sql
ALTER TABLE orders ADD COLUMN owner_user_id TEXT;
ALTER TABLE orders ADD COLUMN last_error_code TEXT;
ALTER TABLE order_items ADD COLUMN product_sku TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_orders_owner_sync ON orders (owner_user_id, sync_status, created_at_device);
```

- **Preservação de dados existentes:** `ALTER TABLE ... ADD COLUMN` no SQLite é não-destrutivo e mantém todos os registros já gravados em `customers`, `products`, `orders`, `order_items` e `sync_meta`. A migration verifica `PRAGMA table_info` antes de adicionar cada coluna para garantir idempotência absoluta mesmo em cenários de recuperação.
- **`owner_user_id`:** preenchido na criação do pedido com `user.id`; usado na consulta da fila (`WHERE sync_status = 'pending' AND (owner_user_id = ? OR owner_user_id IS NULL)`) para dupla garantia de que pedidos nunca sejam enviados por outra conta.
- **`last_error_code`:** armazena o `code` do `ProblemDetails` (ex.: `'ORDER_DELETED'`) para distinguir erros `4xx` editáveis de uma chave excluída que não pode ser reenviada.
- **`product_sku`:** snapshot leve do SKU junto com `product_name` e `unit_price_snapshot` para exibição offline completa.

### 3.2. Cálculo de Total, UUID e Persistência Atômica (`features/orders/`)

- **Cálculo de exibição (`apps/mobile/src/features/orders/utils/calculate-order-total.ts`):**
  - Trabalha em centavos inteiros (`Math.round(item.unitPriceSnapshot * 100) * item.quantity`) e divide por `100` no retorno, eliminando imprecisão de ponto flutuante (ex.: `2 × 12.50 + 1 × 5.00 === 30.00`).
- **Geração de UUID v4 (`apps/mobile/src/shared/utils/generate-uuid.ts`):**
  - Usa `globalThis.crypto?.randomUUID?.()` quando disponível, com fallback RFC 4122 v4 compatível com Hermes/Jest.
- **Gravação atômica (`OrderRepository`):**
  - `createLocalOrder(input)`: abre `db.withTransactionAsync`, insere a linha em `orders` (`sync_status = 'pending'`, `server_status = null`, `client_request_id = uuid`, `created_at_device = nowIso`, `owner_user_id = userId`, `total = calculateOrderTotal(items)`) e todas as linhas em `order_items` (com `product_name`, `product_sku`, `unit_price_snapshot`, `quantity`, `total`). Qualquer erro faz rollback integral.
  - `updateFailedOrder(orderId, input)`: exige que o pedido esteja em `sync_status = 'failed'` e `last_error_code !== 'ORDER_DELETED'`. Dentro de `db.withTransactionAsync`, substitui `order_items`, recalcula `total`, atualiza `customer_id`/`customer_name`/`notes`, reseta `sync_status = 'pending'`, `last_error = null`, `last_error_code = null` e **preserva o mesmo `client_request_id` e `created_at_device`**!
  - `findAll(filter?)`: filtra por `ownerUserId`, `syncStatus` (`all | pending | synced | failed`) e/ou `serverStatus` (`Pending | Approved | Invoiced | Canceled`), ordenado por `created_at_device DESC`.
  - `findById(orderId)`: retorna pedido + `items`.

### 3.3. Matriz Completa da Fila de Sincronização (`SyncEngine` + `OrderSyncService`)

| Gatilho | Trava (`SyncLock`) | Ordem de envio | Resposta da API (`POST /api/orders`) | Estado persistido no SQLite | Continuidade do lote | Recuperação / Próximo passo |
| --- | --- | --- | --- | --- | --- | --- |
| Botão **Sincronizar**, reconexão `NetInfo` (`offline → online`) ou **Sincronizar antes de sair** | Promise única `activeSyncPromise` (chamadas simultâneas retornam a mesma promise; liberada em `finally`) | `sync_status = 'pending'`, `ORDER BY created_at_device ASC, rowid ASC` | **`201 Created`** ou **`200 OK`** (inclui recuperação após perda de resposta) | `sync_status = 'synced'`, `server_id`, `server_number`, `server_status`, `total` (do servidor), `synced_at`, `last_error = null`, `last_error_code = null` | Continua para o próximo pedido `pending` | Após o lote, roda snapshot + `GET /api/orders` |
| Idem | Idem | Idem | **Erro de rede / timeout / perda de resposta** (`isNetworkError`) | Mantém `sync_status = 'pending'` com o **mesmo `client_request_id`** | **Para o lote** antes do próximo pedido | Tenta novamente na próxima reconexão ou toque; se a API já havia gravado, recebe `200` com o número original |
| Idem | Idem | Idem | **`5xx` (Server Error)** | Mantém `sync_status = 'pending'` com o **mesmo `client_request_id`** | **Para o lote** antes do próximo pedido | Retry no próximo disparo sem duplicar |
| Idem | Idem | Idem | **`401 Unauthorized`** (após falha definitiva de refresh) | Mantém `sync_status = 'pending'` (SQLite intacto; SecureStore limpo) | **Para o lote** e solicita novo login (`onSessionExpired`) | Mesmo vendedor reloga → pedidos preservados e reenviados |
| Idem | Idem | Idem | **`403 Forbidden`** (permissão `orders.create` revogada na 07b) | Mantém `sync_status = 'pending'` com o **mesmo `client_request_id`** | **Atualiza sessão** (`refreshPermissions()`) e **para os envios** | Quando Admin restaurar `orders.create`, próximo sync envia com o mesmo UUID |
| Idem | Idem | Idem | **`409 Conflict` (`code: 'ORDER_DELETED'`)** | `sync_status = 'failed'`, `last_error_code = 'ORDER_DELETED'`, `last_error = 'Este pedido foi excluído e não pode ser reenviado com a mesma chave.'` | **Avança** para o próximo pedido `pending` | UI exibe aviso e bloqueia reenvio com a mesma chave |
| Idem | Idem | Idem | **Outro `4xx` de validação** (`400`, `404`, `422`, outro `409`) | `sync_status = 'failed'`, `last_error = detail/message`, `last_error_code = code` | **Avança** para o próximo pedido `pending` | Vendedor edita na tela **Meus pedidos** e reenvia (`pending`, mesmo UUID) |

### 3.4. Pós-lote (Snapshot + Status Comerciais) e Logout Protegido

- **Orquestração (`SyncEngine.syncAll()`):**
  1. Se `!isOnline`, retorna imediatamente `{ skippedOffline: true }` sem alterar nada.
  2. Se já existe `activeSyncPromise`, retorna a mesma promise (evita execuções simultâneas).
  3. **Fase 1 — Fila de pedidos (`OrderSyncService.processPendingQueue()`):**
     - Verifica `can('orders', 'create')`. Se `false` e há pedidos `pending`, pausa envio com `blockedByPermission = true` (mantendo todos `pending`).
     - Processa pedidos `pending` do `owner_user_id` atual em ordem `created_at_device ASC`.
     - Se interrompido por rede, `5xx` ou `401`, encerra `syncAll()` (não tenta snapshot nem `GET /api/orders` sem rede/sessão).
  4. **Fase 2 — Snapshot de catálogo (`CatalogSyncService.syncCatalog()`):**
     - Baixa `GET /api/sync/snapshot` e atualiza `customers`, `products` (incluindo `stock_qty` real do servidor) e `sync_meta` atomicamente, preservando `orders`/`order_items`.
  5. **Fase 3 — Atualização de status comerciais (`OrderStatusSyncService.syncServerOrders()`):**
     - Executa apenas se `can('orders', 'read')` for `true`.
     - Consulta `GET /api/orders?page=1&pageSize=100` (paginando até trazer todos os pedidos do vendedor).
     - Dentro de `db.withTransactionAsync`, atualiza `server_status`, `server_number`, `total`, `synced_at` de cada pedido local `synced` (casando por `server_id` ou `client_request_id`), e também realiza upsert de pedidos já existentes no servidor (ex.: criados pelo mesmo vendedor na Web!) com `sync_status = 'synced'` e `owner_user_id = currentUser.id`, sem jamais sobrescrever um pedido local `pending` ou `failed`.
  6. Incrementa `syncRevision` no `AuthContext` para que todas as abas (`Clientes`, `Produtos`, `Pedidos`, `Sincronização`) atualizem listas e timestamp `Última sincronização` automaticamente!
- **Auto-sync na reconexão (`SyncProvider` / `AuthContext`):**
  - Observa `useNetwork().isOnline`: quando transita de `false → true` com usuário autenticado, dispara `syncEngine.syncAll()` automaticamente (respeitando `SyncLock`).
- **Logout com pendências (`SyncScreen`):**
  - Ao tocar em **Sair**, se `pendingOrdersCount > 0`, exibe modal com:
    - **`Sincronizar antes de sair`:** desabilitado se `!isOnline`; chama `syncEngine.syncAll()`. Em seguida reavalia `countPendingOrFailedOrders(db)`: se `0`, chama `logout()` e conclui saída limpando SecureStore + SQLite; se `> 0` ou erro, mantém modal aberto exibindo a falha e permitindo **`Descartar e sair`** ou **`Cancelar`**.
    - **`Descartar e sair`:** chama `logout({ forceDiscardPending: true })` (confirmação explícita).
    - **`Cancelar`:** fecha modal preservando sessão e pedidos.

### 3.5. Validação de Idempotência com a API Real (Perda de Resposta)

- Além dos testes Jest de `OrderSyncService` simulando perda de resposta (`network error` na 1ª tentativa após servidor gravar → `200 OK` na 2ª tentativa recuperando o número original), incluir no roteiro de validação final um teste contra a API real (`POST /api/orders` + simulação de timeout/perda de resposta com mesmo `clientRequestId` confirmando `201` → `200`, mesmo `number` e apenas 1 pedido em `GET /api/orders`).

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Evolução do Schema SQLite (Migration v2) e Repositório de Pedidos (`apps/mobile`)

#### [ ] T01: Criar migration `002-orders-sync-columns.ts`, `generateUuidV4`, `calculateOrderTotal` e `OrderRepository` com gravação atômica + testes Jest
- **Dependências:** Etapas 01–07b concluídas.
- **Arquivos a criar/alterar:**
  - Criar: `apps/mobile/src/core/database/migrations/002-orders-sync-columns.ts` (adiciona `owner_user_id`, `last_error_code` em `orders`, `product_sku` em `order_items` e índice `idx_orders_owner_sync`, preservando dados existentes)
  - Alterar: `apps/mobile/src/core/database/migrations/index.ts` (`SCHEMA_VERSION = 2`, executar v1 e v2 em ordem idempotente)
  - Criar: `apps/mobile/src/shared/utils/generate-uuid.ts` (`generateUuidV4()`)
  - Criar: `apps/mobile/src/features/orders/types.ts` (`OrderSyncStatus`, `OrderServerStatus`, `LocalOrderItem`, `LocalOrder`, `CreateLocalOrderInput`, `UpdateFailedOrderInput`, `ServerOrderDto`, `ServerPagedOrdersResponse`)
  - Criar: `apps/mobile/src/features/orders/utils/calculate-order-total.ts` (`calculateOrderTotal` em centavos inteiros)
  - Criar: `apps/mobile/src/features/orders/order-repository.ts` (`createLocalOrder`, `updateFailedOrder`, `findAll`, `findById`, `findPendingInOrder`, `markAsSynced`, `markAsFailed`, `upsertServerOrders`)
  - Criar: `apps/mobile/src/testing/order-repository.test.ts` (testa migration v1→v2 preservando dados existentes, `calculateOrderTotal` com `2 × 12.50 + 1 × 5.00 = 30.00`, gravação atômica pedido+itens com rollback em falha, preservação de `clientRequestId` e `createdAtDevice` em `updateFailedOrder`, bloqueio de edição quando `last_error_code = 'ORDER_DELETED'`, filtros por `syncStatus`/`serverStatus` e isolamento por `owner_user_id`)
- **Verificação:** `npm.cmd --prefix apps/mobile test -- order-repository database-migrations` e `typecheck`.
- **Commit sugerido:** `feat(mobile): add SQLite migration v2, total calculation, and atomic OrderRepository`

---

### Entrega 2 — API de Pedidos, Fila Sequencial (`OrderSyncService`), Status Sync e `SyncEngine` (`apps/mobile`)

#### [ ] T02: Implementar `orders-api`, `OrderSyncService`, `OrderStatusSyncService` e `SyncEngine` (com trava, pós-lote e reações `401`/`403`/`409`/`5xx`/`4xx`/rede) + testes Jest
- **Dependências:** `T01`
- **Arquivos a criar:**
  - `apps/mobile/src/features/orders/orders-api.ts` (`submitOrder(payload)` → `POST /orders` retornando `{ status, order }`, `fetchSellerOrders(page, pageSize)` → `GET /orders`)
  - `apps/mobile/src/features/sync/order-sync-service.ts` (`OrderSyncService`: envia pedidos `pending` em ordem `created_at_device ASC`, trata `200`/`201`, rede/`5xx`, `401`, `403` + `refreshPermissions`, `409 ORDER_DELETED`, outros `4xx`)
  - `apps/mobile/src/features/sync/order-status-sync-service.ts` (`OrderStatusSyncService`: pagina `GET /orders` e atualiza `server_status`/`server_number`/`total` no SQLite sem sobrescrever `pending`/`failed`)
  - `apps/mobile/src/features/sync/sync-engine.ts` (`SyncEngine`: trava single-flight `activeSyncPromise` com liberação em `finally`, executa Fila → Snapshot → Status Comerciais, retorna `SyncAllResult`)
  - `apps/mobile/src/testing/sync-engine.test.ts` (testa todos os cenários da tabela 3.3 com SQLite real `sql.js`: envio em ordem `201` e `200`, perda de resposta + retry recuperando número original, rede/`5xx` parando o lote mantendo `pending`, trava evitando execuções paralelas, `401` parando fila mantendo `pending`, `403` chamando `refreshPermissions` e mantendo `pending` com mesmo UUID até retomar, `409 ORDER_DELETED` marcando `failed` não-reenviável e avançando fila, `4xx` de validação gravando mensagem e avançando fila, edição + reenvio concluindo pedido, pós-lote atualizando catálogo + `serverStatus` sem baixar saldo localmente)
- **Verificação:** `npm.cmd --prefix apps/mobile test -- sync-engine` e `typecheck`.
- **Commit sugerido:** `feat(mobile): add OrderSyncService, OrderStatusSyncService, and locked SyncEngine`

---

### Entrega 3 — Integração no `AuthContext`, Auto-Sync na Reconexão e Navegação Expo Router (`apps/mobile`)

#### [ ] T03: Integrar `SyncEngine`, `syncRevision`, auto-sync em reconexão `NetInfo` (`offline → online`) no `AuthContext` e adicionar aba **Pedidos** e rotas de pedido no Expo Router
- **Dependências:** `T02`
- **Arquivos a alterar/criar:**
  - Alterar: `apps/mobile/src/features/auth/auth-context.tsx` (instanciar `SyncEngine`, expor `syncEngine`, `syncRevision`, `isSyncing`, `triggerSync()`, disparar `triggerSync()` automaticamente na transição `isOnline: false → true`, e incrementar `syncRevision` após cada sync/alteração de pedido)
  - Alterar: `apps/mobile/src/features/customers/screens/customers-screen.tsx` e `apps/mobile/src/features/products/screens/products-screen.tsx` (passar `syncRevision` no `useEffect` para recarregar lista e timestamp `Última sincronização` automaticamente após sync!)
  - Alterar: `apps/mobile/src/app/(private)/(tabs)/_layout.tsx` (adicionar aba **`Pedidos`** com ícone `ClipboardList` de `lucide-react-native`)
  - Criar wrappers finos de rota (depois que T04 criar as telas, ou criar junto com T04): `apps/mobile/src/app/(private)/(tabs)/orders/index.tsx`, `apps/mobile/src/app/(private)/create-order.tsx`, `apps/mobile/src/app/(private)/orders/[id].tsx`
- **Verificação:** `npm.cmd --prefix apps/mobile run typecheck` e `npm.cmd --prefix apps/mobile test`.
- **Commit sugerido:** `feat(mobile): wire SyncEngine auto-sync on reconnect and syncRevision in AuthContext`

---

### Entrega 4 — Telas: Novo Pedido / Editar `failed`, Meus Pedidos e Logout com "Sincronizar antes de sair" (`apps/mobile`)

#### [ ] T04: Implementar `OrderFormScreen` (criar offline e editar `failed`), `OrdersScreen` (**Meus pedidos** com filtros e badges), `OrderDetailsScreen` e evoluir `SyncScreen` com **"Sincronizar antes de sair"** + testes de tela
- **Dependências:** `T03`
- **Arquivos a criar/alterar:**
  - Criar: `apps/mobile/src/features/orders/components/order-badges.tsx` (`OrderSyncBadge` para `pending`/`synced`/`failed` + `OrderServerStatusBadge` para `Pending`/`Approved`/`Invoiced`/`Canceled`)
  - Criar: `apps/mobile/src/features/orders/screens/order-form-screen.tsx` (escolher cliente do SQLite com busca, adicionar/remover produtos ativos do SQLite com busca, ajustar quantidades `>= 1`, exibir **Total estimado** via `calculateOrderTotal`, observação opcional até 500 chars; modo criação salva via `createLocalOrder`; modo edição para `failed` pré-carrega itens/cliente/observação e salva via `updateFailedOrder` preservando `clientRequestId`; bloqueia criação se faltar `orders.create`/`customers.read`/`products.read`)
  - Criar: `apps/mobile/src/features/orders/screens/orders-screen.tsx` (**Meus pedidos**: respeita `can('orders', 'read')`, botão **Novo pedido** condicional a `can('orders', 'create') && can('customers', 'read') && can('products', 'read')`, chips de filtro por `syncStatus` (`Todos`, `Pendentes`, `Sincronizados`, `Com falha`) e por `serverStatus`, badges distintos, aviso de erro em `failed`, ação **Editar e reenviar** para `failed` editáveis e aviso de chave excluída para `ORDER_DELETED`, puxar para sincronizar)
  - Criar: `apps/mobile/src/features/orders/screens/order-details-screen.tsx` (exibe cliente, itens com `product_sku`/`unit_price_snapshot`/subtotal, total, observação, `clientRequestId` resumido, `createdAtDevice`, badges `syncStatus` + `serverStatus`, `lastError` e botão **Editar e reenviar** quando `failed` e não `ORDER_DELETED`)
  - Criar wrappers Expo Router:
    - `apps/mobile/src/app/(private)/(tabs)/orders/index.tsx`
    - `apps/mobile/src/app/(private)/create-order.tsx`
    - `apps/mobile/src/app/(private)/orders/[id].tsx`
  - Alterar: `apps/mobile/src/features/sync/screens/sync-screen.tsx` (trocar botão **Sincronizar catálogo** por **Sincronizar** usando `triggerSync()` que executa fila + snapshot + status comerciais com resumo detalhado; no modal de logout com pendências, adicionar botão **`Sincronizar antes de sair`** com tratamento de falha mantendo opção **`Descartar e sair`** e **`Cancelar`**)
  - Criar: `apps/mobile/src/testing/orders-screens.test.tsx` (testa criação offline com total `R$ 30,00`, exibição e filtro em **Meus pedidos** com badges distintos, edição e reenvio de pedido `failed`, comportamento quando `orders.create` ou `orders.read` está revogado, e modal de logout com **`Sincronizar antes de sair`** sucesso + falha + **`Descartar e sair`**)
  - Atualizar `apps/mobile/src/testing/screens.test.tsx` para o novo `AuthContext` (`syncEngine`, `syncRevision`, `triggerSync`).
- **Verificação:** `npm.cmd --prefix apps/mobile test` e `npm.cmd --prefix apps/mobile run typecheck`.
- **Commit sugerido:** `feat(mobile): add offline order form, My Orders screen, and sync-before-logout modal`

---

### Entrega 5 — Validação Completa, Teste de Idempotência Real e Documentação da Etapa 08

#### [ ] T05: Validar `make test-all`, `expo export --platform android`, testar idempotência contra a API real e criar `summary.md` e `manual-tests.md`
- **Dependências:** `T01`–`T04`
- **Arquivos a criar:**
  - `docs/plans/08-mobile-pedidos/summary.md`
  - `docs/plans/08-mobile-pedidos/manual-tests.md`
- **Verificação:**
  1. `make test-all` (API + Web + Mobile 100% verdes).
  2. `npm.cmd --prefix apps/mobile run typecheck`.
  3. `npx.cmd expo export --platform android --output-dir .expo-check` (limpar `.expo-check` após).
  4. Teste real de idempotência contra `http://localhost:5000/api/orders` (enviar pedido com `clientRequestId`, repetir mesma chave simulando perda de resposta, confirmar `201` → `200`, mesmo `number` e apenas 1 registro).
- **Commit sugerido:** `docs(mobile): add Stage 08 summary and manual test checklist`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`08-mobile-pedidos.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| **E01** | Fluxo novo pedido: cliente, itens+qtd, total exibição, observação, nasce no SQLite com UUID, `createdAtDevice`, `syncStatus`, `serverStatus`, snapshot nomes/preços | `T01`, `T04` | `order-repository.test.ts`, `orders-screens.test.tsx` | Pedido + itens gravados com `pending`, UUID, data e snapshots |
| **E02** | Persistir pedido e itens juntos; mesmo `clientRequestId` em todas tentativas; distinguir `syncStatus` de `serverStatus` | `T01`, `T02`, `T04` | `order-repository.test.ts`, `sync-engine.test.ts` | Transação atômica; UUID preservado; badges distintos |
| **E03** | Fila com trava, gatilho botão + reconexão, ordem de criação, `200`/`201`→`synced`, rede/`5xx`→`pending`+para, `401`→`pending`+relogin, `4xx`→`failed`+avança | `T02`, `T03` | `sync-engine.test.ts` | Todos os ramos da tabela 3.3 verdes com `sql.js` |
| **E04** | Tela **Meus pedidos** com filtros e badges; editar/reenviar `failed`; alerta logout com sincronizar antes ou descartar | `T04` | `orders-screens.test.tsx` | Filtros, edição `failed`, modal de logout testados |
| **E05** | Pós-lote baixa snapshot (atualiza estoque) e consulta `GET /api/orders` paginado (atualiza status comercial) | `T02`, `T03` | `sync-engine.test.ts` | Estoque atualizado só via snapshot; `serverStatus` atualizado |
| **E06** | Permissões 07b (`orders.create`/`orders.read`); `403` atualiza sessão, preserva fila e pausa envio; `409 ORDER_DELETED` avisa e interrompe tentativas daquele pedido | `T02`, `T04` | `sync-engine.test.ts`, `orders-screens.test.tsx` | Pedido `pending` mantido com mesmo UUID após `403`; `ORDER_DELETED` bloqueado |
| **CA01** | Salvar em modo avião e reabrir preserva itens, observação, UUID, data e `pending`; `2 × R$ 12,50 + 1 × R$ 5,00 = R$ 30,00` | `T01`, `T04` | `order-repository.test.ts`, `orders-screens.test.tsx` + emulador | Cálculo exato `R$ 30,00` e persistência intacta |
| **CA02** | Botão e reconexão iniciam envio em ordem; `201` e `200` gravam número e marcam `synced` | `T02`, `T03` | `sync-engine.test.ts` | Ordem FIFO validada; `server_number` + `synced` |
| **CA03** | Rede ou `5xx` mantém `pending` e interrompe lote; execuções simultâneas evitadas | `T02` | `sync-engine.test.ts` | 2º pedido não é enviado; `SyncLock` coalesces chamadas paralelas |
| **CA04** | `4xx` de validação grava mensagem em `failed` e deixa fila avançar; corrigir e reenviar conclui | `T01`, `T02`, `T04` | `sync-engine.test.ts`, `orders-screens.test.tsx` | 2º pedido sincroniza; edição mantém UUID e conclui |
| **CA05** | Após perda da resposta, repetir mesma chave recupera número original e API mantém 1 pedido | `T02`, `T05` | `sync-engine.test.ts` + teste contra API real | `201` → `200` com mesmo número e 1 registro na API |
| **CA06** | **Meus pedidos** filtra e exibe estados + status comercial atualizado; snapshot atualiza catálogo sem baixar saldo localmente | `T02`, `T04` | `sync-engine.test.ts`, `orders-screens.test.tsx` | Badges corretos e `stock_qty` alterado apenas pelo snapshot |
| **CA07** | Revogar criação bloqueia envio, preserva dados e retoma com mesmo UUID após concessão; testar revogação de consulta | `T02`, `T04` | `sync-engine.test.ts`, `orders-screens.test.tsx` | `403` pausa fila mantendo `pending`; `orders.read` oculta listagem |
| **CA08** | Logout com `pending`/`failed` exibe alerta permitindo sincronizar antes ou descartar explicitamente | `T04` | `orders-screens.test.tsx` | Fluxos sincronizar (sucesso/falha), descartar e cancelar verdes |

---

## 6. Validação Final

Execute na ordem a partir da raiz `c:\Workspaces\RotaSync`:

1. **Regressão API (`apps/api`):**
   - `dotnet test apps/api/RotaSync.sln` → `271/271` passando.
2. **Regressão Web (`apps/web`):**
   - `npm.cmd --prefix apps/web test` → `55/55` passando.
3. **Typecheck e Testes Mobile (`apps/mobile`, disponível após `T01`–`T04`):**
   - `npm.cmd --prefix apps/mobile run typecheck` → exit `0`.
   - `npm.cmd --prefix apps/mobile test` → todas as suítes (incluindo `order-repository`, `sync-engine`, `orders-screens`) 100% verdes.
4. **Suíte unificada (raiz):**
   - `make test-all` → API + Web + Mobile 100% verdes.
5. **Verificação de bundle Android (disponível após `T04`):**
   - `Push-Location apps\mobile; npx.cmd expo export --platform android --output-dir .expo-check` → bundle gerado sem erros (remover `.expo-check` em seguida).
6. **Validação no emulador Android (`Medium Phone API 36.0` + Docker Compose ativo):**
   - Ativar modo avião → criar pedido com `2 × R$ 12,50 + 1 × R$ 5,00` (ou produtos do seed) → fechar/reabrir app → confirmar preservado como `Pendente de envio`.
   - Desativar modo avião → confirmar auto-sync enviando o pedido → conferir número `#10xx`, status `Sincronizado` / `Pendente` no app e o mesmo pedido aparecendo no painel Web (`http://localhost:3000/orders`).
   - Aprovar o pedido no painel Web como Admin → sincronizar no app → confirmar status comercial atualizado para **`Aprovado`** em **Meus pedidos** e estoque atualizado em **Produtos**.

### Checklist de conclusão
- [ ] `T01`–`T05` implementadas e commitadas em Conventional Commits.
- [ ] `make test-all` 100% verde (API + Web + Mobile).
- [ ] Bundle Android (`expo export`) gerado sem erros.
- [ ] Idempotência validada contra a API real e fluxo offline→online validado no emulador Android.

### Bloqueios / atenção
- **Validação física em modo avião no emulador:** depende do emulador `Medium Phone API 36.0` aberto com Expo Go + API Docker ativa; toda a lógica da fila, trava, rollback, permissões e telas fica 100% coberta automaticamente no Jest com `sql.js`.
