# 06 — Pedidos e dashboard na web — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 06](../../specs/06-web-pedidos.md) · [Resumo da implementação](summary.md)

- [x] Build de produção `tsc -b && vite build` passou com **0 erros**.
- [x] Vitest **27/27** passaram (filtros, paginação, matriz de ações do Admin nos 4 status, Seller sem ações/dashboard, desistência de confirmação, erros `409`, invalidação coordenada, 3 seletores de período, estado vazio e acessibilidade).
- [x] Container `rotasync-web` reconstruído no Docker Compose e servindo em `http://localhost:3000`.
- [x] `agent-browser` confirmou login Admin redirecionando para `/dashboard` (`Total vendido`), navegação para `/orders` e zero erros de console.
