# 05 — Base web, login e cadastros — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 05](../../specs/05-web-catalogo.md) · [Checklist de testes manuais](manual-tests.md)

## Visão geral

A **Etapa 05** entregou o painel administrativo web em `apps/web` com **React 19 + TypeScript + Vite + Tailwind CSS v4** (tema Slate Navy claro padrão e suporte a escuro), UI Kit base em tokens, cliente HTTP Axios com **single-flight refresh** compartilhado para `401` simultâneos, bootstrap de sessão no reload, login, listas de clientes e produtos com busca (debounce 300 ms), paginação, modais com validação `zod`, ajuste de estoque com `version` e erros `422`/`409`, controle por papel (`Admin` vs `Seller`) e serviço `web` com **Nginx** no Docker Compose.

---

## Trade-off de armazenamento de tokens

- **Access token:** mantido **apenas em memória** (módulo `http-client.ts`).
- **Refresh token:** mantido em `localStorage` (`rotasync_refresh_token`) para preservar a sessão ao recarregar a página (bootstrap `POST /api/auth/refresh` + `GET /api/auth/me` antes de redirecionar para `/login`).
- **Nota de produção:** em produção, o ideal é armazenar o refresh token em cookie **`HttpOnly; Secure; SameSite=Strict`** para reduzir superfície de ataque contra XSS.

---

## Principais entregas

- **Configuração & Deploy:** `apps/web/package.json`, `vite.config.ts` (proxy `/api` → `localhost:5000` + Vitest), `tsconfig.json`, `index.html`, `src/index.css` (tokens Slate Navy Tailwind v4), `Dockerfile` multi-stage (`node:22-alpine` → `nginx:1.27-alpine`), `nginx.conf` (SPA fallback + proxy `/api/` → `http://api:8080`), serviço `web` no `docker-compose.yml`, alvo `make web` e inclusão de `vitest` em `make test-all`.
- **UI Kit (`apps/web/src/components/ui`):** `Button`, `Input`, `Badge`, `Card`, `Modal` e `Table`.
- **Infraestrutura compartilhada (`apps/web/src/shared`):** `http-client.ts` (single-flight refresh), `api-error.ts` (RFC 7807 ProblemDetails), `use-debounce.ts` (300 ms), `brazilian-document.ts` (CPF/CNPJ), `brazilian-states.ts` (27 UFs), `format.ts`.
- **Features:**
  - `features/auth`: `auth-api.ts`, `auth-store.tsx`, `login-page.tsx`, `types.ts`.
  - `features/customers`: lista com busca debounced, paginação, estados de loading/empty/error, `customer-modal.tsx` (`zod` + erro `409`), exclusão com confirmação.
  - `features/products`: lista com busca debounced, `onlyActive`, paginação, `product-modal.tsx` (`StockQty` somente leitura na edição + envio de `version`), `stock-adjustment-modal.tsx` (`delta != 0`, `reason` obrigatório, `version`, erros `422`/`409`), exclusão com confirmação.
- **App Shell (`apps/web/src/app`):** `guards.tsx`, `layout.tsx` (sidebar Slate Navy + toggle de tema), `router.tsx`, `app.tsx`.

---

## Validações executadas

- **Build:** `tsc -b && vite build` → **0 erros**.
- **Vitest + Testing Library:** **9/9 passaram** (`auth-interceptor.test.ts` 2/2, `validation-and-debounce.test.ts` 3/3, `customers-products.test.tsx` 4/4).
- **Docker Compose + Nginx:** `http://localhost:3000` (`HTTP 200`) + proxy `/api/*` → `api:8080`.
- **E2E com `agent-browser`:** redirecionamento para `/login`, login Admin → `/customers` (`30 clientes no total`), reload preservando sessão via refresh token, `/products` exibindo `Novo produto` e **zero erros de console**.
