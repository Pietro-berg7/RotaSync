# 09 — CI, validação e apresentação — Testes e Evidências

[Roteiro](../../README.md) · [Spec 09](../../specs/09-finalizacao.md) · [Resumo](summary.md)

## Automatizados e Segurança

- [x] **Segurança HTTP / CORS:** `SecurityHeadersAndCorsTests` **4/4** verdes (4 headers presentes, `localhost:3000` permitido, origem externa rejeitada).
- [x] **Vulnerabilidades .NET:** `SSH.NET 2026.0.0` fixado — `dotnet list package --vulnerable --include-transitive` reportou **0 vulnerabilidades** em toda a solução.
- [x] **Vulnerabilidades npm (`--omit=dev`):** `apps/web` reportou **0 vulnerabilidades**; `apps/mobile` reportou alertas apenas em dependências transitivas de CLI/build do `expo@52` (`@xmldom/xmldom`, `tar`, `uuid`, `zod`), cuja correção automática exige upgrade quebrante para `expo@58`.
- [x] **Headers verificados em runtime:** API (`:5000/health`) e Nginx (`:3000`, `Server: nginx` sem versão) retornam `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` e `Permissions-Policy: geolocation=(), microphone=(), camera=()`.
- [x] **Segredos no git:** `git ls-files | Select-String "\.env$"` retornou **vazio**.
- [x] **Playwright E2E (2× consecutivas sem reset):**
  - 1ª execução: `1 passed (7.1s)`
  - 2ª execução: `1 passed (6.9s)`
- [x] **Coleção Postman:** JSON validado (`8 folders`, `10 variáveis`).

## Fluxo ponta a ponta App ↔ Web (validado entre Etapas 08 e 09)

| Etapa | Estado observado |
| --- | --- |
| **Antes (App offline — Modo Avião)** | `Leite Integral UHT 1L` (`ROT-024`): estoque exibido `318`; pedido local `3x` criado (`R$ 17,40`, `Pendente de envio`). |
| **Reconexão (Auto-sync)** | `Pedido #1028` chegou na API como `Pending` (`R$ 17,40`) — badges `Sincronizado` + `Pendente` no app. |
| **Aprovação na Web / API** | Admin aprovou `#1028` (`POST /api/orders/{id}/approve`) → status `Approved`, baixa exata no estoque e incremento no dashboard. |
| **Ressync no App** | Pull-to-refresh em **Meus pedidos** atualizou `#1028` para **`Aprovado`** (badge azul) e snapshot atualizou o estoque local. |

## Validação Web ponta a ponta via `agent-browser` (Etapa 09)

| Métrica (`Pedido #1031` — `2x Achocolatado em Pó 400g`, `R$ 21,80`) | Antes | Depois | Resultado |
| --- | --- | --- | --- |
| Status do pedido `#1031` | `Pending` | `Approved` | OK |
| Estoque `Achocolatado em Pó 400g` (`ROT-021`) | `111` | `109` | OK (`-2`) |
| Dashboard `Total vendido` | `R$ 844,90` | `R$ 866,70` | OK (`+R$ 21,80`) |
| Dashboard `Pedidos` | `18` | `19` | OK (`+1`) |
| Dashboard `Ticket médio` | `R$ 46,94` | `R$ 45,62` | OK (`866,70 / 19`) |
| Erros no console | — | `0` | OK |

## Pendentes do usuário (não executados automaticamente)

- [ ] `git push` para disparar os 3 jobs remotos da CI no GitHub Actions (`api`, `web`, `mobile`).
- [ ] Ensaio destrutivo `make reset` → `make setup` em ambiente descartável (não executado para preservar o banco local atual).
- [x] Vídeo de demonstração: não será gravado (decisão registrada em [demo-checklist.md](demo-checklist.md)).
- [ ] Deploy demo: opcional e ainda pendente de decisão.
