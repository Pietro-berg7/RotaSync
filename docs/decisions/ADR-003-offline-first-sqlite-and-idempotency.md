# ADR-003: Persistência offline-first com SQLite e idempotência de pedidos

- **Status:** Aceito
- **Data:** 2026-12-22
- **Escopo:** `apps/mobile` (`core/database`, `features/sync`) e `apps/api` (`orders`)

## Contexto

Vendedores em campo precisam consultar clientes e produtos e registrar pedidos mesmo sem conectividade (modo avião ou sinal instável). Quando a conexão retorna, o app deve:

1. Enviar os pedidos criados offline sem gerar duplicatas em caso de *retry*, timeout ou clique repetido.
2. Atualizar o catálogo local (`customers` e `products`, incluindo `stock_qty`) de forma atômica, sem quebrar pedidos já salvos localmente.
3. Impedir que duas rotinas de sincronização (manual e automática na reconexão) corram em paralelo e criem estados inconsistentes.
4. Tratar corretamente o caso em que um pedido enviado anteriormente foi excluído logicamente no servidor (*soft delete*).

## Decisão

1. **Banco local Expo SQLite com 5 tabelas e sem FKs rígidas de pedidos para o catálogo:**
   - Tabelas: `customers`, `products`, `orders`, `order_items` e `sync_meta` (`001-initial-schema.ts`).
   - `orders` e `order_items` **não** possuem `FOREIGN KEY` rígida para `customers`/`products` e armazenam *snapshots* textuais/numéricos (`customer_name`, `product_name`, `unit_price_snapshot`). Isso permite substituir todo o catálogo durante a sincronização mesmo que um cliente ou produto tenha sido desativado ou removido do snapshot.
2. **Troca transacional do snapshot com marca d'água ao final:**
   - Em `CatalogSyncService`, o download de `GET /api/sync/snapshot` e a validação do contrato ocorrem **fora** da transação SQLite.
   - Somente após validação, uma única transação (`withTransactionAsync`) executa `DELETE` + `INSERT` em `customers` e `products`, atualizando `sync_meta` (`serverTime`) **por último** — se algo falhar, o catálogo anterior permanece intacto.
3. **Fila FIFO com trava *single-flight*:**
   - `SyncEngine.syncAll()` executa três fases em ordem: (1) fila de pedidos `Pending` em ordem FIFO, (2) snapshot de catálogo e (3) status comercial dos pedidos no servidor.
   - A trava *in-memory* (`activeSync` em `SyncEngine` e `CatalogSyncService`) garante que chamadas concorrentes (auto-sync no retorno da rede + toque manual) compartilhem a mesma promise em vez de disparar requisições duplicadas.
4. **Idempotência composta no PostgreSQL sem filtro parcial:**
   - Cada pedido mobile gera um UUID local (`client_request_id`, `UNIQUE` no SQLite).
   - No PostgreSQL (`OrderConfiguration.cs`), o índice único composto `ux_orders_seller_client_request` em `(SellerId, ClientRequestId)` é criado **sem filtro parcial** (`IsDeleted = false`), de modo que chaves de pedidos excluídos continuem reservadas.
   - Assim, reenvios de um pedido ativo retornam o pedido existente (`200 OK`) sem duplicar, enquanto o reenvio de uma chave pertencente a um pedido excluído logicamente retorna `409 Conflict` (`ORDER_DELETED`).

## Alternativas consideradas

1. **Foreign Keys rígidas no SQLite (`ON DELETE RESTRICT/CASCADE`):** impediria limpar e recarregar o catálogo sem apagar pedidos offline ou exigir *upsert* complexo com tombstone.
2. **Índice único parcial `WHERE "IsDeleted" = false` no PostgreSQL:** permitiria que um *retry* tardio de um pedido recém-excluído no painel Web recriasse silenciosamente o mesmo pedido.
3. **Sync incremental com deltas (`updatedSince`):** reduziria tráfego em catálogos gigantes, mas exigiria tombstones para exclusões e maior complexidade para tratar mudanças de permissão do vendedor.

## Consequências

- **Positivas:**
  - App permanece utilizável sem internet e tolera falhas parciais de rede sem corromper o catálogo.
  - Garantias fortes contra duplicidade e contra "ressurreição" de pedidos excluídos (`409 ORDER_DELETED`).
  - Preços e nomes exibidos nos pedidos locais preservam o momento da venda (`unit_price_snapshot`).
- **Negativas / Trade-offs:**
  - O snapshot completo trafega todos os clientes e produtos ativos a cada sync (adequado ao porte atual; pode evoluir para sync incremental por cursor quando o catálogo crescer).
  - A trava *single-flight* protege apenas contra concorrência dentro da mesma instância do app em memória (a proteção real contra duplicidade é o índice único no servidor).

## Atualização (Etapa 10 — Hardening)

O proprietário dos dados locais (`local_data_owner_id` e `local_data_owner_email`) agora é persistido em `sync_meta` independentemente dos tokens do `SecureStore`. Após expiração (`401`), a mesma conta recupera suas pendências; outra conta recebe alerta explícito (`account_conflict`) antes de qualquer descarte (inclusive em bases legadas sem dono conhecido). Um contador monotônico `sessionEpoch` em `http-client`, `SessionService` (`saveUser` sem regravar tokens) e `SyncEngine` descarta respostas atrasadas de sessões antigas.
