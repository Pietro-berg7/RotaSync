# 07b — Permissões por vendedor e pedidos na web — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 07b](../../specs/07b-permissoes-vendedor.md) · [Resumo](summary.md)

## Automatizados (concluídos)

- [x] API (`dotnet test apps/api/RotaSync.sln`): **271/271** verdes (incluindo `[Theory]` das 12 permissões permitidas/negadas, JWT antigo, dependências `400`, chaves desconhecidas `400`, isolamento, `stockQty = 0`, `snapshot` vazio, `PUT`/`DELETE` `Pending` com `xmin`, corrida com aprovação e `ORDER_DELETED`).
- [x] Web (`npm --prefix apps/web test` + `build`): **55/55** verdes (11 arquivos).
- [x] Mobile (`npm --prefix apps/mobile test` + `typecheck`): **30/30** verdes (6 suítes com SQLite real `sql.js`).

## Roteiro manual com Admin e dois vendedores

1. **Admin — matriz de permissões e seed:**
   - [ ] Logar em `http://localhost:3000` como Admin → ir em **Vendedores**.
   - [ ] Criar `Vendedor B` (deve nascer com permissões padrão).
   - [ ] Abrir **Editar → Permissões** do `Vendedor RotaSync` (`Vendedor A`), habilitar `orders.update`, `orders.delete` e `products.create`, salvar e confirmar que `Vendedor B` permaneceu com os padrões.
   - [ ] Reexecutar `make seed` e reabrir `Vendedor A` → confirmar matriz preservada.
2. **Vendedor A — criação/edição de pedido e produto:**
   - [ ] Logar na Web como `Vendedor A` → clicar em **Novo pedido**, criar pedido `Pending` e confirmar redirecionamento para o detalhe.
   - [ ] Editar o pedido `Pending` alterando itens → confirmar recálculo do total pelo servidor.
   - [ ] Criar produto → confirmar saldo inicial `0` e ausência do botão **Ajustar estoque**.
   - [ ] Confirmar redirecionamento ao acessar `/sellers` ou `/dashboard`.
3. **Vendedor B — isolamento:**
   - [ ] Logar como `Vendedor B` → confirmar que não vê pedidos do `Vendedor A` nem botões **Editar**/**Excluir**.
4. **Revogação ao vivo e `/no-access`:**
   - [ ] Admin revoga `customers.read` e `orders.create` do `Vendedor A` → confirmar atualização automática da sessão na Web (`Clientes` e `Novo pedido` somem).
   - [ ] Admin remove todas as permissões de `Vendedor B` → confirmar redirect para `/no-access` sem loop.
5. **App Mobile (emulador Android):**
   - [ ] Com `customers.read` revogado, retomar o app / sincronizar → confirmar `customers` vazio no SQLite preservando `orders`/`order_items` locais; restaurar `customers.read` → clientes voltam no próximo sync.
