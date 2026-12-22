# 10 — Hardening e publicação — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T07`). Priorize todas as correções técnicas e regressões (`T01`–`T05`) antes da atualização final de documentação e publicação (`T06`–`T07`). Não marque validações remotas (GitHub Actions pós-push), gravação de vídeo, release ou deploy como concluídos sem evidência real.

**Objetivo:** Corrigir os 4 achados técnicos identificados na revisão pós-Etapa 09 (concorrência na rotação de refresh tokens no PostgreSQL, sobrescrita de tokens renovados ao sincronizar permissões no mobile, isolamento persistente de dados locais entre contas no SQLite e separação/estabilização das suítes Vitest/Jest/Playwright com ambiente E2E descartável) e preparar a publicação da versão **`v1.0.0`** do RotaSync.

**Arquitetura:** Mantém integralmente a arquitetura do monorepo (`apps/api`, `apps/web`, `apps/mobile`). Na API, serializa a rotação de refresh tokens no PostgreSQL via `SELECT ... FOR UPDATE` dentro de transação explícita (sem migration) com commit da revogação de família antes de lançar `401`. No Mobile, introduz `saveUser` isolado, `sessionEpoch` monotônico contra respostas atrasadas e `local_data_owner_id` persistido em `sync_meta` (suportando upgrade de bases antigas). Nos testes, separa Vitest de Playwright e executa Playwright sobre um stack descartável (`docker-compose.e2e.yml` com projeto `-p rotasync-e2e` e `tmpfs`) que é sempre destruído ao final, preservando intacto o banco de desenvolvimento.

**Stack tecnológica:** .NET 10, EF Core 10 + Npgsql (`FOR UPDATE`), xUnit + FluentAssertions + `Testcontainers.PostgreSql`; React 19, Vite 7, Vitest 4, Playwright; Expo SDK 52, `expo-sqlite`, `expo-secure-store`, Jest + `sql.js`; Docker Compose, GNU Make e GitHub Actions.

## Restrições Globais

- Código, testes, scripts, workflows e commits em **inglês** (Conventional Commits); documentação e copy de UI em **português do Brasil** (+ `README.en.md` em inglês).
- **Sem vazar credenciais:** refresh tokens permanecem armazenados exclusivamente como hash SHA-256; nenhum token ou senha em logs; nenhum `.env` ou artefato local (`.agents/`) commitado.
- **Sem regressão de contratos:** preservar os endpoints, status codes (`200`/`201`/`204`/`400`/`401`/`403`/`409`) e comportamento de sessões independentes do mesmo usuário.
- **Ambiente E2E isolado:** execuções de `make e2e` e `make test-all` nunca podem alterar pedidos ou saldos de estoque do banco de desenvolvimento (`rotasync-db`).
- **Ações externas explícitas:** `git push`, criação de tag/release `v1.0.0` no GitHub, conferência remota da CI, gravação de vídeo e deploy opcional exigem autorização/acesso externo na sessão de implementação.

---

## 1. Objetivo e Escopo

- **Etapa:** `10 — Hardening e publicação`
- **Documentos de origem:** `docs/specs/10-hardening-publicacao.md`, `docs/prompts/10-hardening-publicacao.md`, `docs/specs/referencia.md`, `docs/README.md`, specs `02`, `07`, `07b`, `08` e `09`, e registros em `docs/plans/`.
- **Resultado observável:**
  1. Duas chamadas HTTP concorrentes ao mesmo refresh token no PostgreSQL real geram no máximo 1 sucessor; a segunda detecta reuso, revoga toda a `FamilyId` (sobrevivendo ao `401`) e preserva sessões independentes do mesmo usuário.
  2. No mobile, `syncPermissionsFromServer()` nunca sobrescreve tokens recém-rotacionados e respostas atrasadas de sessões antigas nunca restauram sessão encerrada nem contaminam outra conta.
  3. O SQLite local mantém `local_data_owner_id` em `sync_meta`: após expiração (`401`), a mesma conta recupera suas pendências; outra conta não visualiza nem envia dados da anterior e recebe alerta explícito antes de descartar pendências (inclusive em bases anteriores à mudança).
  4. `npm --prefix apps/web test` roda exclusivamente Vitest (sem coletar Playwright); os testes instáveis em Web e Mobile passam de forma determinística; `make e2e` e `make test-all` sobem um ambiente descartável (`docker-compose.e2e.yml`), rodam Playwright e destroem o ambiente ao concluir (mesmo em falha), passando em **2 execuções consecutivas** sem tocar o banco de desenvolvimento.
  5. `.github/workflows/ci.yml` inclui o job `e2e` isolado junto a `api`, `web` e `mobile`; documentação atualizada e checklist pronto para publicação da release `v1.0.0`.
- **Fora do escopo desta etapa:**
  - Novas funcionalidades de negócio além do hardening das etapas 01–09.
  - Deploy em nuvem obrigatório (tratado como entrega opcional).

---

## 2. Estado Atual e Diagnóstico

### Defeitos confirmados por inspeção direta do código
1. **Concorrência na rotação de refresh tokens (`apps/api`):**
   - `apps/api/src/RotaSync.Application/Features/Auth/AuthService.cs` (`RefreshAsync`): chama `refreshTokenRepository.GetByTokenHashAsync(tokenHash)` **antes** de `unitOfWork.ExecuteInTransactionAsync`.
   - `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/RefreshTokenRepository.cs` e `Configurations/Users/RefreshTokenConfiguration.cs`: não há lock pessimista (`FOR UPDATE`) nem token de concorrência (`xmin`) em `refresh_tokens`.
   - Além disso, quando `existingToken.IsRevoked` é `true`, o código atual salva fora de transação e lança `UnauthorizedException` — se estivesse dentro de `ExecuteInTransactionAsync`, o `catch` daria rollback e desfaria a revogação da família.
2. **Sobrescrita de refresh token no mobile (`apps/mobile`):**
   - `apps/mobile/src/features/auth/session-service.ts` (`syncPermissionsFromServer`, linhas 54–91): lê `[previousUser, accessToken, refreshToken]` **antes** de `await this.api.getMeRequest()`. Se o access token estiver expirado e `httpClient` rotacionar os tokens no `SecureStore`, a linha 90 (`await this.storage.saveSession(accessToken, refreshToken, nextUser)`) **sobrescreve os tokens recém-renovados com os antigos**.
   - `apps/mobile/src/core/storage/secure-storage.ts`: não possui `saveUser(user)` separado de `saveSession(...)`.
   - `apps/mobile/src/core/api/http-client.ts`, `session-service.ts` e `auth-context.tsx`: não possuem `sessionEpoch` para descartar respostas atrasadas após logout ou troca de conta.
3. **Isolamento de dados locais após expiração (`apps/mobile`):**
   - `apps/mobile/src/features/auth/session-service.ts` (`login`): identifica a conta anterior apenas via `this.storage.getUser()`. Se a sessão anterior expirou (`401`), `storage.clear()` já removeu `rotasync.user`, deixando `previousUser = null` — permitindo que outra conta entre sem limpar o catálogo da conta anterior nem alertar sobre pendências órfãs.
   - `apps/mobile/src/features/sync/sync-engine.ts` e `catalog-sync-service.ts`: não verificam `sessionEpoch` antes de abrir `withTransactionAsync` após chamadas HTTP.
4. **Vitest coletando Playwright (`apps/web`):**
   - `apps/web/vite.config.ts`: bloco `test: { ... }` não define `include`/`exclude`, fazendo o Vitest tentar coletar `apps/web/tests/e2e/order-approval-dashboard.spec.ts`.
5. **Playwright usando banco de desenvolvimento (`Makefile`, `apps/web`):**
   - `Makefile` (`e2e` / `test-all`) aponta diretamente para `http://localhost:3000` e `http://localhost:5000` (stack de desenvolvimento), acumulando pedidos aprovados e baixando estoque do banco local a cada execução.
   - `.github/workflows/ci.yml`: ainda não possui job `e2e`.

### Riscos que exigem reprodução na sessão de implementação
- **Timeouts observados no diagnóstico da spec:** 2 timeouts na Web (formulário de pedido `order-form-page.test.tsx` e matriz de permissões `seller-permissions-modal.test.tsx`) e 1 falha de espera no Jest mobile (`orders-screens.test.tsx` sob contenção de CPU ou timeout padrão de 5000ms). Devem ser reproduzidos logo no início da tarefa `T04` para distinguir lentidão de ambiente de defeito determinístico.
- **Estado Git atual:** branch `main` à frente de `origin/main` (commits das etapas 01–09 locais, nenhum `.env` rastreado, `.agents/` não rastreado — não deve ser commitado).

---

## 3. Desenho Técnico

### 3.1. Rotação Concorrente e Detecção de Reuso no PostgreSQL (`T01`)

- **Necessidade de migration:** **NÃO é necessária migration.** A tabela `refresh_tokens` já possui `Id`, `FamilyId`, `TokenHash` (índice único `ux_refresh_tokens_token_hash`), `RevokedAt`, `ReplacedByTokenHash` e índice `ix_refresh_tokens_family_id`.
- **Estratégia PostgreSQL (`SELECT ... FOR UPDATE` + commit explícito na revogação):**
  1. Em `IRefreshTokenRepository` e `RefreshTokenRepository`:
     - Adicionar `GetByTokenHashForUpdateAsync(string tokenHash, CancellationToken ct)` executando:
       ```csharp
       _dbContext.RefreshTokens
           .FromSqlInterpolated($"SELECT * FROM refresh_tokens WHERE \"TokenHash\" = {tokenHash} FOR UPDATE")
           .FirstOrDefaultAsync(ct);
       ```
     - Em `RevokeFamilyAsync(Guid familyId, DateTime revokedAtUtc, CancellationToken ct)`: adquirir lock determinístico nas linhas da família (`SELECT * FROM refresh_tokens WHERE "FamilyId" = {familyId} AND "RevokedAt" IS NULL ORDER BY "Id" FOR UPDATE`) antes de marcar `RevokedAt = revokedAtUtc`, evitando deadlock e garantindo que nenhum sucessor inserido pela transação anterior fique ativo.
  2. Em `AuthService.RefreshAsync`:
     - Abrir `unitOfWork.ExecuteInTransactionAsync` **antes** de consultar o token!
     - Dentro da transação:
       - Chamar `GetByTokenHashForUpdateAsync(tokenHash, tokenCt)` (em testes unitários com Moq ou quando usando repositório em memória, o mock implementa o mesmo método).
       - Se `existingToken is null` → retornar resultado `Unauthorized` (transação encerra limpa).
       - Se `existingToken.IsRevoked` → chamar `RevokeFamilyAsync(existingToken.FamilyId, now, tokenCt)`, chamar `unitOfWork.SaveChangesAsync(tokenCt)` e **retornar resultado `Unauthorized` SEM lançar exceção dentro da transação** → a transação faz **`COMMIT`**, persistindo a revogação de toda a família!
       - Se `existingToken.IsExpired(now)` → retornar `Unauthorized`.
       - Carregar `user`; se `null` ou `!user.IsActive` → `RevokeFamilyAsync` + `SaveChangesAsync` + retornar `Unauthorized` (commit da revogação).
       - Caso válido: gerar novo par (`accessToken`, `newRawRefreshToken`, `newTokenHash`), chamar `existingToken.Revoke(now, newTokenHash)`, adicionar `nextToken` com o mesmo `FamilyId`, `SaveChangesAsync` e retornar `Success(AuthResponse)`.
     - **Fora da transação (após `COMMIT`):** se o resultado for `Unauthorized`, lançar `UnauthorizedException(InvalidRefreshTokenMessage)` → HTTP `401`.
- **Por que funciona sob corrida real no PostgreSQL:**
  - T1 e T2 chegam simultaneamente com o mesmo `refreshToken`.
  - T1 adquire `FOR UPDATE` na linha, revoga `T0`, insere `T1'` e faz `COMMIT` → retorna `200 OK`.
  - T2 desbloqueia na mesma linha já commitada (`IsRevoked == true`), lê a família (incluindo `T1'` recém-commitado!), revoga `T1'` via `RevokeFamilyAsync`, faz `COMMIT` e lança `401 Unauthorized`.
  - **Resultado garantido:** no máximo 1 sucessor emitido; após o reuso, **0 tokens ativos** permanecem na família; sessões de outras `FamilyId` do mesmo usuário permanecem intactas!

### 3.2. Proteção de Tokens e `sessionEpoch` no Mobile (`T02`)

- **Separação de responsabilidades no `ISecureTokenStorage`:**
  - Adicionar `saveUser(user: UserIdentity): Promise<void>` (grava apenas `SECURE_STORAGE_KEYS.user`, nunca toca em `accessToken` nem `refreshToken`).
- **Guarda de geração de sessão (`sessionEpoch`):**
  - Criar `apps/mobile/src/features/auth/session-epoch.ts` (ou gerenciado em `SessionService` + compartilhado com `http-client.ts`):
    - `getSessionEpoch(): number`
    - `bumpSessionEpoch(): number` (chamado em `login`, `logout` e `onSessionExpired`).
  - Em `http-client.ts`:
    - `performTokenRefresh()` captura `const epoch = getSessionEpoch()` **antes** de `axios.post('/auth/refresh')`.
    - Se ao retornar `getSessionEpoch() !== epoch`, **descarta** os tokens recebidos (não chama `storage.updateTokens` nem `onTokensRefreshed`) e rejeita como sessão encerrada!
    - Da mesma forma, no erro `401`/`403` do refresh, só chama `storage.clear()` e `onSessionExpired()` se `getSessionEpoch() === epoch`.
  - Em `SessionService.syncPermissionsFromServer()`:
    - Captura `const epoch = getSessionEpoch()` e `previousUser = await this.storage.getUser()`.
    - Verifica presença de `refreshToken` (sem segurar `accessToken`/`refreshToken` em variáveis para regravar depois!).
    - Chama `nextUser = await this.api.getMeRequest()`.
    - **Após o `await`:** verifica `if (getSessionEpoch() !== epoch) return null;` e relê `currentRefresh = await this.storage.getRefreshToken(); if (!currentRefresh) return null;` e verifica `if (previousUser && previousUser.id !== nextUser.id) return null;`.
    - Aplica limpeza seletiva de `customers`/`products` se `read` foi revogado.
    - Chama **`await this.storage.saveUser(nextUser)`** — preservando 100% os tokens recém-renovados!

### 3.3. Propriedade Persistente dos Dados SQLite e Isolamento Entre Contas (`T03`)

- **Metadados de propriedade em `sync_meta` (`apps/mobile/src/core/database/local-owner.ts`):**
  - Chaves em `sync_meta` (sem necessidade de nova migration SQLite!):
    - `local_data_owner_id`: UUID do usuário proprietário dos dados atuais no SQLite (`customers`, `products`, `orders`, `order_items`).
    - `local_data_owner_email`: e-mail legível para mensagem de aviso ao trocar de conta.
  - **Tratamento de bases legadas (anteriores à etapa 10):**
    - `resolveLocalDataOwner(db, secureUser)`:
      1. Se `local_data_owner_id` existe em `sync_meta` → retorna `{ status: 'known', ownerId, ownerEmail }`.
      2. Se `local_data_owner_id` não existe e o banco está vazio (`customers=0 && products=0 && orders=0`) → retorna `{ status: 'empty' }`.
      3. Se existem dados locais sem `local_data_owner_id`:
         - Se `secureUser` está presente no `SecureStore` → migra automaticamente gravando `local_data_owner_id = secureUser.id` (e preenchendo `orders.owner_user_id` onde `IS NULL`).
         - Se `SecureStore` está vazio e todas as `orders` têm um único `owner_user_id` não nulo → infere esse `ownerId` e grava em `sync_meta`.
         - Caso contrário (catálogo/pedidos órfãos de dono desconhecido) → retorna `{ status: 'unknown' }` (dados permanecem inacessíveis até descarte explícito!).
- **Fluxo de `SessionService.login(email, password, options?)`:**
  - Autentica em `POST /api/auth/login` → obtém `response.user`.
  - Consulta `owner = await resolveLocalDataOwner(db, null)` e `pendingCount = await countPendingOrFailedOrders(db)`.
  - **Caso 1 (`owner.status === 'empty'` ou `owner.ownerId === response.user.id`):**
    - Mesma conta ou banco limpo: grava `setLocalDataOwner(db, response.user.id, response.user.email)`, aplica eventual revogação de `customers.read`/`products.read` das permissões atuais, faz `bumpSessionEpoch()`, salva sessão no `SecureStore` e preserva todas as pendências (`pending`/`failed`)!
  - **Caso 2 (`owner.status === 'unknown'` ou `owner.ownerId !== response.user.id`):**
    - Se `pendingCount > 0` (ou `owner.status === 'unknown'` com dados pendentes) e `!options?.forceDiscardOtherAccount`:
      - **NÃO** salva a nova sessão e **NÃO** apaga o banco!
      - Retorna `{ status: 'account_conflict', previousOwnerEmail: owner.ownerEmail ?? null, pendingCount, nextUserEmail: response.user.email }`.
      - A `LoginScreen` exibe modal claro oferecendo:
        - **`Voltar para a conta anterior`** (cancela entrada da nova conta para sincronizar as pendências), ou
        - **`Descartar dados locais e entrar`** (reexecuta login com `{ forceDiscardOtherAccount: true }` → `clearLocalDatabase(db)` + `setLocalDataOwner(...)` + `saveSession(...)`).
    - Se `pendingCount === 0`: limpa automaticamente o catálogo/dados da conta anterior (`clearLocalDatabase(db)`), grava `setLocalDataOwner(db, response.user.id, response.user.email)` e conclui login.
- **Proteção contra sincronização em andamento ao sair/trocar de conta:**
  - `SyncEngine` e `CatalogSyncService` recebem `getSessionEpoch` (e capturam `epoch` no início de `syncAll()` / `syncCatalog()`).
  - Antes de cada escrita no SQLite (`withTransactionAsync`, `markAsSynced`, `markAsFailed`, `upsertServerOrders`), checam `if (getSessionEpoch() !== capturedEpoch) return;` — respostas atrasadas de uma sessão anterior são descartadas sem tocar no banco da nova conta!

### 3.4. Separação Vitest/Playwright, Estabilização e Ambiente E2E Descartável (`T04` + `T05`)

- **Separação Vitest × Playwright:**
  - Em `apps/web/vite.config.ts`:
    ```ts
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/testing/setup.ts'],
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
      css: false,
    }
    ```
- **Estabilização de testes Web e Mobile:**
  - Reproduzir os 3 testes citados no diagnóstico (`order-form-page.test.tsx`, `seller-permissions-modal.test.tsx`, `orders-screens.test.tsx`) em rodadas repetidas.
  - Substituir digitações lentas desnecessárias (`userEvent.type` em strings longas) por `fireEvent.change` onde o objetivo não é testar keystroke-by-keystroke, usar `findBy*` determinístico no mobile após inicialização do `sql.js`, e ajustar timeout apenas onde houver custo real justificado de inicialização.
- **Stack E2E descartável (`docker-compose.e2e.yml` + `scripts/testing/run-e2e.ps1` e `run-e2e.sh`):**
  - `docker-compose.e2e.yml`:
    - `db-e2e`: `postgres:17-alpine` com **`tmpfs: /var/lib/postgresql/data`** (sem volume persistente!), sem expor porta `5432` para não colidir com dev.
    - `api-e2e`: build `apps/api`, porta host `5001:8080`, `Database__AutoMigrate=true`, `Database__AutoSeed=true`, `CORS_ALLOWED_ORIGINS=http://localhost:3001`.
    - `web-e2e`: build `apps/web`, porta host `3001:80` com proxy apontando para `http://api-e2e:8080` (ou mesmo nome de serviço `api` dentro do projeto isolado `-p rotasync-e2e` — usando nome de serviço `api` na rede isolada `rotasync-e2e`, `apps/web/nginx.conf` funciona **sem nenhuma mudança**!).
  - Script `scripts/testing/run-e2e.sh` (usado no Linux/CI/Git Bash) + suporte no `Makefile`:
    1. `docker compose -p rotasync-e2e -f docker-compose.e2e.yml up -d --build`
    2. `trap 'docker compose -p rotasync-e2e -f docker-compose.e2e.yml down -v --remove-orphans' EXIT` (garante limpeza **inclusive após falhas**!)
    3. Aguarda `http://localhost:5001/health` retornar `200` e `http://localhost:3001` retornar `200`.
    4. Executa `E2E_BASE_URL=http://localhost:3001 E2E_API_URL=http://localhost:5001 npm --prefix apps/web run test:e2e`.
    5. `trap` derruba e limpa `rotasync-e2e`, deixando `rotasync-db` (dev) **100% intocado**!
- **Alinhamento `Makefile` e GitHub Actions (`.github/workflows/ci.yml`):**
  - `make e2e` invoca o fluxo descartável acima.
  - `make test-all` executa: `dotnet test` → `npm --prefix apps/web test` (só Vitest) → `npm --prefix apps/mobile test` (Jest) → `make e2e` (Playwright isolado).
  - `.github/workflows/ci.yml` ganha o 4º job **`e2e`** (em `ubuntu-latest`): instala deps web + Chromium do Playwright (`npx playwright install --with-deps chromium`) e executa `./scripts/testing/run-e2e.sh`!

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Concorrência Real na Rotação de Refresh Tokens (`apps/api`)

#### [ ] T01: Serializar `AuthService.RefreshAsync` com `SELECT ... FOR UPDATE` no PostgreSQL, garantir commit da revogação de família e adicionar testes HTTP concorrentes
- **Dependências:** Etapas 01–09 concluídas.
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IRefreshTokenRepository.cs` (adicionar `GetByTokenHashForUpdateAsync(string tokenHash, CancellationToken cancellationToken = default)`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/RefreshTokenRepository.cs` (implementar `GetByTokenHashForUpdateAsync` com `SELECT * FROM refresh_tokens WHERE "TokenHash" = {tokenHash} FOR UPDATE` e atualizar `RevokeFamilyAsync` com `FOR UPDATE ORDER BY "Id"`)
  - Alterar: `apps/api/src/RotaSync.Application/Features/Auth/AuthService.cs` (mover toda a lógica de `RefreshAsync` para dentro de `unitOfWork.ExecuteInTransactionAsync`, retornar resultado discriminado para commitar revogação antes de lançar `UnauthorizedException`)
  - Atualizar: `apps/api/tests/RotaSync.Application.UnitTests/Auth/AuthServiceTests.cs` (atualizar mocks para `GetByTokenHashForUpdateAsync` e `ExecuteInTransactionAsync`)
  - Criar/Ampliar: `apps/api/tests/RotaSync.Api.IntegrationTests/Auth/RefreshTokenConcurrencyTests.cs`:
    - 2 requisições HTTP simultâneas (`Task.WhenAll`) com o mesmo refresh token contra PostgreSQL real (Testcontainers): exatamente 1 recebe `200`, a outra recebe `401`, e tentar usar o refresh retornado na `200` recebe `401` (família inteira revogada!).
    - Reuso sequencial após rotação revoga família e retorna `401`.
    - Sessão independente (2º login do mesmo usuário, outra `FamilyId`) permanece válida (`200`) após a revogação da 1ª família.
- **Verificação:** `dotnet test apps/api/RotaSync.sln` (100% verde).
- **Commit sugerido:** `fix(auth): serialize refresh token rotation with Postgres FOR UPDATE and commit family revocation`

---

### Entrega 2 — Proteção de Tokens Renovados e `sessionEpoch` no Mobile (`apps/mobile`)

#### [ ] T02: Adicionar `saveUser` em `ISecureTokenStorage`, introduzir `sessionEpoch` em `http-client`/`SessionService`/`AuthContext` e corrigir `syncPermissionsFromServer` + testes
- **Dependências:** `T01` (independente tecnicamente, mas priorizado em ordem).
- **Arquivos a criar/alterar:**
  - Criar: `apps/mobile/src/features/auth/session-epoch.ts` (`getSessionEpoch`, `bumpSessionEpoch`, `resetSessionEpochForTests`)
  - Alterar: `apps/mobile/src/core/storage/secure-storage.ts` (adicionar `saveUser(user: UserIdentity): Promise<void>`)
  - Alterar: `apps/mobile/src/core/api/http-client.ts` (capturar `sessionEpoch` antes de `POST /auth/refresh`; descartar tokens e suprimir `onSessionExpired` se a sessão mudou/encerrou enquanto em voo)
  - Alterar: `apps/mobile/src/features/auth/session-service.ts` (trocar `saveSession` por `saveUser` em `syncPermissionsFromServer`; validar `sessionEpoch` e presença de `refreshToken` antes de gravar ou limpar catálogo; incrementar `sessionEpoch` em `login`/`logout`)
  - Alterar: `apps/mobile/src/features/auth/auth-context.tsx` (chamar `bumpSessionEpoch()` em `onSessionExpired`; checar `epoch` antes de aplicar `setUser` vindo de `refreshPermissions`)
  - Ampliar: `apps/mobile/src/testing/session-service.test.ts` e `permissions-sync.test.ts`:
    - `/auth/me` com access token expirado → `httpClient` rotaciona refresh token → `syncPermissionsFromServer` atualiza `user` mantendo o **novo** refresh token → renovação posterior funciona com o token novo!
    - Resposta atrasada de `/auth/me` ou `/auth/refresh` após `logout()` **não** restaura sessão nem regrava tokens no `SecureStore`.
- **Verificação:** `npm.cmd --prefix apps/mobile test -- session-service permissions-sync` e `typecheck`.
- **Commit sugerido:** `fix(mobile): preserve rotated refresh tokens on permission sync and guard against stale session responses`

---

### Entrega 3 — Propriedade Persistente do SQLite e Isolamento Entre Contas (`apps/mobile`)

#### [ ] T03: Persistir `local_data_owner_id` em `sync_meta`, tratar bases legadas/desconhecidas, bloquear vazamento entre contas com opção de retorno ou descarte e proteger `SyncEngine` contra sessão trocada
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/mobile/src/core/database/local-owner.ts` (`LOCAL_DATA_OWNER_ID_KEY`, `LOCAL_DATA_OWNER_EMAIL_KEY`, `getLocalDataOwner`, `setLocalDataOwner`, `resolveLocalDataOwner` tratando bases legadas/desconhecidas)
  - Alterar: `apps/mobile/src/features/auth/types.ts` (`LoginResult`: `{ status: 'authenticated'; user: UserIdentity } | { status: 'account_conflict'; previousOwnerEmail: string | null; pendingCount: number }`)
  - Alterar: `apps/mobile/src/features/auth/session-service.ts` (`login(email, password, options?: { forceDiscardOtherAccount?: boolean })` aplicando as regras da seção 3.3 e gravando `local_data_owner_id`)
  - Alterar: `apps/mobile/src/features/auth/auth-context.tsx` e `apps/mobile/src/features/auth/screens/login-screen.tsx` (exibir modal de conflito de conta oferecendo **Voltar para a conta anterior** ou **Descartar dados locais e entrar**; manter `orders` preservados em expiração `401`)
  - Alterar: `apps/mobile/src/features/sync/catalog-sync-service.ts`, `order-sync-service.ts`, `order-status-sync-service.ts` e `sync-engine.ts` (aceitar `getSessionEpoch` e abortar gravação SQLite se `epoch` mudou durante I/O HTTP)
  - Criar/Ampliar testes: `apps/mobile/src/testing/account-isolation.test.ts` (expiração `401` + reautenticação mesma conta preserva pendências; entrada de outra conta com pendências retorna `account_conflict` sem expor nem apagar dados; `forceDiscardOtherAccount: true` limpa e isola; base legada sem `local_data_owner_id` e `SecureStore` vazio bloqueia acesso até descarte; resposta atrasada de `SyncEngine` após troca de conta não altera SQLite).
- **Verificação:** `npm.cmd --prefix apps/mobile test` e `typecheck`.
- **Commit sugerido:** `fix(mobile): persist SQLite data owner and enforce cross-account isolation on login and sync`

---

### Entrega 4 — Separação Vitest/Playwright, Estabilização de Testes e Stack E2E Descartável (`apps/web`, `apps/mobile`, `Makefile`, `.github`)

#### [ ] T04: Restringir Vitest em `vite.config.ts`, estabilizar testes lentos/instáveis de Web e Mobile e criar `docker-compose.e2e.yml` + script isolado integrado a `make e2e`, `make test-all` e CI
- **Dependências:** `T01`–`T03`
- **Arquivos a criar/alterar:**
  - Alterar: `apps/web/vite.config.ts` (`include: ['src/**/*.{test,spec}.{ts,tsx}']`, `exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**']`)
  - Inspecionar e estabilizar (após reprodução): `apps/web/src/testing/order-form-page.test.tsx`, `apps/web/src/testing/seller-permissions-modal.test.tsx` e `apps/mobile/src/testing/orders-screens.test.tsx` (interações determinísticas + espera adequada sem flakiness)
  - Criar: `docker-compose.e2e.yml` (serviços `db` com `tmpfs`, `api` na porta `5001:8080`, `web` na porta `3001:80`, `Database__AutoMigrate=true`, `Database__AutoSeed=true`, `CORS_ALLOWED_ORIGINS=http://localhost:3001`)
  - Criar: `scripts/testing/run-e2e.sh` (sobe `-p rotasync-e2e -f docker-compose.e2e.yml`, `trap ... EXIT` derruba `down -v --remove-orphans`, aguarda `/health` em `:5001` e `:3001`, roda `E2E_BASE_URL=http://localhost:3001 E2E_API_URL=http://localhost:5001 npm --prefix apps/web run test:e2e`)
  - Alterar: `apps/web/tests/e2e/order-approval-dashboard.spec.ts` (ler `E2E_API_URL` com fallback `http://localhost:5000` em todas as chamadas `request`!)
  - Alterar: `Makefile` (`e2e` executando `bash scripts/testing/run-e2e.sh`; `test-all` executando API + Web Vitest + Mobile Jest + `e2e`)
  - Alterar: `.github/workflows/ci.yml` (adicionar job `e2e` em `ubuntu-latest` executando `./scripts/testing/run-e2e.sh` após instalar Chromium do Playwright)
- **Verificação:**
  1. `npm.cmd --prefix apps/web test` (apenas Vitest, 100% verde, sem coletar Playwright).
  2. Repetir testes estabilizados (`order-form-page`, `seller-permissions-modal`, `orders-screens`) 3× seguidas.
  3. Registrar contagens do banco de desenvolvimento → rodar `make test-all` **2× consecutivas** → confirmar 100% verde nas duas e que o banco de desenvolvimento **não sofreu nenhuma alteração**!
- **Commit sugerido:** `test(ci): isolate Vitest from Playwright, stabilize flaky tests, and run E2E on disposable stack`

---

### Entrega 5 — Revisão de Documentação, Relatórios e Preparação da Release `v1.0.0`

#### [ ] T05: Revisar documentação (README PT-BR/EN, ADRs, `.env.example`), validar builds + export Android + fluxo manual e preparar notas da release `v1.0.0`
- **Dependências:** `T01`–`T04`
- **Arquivos a alterar/criar:**
  - Alterar: `docs/decisions/ADR-002-jwt-refresh-rotation-and-permissions.md` e `ADR-003-offline-first-sqlite-and-idempotency.md` (documentar `SELECT ... FOR UPDATE`, `sessionEpoch` e `local_data_owner_id`)
  - Alterar: `README.md` e `README.en.md` (atualizar seção de testes explicando o ambiente E2E descartável e `make test-all`; conferir links, badge, capturas e limitações)
  - Criar: `docs/plans/10-hardening-publicacao/summary.md`, `docs/plans/10-hardening-publicacao/manual-tests.md` e `docs/plans/10-hardening-publicacao/release-v1.0.0.md` (notas prontas da release `v1.0.0`)
- **Verificação:** `dotnet build -c Release`, `npm --prefix apps/web run build`, `npm --prefix apps/mobile run typecheck`, `npx expo export --platform android`, `git status` limpo (sem `.env` nem `.agents/`).
- **Commit sugerido:** `docs: update ADRs, bilingual README, and add Stage 10 hardening summary and v1.0.0 release notes`

---

### Entrega 6 — Publicação Remota, Conferência da CI, Release `v1.0.0` e Vídeo (Requer Ação/Autorização Externa)

#### [ ] T06: Publicar commits no GitHub, conferir os 4 jobs da CI (`api`, `web`, `mobile`, `e2e`), publicar release `v1.0.0` e atualizar link do vídeo nos READMEs
- **Dependências:** `T05` + **autorização/execução externa do usuário** (`git push` é bloqueado por regra local do terminal; release, vídeo e deploy opcional dependem de conta/gravação do usuário).
- **Ações:**
  1. Usuário executa `git push origin main`.
  2. Conferir no GitHub Actions que os 4 jobs (`api`, `web`, `mobile`, `e2e`) passaram no commit publicado e registrar o ID/URL da execução em `summary.md`.
  3. Criar tag `v1.0.0` e publicar Release usando `docs/plans/10-hardening-publicacao/release-v1.0.0.md`.
  4. Gravar vídeo de 2–3 min (roteiro em `docs/plans/09-finalizacao/demo-checklist.md`) e incluir o link real em `README.md` e `README.en.md`.
  5. *(Opcional)* Publicar deploy demo com HTTPS/CORS/sandbox ou registrar explicitamente como opcional pendente.

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`10-hardening-publicacao.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| **E01** | Rotação concorrente segura no PostgreSQL (`FOR UPDATE`), detecção de reuso com commit da revogação de família, sessões independentes preservadas, testes HTTP concorrentes | `T01` | `RefreshTokenConcurrencyTests` (Testcontainers) | 1× `200` + 1× `401` em paralelo; sucessor revogado (`401`); outra `FamilyId` continua `200` |
| **E02** | `syncPermissionsFromServer` não sobrescreve tokens renovados; `sessionEpoch` bloqueia respostas atrasadas de sessão encerrada/outra conta | `T02` | `session-service.test.ts`, `permissions-sync.test.ts` | `/auth/me` com token expirado rotaciona e preserva novo refresh; resposta atrasada ignorada |
| **E03** | `local_data_owner_id` em `sync_meta`, mesma conta recupera pendências pós-401, outra conta bloqueada com alerta/descarte, bases legadas tratadas, `SyncEngine` protegido contra troca de conta | `T03` | `account-isolation.test.ts` + modo avião | Reautenticação preserva pendências; troca de conta retorna `account_conflict`; base legada protegida |
| **E04** | Vitest separado de Playwright, testes instáveis corrigidos, Playwright em stack descartável (`docker-compose.e2e.yml`) preservando banco dev, integrado a `make test-all` e CI | `T04` | `npm test` (Web), 3× testes estabilizados, 2× `make test-all`, CI `e2e` | Vitest não coleta Playwright; 2× `make test-all` verdes com banco dev intocado |
| **E05** | Revisão Git/docs/ADRs/READMEs, push + conferência CI real, release `v1.0.0`, vídeo 2–3 min e deploy opcional | `T05`, `T06` | `git status`, builds, export Android, GitHub Actions, release | Docs atualizados; itens externos registrados com evidência ou pendentes |
| **CA01** | 2 renovações concorrentes → máx 1 par; reuso `401` invalida família; sessão independente válida | `T01` | `RefreshTokenConcurrencyTests` | Passa contra PostgreSQL real |
| **CA02** | Mobile mantém refresh rotacionado ao atualizar permissões; nova renovação funciona; resposta atrasada não restaura sessão | `T02` | `session-service.test.ts` | Todos os asserts verdes |
| **CA03** | Pós-expiração mesma conta recupera pendências; outra conta não vê nem envia dados da anterior (mesmo sem credenciais) | `T03` | `account-isolation.test.ts` | Isolamento 100% comprovado com `sql.js` |
| **CA04** | Revogação de consulta limpa/bloqueia catálogo; modo avião respeita últimas permissões e pendências | `T03` | `permissions-sync.test.ts`, `account-isolation.test.ts` | Catálogo limpo/bloqueado sem perder pendências |
| **CA05** | `npm test` web roda só Vitest; Playwright roda independente | `T04` | `npm --prefix apps/web test` + `make e2e` | Saídas limpas e separadas |
| **CA06** | Web e Mobile passam com regressões; testes instáveis repetidos sem falha | `T04` | 3× `order-form-page`, `seller-permissions-modal`, `orders-screens` | 0 timeouts / 0 falhas |
| **CA07** | 2× `make test-all` consecutivos passam em ambiente isolado; banco dev mantém contagens e saldos anteriores | `T04` | Snapshot banco dev antes/depois + 2× `make test-all` | Contagens e estoques dev idênticos antes e depois |
| **CA08** | Builds API/Web, typecheck, export Android passam + fluxo manual offline → aprovação registrado | `T05` | Comandos de build + emulador/web | Exit 0 em todos + registro em `manual-tests.md` |
| **CA09** | Commit no remoto e todos os jobs CI (inclusive `e2e`) verdes; sem segredos/artefatos | `T06` | GitHub Actions pós-push | URL/ID da execução verde |
| **CA10** | Release `v1.0.0` publicada; READMEs, vídeo e links conferidos; deploy registrado | `T06` | GitHub Release + revisão READMEs | Release e links verificados |

---

## 6. Validação Final

### Comandos por diretório (executar na ordem)
1. **API (`apps/api`):**
   - `dotnet build apps/api/RotaSync.sln -c Release` → 0 erros, 0 warnings `NU1903`.
   - `dotnet test apps/api/RotaSync.sln` → 100% verde (incluindo `RefreshTokenConcurrencyTests`).
2. **Web (`apps/web`):**
   - `npm.cmd --prefix apps/web run build` → `tsc -b && vite build` exit `0`.
   - `npm.cmd --prefix apps/web test` → apenas Vitest, 100% verde (repetir `order-form-page` e `seller-permissions-modal` 3×).
3. **Mobile (`apps/mobile`):**
   - `npm.cmd --prefix apps/mobile run typecheck` → exit `0`.
   - `npm.cmd --prefix apps/mobile test` → 100% verde (incluindo `account-isolation.test.ts` e 3× `orders-screens.test.tsx`).
   - `Push-Location apps\mobile; npx.cmd expo export --platform android --output-dir .expo-check` → bundle gerado sem erros (remover `.expo-check` após).
4. **Isolamento E2E + `make test-all` (raiz `c:\Workspaces\RotaSync`):**
   - Consultar contagem de pedidos e saldo de `ROT-021` no banco de desenvolvimento (`localhost:5000`).
   - Executar **`make test-all`** (1ª vez) → 100% verde (API + Web Vitest + Mobile Jest + Playwright sobre `rotasync-e2e`).
   - Executar **`make test-all`** (2ª vez consecutiva) → 100% verde.
   - Reconsultar contagem de pedidos e saldo de `ROT-021` no banco de desenvolvimento → **idênticos ao valor inicial**!
   - Confirmar `docker ps -a | Select-String rotasync-e2e` → vazio (ambiente descartável removido).

### Checklist de publicação
- [ ] `T01`–`T05` concluídas e commitadas em Conventional Commits.
- [ ] 2× `make test-all` consecutivos verdes com banco de desenvolvimento intocado.
- [ ] `git push origin main` executado pelo usuário e 4 jobs da CI (`api`, `web`, `mobile`, `e2e`) verdes no GitHub.
- [ ] Release `v1.0.0` publicada no GitHub para o commit validado.
- [ ] Vídeo de demonstração gravado e link adicionado em `README.md` e `README.en.md`.
- [ ] Deploy demo publicado ou marcado explicitamente como opcional pendente.

### Bloqueios concretos
- **`git push` / GitHub Actions remoto / GitHub Release:** a regra de segurança do terminal bloqueia `git push` pelo agente; a publicação no remoto e criação da Release `v1.0.0` dependem de execução pelo usuário (ou CLI `gh` autorizada por ele).
- **Vídeo de demonstração e deploy opcional:** dependem de gravação/hospedagem externa do usuário.
