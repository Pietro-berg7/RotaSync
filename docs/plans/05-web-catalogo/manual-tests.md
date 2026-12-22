# 05 — Base web, login e cadastros — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 05](../../specs/05-web-catalogo.md) · [Resumo da implementação](summary.md)

- [x] `http://localhost:3000` redireciona usuário sem sessão para `/login`.
- [x] Login válido (`admin@rotasync.dev` / `Admin@123`) abre `/customers` e exibe `30 clientes no total`.
- [x] Recarregar a página (`F5` / `open /customers`) preserva a sessão via refresh token sem voltar ao login.
- [x] Navegação para `/products` carrega os produtos e exibe controles de escrita para `Admin` (`Novo produto`), com zero erros de console.
- [x] Nginx proxy `/api/*` → `http://api:8080` validado (`login` e `GET /api/customers`).
- [x] Vitest **9/9** passaram (single-flight 3×401 → 1 refresh, falha sem loop, CPF/CNPJ/UF, debounce 300 ms, Seller read-only, empty state e ajuste exigindo motivo).
- [x] Build de produção `tsc -b && vite build` passou com 0 erros.
- [x] Conferência visual no navegador (`agent-browser`) com usuário `seller@rotasync.dev`: `/customers` (`30 clientes no total`) e `/products` renderizados em modo somente leitura (sem `Novo cliente`, `Novo produto`, `Ajustar`, `Editar` ou `Excluir`) e zero erros de console.
