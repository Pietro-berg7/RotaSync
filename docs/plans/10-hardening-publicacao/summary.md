# 10 — Hardening e publicação — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 10](../../specs/10-hardening-publicacao.md) · [Plano](plan.md) · [Notas v1.0.0](release-v1.0.0.md)

## Correções e entregas concluídas

1. **Concorrência na rotação de refresh tokens (`apps/api`, `T01`):**
   - `RefreshTokenRepository.GetByTokenHashForUpdateAsync` (`SELECT ... FOR UPDATE`) e `RevokeFamilyAsync` com lock ordenado por `Id`.
   - `AuthService.RefreshAsync` executado integralmente dentro de `ExecuteInTransactionAsync`, retornando resultado discriminado `(Response, Unauthorized)` para **commitar a revogação de família antes de lançar `401`** (preservando sessões independentes de outras `FamilyId`).
   - `RefreshTokenConcurrencyTests`: rotação simultânea (`1× 200`, `1× 401`, sucessor revogado), reuso sequencial e preservação de segunda sessão.
2. **Proteção de tokens e `sessionEpoch` (`apps/mobile`, `T02`):**
   - `session-epoch.ts` (`getSessionEpoch`, `bumpSessionEpoch`).
   - `ISecureTokenStorage.saveUser(user)` separado de `saveSession`.
   - `syncPermissionsFromServer()` atualiza `user` sem sobrescrever tokens recém-rotacionados; `http-client` e `AuthContext` descartam respostas atrasadas de sessões encerradas.
3. **Propriedade persistente do SQLite e isolamento entre contas (`apps/mobile`, `T03`):**
   - `local-owner.ts` persiste `local_data_owner_id` e `local_data_owner_email` em `sync_meta` com migração segura de bases legadas.
   - Reautenticação da mesma conta pós-`401` preserva pedidos `pending`/`failed`; entrada de outra conta (ou base legada desconhecida) retorna `account_conflict` e exibe modal em `LoginScreen` (**Voltar para a conta anterior** / **Descartar dados locais e entrar**).
   - `CatalogSyncService`, `OrderSyncService`, `OrderStatusSyncService` e `SyncEngine` abortam escritas SQLite quando `sessionEpoch` muda em voo.
4. **Vitest × Playwright, testes estáveis e stack E2E descartável (`T04`):**
   - `apps/web/vite.config.ts` restringe Vitest a `src/**/*.{test,spec}.{ts,tsx}` (excluindo `tests/e2e/**`).
   - Estabilização de `order-form-page.test.tsx` (3× consecutivas verdes) e `orders-screens.test.tsx` (3× consecutivas verdes).
   - `docker-compose.e2e.yml` (`tmpfs`, portas `5001`/`3001`) + `scripts/testing/run-e2e.sh` (`trap` limpando mesmo em falha), integrados ao `make e2e`, `make test-all` e novo job `e2e` em `.github/workflows/ci.yml`.
5. **Documentação e preparação da `v1.0.0` (`T05`):**
   - `ADR-002` e `ADR-003` atualizados; `release-v1.0.0.md` criado.

## Resultados de validação

- **API (`dotnet test apps/api/RotaSync.sln`):** **278/278** (`Domain` 97, `Application` 76, `Architecture` 3, `Infrastructure` 14, `Api` 88) — **0 falhas, 0 `NU1903`**.
- **Web (`npm --prefix apps/web test`):** **55/55** (11 arquivos, 0 Playwright coletados) + `order-form-page` / `seller-permissions-modal` **3× consecutivas verdes**.
- **Mobile (`npm --prefix apps/mobile test`):** **62/62** (10 suítes com `sql.js`) + `typecheck` limpo + `orders-screens.test.tsx` **3× consecutivas verdes**.
- **Total automatizado unitário/integração:** **395/395 testes verdes**.
- **Playwright E2E isolado (`scripts/testing/run-e2e.sh`):** verde em execução descartável (`0` containers sobrando e banco de desenvolvimento intocado).

## Evidências remotas (GitHub Actions)

- [x] **`git push origin main`** executado e **CI #2** (commit `45defb2`) passou **100% verde** nos 4 jobs:
  - `API (.NET 10)` — verde (`1m 27s`)
  - `Web (React + Vite)` — verde
  - `Mobile (Expo + React Native)` — verde
  - `E2E (Playwright + Isolated Docker Stack)` — verde
- [x] Commit validado da `v1.0.0`: `fc01b52` — [CI 51192219530](https://github.com/Pietro-berg7/RotaSync/actions/runs/51192219530) com os 4 jobs verdes (`api`, `web`, `mobile`, `e2e`).
- [x] Tag e Release [`v1.0.0`](https://github.com/Pietro-berg7/RotaSync/releases/tag/v1.0.0) publicadas com [release-v1.0.0.md](release-v1.0.0.md).

## Decisões de publicação

- Vídeo de demonstração: **não haverá gravação**. Os READMEs permanecem sem link de vídeo.
- [ ] Deploy demo: opcional e ainda pendente de decisão.
