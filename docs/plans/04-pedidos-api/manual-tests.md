# 04 — Pedidos, estoque e dashboard na API — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 04](../../specs/04-pedidos-api.md) · [Resumo da implementação](summary.md)

Use esta checklist para validar manualmente a **Etapa 04** antes de avançar para a **Etapa 05 (Base web, login e cadastros)**.

## Pré-requisitos

- [ ] Docker Desktop ativo e ambiente da Etapa 04 no ar (`make reset` ou `make up`).
- [ ] Tokens obtidos via `POST /api/auth/login` para `admin@rotasync.dev` e `seller@rotasync.dev`.

---

## 1. Seed idempotente de pedidos (`CA09`)

- [ ] **1.1 Executar `make seed` duas vezes seguidas** — mantém `25` pedidos (`6 Pending`, `7 Approved`, `8 Invoiced`, `4 Canceled`).

## 2. Criação idempotente e validações (`CA01`, `CA02`, `CA03`)

- [ ] **2.1 Criar pedido válido** → `201 Created`, status `Pending`, número sequencial, preço recalculado pelo servidor e estoque preservado.
- [ ] **2.2 Repetir `clientRequestId` pelo mesmo vendedor** → `200 OK` com o mesmo pedido e número.
- [ ] **2.3 Rejeitar cliente/produto indisponível, lista vazia, produto repetido, qty `0`/`10000` e notes `> 500`** → `400 Bad Request`.

## 3. Transições, estoque, `xmin` e auditoria (`CA04`, `CA05`, `CA06`, `CA07`)

- [ ] **3.1 Aprovar (`Pending → Approved`)** baixa estoque e grava `AuditLog`.
- [ ] **3.2 Faturar (`Approved → Invoiced`)** preserva estoque e grava `AuditLog`.
- [ ] **3.3 Cancelar (`Approved/Invoiced → Canceled`)** devolve estoque; `Pending → Canceled` não altera estoque.
- [ ] **3.4 Transição inválida ou falta de saldo** → `409 Conflict` (`code` específico) sem alteração parcial nem `AuditLog`.
- [ ] **3.5 Versão desatualizada (`version`)** em `Order` ou `Product` → `409 Conflict` (`VERSION_CONFLICT`).

## 4. Isolamento e Dashboard Dapper (`CA08`, `CA09`)

- [ ] **4.1 Seller recebe `403`** em transições de pedido, detalhe de pedido alheio e `/api/dashboard/summary`.
- [ ] **4.2 Admin consulta `GET /api/dashboard/summary?from=<30d>&to=<hoje>`** → `orderCount=15`, `totalSales=783.90`, `averageTicket=52.26`, `topProducts` (5) e `salesByDay`.
- [ ] **4.3 Período vazio** retorna `orderCount=0`, `totalSales=0`, `averageTicket=0`.
- [ ] **4.4 `make test-all`** — **Esperado:** `176/176` testes passando.
