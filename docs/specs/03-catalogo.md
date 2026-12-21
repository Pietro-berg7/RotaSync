# 03 — Clientes, produtos e estoque

[Roteiro](../README.md) · [Referência comum](referencia.md)

Disponibilizar o catálogo para a web e o app, com escrita restrita ao administrador.

## Pré-requisitos

Contas de demonstração e políticas da etapa 2 disponíveis.

## Entregas

1. Entidades, migrations (com índices únicos parciais `WHERE "IsDeleted" = false` em `Document` e `Sku`), repositórios, services e controllers conforme o contrato (`/customers/{id}` e `/products/{id}` para PUT e DELETE).
2. Validações com FluentValidation: documento normalizado para dígitos com dígito verificador válido de CPF ou CNPJ e unicidade (409 em duplicado); SKU único; preço maior que 0; estado validado contra as 27 UFs brasileiras (2 letras maiúsculas); limites de tamanho dos campos.
3. Busca por search (nome, documento ou SKU, sem diferenciar maiúsculas) com paginação. Exclusão sempre soft delete. `PUT /products/{id}` não altera `StockQty` (estoque pós-criação muda apenas por `stock-adjustments` ou ciclo do pedido).
4. Ajuste de estoque (`POST /products/{id}/stock-adjustments`) com delta diferente de zero e reason obrigatório; resultado negativo retorna 422.
5. Implementar `GET /api/sync/snapshot` para ambos os papéis. Retornar `customers` (não excluídos), `products` (ativos e não excluídos) e `serverTime` em uma única resposta completa, sem paginação. A etapa 4 acrescenta auditoria e concorrência (`version`) ao ajuste de estoque e edição de produto.
6. Seed completo: 30 clientes e 40 produtos fictícios, com documentos válidos gerados e dados de várias cidades.

## Critérios de aceite

Combinar testes dos validadores com integração HTTP sobre o PostgreSQL.

- [ ] Admin cria, consulta, atualiza e exclui clientes e produtos. Seller lê ambos e recebe 403 nas escritas, inclusive no ajuste de estoque.
- [ ] Aceitar CPF e CNPJ válidos e rejeitar dígitos verificadores incorretos, UF inválida, preço não positivo e campos acima do limite.
- [ ] Documento ou SKU duplicado retorna 409; após soft delete, o mesmo documento ou SKU pode ser recadastrado.
- [ ] Busca ignora caixa e encontra nome, documento ou SKU conforme o recurso. onlyActive filtra produtos. A primeira página é 1, o limite é 100 e totalCount reflete os filtros.
- [ ] Exclusão remove o registro da listagem e do snapshot, mantendo a linha na base. `PUT /products/{id}` não altera `StockQty`.
- [ ] Ajuste válido altera o saldo. Delta zero ou motivo ausente falha. Saldo negativo retorna 422 sem alterar o estoque.
- [ ] Após o seed inicial, o snapshot contém 30 clientes, apenas os produtos ativos e `serverTime`.

Anterior · [02 · Autenticação e autorização](02-autenticacao.md)

Próxima etapa · [04 · Pedidos, estoque e dashboard na API](04-pedidos-api.md)
