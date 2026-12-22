# 07 — Login e catálogo offline no app — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T07`). Cada tarefa tem escopo fechado, contratos exatos, testes automatizados em Jest e sugestão de commit no padrão Conventional Commits. Não antecipe a fila de envio de pedidos nem a criação de pedidos (escopo da Etapa 08).

**Objetivo:** Criar o aplicativo móvel Expo (`apps/mobile`) com Expo Router, NativeWind (tema claro Slate Navy com os mesmos tokens da web), autenticação com tokens no `expo-secure-store` e refresh compartilhado, banco SQLite local com as 5 tabelas preparadas para a Etapa 08, sincronização transacional de `GET /api/sync/snapshot`, consulta 100% offline de clientes e produtos com indicador de rede (`NetInfo`) e alvo `make mobile` no `Makefile`.

**Arquitetura:** Feature-Based Architecture + Offline-First + Repository Pattern em `apps/mobile/src/` (`app/`, `core/`, `features/`, `shared/`, `providers/`, `theme/`). As telas de clientes e produtos leem exclusivamente dos repositórios SQLite (nunca chamam HTTP diretamente), enquanto `CatalogSyncService` consome `GET /api/sync/snapshot` e substitui `customers` e `products` dentro de uma única transação SQLite sem `FOREIGN KEY` rígida a partir de `orders`/`order_items`.

**Stack tecnológica:** Expo (React Native + TypeScript), Expo Router, NativeWind v4 + Tailwind CSS (`apps/mobile/tailwind.config.js`), `expo-sqlite`, `expo-secure-store`, `@react-native-community/netinfo`, Axios, React Hook Form + Zod, Jest + `jest-expo` + `@testing-library/react-native` + `sql.js` (SQLite real in-memory nos testes Jest).

## Restrições Globais

- Código, rotas internas, tabelas, colunas, classes e commits em **inglês**; textos exibidos na interface em **português do Brasil**.
- **Tokens Slate Navy obrigatórios em `apps/mobile/tailwind.config.js`** com os mesmos nomes e valores hexadecimais de `apps/web/src/index.css` (sem cores literais nos componentes).
- **Variável de ambiente:** `EXPO_PUBLIC_API_URL` (documentada em `apps/mobile/.env.example` e `apps/mobile/README.md` com `http://10.0.2.2:5000` para emulador Android, `http://localhost:5000` para simulador iOS e `http://<IP-DA-MAQUINA>:5000` para aparelho físico).
- **SQLite sem FK rígida entre pedidos e catálogo:** `orders` e `order_items` não possuem `FOREIGN KEY` apontando para `customers` ou `products`, garantindo que a troca transacional do snapshot nunca falhe nem apague pedidos locais.
- **`sync_meta` atômico:** atualizar `last_catalog_sync_at` com `serverTime` **apenas ao concluir a transação** do snapshot; qualquer erro no meio faz rollback completo preservando catálogo e data anteriores.
- **Offline-first estrito:** listas e busca de clientes e produtos consultam **somente SQLite** (zero chamadas HTTP ao abrir ou buscar).
- **Sem antecipação da Etapa 08:** criar as tabelas `orders` e `order_items` e a verificação de pendências (`pending`/`failed`) no logout, mas **não** implementar criação de pedidos, carrinho ou fila de envio (`POST /api/orders`).
- **Windows:** ao rodar comandos Node/npm no PowerShell, usar `npm.cmd` / `npx.cmd` (ou Git Bash) e `npm install --legacy-peer-deps` se necessário.

---

## 1. Objetivo e Escopo

- **Etapa:** `07 — Login e catálogo offline no app`
- **Documentos de origem:** `docs/specs/07-mobile-catalogo.md`, `docs/specs/referencia.md`, `docs/README.md`, `docs/specs/08-mobile-pedidos.md` (apenas para alinhamento de schema SQLite e contrato de logout com pendências).
- **Resultado observável:**
  1. Um vendedor inicia o app com `make mobile`, faz login usando `POST /api/auth/login` (tokens persistidos no `expo-secure-store`) e vê o indicador de conectividade (`Online` / `Offline`).
  2. Na tela de **Sincronização**, toca em **Sincronizar catálogo** → `GET /api/sync/snapshot` grava 30 clientes, 38 produtos ativos e `serverTime` em `sync_meta` dentro de uma única transação SQLite.
  3. Em modo avião (ou sem rede), navega para **Clientes** e **Produtos**, pesquisa por nome/documento/SKU e consulta todos os registros **sem nenhuma requisição HTTP**.
  4. Ao fazer logout, os tokens são removidos do SecureStore e o banco local é limpo — exibindo alerta de confirmação prévia caso existam pedidos locais com status `pending` ou `failed`.
  5. `make test-all` executa API + Web + Mobile (Jest) com 100% de aprovação.
- **Fora do escopo desta etapa:**
  - Criação de pedidos offline, carrinho, fila de envio, retry automático e tela `Meus pedidos` (Etapa 08).
  - Sync incremental/delta, edição de clientes/produtos no mobile, push notifications e testes E2E Maestro/Playwright (Etapa 09).

---

## 2. Estado Atual e Pré-requisitos

### Verificado no repositório
- **API (`apps/api`):**
  - Autenticação pronta (Etapa 02):
    - `POST /api/auth/login` → `{ email, password, deviceName? }` → `200 OK` `{ accessToken, refreshToken, expiresIn, user: { id, name, email, role } }`
    - `POST /api/auth/refresh` → `{ refreshToken, deviceName? }` → `200 OK` `{ accessToken, refreshToken, expiresIn, user }` (rotação atômica + detecção de reuso por `FamilyId`)
    - `POST /api/auth/logout` → `{ refreshToken }` → `204 No Content` (público, tolerante a access token expirado)
    - `GET /api/auth/me` → `200 OK` `{ id, name, email, role }`
  - Snapshot pronto (Etapa 03):
    - `GET /api/sync/snapshot` (`Admin` ou `Seller`) → `200 OK`:
      ```json
      {
        "customers": [
          { "id": "uuid", "name": "string", "document": "string", "email": "string|null", "phone": "string|null", "city": "string|null", "state": "string|null", "createdAt": "iso", "updatedAt": "iso" }
        ],
        "products": [
          { "id": "uuid", "sku": "string", "name": "string", "price": 12.50, "stockQty": 100, "isActive": true, "createdAt": "iso", "updatedAt": "iso", "version": 0 }
        ],
        "serverTime": "2026-12-22T15:00:00Z"
      }
      ```
  - Seed ativo: `seller@rotasync.dev` / `Seller@123` (`Seller`), `admin@rotasync.dev` / `Admin@123` (`Admin`), 30 clientes, 40 produtos (38 ativos no snapshot).
- **Web (`apps/web`):**
  - Tokens Slate Navy em `apps/web/src/index.css` (`bg`, `surface`, `border`, `text`, `muted`, `primary`, `primary-hover`, `on-primary`, `success`, `warning`, `info`, `danger`).
  - Referência de interceptor single-flight em `apps/web/src/shared/api/http-client.ts`.
- **Mobile (`apps/mobile`):**
  - Atualmente contém apenas `.gitkeep`. Todo o projeto Expo será criado do zero nesta etapa.
- **Raiz (`Makefile`):**
  - Possui `help`, `setup`, `up`, `down`, `logs`, `migrate`, `seed`, `test`, `test-all`, `web`, `reset`.
  - **Lacuna a cobrir nesta etapa:** adicionar alvos `mobile` (e `mobile-android`) e incluir `npm --prefix apps/mobile test` em `test-all`.

### Como verificar antes de começar a implementação
1. `docker compose ps` → `rotasync-db` (healthy) e `rotasync-api` rodando em `http://localhost:5000/health` (`200 Healthy`).
2. `node -v` → Node 22+ disponível.
3. `dotnet test apps/api/RotaSync.sln` → `203/203` passando; `npm.cmd --prefix apps/web test` → `37/37` passando.

---

## 3. Desenho Técnico

### 3.1. Estrutura de pastas (`apps/mobile/`)

```text
apps/mobile/
├── app.config.ts
├── babel.config.js
├── metro.config.js
├── tailwind.config.js
├── global.css
├── nativewind-env.d.ts
├── tsconfig.json
├── jest.config.js
├── package.json
├── .env.example
├── README.md
└── src/
    ├── app/                              # Rotas Expo Router (finas, sem regra de negócio)
    │   ├── _layout.tsx                   # AppProvider + Stack raiz + redirecionamento por sessão
    │   ├── index.tsx                     # Redirect para /(auth)/login ou /(private)/(tabs)/customers
    │   ├── (auth)/
    │   │   ├── _layout.tsx
    │   │   └── login.tsx
    │   └── (private)/
    │       ├── _layout.tsx               # Guard autenticado + OfflineBanner global
    │       └── (tabs)/
    │           ├── _layout.tsx           # Bottom tabs: Clientes, Produtos, Sincronização
    │           ├── customers/index.tsx
    │           ├── products/index.tsx
    │           └── sync/index.tsx
    ├── core/
    │   ├── config/env.ts                 # Lê EXPO_PUBLIC_API_URL (fallback http://10.0.2.2:5000)
    │   ├── storage/secure-storage.ts     # Wrapper sobre expo-secure-store (accessToken, refreshToken, userJson)
    │   ├── api/
    │   │   ├── http-client.ts            # Axios + Bearer + single-flight refresh + distinção rede vs 401
    │   │   └── api-error.ts              # Normalização de ProblemDetails e detecção isNetworkError()
    │   ├── database/
    │   │   ├── types.ts                  # Interface ISqliteDatabase (compatível com expo-sqlite e sql.js)
    │   │   ├── connection.ts             # Abre rotasync.db via expo-sqlite + adaptação para ISqliteDatabase
    │   │   ├── migrations/
    │   │   │   ├── index.ts              # Runner idempotente com schema_version em sync_meta
    │   │   │   └── 001-initial-schema.ts # Cria as 5 tabelas + índices
    │   │   └── clear-database.ts         # Limpa todas as tabelas em transação (usado no logout)
    │   └── network/
    │       └── network-monitor.ts        # Abstração sobre @react-native-community/netinfo
    ├── features/
    │   ├── auth/
    │   │   ├── types.ts                  # UserIdentity, AuthTokens, AuthSession, LogoutResult
    │   │   ├── auth-api.ts               # loginRequest, refreshRequest, logoutRequest, getMeRequest
    │   │   ├── session-service.ts        # login, restoreSession, refreshSession, logout (com check de pendências)
    │   │   ├── auth-context.tsx          # Estado de sessão, bootstrap no start, aviso de sessão expirada
    │   │   ├── login-schema.ts           # Zod (email, password)
    │   │   └── screens/login-screen.tsx  # Form + botões de preenchimento rápido de teste
    │   ├── customers/
    │   │   ├── types.ts                  # LocalCustomer
    │   │   ├── customer-repository.ts    # findAll(search?), count() — exclusivamente SQLite
    │   │   └── screens/customers-screen.tsx
    │   ├── products/
    │   │   ├── types.ts                  # LocalProduct
    │   │   ├── product-repository.ts     # findAll(search?), count() — exclusivamente SQLite
    │   │   └── screens/products-screen.tsx
    │   └── sync/
    │       ├── types.ts                  # CatalogSnapshotResponse, CatalogSyncResult, SyncStatusState
    │       ├── sync-api.ts               # fetchCatalogSnapshot() -> GET /api/sync/snapshot
    │       ├── sync-meta-repository.ts   # getLastCatalogSyncAt(), setLastCatalogSyncAt()
    │       ├── catalog-sync-service.ts   # Transação atômica: substitui customers/products + atualiza sync_meta
    │       ├── components/
    │       │   ├── network-status-badge.tsx
    │       │   └── offline-banner.tsx
    │       └── screens/sync-screen.tsx   # Botão Sincronizar, data última sync, contadores, Logout com guarda
    ├── shared/
    │   ├── components/
    │   │   ├── button.tsx
    │   │   ├── input.tsx
    │   │   ├── badge.tsx
    │   │   ├── card.tsx
    │   │   └── empty-state.tsx
    │   ├── hooks/use-debounce.ts
    │   └── utils/format.ts               # formatCurrency (BRL), formatDocument (CPF/CNPJ), formatDateTime
    ├── providers/
    │   ├── database-provider.tsx
    │   ├── network-provider.tsx
    │   └── app-provider.tsx
    ├── theme/
    │   └── tokens.ts                     # Constantes Slate Navy espelhando tailwind.config.js
    └── testing/
        ├── in-memory-sqlite.ts           # Implementação real de ISqliteDatabase sobre sql.js (suporta ROLLBACK real)
        ├── setup.ts
        ├── database-migrations.test.ts
        ├── catalog-sync-service.test.ts
        ├── session-service.test.ts
        ├── catalog-repositories.test.ts
        └── screens.test.tsx
```

### 3.2. Tokens Slate Navy (`apps/mobile/tailwind.config.js`)

Repetir exatamente os tokens de `apps/web/src/index.css` (tema claro Slate Navy padrão):

```js
colors: {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  border: '#E2E8F0',
  text: '#0F172A',
  muted: '#475569',
  primary: '#1E3A5F',
  'primary-hover': '#16304F',
  'on-primary': '#FFFFFF',
  success: '#15803D',
  warning: '#B45309',
  info: '#1D4ED8',
  danger: '#B91C1C',
}
```

Bordas arredondadas: `rounded-lg` (`8px`) em campos e botões; `rounded-xl` (`12px`) em cards.

### 3.3. Configuração de rede (`EXPO_PUBLIC_API_URL`)

- `apps/mobile/src/core/config/env.ts` lê `process.env.EXPO_PUBLIC_API_URL` (removendo barra final) e acrescenta `/api` na `baseURL` do `httpClient`.
- Fallback de desenvolvimento: `http://10.0.2.2:5000` (padrão do emulador Android apontando para `localhost:5000` do host).
- `apps/mobile/.env.example` e `apps/mobile/README.md` documentam os 3 cenários:
  - Emulador Android: `EXPO_PUBLIC_API_URL=http://10.0.2.2:5000`
  - Simulador iOS: `EXPO_PUBLIC_API_URL=http://localhost:5000`
  - Aparelho físico (mesmo Wi-Fi): `EXPO_PUBLIC_API_URL=http://<IP-LOCAL-DA-MAQUINA>:5000` (e garantir que a porta `5000` do Docker esteja liberada no firewall local).

### 3.4. Sessão, SecureStore, Refresh Compartilhado e Distinção de Falhas

Chaves no `expo-secure-store`:
- `rotasync.access_token`
- `rotasync.refresh_token`
- `rotasync.user` (JSON serializado de `UserIdentity` para permitir reabrir o app **offline** mantendo o usuário autenticado e os dados locais acessíveis)

**Renovação compartilhada (single-flight):**
- `http-client.ts` mantém `activeRefreshPromise: Promise<string> | null` no nível do módulo.
- Ao receber `401` em qualquer rota fora de `['/auth/login', '/auth/refresh', '/auth/logout']`:
  1. Se `_retry` já for `true`, rejeita sem loop.
  2. Marca `_retry = true` e aguarda `getOrStartRefresh()`.
  3. Chamadas simultâneas que também receberem `401` compartilham exatamente a mesma `activeRefreshPromise` (apenas **uma** chamada a `POST /api/auth/refresh` é disparada).
  4. Em sucesso: persiste o novo par (`accessToken`, `refreshToken`) no `expo-secure-store`, atualiza o header `Authorization: Bearer <novo>` e repete todas as requisições aguardando.
  5. Em falha de refresh:
     - **Diferenciação crítica:**
       - **Erro de rede / timeout (`!error.response`):** **NÃO** encerra a sessão nem apaga tokens/SQLite; rejeita a chamada como erro de conectividade para o app continuar funcionando offline.
       - **Erro definitivo de autenticação (`401` ou `403` no `/auth/refresh` ou refresh token ausente):** limpa tokens do SecureStore, dispara callback `onSessionExpired()` (redireciona para `/(auth)/login` com aviso `"Sua sessão expirou. Faça login novamente."`), **sem apagar pedidos locais pendentes** do SQLite (preserva segurança para a Etapa 08).

**Matriz dos 3 cenários de encerramento/indisponibilidade:**

| Cenário | Limpa SecureStore? | Limpa SQLite? | Comportamento na UI |
| --- | --- | --- | --- |
| **Indisponibilidade de rede** (offline / timeout) | Não | Não | Mantém sessão; exibe banner `Sem conexão — modo offline`; catálogo local funciona normalmente. |
| **Expiração definitiva da sessão** (`401` no refresh) | Sim | Não | Encerra sessão e volta para `/(auth)/login` com aviso de sessão expirada; dados locais pendentes não são perdidos. |
| **Logout voluntário** | Sim | Sim | Chama `POST /api/auth/logout` (best-effort). Antes de limpar, consulta `countPendingOrFailedOrders()`. Se `> 0`, exibe alerta oferecendo **Sincronizar antes de sair** ou **Descartar e sair**. Só limpa SecureStore e SQLite após confirmação. |

### 3.5. Schema SQLite (5 tabelas) e Troca Transacional do Catálogo

Definido em `apps/mobile/src/core/database/migrations/001-initial-schema.ts`:

```sql
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  document TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  city TEXT,
  state TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (name);
CREATE INDEX IF NOT EXISTS idx_customers_document ON customers (document);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  stock_qty INTEGER NOT NULL,
  is_active INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products (sku);

-- Sem FOREIGN KEY para customers (permite substituir catálogo sem afetar pedidos locais)
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  client_request_id TEXT NOT NULL UNIQUE,
  server_id TEXT,
  server_number INTEGER,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  notes TEXT,
  total REAL NOT NULL,
  sync_status TEXT NOT NULL,
  server_status TEXT,
  last_error TEXT,
  created_at_device TEXT NOT NULL,
  synced_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_sync_status ON orders (sync_status);

-- Sem FOREIGN KEY rígida para products (permite substituir catálogo mesmo se produto sumir do snapshot)
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_snapshot REAL NOT NULL,
  total REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

**Fluxo da troca transacional (`CatalogSyncService.syncCatalog()`):**
1. Executa `GET /api/sync/snapshot` via `sync-api.ts` (fora da transação SQLite — nunca segura lock do banco durante I/O de rede).
2. Valida o payload básico (`Array.isArray(customers)`, `Array.isArray(products)`, `typeof serverTime === 'string' && serverTime.length > 0`).
3. Abre `await db.withTransactionAsync(async () => { ... })`:
   - `DELETE FROM customers;`
   - Insere todos os `customers` do snapshot com prepared params (`?`).
   - `DELETE FROM products;`
   - Insere todos os `products` do snapshot (`is_active = p.isActive ? 1 : 0`).
   - **Não toca em `orders` nem em `order_items`.**
   - **Somente ao final**, executa `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES ('last_catalog_sync_at', ?, ?)`, gravando `snapshot.serverTime`.
4. Se qualquer erro ocorrer dentro de `withTransactionAsync`, a transação sofre `ROLLBACK` automático: os registros anteriores de `customers`, `products` e `sync_meta` (`last_catalog_sync_at`) permanecem intactos.

### 3.6. Busca Exclusivamente Local, NetInfo e Interface

- **`CustomerRepository.findAll(search?: string)`:** consulta SQLite com `WHERE LOWER(name) LIKE ? OR document LIKE ? OR LOWER(COALESCE(city, '')) LIKE ? ORDER BY name ASC`. Zero chamadas HTTP.
- **`ProductRepository.findAll(search?: string)`:** consulta SQLite com `WHERE LOWER(name) LIKE ? OR LOWER(sku) LIKE ? ORDER BY name ASC`. Zero chamadas HTTP.
- **`NetworkProvider`:** assina `NetInfo.addEventListener` e expõe `{ isOnline: boolean, isInternetReachable: boolean | null }`. Considera offline quando `isConnected === false || isInternetReachable === false`.
- **UI de conectividade:**
  - `OfflineBanner` no topo do layout privado quando `!isOnline` (`"Sem conexão — exibindo catálogo salvo no aparelho"`).
  - `NetworkStatusBadge` + data da última sincronização (`"Última sincronização: dd/MM/yyyy HH:mm"` ou `"Nunca sincronizado"`) na aba **Sincronização** e no cabeçalho das listas.
- **Proteção de pendências no logout (preparada para Etapa 08):**
  - `countPendingOrFailedOrders(db)` consulta `SELECT COUNT(*) AS count FROM orders WHERE sync_status IN ('pending', 'failed')`.
  - Na tela de **Sincronização** (onde fica o botão **Sair**), se `pendingCount > 0`, exibe alerta/modal com opções **"Sincronizar antes de sair"** (aceita callback `onSyncPendingOrders?` para a Etapa 08; na Etapa 07 informa/leva para sincronização) e **"Descartar e sair"** (chama `logout({ forceDiscardPending: true })`).

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Scaffold Expo, NativeWind (Slate Navy) e `Makefile`

#### [ ] T01: Inicializar projeto Expo + Expo Router + NativeWind v4 + Jest em `apps/mobile` e configurar `make mobile` e `make test-all` no `Makefile`
- **Dependências:** Etapas 01–06b concluídas.
- **Arquivos a criar/alterar:**
  - Remover: `apps/mobile/.gitkeep`
  - Criar: `apps/mobile/package.json` (scripts: `start`, `android`, `ios`, `typecheck`, `test`; dependências: `expo`, `expo-router`, `expo-sqlite`, `expo-secure-store`, `expo-constants`, `expo-linking`, `expo-status-bar`, `react`, `react-native`, `react-native-safe-area-context`, `react-native-screens`, `@react-native-community/netinfo`, `nativewind`, `tailwindcss@^3.4`, `axios`, `react-hook-form`, `@hookform/resolvers`, `zod`, `lucide-react-native`, `react-native-svg`; devDependencies: `typescript`, `@types/react`, `jest`, `jest-expo`, `@testing-library/react-native`, `sql.js`, `@types/sql.js`)
  - Criar: `apps/mobile/app.config.ts` (name `RotaSync`, slug `rotasync`, scheme `rotasync`, plugins `expo-router`, `expo-sqlite`, `expo-secure-store`)
  - Criar: `apps/mobile/babel.config.js`, `apps/mobile/metro.config.js` (com `withNativeWind`), `apps/mobile/tailwind.config.js` (tokens Slate Navy exatos), `apps/mobile/global.css`, `apps/mobile/nativewind-env.d.ts`, `apps/mobile/tsconfig.json` (path alias `@/*` → `./src/*`), `apps/mobile/jest.config.js`, `apps/mobile/src/testing/setup.ts`
  - Criar: `apps/mobile/.env.example`, `apps/mobile/src/core/config/env.ts`, `apps/mobile/src/theme/tokens.ts`, `apps/mobile/README.md` (documentando `EXPO_PUBLIC_API_URL` para emulador Android `10.0.2.2`, iOS `localhost` e aparelho físico)
  - Alterar: `Makefile` na raiz:
    - Adicionar `mobile` e `mobile-android` em `.PHONY` e `help`.
    - `mobile`: `npm --prefix apps/mobile run start`
    - `mobile-android`: `npm --prefix apps/mobile run android`
    - Atualizar `test-all`: adicionar `npm --prefix apps/mobile test` após `npm --prefix apps/web test`.
- **Interfaces produzidas:** `env.apiBaseUrl` (`string`), `tokens` (`Record<string, string>`), ambiente Jest funcional.
- **Verificação:** `npm.cmd --prefix apps/mobile install --legacy-peer-deps`, `npm.cmd --prefix apps/mobile run typecheck` e `make help` mostrando `mobile`.
- **Commit sugerido:** `chore(mobile): scaffold Expo Router, NativeWind Slate Navy tokens, Jest, and Makefile targets`

---

### Entrega 2 — Banco SQLite Local, Migrations e Helper de Teste (`sql.js`)

#### [ ] T02: Implementar camada SQLite (`ISqliteDatabase`, 5 tabelas em `001-initial-schema.ts`, `clearDatabase`) e testes de migration/schema com `sql.js`
- **Dependências:** `T01`
- **Arquivos a criar:**
  - `apps/mobile/src/core/database/types.ts` (`ISqliteDatabase`: `execAsync`, `runAsync`, `getAllAsync`, `getFirstAsync`, `withTransactionAsync`)
  - `apps/mobile/src/core/database/migrations/001-initial-schema.ts` (SQL das 5 tabelas `customers`, `products`, `orders`, `order_items`, `sync_meta` sem FK rígida entre pedidos e catálogo)
  - `apps/mobile/src/core/database/migrations/index.ts` (`runMigrations(db)` idempotente)
  - `apps/mobile/src/core/database/connection.ts` (`openAppDatabase()` usando `expo-sqlite` + wrapper para `ISqliteDatabase`)
  - `apps/mobile/src/core/database/clear-database.ts` (`clearLocalDatabase(db)` + `countPendingOrFailedOrders(db)`)
  - `apps/mobile/src/testing/in-memory-sqlite.ts` (implementação de `ISqliteDatabase` usando `sql.js` com `BEGIN`/`COMMIT`/`ROLLBACK` reais)
  - `apps/mobile/src/testing/database-migrations.test.ts`
- **Interfaces produzidas:** `ISqliteDatabase`, `runMigrations`, `openAppDatabase`, `clearLocalDatabase`, `countPendingOrFailedOrders`, `createInMemorySqliteDatabase`.
- **Testes obrigatórios (`database-migrations.test.ts`):**
  - Cria as 5 tabelas (`customers`, `products`, `orders`, `order_items`, `sync_meta`) e é idempotente ao rodar duas vezes.
  - Confirma que `orders` e `order_items` não possuem FK para `customers`/`products` (inserir pedido e apagar catálogo não falha).
  - `countPendingOrFailedOrders` conta corretamente apenas `pending` e `failed` (ignora `synced`).
  - `clearLocalDatabase` esvazia as 5 tabelas dentro de uma transação.
- **Verificação:** `npm.cmd --prefix apps/mobile test -- database-migrations`
- **Commit sugerido:** `feat(mobile): add local SQLite schema, migrations, and sql.js test harness`

---

### Entrega 3 — SecureStore, HTTP Client (Refresh Single-Flight) e Serviço de Sessão

#### [ ] T03: Implementar `secure-storage`, `http-client` (single-flight refresh + distinção rede vs `401`) e `SessionService` + testes Jest
- **Dependências:** `T02`
- **Arquivos a criar:**
  - `apps/mobile/src/core/storage/secure-storage.ts` (`ISecureTokenStorage` + implementação com `expo-secure-store`: `getAccessToken`, `getRefreshToken`, `getUser`, `saveSession`, `updateTokens`, `clear`)
  - `apps/mobile/src/core/api/api-error.ts` (`ApiError`, `isNetworkError`, `extractErrorMessage`)
  - `apps/mobile/src/core/api/http-client.ts` (`createHttpClient` / instância `httpClient` com interceptor `Authorization: Bearer`, `activeRefreshPromise` single-flight compartilhado, diferenciação entre erro de rede e `401` definitivo)
  - `apps/mobile/src/features/auth/types.ts` (`UserIdentity`, `AuthResponse`, `LogoutGuardResult`)
  - `apps/mobile/src/features/auth/auth-api.ts` (`loginRequest`, `refreshRequest`, `logoutRequest`, `getMeRequest`)
  - `apps/mobile/src/features/auth/session-service.ts` (`SessionService`: `login`, `restoreSession`, `logout` com verificação de `countPendingOrFailedOrders` e flag `forceDiscardPending`)
  - `apps/mobile/src/testing/session-service.test.ts`
- **Interfaces produzidas:** `ISecureTokenStorage`, `httpClient`, `configureHttpAuth`, `SessionService`.
- **Testes obrigatórios (`session-service.test.ts`):**
  - Login armazena `accessToken`, `refreshToken` e `user` no `SecureStore`.
  - Duas requisições simultâneas que recebem `401` disparam **apenas uma** chamada a `POST /api/auth/refresh`, atualizam o `SecureStore` e ambas completam com sucesso.
  - Falha definitiva (`401`) no refresh limpa tokens e chama `onSessionExpired` sem limpar o SQLite.
  - Falha de rede (sem `response`) no refresh **não** encerra a sessão nem limpa tokens.
  - Logout sem pendências chama `POST /api/auth/logout` (best-effort), limpa `SecureStore` e limpa as tabelas do SQLite.
  - Logout com pedido `pending` ou `failed` no SQLite retorna `{ status: 'pending_orders', pendingCount }` sem limpar nada; com `forceDiscardPending: true`, limpa `SecureStore` e SQLite.
- **Verificação:** `npm.cmd --prefix apps/mobile test -- session-service`
- **Commit sugerido:** `feat(mobile): add SecureStore session service and single-flight refresh interceptor`

---

### Entrega 4 — Repositórios Locais e Serviço de Sincronização Transacional do Catálogo

#### [ ] T04: Implementar `CustomerRepository`, `ProductRepository`, `SyncMetaRepository` e `CatalogSyncService` + testes Jest (incluindo rollback e preservação de pedidos)
- **Dependências:** `T02`, `T03`
- **Arquivos a criar:**
  - `apps/mobile/src/features/customers/types.ts` (`LocalCustomer`)
  - `apps/mobile/src/features/customers/customer-repository.ts` (`CustomerRepository`: `findAll(search?)`, `count()`)
  - `apps/mobile/src/features/products/types.ts` (`LocalProduct`)
  - `apps/mobile/src/features/products/product-repository.ts` (`ProductRepository`: `findAll(search?)`, `count()`)
  - `apps/mobile/src/features/sync/types.ts` (`CatalogSnapshotResponse`, `CatalogSyncResult`)
  - `apps/mobile/src/features/sync/sync-api.ts` (`fetchCatalogSnapshot()`)
  - `apps/mobile/src/features/sync/sync-meta-repository.ts` (`SyncMetaRepository`: `getLastCatalogSyncAt()`, `setLastCatalogSyncAt(serverTime)`)
  - `apps/mobile/src/features/sync/catalog-sync-service.ts` (`CatalogSyncService`: `syncCatalog()` transacional com trava contra execução concorrente)
  - `apps/mobile/src/testing/catalog-sync-service.test.ts`
  - `apps/mobile/src/testing/catalog-repositories.test.ts`
- **Interfaces produzidas:** `CustomerRepository`, `ProductRepository`, `SyncMetaRepository`, `CatalogSyncService`.
- **Testes obrigatórios:**
  - Snapshot válido substitui `customers` e `products` anteriores e grava `serverTime` em `sync_meta`.
  - Falha no meio da gravação (ex.: erro simulado após `DELETE FROM customers` ou durante `INSERT` de produtos) executa `ROLLBACK`, preservando catálogo anterior e `last_catalog_sync_at` anterior.
  - Sincronização com snapshot que remove um cliente/produto referenciado por `orders`/`order_items` locais completa com sucesso e **preserva integralmente** os registros em `orders` e `order_items`.
  - `CustomerRepository.findAll(search)` busca por nome, documento e cidade **exclusivamente no SQLite** (mock de `httpClient` com 0 chamadas).
  - `ProductRepository.findAll(search)` busca por nome e SKU **exclusivamente no SQLite** (0 chamadas HTTP).
- **Verificação:** `npm.cmd --prefix apps/mobile test -- catalog-sync-service catalog-repositories`
- **Commit sugerido:** `feat(mobile): add offline catalog repositories and transactional CatalogSyncService`

---

### Entrega 5 — UI Base, Providers (`Database`, `Network`, `Auth`) e Navegação Expo Router

#### [ ] T05: Criar componentes base (Slate Navy), `NetworkProvider` (`NetInfo`), `DatabaseProvider`, `AuthContext` e estrutura de rotas Expo Router
- **Dependências:** `T03`, `T04`
- **Arquivos a criar:**
  - `apps/mobile/src/shared/components/button.tsx`, `input.tsx`, `badge.tsx`, `card.tsx`, `empty-state.tsx` (apenas classes Tailwind com tokens Slate Navy: `bg-bg`, `bg-surface`, `border-border`, `text-text`, `text-muted`, `bg-primary`, `text-on-primary`, `text-success`, `text-warning`, `text-danger`)
  - `apps/mobile/src/shared/hooks/use-debounce.ts`
  - `apps/mobile/src/shared/utils/format.ts` (`formatCurrency`, `formatDocument`, `formatDateTime`)
  - `apps/mobile/src/core/network/network-monitor.ts`
  - `apps/mobile/src/providers/database-provider.tsx`
  - `apps/mobile/src/providers/network-provider.tsx`
  - `apps/mobile/src/features/auth/auth-context.tsx`
  - `apps/mobile/src/providers/app-provider.tsx`
  - `apps/mobile/src/features/sync/components/network-status-badge.tsx` e `offline-banner.tsx`
  - `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/app/index.tsx`
  - `apps/mobile/src/app/(auth)/_layout.tsx`, `apps/mobile/src/app/(auth)/login.tsx`
  - `apps/mobile/src/app/(private)/_layout.tsx`
  - `apps/mobile/src/app/(private)/(tabs)/_layout.tsx` (abas: `Clientes`, `Produtos`, `Sincronização`)
- **Interfaces produzidas:** `useDatabase()`, `useNetwork()`, `useAuth()`, componentes `Button`, `Input`, `Badge`, `Card`, `EmptyState`, `OfflineBanner`, `NetworkStatusBadge`.
- **Verificação:** `npm.cmd --prefix apps/mobile run typecheck`.
- **Commit sugerido:** `feat(mobile): add Slate Navy UI kit, NetInfo/Database/Auth providers, and Expo Router layout`

---

### Entrega 6 — Telas (`Login`, `Clientes`, `Produtos`, `Sincronização`) e Testes de Tela

#### [ ] T06: Implementar `LoginScreen`, `CustomersScreen`, `ProductsScreen`, `SyncScreen` (com logout protegido) e testes Jest com React Native Testing Library
- **Dependências:** `T05`
- **Arquivos a criar:**
  - `apps/mobile/src/features/auth/login-schema.ts`
  - `apps/mobile/src/features/auth/screens/login-screen.tsx` (validação Zod, erro inline, aviso de sessão expirada se aplicável, botões de acesso rápido `Preencher Vendedor de teste` e `Preencher Admin de teste`)
  - `apps/mobile/src/features/customers/screens/customers-screen.tsx` (busca local com debounce 250 ms via `CustomerRepository`, exibe nome, documento formatado, cidade/UF, telefone, última sync e estado vazio orientando sincronizar)
  - `apps/mobile/src/features/products/screens/products-screen.tsx` (busca local com debounce 250 ms via `ProductRepository`, exibe nome, SKU, preço em BRL e badge de estoque, última sync e estado vazio)
  - `apps/mobile/src/features/sync/screens/sync-screen.tsx` (indicador `Online`/`Offline` via `NetInfo`, data da última sincronização, contadores locais de clientes/produtos, botão `Sincronizar catálogo` desabilitado quando offline ou em andamento com feedback de sucesso/erro, dados do usuário logado e botão `Sair` com modal de confirmação quando `pendingCount > 0`)
  - `apps/mobile/src/app/(private)/(tabs)/customers/index.tsx`, `products/index.tsx`, `sync/index.tsx` (wrappers finos)
  - `apps/mobile/src/testing/screens.test.tsx`
- **Testes obrigatórios (`screens.test.tsx`):**
  - `LoginScreen`: preenche e submete credenciais; botões rápidos preenchem sem auto-submit.
  - `CustomersScreen` em modo offline (`isOnline = false`): exibe lista vinda do SQLite, filtra localmente ao digitar busca e não dispara nenhuma chamada HTTP.
  - `ProductsScreen` em modo offline (`isOnline = false`): exibe produtos vindos do SQLite, filtra por nome/SKU e não dispara nenhuma chamada HTTP.
  - `SyncScreen`: exibe indicador `Offline` quando `NetInfo` desconectado, exibe data formatada após sincronização e mostra modal de confirmação ao clicar em `Sair` quando existem pedidos `pending`/`failed`.
- **Verificação:** `npm.cmd --prefix apps/mobile test` e `npm.cmd --prefix apps/mobile run typecheck`.
- **Commit sugerido:** `feat(mobile): add Login, offline Customers/Products, and Sync screens with tests`

---

### Entrega 7 — Validação Completa do Monorepo e Documentação da Etapa 07

#### [ ] T07: Validar `make test-all` (API + Web + Mobile), smoke test do bundle Metro/Expo e criar `summary.md` e `manual-tests.md` da Etapa 07
- **Dependências:** `T01`–`T06`
- **Arquivos a criar:**
  - `docs/plans/07-mobile-catalogo/summary.md`
  - `docs/plans/07-mobile-catalogo/manual-tests.md` (incluindo passo a passo de teste em modo avião no emulador Android / Expo Go)
- **Verificação:**
  1. `make test-all` (ou sequência `dotnet test apps/api/RotaSync.sln`, `npm.cmd --prefix apps/web test`, `npm.cmd --prefix apps/mobile test`).
  2. `npm.cmd --prefix apps/mobile run typecheck`.
  3. `npx.cmd --prefix apps/mobile expo export --platform android --output-dir .expo-check` (ou `expo-doctor` / Metro bundle check) para confirmar que o bundle Expo compila sem erros (remover `.expo-check` após validar).
- **Commit sugerido:** `docs(mobile): add Stage 07 summary and manual test checklist`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`07-mobile-catalogo.md` + pedido do usuário) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| **E01** | Projeto Expo + Expo Router + NativeWind + Slate Navy + `EXPO_PUBLIC_API_URL` (`10.0.2.2` / IP físico) | `T01`, `T05` | `typecheck` + `expo export` + leitura de `.env.example` e `README.md` | Projeto compila limpo; variáveis documentadas |
| **E02** | Tokens repetidos em `apps/mobile/tailwind.config.js`; `sync_meta` atualizado com `serverTime` só ao concluir transação, preservando `orders`/`order_items` | `T01`, `T02`, `T04` | `catalog-sync-service.test.ts` | Tokens idênticos à web; rollback preserva `sync_meta` e catálogo; pedidos locais preservados |
| **E03** | Login no `expo-secure-store`, refresh automático single-flight, logout limpa tokens e SQLite (com guarda para `pending`/`failed`) | `T03`, `T06` | `session-service.test.ts` + `screens.test.tsx` | Tokens salvos/removidos; 1 único refresh para 401 paralelos; alerta com pendências |
| **E04** | SQLite com 5 tabelas (`customers`, `products`, `orders`, `order_items`, `sync_meta`) sem FK rígida pedidos→catálogo; tela de sincronização consumindo `GET /sync/snapshot` | `T02`, `T04`, `T06` | `database-migrations.test.ts` + `catalog-sync-service.test.ts` | 5 tabelas criadas sem FK rígida; transação substitui catálogo |
| **E05** | Telas de clientes e produtos com busca só no SQLite + indicador `NetInfo` + data última sync | `T04`, `T05`, `T06` | `catalog-repositories.test.ts` + `screens.test.tsx` + manual modo avião | 0 chamadas HTTP em busca/listagem; badge reflete `NetInfo` e data exibida |
| **CA01** | Login armazena tokens no SecureStore; chamadas simultâneas compartilham renovação; falha definitiva encerra sessão | `T03` | `session-service.test.ts` | Asserts sobre `SecureStore`, contagem de refresh = 1 e `onSessionExpired` |
| **CA02** | Snapshot válido substitui catálogo e atualiza data; falha no meio mantém dados e data anteriores | `T04` | `catalog-sync-service.test.ts` | Rollback SQLite comprovado em teste com `sql.js` |
| **CA03** | Sync do catálogo não apaga pedidos/itens locais mesmo se cliente/produto sumir do snapshot | `T02`, `T04` | `catalog-sync-service.test.ts` | `orders` e `order_items` intactos após troca de snapshot |
| **CA04** | Em modo avião, reabrir listas e buscar funciona sem HTTP; indicador reflete ausência de rede | `T04`, `T05`, `T06` | `screens.test.tsx` + teste manual em emulador/aparelho | Listas e filtros funcionam com `isOnline = false` e 0 chamadas HTTP |
| **CA05** | Logout remove tokens e limpa banco local após confirmação caso existam pendências | `T03`, `T06` | `session-service.test.ts` + `screens.test.tsx` | Sem confirmação mantém dados; após confirmar limpa SecureStore e SQLite |
| **EXTRA** | Alvo `make mobile` (e `make test-all` incluindo mobile) no `Makefile` | `T01`, `T07` | `make help` + `make test-all` | `make mobile` inicia Expo; `make test-all` executa API + Web + Mobile |

---

## 6. Validação Final

Execute na ordem a partir da raiz `c:\Workspaces\RotaSync`:

1. **Testes da API (regressão):**
   - `dotnet test apps/api/RotaSync.sln` → `203/203` passando.
2. **Testes da Web (regressão):**
   - `npm.cmd --prefix apps/web test` → `37/37` passando.
3. **Typecheck e Testes do Mobile (disponível após `T01`–`T06`):**
   - `npm.cmd --prefix apps/mobile run typecheck` → saída `0`.
   - `npm.cmd --prefix apps/mobile test` → todas as suítes (`database-migrations`, `session-service`, `catalog-sync-service`, `catalog-repositories`, `screens`) verdes.
4. **Suíte unificada via `Makefile` (disponível após `T01`):**
   - `make test-all` → API + Web + Mobile 100% verdes.
5. **Verificação de bundle Expo (disponível após `T06`):**
   - `npx.cmd --prefix apps/mobile expo export --platform android --output-dir .expo-check` → bundle gerado sem erros de resolução/NativeWind/Expo Router (limpar `.expo-check` após).
6. **Teste manual no emulador Android ou aparelho físico (com `docker compose up -d` ativo):**
   - Rodar `make mobile`, conectar emulador Android (`EXPO_PUBLIC_API_URL=http://10.0.2.2:5000`) ou Expo Go no celular (`http://<IP>:5000`).
   - Logar com `seller@rotasync.dev` / `Seller@123`, sincronizar catálogo, ativar **Modo Avião**, fechar/reabrir app, pesquisar em Clientes e Produtos e validar indicador `Offline`.

### Checklist de conclusão
- [ ] `T01`–`T07` concluídas e commitadas em Conventional Commits.
- [ ] `make mobile` configurado e documentado em `make help`.
- [ ] `make test-all` executa API + Web + Mobile com 0 falhas.
- [ ] Nenhum conflito com o contrato da Etapa 08 (`orders`, `order_items`, logout com pendências).

### Possíveis bloqueios / atenção no ambiente
- **Validação em modo avião real:** os testes Jest com `sql.js` e `NetInfo` mockado cobrem 100% da lógica automatizada em máquina sem emulador; a conferência física em modo avião depende de um emulador Android (AVD) ou aparelho com Expo Go conectado na mesma rede.
- **NativeWind v4 + Expo SDK:** durante `T01`, fixar versões compatíveis entre `expo`, `nativewind`, `react-native-reanimated` (se exigido pelo NativeWind) e `tailwindcss@^3.4` e validar o bundle com `expo export` antes de avançar.
