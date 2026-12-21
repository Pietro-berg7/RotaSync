# 04 — Pedidos, estoque e dashboard na API

[Roteiro](../README.md) · [Referência comum](referencia.md)

Registrar cada pedido uma única vez e manter estoque, auditoria e indicadores consistentes.

## Pré-requisitos

Catálogo e ajuste de estoque da etapa 3 operacionais.

## Entregas

1. Entidades Order e OrderItem, número sequencial por sequence do PostgreSQL.
2. POST /orders idempotente: índice único composto `(SellerId, ClientRequestId)`; em caso de corrida, capturar a violação e devolver o pedido existente do mesmo vendedor (garantindo isolamento entre vendedores). Recalcular preço e total no servidor. Validar cliente existente e não excluído (`!IsDeleted`), produtos existentes, não excluídos e ativos (`IsActive`), itens não vazios e sem produto repetido, quantidade entre 1 e 9999.
3. Implementar as regras em Order e StockDomainService. Configurar `xmin` em Order e Product, expondo `version` (uint) nas respostas e validando-o em `PUT /products/{id}`, `stock-adjustments` e transições de pedido. Gravar AuditLog para aprovação, faturamento, cancelamento e ajuste manual na mesma transação da alteração. Incluir filtros status, from, to e sellerId na listagem.
4. Transições approve, invoice e cancel com as regras de estoque da seção de modelo, em transação.
5. Seller vê só os próprios pedidos (listagem sempre filtra pelo próprio `SellerId`; `GET /orders/{id}` de outro vendedor retorna 403); Admin vê todos.
6. GET /dashboard/summary com Dapper (SQL escrito à mão), filtrando por `Order.CreatedAt` no intervalo inclusivo `from`..`to` (UTC, `YYYY-MM-DD`): `totalSales`, `orderCount`, `averageTicket` (0 quando `orderCount` for 0, considerando apenas Approved e Invoiced), `topProducts` (top 5) e `salesByDay`.
7. Seed de 25 pedidos em status variados, coerente com o estoque.

## Critérios de aceite

Testar o domínio com xUnit e executar integração HTTP com PostgreSQL real para verificar sequence, índice único, xmin e SQL do dashboard.

- [ ] Pedido válido nasce Pending com 201, número sequencial e totais do servidor, mesmo se o cliente enviar preço adulterado. O estoque permanece igual.
- [ ] Rejeitar cliente indisponível, produto indisponível, lista vazia, produto repetido, quantidade 0 ou 10000 e observação acima de 500 caracteres.
- [ ] Repetir a chave em série e em paralelo pelo mesmo vendedor produz uma única linha, um 201 e um 200 com o mesmo pedido em cada par de chamadas; outro vendedor com a mesma chave não acessa nem colide com o pedido alheio.
- [ ] Exercitar todas as linhas da tabela de transições. Aprovar baixa uma vez, faturar preserva o saldo e cancelar devolve somente o que foi baixado.
- [ ] Transição inválida ou falta de saldo em um dos itens retorna 409 sem alterações parciais.
- [ ] Duas gravações sobre a mesma versão de Order ou Product produzem conflito 409 para a gravação desatualizada.
- [ ] Cada operação auditável bem-sucedida registra autor, alvo, ação, data e valores anteriores e posteriores. Uma transação revertida não grava sucesso.
- [ ] Seller não acessa pedidos alheios por lista ou filtro, recebe 403 no detalhe de pedido de outro vendedor e recebe 403 nas ações administrativas e no dashboard.
- [ ] Conferir os indicadores, a série diária e o top 5 contra os 25 pedidos do seed nos últimos 30 dias (excluindo Pending e Canceled) e validar retorno zerado (`averageTicket: 0`) em período sem vendas.

Anterior · [03 · Clientes, produtos e estoque](03-catalogo.md)

Próxima etapa · [05 · Base web, login e cadastros](05-web-catalogo.md)
