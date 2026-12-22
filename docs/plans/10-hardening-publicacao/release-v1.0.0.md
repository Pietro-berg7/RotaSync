# RotaSync v1.0.0 — Notas da Release

## Visão geral

Primeira versão estável do **RotaSync**, plataforma de força de vendas (Sales Force Automation) composta por:

- **API (`.NET 10` + `PostgreSQL 17`)**: autenticação JWT com rotação concorrente segura (`SELECT ... FOR UPDATE`), detecção de reuso por `FamilyId`, permissões granulares por vendedor em `jsonb`, clientes, produtos, ajustes de estoque, pedidos idempotentes com concorrência otimista (`xmin`), auditoria transacional e dashboard analítico com **Dapper**.
- **Painel Administrativo Web (`React 19` + `Vite` + `Tailwind CSS v4`)**: dashboard com indicadores e gráficos (Recharts), acompanhamento/aprovação/faturamento/cancelamento de pedidos, criação/edição/exclusão lógica de pedidos `Pending`, gestão de clientes/produtos/estoque e matriz acessível de permissões por vendedor.
- **Aplicativo Móvel Offline-First (`Expo SDK 52` + `Expo Router` + `SQLite` + `NativeWind`)**: catálogo offline transacional, criação de pedidos em modo avião, fila FIFO com trava single-flight, auto-sync na reconexão (`NetInfo`), atualização de status comerciais, proteção de tokens renovados (`sessionEpoch`) e isolamento persistente de dados locais entre contas (`local_data_owner_id`).

## Melhorias de Hardening incluídas na `v1.0.0`

- Rotação de refresh tokens serializada com `SELECT ... FOR UPDATE` no PostgreSQL e commit garantido da revogação de família antes de responder `401`.
- Proteção no mobile contra sobrescrita de tokens recém-rotacionados (`saveUser`) e contra respostas atrasadas de sessões antigas (`sessionEpoch`).
- Propriedade persistente do SQLite (`local_data_owner_id` em `sync_meta`) com migração segura de bases legadas e modal explícito de conflito de conta.
- Suíte Vitest isolada de Playwright E2E, testes estáveis e stack E2E descartável (`docker-compose.e2e.yml`, `tmpfs`) integrada ao `make test-all` e ao GitHub Actions.
- CORS restrito via `CORS_ALLOWED_ORIGINS`, headers básicos de segurança na API/Nginx e `SSH.NET 2026.0.0` (0 vulnerabilidades .NET).

## Como executar localmente

```bash
make setup
make seed
```

- Web: `http://localhost:3000`
- API Health: `http://localhost:5000/health` · Scalar OpenAPI: `http://localhost:5000/scalar`
- Mobile: `make mobile` (ajuste `EXPO_PUBLIC_API_URL` em `apps/mobile/.env`)
- Suíte completa (incluindo E2E isolado): `make test-all`

## Limitações conhecidas

- Sincronização por snapshot completo (sem sync incremental/delta).
- Alertas transitivos apenas em pacotes de CLI/build do `expo@52` (correção exige upgrade para `expo@58`).
- Sem deploy em nuvem pré-configurado, push notifications, múltiplos depósitos, emissão fiscal ou pagamento.
