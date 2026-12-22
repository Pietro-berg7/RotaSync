# 06 — Pedidos e dashboard na web — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 06](../../specs/06-web-pedidos.md) · [Plano](plan.md) · [Checklist de testes manuais](manual-tests.md)

## Visão geral

A **Etapa 06** concluiu todo o painel administrativo web em `apps/web` com acompanhamento e transições de pedidos, **Dashboard** administrativo em **Recharts** (usando exclusivamente tokens Slate Navy), proteção por papel (`AdminGuard`) contra acesso direto por URL e suíte Vitest expandida para **27/27 testes**.

---

## Principais entregas

- **Dependência & Setup:** `recharts` instalado em `apps/web/package.json` e mock de `ResizeObserver` em `src/testing/setup.ts`.
- **Pedidos (`apps/web/src/features/orders/`):**
  - `types.ts`, `order-status.ts`, `orders-api.ts`.
  - `orders-page.tsx`: filtros (`status`, `from`, `to`, e `sellerId` exclusivo de `Admin` derivado dos pedidos existentes sem rota nova na API), reset para `page = 1` ao filtrar, paginação (`pageSize = 10`), badge de status e navegação para `/orders/:id` (sem criação de pedido na web).
  - `order-details-page.tsx`: itens, totais, observação, matriz papel × status × ações, `Modal` de confirmação (desistir não envia requisição), envio de `{ version }`, tratamento de `409` (`INSUFFICIENT_STOCK`, `VERSION_CONFLICT`, `INVALID_ORDER_TRANSITION`), tratamento de `403`/`404` e invalidação de `['orders']`, `['products']` e `['dashboard']`.
- **Dashboard (`apps/web/src/features/dashboard/`):**
  - `types.ts`, `date-range.ts`, `dashboard-api.ts`.
  - `dashboard-page.tsx`: seletor de período (`7 dias`, `30 dias` padrão e `Personalizado` com validação `from <= to`), 3 cartões KPI (`Total vendido`, `Pedidos`, `Ticket médio`), gráfico de barras **Recharts** (`Vendas por dia`) usando `var(--color-*)` e ranking top 5 (`Produtos mais vendidos`), com estados vazio, loading e erro.
- **Rotas e Acessibilidade (`apps/web/src/app/`):**
  - `AdminGuard` em `guards.tsx` redirecionando `Seller` de `/dashboard` → `/orders`.
  - Links `Dashboard` (`Admin`) e `Pedidos` (ambos) em `layout.tsx`.
  - `<HomeRedirect />` na raiz `/` em `router.tsx`.
  - `<label htmlFor>`, `aria-pressed` e `focus-visible:ring-2`.

---

## Validações executadas

- **Build:** `tsc -b && vite build` → **0 erros**.
- **Vitest + Testing Library:** **27/27 passaram** (6 arquivos).
- **Docker Compose + Nginx:** `rotasync-web` reconstruído em `http://localhost:3000`.
- **Navegador real (`agent-browser`):** login Admin → `/dashboard` (`Total vendido`), `/orders`, **zero erros de console**.
