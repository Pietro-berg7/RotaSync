# 07 — Login e catálogo offline no app — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 07](../../specs/07-mobile-catalogo.md) · [Plano](plan.md) · [Testes manuais](manual-tests.md)

## O que foi entregue

- **Scaffold Expo SDK 52 + Expo Router + NativeWind v4 (`apps/mobile/`):**
  - `app.config.ts`, `babel.config.js`, `metro.config.js`, `tailwind.config.js` (tokens **Slate Navy** espelhados de `apps/web/src/index.css`), `global.css`, `tsconfig.json`, `jest.config.js`, `.env.example` e `README.md`.
  - Variável `EXPO_PUBLIC_API_URL` com fallback `http://10.0.2.2:5000` (emulador Android) e documentação para iOS (`localhost`) e aparelho físico (`<IP-DA-MAQUINA>`).
  - Alvos **`make mobile`**, **`make mobile-android`** e inclusão da suíte mobile em **`make test-all`** no `Makefile`.
- **SQLite local e migrations (`src/core/database/`):**
  - 5 tabelas criadas em `001-initial-schema.ts`: `customers`, `products`, `orders`, `order_items` e `sync_meta` (**sem `FOREIGN KEY` rígida** entre pedidos e catálogo).
  - `runMigrations` idempotente, `clearLocalDatabase` transacional e `countPendingOrFailedOrders` preparado para a Etapa 08.
  - Harness de testes reais em memória com `sql.js/dist/sql-asm.js` (`src/testing/in-memory-sqlite.ts`), suportando `BEGIN`/`COMMIT`/`ROLLBACK` e injeção de falha no meio da transação.
- **Autenticação, SecureStore e refresh single-flight (`src/core/storage/`, `src/core/api/`, `src/features/auth/`):**
  - Tokens (`accessToken`, `refreshToken`) e identidade `user` persistidos no `expo-secure-store` (suporta reabrir o app offline).
  - `httpClient` com `activeRefreshPromise` compartilhado (múltiplos `401` simultâneos disparam apenas **1** `POST /api/auth/refresh`).
  - Distinção clara: erro de rede preserva sessão offline; `401`/`403` definitivo no refresh limpa tokens e redireciona para login **sem apagar pedidos pendentes**; logout voluntário verifica pendências (`pending`/`failed`) antes de limpar SecureStore e SQLite.
- **Catálogo offline e sincronização transacional (`src/features/customers/`, `src/features/products/`, `src/features/sync/`):**
  - `CustomerRepository` e `ProductRepository` consultando **exclusivamente SQLite** (busca por nome, CPF/CNPJ, cidade, SKU).
  - `CatalogSyncService` consome `GET /api/sync/snapshot` fora da transação, substitui `customers` e `products` dentro de uma única transação SQLite (preservando `orders`/`order_items`), e grava `serverTime` em `sync_meta` somente ao concluir.
- **UI Kit Slate Navy, Providers e Telas:**
  - `Button`, `Input`, `Badge`, `Card`, `EmptyState`, `OfflineBanner`, `NetworkStatusBadge`.
  - `DatabaseProvider`, `NetworkProvider` (`NetInfo`), `AuthProvider`, `AppProvider` e navegação Expo Router em abas (`Clientes`, `Produtos`, `Sincronização`).
  - `LoginScreen` (com botões de acesso rápido de teste), `CustomersScreen`, `ProductsScreen` e `SyncScreen` (com modal de confirmação de logout quando há pendências).

## Validação automatizada

- **`make test-all`:** **264/264 testes verdes**
  - API (`dotnet test apps/api/RotaSync.sln`): `203/203` (`Domain` 62, `Application` 66, `Architecture` 3, `Infrastructure` 14, `Api` 58)
  - Web (`npm --prefix apps/web test`): `37/37`
  - Mobile (`npm --prefix apps/mobile test`): `24/24` (5 suítes Jest com SQLite real via `sql.js`)
- **`npm --prefix apps/mobile run typecheck`:** exit `0` (`tsc --noEmit`).
- **Dependência transitiva corrigida:** `query-string@^7.1.3` adicionado em `apps/mobile/package.json` após validação de bundle `expo export --platform android`.
