# 06 — Pedidos e dashboard na web

[Roteiro](../README.md) · [Referência comum](referencia.md)

Permitir acompanhar pedidos, executar transições e conferir o impacto nas vendas.

## Pré-requisitos

Endpoints da etapa 4 e sessão, componentes e rotas da etapa 5 disponíveis.

## Entregas

1. Lista de pedidos com filtros (status, período, vendedor), badge de status e paginação. A criação de pedidos permanece exclusiva do app móvel; a web foca em acompanhamento e transições.
2. Detalhe do pedido com itens, totais e botões Aprovar, Faturar e Cancelar conforme o status, enviando `version`, com confirmação e mensagem clara no erro 409 (estoque insuficiente ou conflito de versão).
3. Restringir dashboard e ações ao Admin. Reconsultar os dados afetados após cada transição para manter lista, detalhe, estoque e indicadores atualizados.
4. Dashboard com cartões (total vendido, pedidos, ticket médio), gráfico de vendas por dia e lista dos produtos mais vendidos, com seletor de período (7, 30 dias e personalizado).
5. Acessibilidade básica: foco visível, rótulos nos campos, contraste AA.

## Critérios de aceite

Usar Vitest e Testing Library com respostas simuladas e conferir o fluxo com o seed na web.

- [ ] Filtros e paginação alteram a consulta enviada. O detalhe corresponde ao pedido selecionado.
- [ ] Admin vê Aprovar e Cancelar em Pending, Faturar e Cancelar em Approved, só Cancelar em Invoiced e nenhuma ação em Canceled.
- [ ] Seller vê apenas seus pedidos, sem botões administrativos nem acesso ao dashboard.
- [ ] Desistir da confirmação não envia requisição. Aprovação sem saldo ou com versão desatualizada mostra o erro 409 e preserva o status.
- [ ] O dashboard mostra os três cartões, a série diária e o ranking com dados simulados. Testar também período vazio e os três seletores de intervalo.
- [ ] É possível navegar pelos controles com teclado, identificar o foco e ler os rótulos com contraste AA.

Anterior · [05 · Base web, login e cadastros](05-web-catalogo.md)

Próxima etapa · [07 · Login e catálogo offline no app](07-mobile-catalogo.md)
