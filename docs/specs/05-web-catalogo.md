# 05 — Base web, login e cadastros

[Roteiro](../README.md) · [Referência comum](referencia.md)

Permitir que o administrador mantenha clientes e produtos e que o vendedor consulte o catálogo.

## Pré-requisitos

Autenticação e catálogo da API disponíveis.

## Entregas

1. Projeto Vite com Tailwind v4, rotas, layout com menu lateral e tema claro Slate Navy (modo escuro opcional).
2. Antes das telas, criar os tokens em `web/src/index.css` e Button, Input, Badge, Card, Modal e Table com variantes em `web/src/components/ui`. Usar React Router, TanStack Query e react-hook-form.
3. Cliente HTTP (axios ou fetch) com interceptador: anexa o access token; em 401 faz um único refresh compartilhado entre requisições simultâneas, repete a original e, se falhar, desloga.
4. Tokens: access em memória e refresh em localStorage (documentar no README o trade-off e que em produção o ideal é cookie httpOnly). Ao carregar/recarregar a página com refresh salvo, executar bootstrap de sessão (`POST /auth/refresh` + `GET /auth/me`) antes de redirecionar para `/login`.
5. Telas: login (com mensagens de erro), lista de clientes e de produtos com busca com debounce de 300 ms, paginação, formulário em modal com validação zod espelhando a API, modal de ajuste de estoque para Admin (`POST /products/{id}/stock-adjustments`, mantendo `StockQty` somente leitura na edição e enviando `version`), confirmação de exclusão, estados de carregando, vazio e erro.
6. Rota protegida por papel; Seller não vê menus de escrita.
7. Adicionar o serviço web no compose (build do Vite servido por nginx) e o alvo make web para rodar em modo dev.

## Critérios de aceite

Usar Vitest e Testing Library, relógio controlado no debounce e respostas HTTP simuladas. Conferir também o build servido pelo Compose.

- [ ] Login válido abre a área protegida e recarregar a página preserva a sessão via refresh. Credenciais inválidas exibem erro e acesso sem sessão redireciona ao login.
- [ ] Três respostas 401 simultâneas geram um refresh e repetem as três chamadas. Falha na renovação encerra a sessão sem loop.
- [ ] Seller consulta listas sem controles de escrita. Admin cria, edita, ajusta estoque (com motivo obrigatório e exibição de erro 422/409) e confirma exclusões nos dois cadastros.
- [ ] Formulário bloqueia CPF inválido e campos obrigatórios vazios. Erros de duplicidade da API ficam visíveis.
- [ ] A busca dispara após 300 ms da última alteração. Paginação e estados de carregamento, vazio e erro funcionam nas duas listas.
- [ ] A web abre pelo nginx no Compose e por make web em desenvolvimento.

Anterior · [04 · Pedidos, estoque e dashboard na API](04-pedidos-api.md)

Próxima etapa · [06 · Pedidos e dashboard na web](06-web-pedidos.md)
