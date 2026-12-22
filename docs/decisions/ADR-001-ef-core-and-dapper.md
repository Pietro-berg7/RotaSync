# ADR-001: Uso híbrido de EF Core 10 e Dapper

- **Status:** Aceito
- **Data:** 2026-12-22
- **Escopo:** `apps/api` (`RotaSync.Infrastructure`)

## Contexto

O RotaSync precisa atender dois perfis distintos de acesso a dados no PostgreSQL:

1. **Escritas transacionais e regras de domínio complexas:** criação idempotente de pedidos, atualização/exclusão lógica de pedidos `Pending`, aprovação com baixa de estoque, faturamento, cancelamento, rotação de refresh tokens e trilha de auditoria. Todas exigem controle de concorrência otimista (`xmin`), migrations versionadas e consistência dentro de transações ACID.
2. **Leituras analíticas e agregações do painel administrativo:** o endpoint `GET /api/dashboard/summary` calcula `TotalSales`, `OrderCount`, `AverageTicket`, top 5 produtos vendidos e série temporal diária (`SalesByDay`) filtrados por intervalo UTC e status (`Approved`, `Invoiced`).

Usar apenas um ORM para agregações SQL com `AT TIME ZONE`, `ROUND` e `GROUP BY` gera SQL verboso ou menos previsível. Por outro lado, usar apenas micro-ORM para todo o domínio perderia o rastreamento de entidades, migrations e controle automático de `xmin`.

## Decisão

Adotar uma estratégia **híbrida** dentro de `RotaSync.Infrastructure`:

- **EF Core 10** para todo o fluxo transacional (CRUD, `UnitOfWork`, interceptadores de auditoria, migrations em `Persistence/Migrations`, value converters como `jsonb` para permissões de vendedor e concorrência otimista via coluna de sistema `xmin` / `IsRowVersion()`).
- **Dapper** exclusivamente em repositórios de leitura agregada — atualmente `DashboardReadRepository` — reutilizando a conexão aberta do `ApplicationDbContext` (`_dbContext.Database.GetDbConnection()`) com queries SQL parametrizadas (`SummarySql`, `TopProductsSql`, `SalesByDaySql`).

## Alternativas consideradas

1. **Somente EF Core 10:** simplificaria as dependências, mas dificultaria controle fino sobre `AT TIME ZONE 'UTC'`, casts de data e agregações múltiplas sem múltiplas materializações ou SQL bruto via `FromSqlRaw` com DTOs mapeados como *keyless entities*.
2. **Somente Dapper:** ofereceria controle total sobre SQL, mas exigiria reimplementar manualmente migrations, mapeamento de grafos (`Order` + `OrderItems`), controle de `xmin` e interceptação de campos auditáveis.
3. **Read replica / CQRS com banco separado:** adicionaria complexidade operacional desproporcional ao escopo atual do projeto.

## Consequências

- **Positivas:**
  - Escritas seguras com migrations rastreáveis, transações ACID e detecção automática de conflito (`409`) via `xmin`.
  - Consultas de dashboard enxutas, legíveis e previsíveis, sem overhead de change tracking.
  - Reutilização da mesma string de conexão e pool do Npgsql via `ApplicationDbContext`.
- **Negativas / Trade-offs:**
  - Nomes de tabela/coluna nas queries Dapper ficam acoplados ao schema gerado pelo EF Core (mitigado por testes de integração reais com Testcontainers PostgreSQL).
  - Pequena curva cognitiva por coexistirem duas ferramentas de acesso a dados na camada `Infrastructure`.
