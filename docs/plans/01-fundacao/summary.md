# 01 — Fundação do monorepo — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 01](../../specs/01-fundacao.md) · [Plano](plan.md) · [Checklist de testes manuais](manual-tests.md)

## Visão geral

A **Etapa 01** estabeleceu a base do monorepo **RotaSync** com a API `.NET 10`, persistência em **PostgreSQL 17**, pipeline automático de migrations, tratamento global de erros em **ProblemDetails (RFC 7807)**, logs estruturados com **Serilog**, documentação OpenAPI com **Scalar**, ambiente reproduzível via **Docker Compose** + **Makefile** e 5 suítes automatizadas de testes (incluindo testes de arquitetura e integração real com PostgreSQL via Testcontainers).

---

## Estrutura entregue

```text
RotaSync/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── RotaSync.Domain/
│   │   │   │   └── Common/
│   │   │   │       ├── Entities/          # Entity, AuditableEntity, SoftDeletableEntity
│   │   │   │       └── Exceptions/        # DomainException, NotFoundException, ConflictException, ForbiddenException
│   │   │   ├── RotaSync.Application/
│   │   │   │   └── DependencyInjection.cs
│   │   │   ├── RotaSync.Infrastructure/
│   │   │   │   ├── Persistence/
│   │   │   │   │   ├── Context/           # ApplicationDbContext, ApplicationDbContextFactory
│   │   │   │   │   ├── Interceptors/      # AuditableEntityInterceptor
│   │   │   │   │   └── Migrations/        # 20261221234808_InitialCreate
│   │   │   │   └── DependencyInjection.cs
│   │   │   └── RotaSync.Api/
│   │   │       ├── Extensions/            # HealthCheckExtensions, OpenApiExtensions
│   │   │       ├── Middleware/            # GlobalExceptionHandler
│   │   │       ├── Program.cs
│   │   │       ├── appsettings.json
│   │   │       └── appsettings.Development.json
│   │   ├── tests/
│   │   │   ├── RotaSync.Domain.UnitTests/
│   │   │   ├── RotaSync.Application.UnitTests/
│   │   │   ├── RotaSync.ArchitectureTests/
│   │   │   ├── RotaSync.Infrastructure.IntegrationTests/
│   │   │   └── RotaSync.Api.IntegrationTests/
│   │   ├── Directory.Build.props
│   │   ├── Directory.Packages.props
│   │   ├── RotaSync.sln
│   │   ├── Dockerfile
│   │   └── .dockerignore
│   ├── web/.gitkeep                       # Reservado para a Etapa 05
│   └── mobile/.gitkeep                    # Reservado para a Etapa 07
├── docs/                                  # Specs, prompts e planos preservados
├── .editorconfig
├── .env.example
├── .gitignore                             # Gerado via `dotnet new gitignore`
├── LICENSE                                # MIT
├── Makefile
├── README.md
└── docker-compose.yml
```

---

## Principais decisões técnicas aplicadas

1. **Monorepo em `apps/` + Central Package Management:**
   - Aplicações organizadas em `apps/api`, `apps/web` e `apps/mobile`.
   - `Directory.Build.props` centraliza `TargetFramework` (`net10.0`), `Nullable` e `ImplicitUsings`.
   - `Directory.Packages.props` centraliza versões de todos os pacotes NuGet (EF Core alinhado em `10.0.4` com `Npgsql.EntityFrameworkCore.PostgreSQL 10.0.3`).
2. **Hierarquia de entidades e soft delete seletivo:**
   - `Entity` (`Id`) → `AuditableEntity` (`CreatedAt`, `UpdatedAt`) → `SoftDeletableEntity` (`IsDeleted`).
   - `AuditableEntityInterceptor` preenche automaticamente `CreatedAt` e `UpdatedAt` em UTC.
   - `ApplicationDbContext` aplica `HasQueryFilter(e => !e.IsDeleted)` **apenas** às entidades que herdam de `SoftDeletableEntity` (evitando soft delete indevido em futuras entidades imutáveis como `AuditLog`, `RefreshToken` e `OrderItem`).
3. **Tratamento global de erros (RFC 7807):**
   - `GlobalExceptionHandler` (`IExceptionHandler`) mapeia:
     - `DomainException` → `400 Bad Request`
     - `ForbiddenException` → `403 Forbidden`
     - `NotFoundException` → `404 Not Found`
     - `ConflictException` → `409 Conflict`
     - Demais exceções → `500 Internal Server Error` (mensagem genérica sem vazar stack trace)
   - Todas as respostas saem com `Content-Type: application/problem+json`, `instance` e `traceId`.
4. **Infraestrutura e observabilidade:**
   - **Serilog** configurado com `UseSerilogRequestLogging()`.
   - **`GET /health`** (fora de `/api`) validando conexão ativa com PostgreSQL via `AspNetCore.HealthChecks.NpgSql` (`200 Healthy` / `503 Unhealthy`).
   - **OpenAPI + Scalar** em `/openapi/v1.json` e `/scalar/v1` (fora de `/api`).
   - **Auto-migrate** no startup (`Database:AutoMigrate`, padrão `true`) aplicando `20261221234808_InitialCreate` assim que `rotasync-db` fica `Healthy`.
5. **Isolamento de testes:**
   - `RotaSync.Infrastructure.IntegrationTests` testa o filtro de soft delete em PostgreSQL 17 real (Testcontainers) usando `TestSoftDeleteDbContext` sem poluir `ApplicationDbContext` nem antecipar tabelas de negócio.
   - `RotaSync.Api.IntegrationTests` injeta um endpoint exclusivo de teste (`/_test/throw-conflict`) via `IStartupFilter` somente dentro da `RotaSyncWebApplicationFactory`, validando o pipeline HTTP completo para `409 ProblemDetails` sem expor rotas de teste em produção.
   - `RotaSync.ArchitectureTests` (`NetArchTest.Rules`) garante automaticamente as regras de dependência entre `Domain`, `Application`, `Infrastructure` e `Api`.

---

## Ajustes feitos em relação ao plano original

- **Reorganização para `apps/` e 5 projetos de teste:** a estrutura inicial `api/` + 1 projeto `RotaSync.Tests` foi reorganizada para `apps/api/` + 5 projetos separados (`Domain.UnitTests`, `Application.UnitTests`, `ArchitectureTests`, `Infrastructure.IntegrationTests`, `Api.IntegrationTests`) com `Directory.Build.props` e `Directory.Packages.props`.
- **`apps/api/.dockerignore`:** adicionado para impedir que `bin/` e `obj/` gerados no Windows sobrescrevessem os artefatos de restore no container Linux.
- **`RotaSyncWebApplicationFactory`:** alterado de `ConfigureAppConfiguration` para `builder.UseSetting(...)` para garantir que a connection string do Testcontainers seja aplicada antes do `Program.cs` ler `appsettings.json`.
- **`Makefile` alvo `help`:** simplificado com `@echo` (removendo dependência de `awk`) para funcionar nativamente em PowerShell, CMD, Git Bash e WSL2.

---

## Resultados dos testes automatizados (`make test-all`)

| Projeto | Tipo | Resultado |
| --- | --- | --- |
| `RotaSync.Domain.UnitTests` | Unidade | **4/4 passaram** |
| `RotaSync.Application.UnitTests` | Unidade | **1/1 passou** |
| `RotaSync.ArchitectureTests` | Arquitetura (`NetArchTest`) | **3/3 passaram** |
| `RotaSync.Infrastructure.IntegrationTests` | Integração (PostgreSQL 17 Testcontainers) | **1/1 passou** |
| `RotaSync.Api.IntegrationTests` | Unidade + Integração HTTP (PostgreSQL 17 Testcontainers) | **9/9 passaram** |
| **Total** | | **18/18 passaram (0 falhas)** |

---

## Histórico de commits da Etapa 01

| Hash | Mensagem |
| --- | --- |
| `406d51c` | `docs: add Stage 01 plan and update common reference layout` |
| `0c10eb8` | `chore: add monorepo config files and environment template` |
| `429918c` | `chore(api): create .NET 10 solution with central package management` |
| `cb00f21` | `feat(domain): add entity hierarchy and domain exceptions` |
| `f735e06` | `feat(infra): add ApplicationDbContext, interceptor, and initial migration` |
| `de168ad` | `feat(api): configure Serilog, ProblemDetails, health checks, and Scalar` |
| `28b4dc2` | `chore(docker): add multi-stage API Dockerfile and docker-compose setup` |
| `8753993` | `chore: add Makefile automation and initial root README` |

---

## Pontos de atenção para as próximas etapas

1. **Decisão arquitetural antes da Etapa 02:** confirmar se `RotaSync.Application` seguirá `Service + Repository` + Exceções (conforme `docs/specs/referencia.md`) ou se adotará Vertical Slices com CQRS + `Result<T>`.
2. **`.gitignore` para Web/Mobile/Packages:** o `.gitignore` gerado por `dotnet new gitignore` ignora `packages/` (regra NuGet) e ainda não inclui `node_modules/`, `dist/` e `.expo/`. Ajustar ao iniciar as Etapas 05 e 07.
3. **Warning transitivo `NU1903` em testes:** `Testcontainers.PostgreSql 4.11.0` puxa `SSH.NET 2025.1.0` (apenas nos projetos de teste de integração). Revisar atualização na Etapa 09 (conferência de segurança).
