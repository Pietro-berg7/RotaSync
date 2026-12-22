# 08 — Pedidos offline e sincronização — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 08](../../specs/08-mobile-pedidos.md) · [Resumo](summary.md)

## Automatizados e API real (concluídos)

- [x] `npm --prefix apps/mobile test`: **53/53** verdes (9 suítes com SQLite real `sql.js` cobrindo migration v1→v2, cálculo exato `R$ 30,00`, gravação atômica + rollback, fila FIFO, trava single-flight, `200`/`201`, perda de resposta, rede/`5xx`, `401`, `403`, `409 ORDER_DELETED`, `4xx` editável, pós-lote e modal de logout com `"Sincronizar antes de sair"`).
- [x] `npm --prefix apps/mobile run typecheck`: exit `0`.
- [x] Teste de idempotência real contra `http://localhost:5000/api/orders`: `1º POST → 201`, `2º POST (mesma chave) → 200` (mesmo `id` e `number`), `3º POST (após exclusão lógica) → 409`.

## Validação manual no emulador Android (`Medium Phone API 36.0`)

1. **Criação em modo avião:**
   - [ ] Ativar **Modo Avião** → aba **Pedidos** → **Novo pedido**.
   - [ ] Selecionar cliente, adicionar itens, informar observação, conferir **Total estimado** e salvar.
   - [ ] Fechar e reabrir o app em modo avião → confirmar pedido preservado como **`Pendente de envio`**.
2. **Auto-sync na reconexão e status comercial:**
   - [ ] Desativar **Modo Avião** → confirmar envio automático (ou tocar em **Sincronizar** na aba **Sincronização**).
   - [ ] Confirmar badge **`Sincronizado`** + **`Pendente`** e número `#10xx` na aba **Pedidos**.
   - [ ] No painel Web (`http://localhost:3000/orders`), aprovar o pedido como Admin.
   - [ ] No app, tocar em **Sincronizar** → confirmar status comercial atualizado para **`Aprovado`** e estoque atualizado em **Produtos**.
3. **Logout com pendências:**
   - [ ] Criar pedido em modo avião → aba **Sincronização** → tocar em **Sair** → confirmar modal exibindo **`Sincronizar antes de sair`**, **`Descartar e sair`** e **`Cancelar`**.
