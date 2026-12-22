# 08 — Pedidos offline e sincronização

[Roteiro](../README.md) · [Referência comum](referencia.md)

Salvar pedidos sem conexão e enviá-los em ordem, inclusive após uma interrupção.

## Pré-requisitos

Criação idempotente da etapa 4 e SQLite, sessão e NetInfo da etapa 7 funcionando.

## Entregas

1. Fluxo de novo pedido: escolher cliente, adicionar itens com quantidade, ver total (calculado só para exibição), observação opcional, salvar. O pedido nasce no SQLite com `clientRequestId` gerado no aparelho (UUID), `createdAtDevice`, `syncStatus` (`pending`, `synced`, `failed`), `serverStatus` (`Pending` após sincronizado) e snapshot leve de nomes/preços (`customer_name`, `product_name`, `unit_price_snapshot`).
2. Persistir pedido e itens juntos. Usar o mesmo `clientRequestId` em todas as tentativas de um pedido. Distinguir o estado local de envio (`syncStatus`) do status comercial (`Pending`, `Approved`, `Invoiced`, `Canceled`).
3. Fila de sincronização com trava contra execuções paralelas: ao tocar em Sincronizar, ou ao voltar a rede, envia cada pedido `pending` em ordem para `POST /orders`. Resposta 200 ou 201 marca `synced` e grava o número e o status retornados pelo servidor. Erro de rede ou `5xx` mantém `pending` e para a fila. Erro `401` após falha de refresh para a fila e solicita novo login mantendo `pending`. Erro `4xx` de validação marca `failed` com a mensagem, sem travar os demais. Reenvio nunca duplica, graças ao `clientRequestId`.
4. Tela Meus pedidos com filtro por status e badge de sincronização; pedido `failed` pode ser editado e reenviado. Ao tentar fazer logout com pedidos `pending` ou `failed`, exibir alerta oferecendo sincronizar antes de sair ou descartar.
5. Depois de enviar, baixar o snapshot de novo para atualizar o estoque exibido e consultar `GET /api/orders` do vendedor para atualizar o status comercial dos pedidos já sincronizados no SQLite.

6. Aplicar as [permissões da etapa 07b](07b-permissoes-vendedor.md) na consulta e criação. Em 403 por revogação, atualizar a sessão, preservar a fila e interromper os envios até recuperar a permissão. Reenvio de chave excluída (409) exige aviso e interrupção das tentativas daquele pedido.

## Critérios de aceite

Testar a fila e os cálculos com Jest. Validar idempotência com a API real simulando perda da resposta após a gravação.

- [ ] Salvar em modo avião e reabrir o app preserva itens, observação, UUID, data e estado pending. Duas unidades de R$ 12,50 e uma de R$ 5,00 exibem R$ 30,00.
- [ ] Tanto o botão quanto a reconexão iniciam o envio em ordem de criação. Respostas 201 e 200 gravam o número e marcam synced.
- [ ] Uma falha de rede ou erro 5xx mantém o pedido pending e interrompe o lote antes do próximo envio. Execuções simultâneas da fila são evitadas.
- [ ] Um erro 4xx de validação registra a mensagem em failed e deixa a fila avançar. Corrigir e reenviar permite concluir o pedido.
- [ ] Após perda da resposta, repetir a mesma chave recupera o número original e a API mantém apenas um pedido.
- [ ] Meus pedidos filtra e exibe os estados de envio e o status comercial atualizado após sincronização. Após o lote, o snapshot atualiza o catálogo sem baixar saldo por conta própria.
- [ ] Revogar criação com um pedido offline bloqueia o envio, preserva os dados e permite retomar com o mesmo UUID após nova concessão. Testar também revogação de consulta.
- [ ] Tentar sair com pedidos pending ou failed exibe alerta permitindo sincronizar antes ou descartar explicitamente.

Anterior · [07b · Permissões por vendedor](07b-permissoes-vendedor.md)

Próxima etapa · [09 · CI, validação e apresentação](09-finalizacao.md)
