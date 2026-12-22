# 07b — Permissões por vendedor e pedidos na web

[Roteiro](../README.md) · [Referência comum](referencia.md)

O vendedor entra em Pedidos na web e já pode registrar uma venda. O administrador configura as ações de cada vendedor em **Vendedores → Editar → Permissões**.

## Pré-requisitos e alcance

Usar o cadastro de vendedores da etapa 06b, a API de pedidos, o painel web e a sessão móvel da 07. Esta etapa substitui a exclusividade do app prevista na 06 e as restrições por papel dos cadastros nas etapas 03 e 05. A etapa 08 implementa a fila offline.

## Permissões iniciais

Aplicar estes valores a vendedores existentes, novos e de demonstração. Cada célula representa uma permissão independente, sujeita às dependências abaixo.

| Recurso | Consultar | Criar | Editar | Excluir |
| --- | --- | --- | --- | --- |
| Pedidos próprios | Sim | Sim | Não | Não |
| Produtos | Sim | Não | Não | Não |
| Clientes | Sim | Não | Não | Não |

- Escrever exige consulta do próprio recurso. Criar ou editar pedidos exige também consultar clientes e produtos. Mostrar dependências no formulário e rejeitar combinações inválidas na API com 400. Permitir remover todas as permissões.
- O vendedor só acessa seus pedidos. Editar e excluir valem apenas para pedidos próprios em `Pending`. Excluir aplica exclusão lógica, preservando histórico e chave de idempotência. Cancelar continua sendo uma transição administrativa distinta.
- Admin mantém acesso integral. Gestão de vendedores, aprovação, faturamento, cancelamento, ajustes de estoque e dashboard continuam exclusivos de Admin. Nenhuma permissão nova concede essas ações. Na criação de produto por Seller o saldo inicial é zero. Edição nunca altera saldo.

## Entregas

1. **Persistência e sessão.** Persistir por vendedor os grupos `orders`, `products` e `customers`, cada qual com booleanos `read`, `create`, `update` e `delete`. Migrar os existentes uma vez. Reexecutar o seed preserva alterações. Retornar `permissions` no detalhe do vendedor, no usuário do login e em `GET /api/auth/me`. Aceitar a matriz completa no `PUT /api/sellers/{id}`. Omissão mantém as permissões anteriores. Restringir a edição ao Admin e rejeitar grupos ou ações desconhecidos.
2. **Autorização.** Verificar na API as permissões persistidas a cada requisição, inclusive com JWT emitido antes da mudança. Mapear GET de lista e detalhe para consulta, POST de criação para criar, PUT para editar e DELETE para excluir. Negar com 403 antes de alterar dados. Preservar o filtro por vendedor mesmo com todas as permissões. No snapshot devolver listas vazias para recursos sem consulta e manter `serverTime`.
3. **Pedidos na API.** Reutilizar `POST /api/orders`. Adicionar `PUT /api/orders/{id}` com `customerId`, `items`, `notes` e `version`, e `DELETE /api/orders/{id}?version=…`. Para ambos exigir Pending e controlar concorrência com xmin inclusive se apenas os itens mudarem. Retornar 409 em conflito ou estado incompatível. No PUT validar e recalcular preços e totais no servidor, substituir itens atomicamente e retornar 200 com a nova versão. Preservar vendedor, número, chave e datas de criação. DELETE retorna 204. Nenhuma das operações movimenta estoque. Ocultar excluídos das consultas e responder 409 a reenvio de chave excluída pelo mesmo vendedor, sem recriar o pedido.
4. **Administração na web.** Estender `apps/web/src/features/sellers/seller-modal.tsx` com a matriz de 12 caixas rotuladas, navegáveis por teclado, estado salvo e mensagens claras sobre dependências. Cancelar descarta alterações. Salvar preserva os demais dados do vendedor e reflete a matriz ao reabrir.
5. **Uso na web.** Exibir **Novo pedido** em Pedidos para quem pode criar. Permitir buscar cliente e produtos ativos, incluir e remover itens, validar quantidades, informar observação e revisar o total estimado. Manter o mesmo UUID em novas tentativas da mesma criação. Após sucesso, mostrar o pedido e o total confirmado pela API. Reutilizar o formulário ao editar. Confirmar exclusão. Atualizar listas e detalhe. Em Produtos e Clientes, habilitar ações individualmente. Proteger menus, rotas diretas e botões. Se a rota inicial estiver bloqueada, abrir a primeira permitida ou informar ausência de acesso.
6. **Sessões e app.** Atualizar permissões ao restaurar sessão, retomar o app ou a aba e receber 403. Invalidar dados de consultas revogadas, inclusive no SQLite quando a mudança for conhecida, preservando pedidos locais e isolando contas. Offline, respeitar as últimas permissões conhecidas. A API revalida ao reconectar. A etapa 08 consome essas decisões. Não criar manutenção móvel de clientes e produtos.

## Critérios de aceite

- [ ] O vendedor de demonstração vê Novo pedido na web, cria um Pending com seus próprios dados de identidade, consulta o detalhe e repete o envio sem duplicar nem baixar estoque.
- [ ] A migração e o cadastro aplicam os padrões. Alterar um vendedor, reabrir o modal, editar apenas o nome e repetir o seed preservam a matriz. Outro vendedor permanece inalterado.
- [ ] Testes parametrizados exercitam cada ação dos três recursos permitida e negada. Validar dependências, cancelamento do modal e rejeição de autoatribuição via API.
- [ ] Revogar uma ação bloqueia a próxima chamada com o mesmo JWT. Testar URL direta, formulário já aberto e usuário sem nenhuma consulta, sem ciclos de redirecionamento.
- [ ] Mesmo com todas as permissões, Seller não vê nem modifica pedidos alheios, não altera saldo, não administra vendedores e não executa ações administrativas.
- [ ] Edição autorizada recalcula totais, preserva identidade e altera a versão. Edição ou exclusão concorrente com aprovação não deixa itens, status ou estoque parcialmente alterados.
- [ ] Excluir Pending remove o pedido das consultas sem cancelar nem movimentar saldo. Reenvio da chave não recria. Approved, Invoiced e Canceled rejeitam edição e exclusão.
- [ ] Revogar consulta remove o recurso do snapshot e das telas após atualização, sem apagar pedidos locais. Restaurar acesso permite recarregar os dados.
- [ ] Executar testes de domínio, integração HTTP com PostgreSQL, web, app e `make test-all`. Atualizar testes anteriores que pressupõem criação exclusiva no app.

Anterior · [07 · Catálogo offline](07-mobile-catalogo.md)

Próxima etapa · [08 · Pedidos offline e sincronização](08-mobile-pedidos.md)
