# 09 — CI, validação e apresentação — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 09](../../specs/09-finalizacao.md) · [Plano](plan.md) · [Testes manuais](manual-tests.md) · [Checklist de demo](demo-checklist.md)

## O que foi entregue

- **Segurança (`T01`):**
  - `CorsExtensions.cs` com CORS restrito via `CORS_ALLOWED_ORIGINS` / `Cors:AllowedOrigins` (sem `AllowAnyOrigin()`).
  - `SecurityHeadersMiddleware.cs` na API e headers equivalentes + `server_tokens off;` em `apps/web/nginx.conf`.
  - `.env.example` e `docker-compose.yml` atualizados com `CORS_ALLOWED_ORIGINS`.
  - `SSH.NET` atualizado para `2026.0.0` em `Directory.Packages.props` — **zero alertas `NU1903`** em toda a solução .NET.
  - `SecurityHeadersAndCorsTests.cs` (`4/4` passando).
- **Polimentos Mobile (`T01`):**
  - `OfflineBanner` com safe-area superior (`useSafeAreaInsets`) para não colar na status bar do Android.
  - `create-order.tsx` redirecionando para `/(private)/(tabs)/orders` após salvar.
- **Playwright E2E + `Makefile` (`T02`):**
  - `@playwright/test` configurado em `apps/web/playwright.config.ts`.
  - `apps/web/tests/e2e/order-approval-dashboard.spec.ts` cria seu próprio pedido `Pending` com UUID único, aprova via UI como Admin e compara os deltas exatos de estoque e `/dashboard` (**2× consecutivas passando** sem reset: `7.1s` e `6.9s`).
  - Alvo `make e2e` adicionado e integrado ao `make test-all`.
- **GitHub Actions CI (`T03`):**
  - `.github/workflows/ci.yml` com 3 jobs independentes (`api`, `web`, `mobile`) e caches de NuGet e npm.
- **Portfólio & Documentação (`T04`):**
  - `README.md` (PT-BR) e `README.en.md` (EN) com selo CI, capturas reais em `docs/screenshots/`, diagramas Mermaid, `make setup`, usuários demo, Expo Go, decisões técnicas e limitações.
  - 3 ADRs em `docs/decisions/` (`ADR-001`, `ADR-002`, `ADR-003`).
  - Coleção de requisições da API em `docs/api/rotasync.http` e `docs/api/rotasync.postman_collection.json`.
  - `docs/plans/09-finalizacao/demo-checklist.md` (revisão de commits, roteiro de vídeo e seção condicional de deploy).

## Pendências externas (dependem do usuário)

- **CI remota no GitHub:** será executada automaticamente após `git push`.
- **Vídeo de demonstração e deploy opcional:** checklist pronto em `demo-checklist.md`.
