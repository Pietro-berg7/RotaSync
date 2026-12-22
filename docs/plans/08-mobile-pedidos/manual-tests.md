# 08 — Pedidos offline e sincronização — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 08](../../specs/08-mobile-pedidos.md) · [Resumo](summary.md)

## Automatizados e API real (concluídos)

- [x] `npm --prefix apps/mobile test`: **53/53** verdes (9 suítes com SQLite real `sql.js` cobrindo migration v1→v2, cálculo exato `R$ 30,00`, gravação atômica + rollback, fila FIFO, trava single-flight, `200`/`201`, perda de resposta, rede/`5xx`, `401`, `403`, `409 ORDER_DELETED`, `4xx` editável, pós-lote e modal de logout com `"Sincronizar antes de sair"`).
- [x] `npm --prefix apps/mobile run typecheck`: exit `0`.
- [x] Teste de idempotência real contra `http://localhost:5000/api/orders`: `1º POST → 201`, `2º POST (mesma chave) → 200` (mesmo `id` e `number`), `3º POST (após exclusão lógica) → 409`.

## Validação manual no emulador Android (`Medium Phone API 36.0`)

1. **Criação em modo avião:**
   - [x] Ativar **Modo Avião** → aba **Pedidos** → **Novo pedido**.
   - [x] Selecionar cliente (`Ana Beatriz Nogueira`), adicionar item (`3x Leite Integral UHT 1L`), conferir **Total estimado (`R$ 17,40`)** e salvar.
   - [x] Confirmar pedido exibido em **Meus pedidos** como **`Pedido local`** com badge **`Pendente de envio`**.
2. **Auto-sync na reconexão e status comercial:**
   - [x] Desativar **Modo Avião** → confirmar envio automático (`5G` / `Online`, spinner automático no botão **Sincronizar**).
   - [x] Confirmar **`Pedido #1028`** com badges **`Sincronizado`** + **`Pendente`** na aba **Pedidos** (mais pedidos anteriores trazidos pelo `GET /api/orders`).
   - [x] Na API como Admin, aprovar o pedido **`#1028`** (`POST /api/orders/{id}/approve`).
   - [x] No app, puxar para atualizar em **Meus pedidos** → confirmar status comercial atualizado para **`Aprovado`** (badge azul).
3. **Logout com pendências:**
   - [x] Com pedido offline salvo (`Pedidos pendentes: 1`) → aba **Sincronização** → tocar em **Sair** → confirmar modal exibindo **`Sincronizar antes de sair`** (desabilitado offline), **`Cancelar`** e **`Descartar e sair`**.
   - *Polimentos visuais anotados para Etapa 09:* envolver `OfflineBanner` em safe-area top no Android e navegar para `/(private)/(tabs)/orders` após salvar em `create-order.tsx` (em vez de `router.back()` que pode cair em `Clientes`).
