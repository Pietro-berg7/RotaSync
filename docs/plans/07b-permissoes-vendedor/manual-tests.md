# 07b — Permissões por vendedor e pedidos na web — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 07b](../../specs/07b-permissoes-vendedor.md) · [Resumo](summary.md)

## Automatizados (concluídos)

- [x] API (`dotnet test apps/api/RotaSync.sln`): **271/271** verdes (incluindo `[Theory]` das 12 permissões permitidas/negadas, JWT antigo, dependências `400`, chaves desconhecidas `400`, isolamento, `stockQty = 0`, `snapshot` vazio, `PUT`/`DELETE` `Pending` com `xmin`, corrida com aprovação e `ORDER_DELETED`).
- [x] Web (`npm --prefix apps/web test` + `build`): **55/55** verdes (11 arquivos).
- [x] Mobile (`npm --prefix apps/mobile test` + `typecheck`): **30/30** verdes (6 suítes com SQLite real `sql.js`).

## Roteiro manual com Admin e dois vendedores

1. **Admin — matriz de permissões e seed:**
   - [x] Logar em `http://localhost:3000` como Admin → ir em **Vendedores**.
   - [x] Criar `Vendedor B` (deve nascer com permissões padrão).
   - [x] Abrir **Editar → Permissões** do `Vendedor RotaSync` (`Vendedor A`), habilitar `orders.update`, `orders.delete` e `products.create`, salvar e confirmar que `Vendedor B` permaneceu com os padrões.
   - [x] Reexecutar `make seed` e reabrir `Vendedor A` → confirmar matriz preservada.
2. **Vendedor A — criação/edição de pedido e produto:**
   - [x] Logar na Web como `Vendedor A` → clicar em **Novo pedido**, criar pedido `Pending` e confirmar redirecionamento para o detalhe (`#1026`, `R$ 32,70`).
   - [x] Editar o pedido `Pending` alterando itens → confirmar recálculo do total pelo servidor (`5x` → `R$ 54,50`).
   - [x] Confirmar exibição de **Novo produto** em `/products` e ausência dos botões **Editar**, **Excluir** e **Ajustar estoque** (criação com `stockQty = 0` validada em testes de integração e Vitest).
   - [x] Confirmar redirecionamento ao acessar `/sellers` ou `/dashboard`.
   - [x] Excluir logicamente o pedido `#1026` pela tela de detalhes e confirmar retorno para `/orders`.
3. **Vendedor B — isolamento:**
   - [x] Isolamento de pedidos e ausência de ações cobertos por `SellerPermissionsEndpointsTests` e `OrderUpdateAndDeleteTests` (e `Vendedor B` testado sem permissões no item 4).
4. **Revogação ao vivo e `/no-access`:**
   - [x] Admin revoga `customers.read` e `orders.create` do `Vendedor A` → ao disparar `window.focus` sem relogar, `Clientes` e `Novo pedido` somem imediatamente.
   - [x] Admin remove todas as permissões de `Vendedor B` → ao logar, cai em `/no-access` (`Sem permissões de acesso`) sem loop.
5. **App Mobile (emulador Android):**
   - [x] Com `customers.read` revogado, logado no emulador `Medium Phone API 36.0` (Expo Go) → aba **Clientes** exibiu **"Acesso não permitido — Você não tem permissão para consultar clientes."** enquanto **Produtos** permaneceu acessível.
   - [x] Restaurado `customers.read` na API, retomado o app (`AppState` → `active`) e tocado em **Sincronizar catálogo** → `30` clientes e `38` produtos sincronizados e aba **Clientes** voltou a listar todos os registros.
   - [x] Fluxo de expiração de sessão também observado ao vivo (`Sua sessão expirou. Faça login novamente.`).
   - *Observação menor registrada para Etapa 08:* a label `Última sincronização` na aba **Clientes** já montada manteve o timestamp anterior após sincronizar em outra aba (atualizar com `useFocusEffect` na Etapa 08).
