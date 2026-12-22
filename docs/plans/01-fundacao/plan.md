# 01 — Fundação do monorepo — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T08`). Cada tarefa contém arquivos exatos, interfaces consumidas/produzidas, passos em ciclo TDD e sugestão de commit no padrão Conventional Commits. Não antecipe entidades ou telas de etapas futuras.

**Objetivo:** Estruturar o monorepo do RotaSync com solution .NET 10 em camadas, `BaseEntity` com filtro global de soft delete, handler global de exceções em ProblemDetails (RFC 7807), logs com Serilog, health check conectado ao PostgreSQL 17, documentação Scalar em `/scalar`, ambiente Docker Compose, `Makefile` completo (incluindo `make setup` e `make test-all`) e `README.md` inicial.

**Arquitetura:** Clean Architecture com DDD leve e padrão Service + Repository (sem CQRS e sem MediatR), dividida em `RotaSync.Domain`, `RotaSync.Application`, `RotaSync.Infrastructure`, `RotaSync.Api` e `RotaSync.Tests`. A API executa migrations automaticamente ao iniciar após o `db` (`postgres:17-alpine`) ficar saudável; os testes de integração HTTP e EF Core usam bancos PostgreSQL efêmeros via Testcontainers para nunca interferir no volume de desenvolvimento.

**Stack tecnológica:** .NET 10 (`net10.0`), ASP.NET Core Web API, EF Core 10 + Npgsql (`Npgsql.EntityFrameworkCore.PostgreSQL`), Serilog (`Serilog.AspNetCore`), `Scalar.AspNetCore` + `Microsoft.AspNetCore.OpenApi`, `AspNetCore.HealthChecks.NpgSql`, PostgreSQL 17 (`postgres:17-alpine`), Docker Compose, GNU Make, xUnit + FluentAssertions + Moq + `Microsoft.AspNetCore.Mvc.Testing` + `Testcontainers.PostgreSql`.

## Restrições Globais

- Código, nomes de projetos, classes, rotas e commits em **inglês**; documentação do plano e textos de interface em **português do Brasil**.
- Preservar integralmente `docs/` (`docs/README.md`, `docs/specs/*`, `docs/prompts/*`, `docs/plans/*`) e **nunca sobrescrever** um `.env` já existente.
- Todas as entidades com exclusão lógica herdam de `BaseEntity` (`Id`, `CreatedAt`, `UpdatedAt`, `IsDeleted`); o filtro global de soft delete aplica-se **somente** a entidades que herdam de `BaseEntity` (entidades futuras como `RefreshToken`, `OrderItem` e `AuditLog` não herdarão de `BaseEntity`).
- Sem CQRS, sem MediatR, sem `Result<T>` e sem tuplas para erros de negócio: exceções de domínio (`DomainException`, `NotFoundException`, `ConflictException`, `ForbiddenException`) mapeadas para ProblemDetails (RFC 7807) via handler global.
- `/health` e `/scalar` ficam **fora** do prefixo `/api`.
- Não antecipar `User` / seed de usuários (Etapa 02), entidades de catálogo (Etapa 03) nem o serviço `web` no `docker-compose.yml` (Etapa 05).
- Commits pequenos no padrão Conventional Commits, um por entrega lógica.

---

## 1. Objetivo e Escopo

- **Etapa:** `01 — Fundação do monorepo`
- **Documentos de origem:**
  - `docs/specs/01-fundacao.md`
  - `docs/specs/referencia.md`
  - `docs/README.md`
- **Resultado observável:** Em uma cópia limpa do repositório, executar `make setup` cria `.env` a partir de `.env.example` (se ausente), sobe PostgreSQL 17 e API em containers Docker, aplica a migration inicial vazia automaticamente, responde `200` em `GET /health` (e `503` se o banco cair), serve a documentação OpenAPI via Scalar em `/scalar`, mapeia exceções de domínio para ProblemDetails (ex.: `409` para `ConflictException`) e executa toda a suíte unitária e de integração PostgreSQL via `make test-all`.
- **Fora do escopo desta etapa:**
  - Autenticação, JWT, `User`, `RefreshToken` e seed de usuários (Etapa 02).
  - `Customer`, `Product`, `Order`, `OrderItem`, `AuditLog` e Dapper (Etapas 03 e 04).
  - Aplicação React/Vite e serviço `web` no `docker-compose.yml` (Etapa 05).
  - Aplicativo Expo/React Native (Etapas 07 e 08).
  - GitHub Actions e Playwright (Etapa 09).

---

## 2. Estado Atual e Pré-requisitos

### Estado verificado no repositório (`c:\Workspaces\RotaSync`)

| Caminho | Estado atual | Ação nesta etapa |
| --- | --- | --- |
| `.git/` | Inicializado na branch `main` com 6 commits de `docs/` | Preservar histórico; adicionar novos commits |
| `docs/README.md`, `docs/specs/*`, `docs/prompts/*` | Presentes e atualizados | Preservar intactos |
| `docs/plans/01-fundacao/plan.md` | Criado por este planejamento | Manter como guia |
| `.gitignore`, `.editorconfig`, `LICENSE`, `.env.example`, `Makefile`, `docker-compose.yml`, `README.md` | Ausentes | Criar |
| `api/`, `web/`, `mobile/` | Ausentes | Criar `api/` completo e reservar `web/` e `mobile/` com `.gitkeep` |

### Ferramentas verificadas no ambiente local (Windows)

- `.NET SDK 11.0.101` com runtimes `Microsoft.NETCore.App 10.0.16` e `Microsoft.AspNetCore.App 10.0.16` instalados — compila e executa projetos `net10.0` nativamente.
- `Docker 29.6.2` instalado (Docker Desktop com plugin `docker compose` precisa estar rodando fora de sandbox para `make setup`, `make up` e Testcontainers).
- `GNU Make` (`make.exe`) instalado em `C:\Users\Pietro\bin\make.exe` (e WinGet `ezwinports.make`). No Windows, executar alvos `make` preferencialmente via **Git Bash** ou **WSL2** para compatibilidade POSIX total dos comandos do `Makefile`.

### Verificação antes de iniciar a implementação

Execute na raiz do repositório (`c:\Workspaces\RotaSync`) antes da `T01`:

```bash
git status
dotnet --list-runtimes | grep "10.0"
docker info
docker compose version
make --version
```

**Critério de prontidão:** working tree limpa (ou apenas com `docs/plans/01-fundacao/plan.md`), runtime `10.0` listado, daemon do Docker ativo (`docker info` com exit code `0`), `docker compose version` e `make --version` respondendo sem erro.

---

## 3. Desenho Técnico

### 3.1 Estrutura de projetos .NET e sentido das referências

```text
api/
├── RotaSync.sln
├── Dockerfile
└── src/
    ├── RotaSync.Domain/           # Sem dependências de outros projetos nem de EF/ASP.NET
    │   ├── Common/BaseEntity.cs
    │   └── Exceptions/
    │       ├── DomainException.cs
    │       ├── NotFoundException.cs
    │       ├── ConflictException.cs
    │       └── ForbiddenException.cs
    ├── RotaSync.Application/      # Referencia: Domain
    │   └── DependencyInjection.cs
    ├── RotaSync.Infrastructure/   # Referencia: Application, Domain
    │   ├── Persistence/
    │   │   ├── AppDbContext.cs
    │   │   ├── AppDbContextFactory.cs
    │   │   └── Migrations/
    │   │       └── <timestamp>_InitialCreate.cs
    │   └── DependencyInjection.cs
    └── RotaSync.Api/              # Referencia: Application, Infrastructure
        ├── Middleware/
        │   └── GlobalExceptionHandler.cs
        ├── Program.cs
        ├── appsettings.json
        ├── appsettings.Development.json
        └── RotaSync.Api.csproj
└── tests/
    └── RotaSync.Tests/            # Referencia: Api, Application, Domain, Infrastructure
        ├── Unit/
        │   ├── Domain/BaseEntityAndExceptionsTests.cs
        │   └── Api/GlobalExceptionHandlerTests.cs
        └── Integration/
            ├── Infrastructure/
            │   ├── PostgresContainerFixture.cs
            │   ├── TestSoftDeleteDbContext.cs
            │   └── SoftDeleteQueryFilterTests.cs
            └── Api/
                ├── RotaSyncWebApplicationFactory.cs
                └── FoundationEndpointsTests.cs
```

**Grafo de referências (estritamente unidirecional):**
- `RotaSync.Domain` → *(nenhuma referência de projeto; sem pacotes NuGet)*
- `RotaSync.Application` → `RotaSync.Domain` *(sem pacotes pesados nesta etapa; `FluentValidation` entra na Etapa 02/03)*
- `RotaSync.Infrastructure` → `RotaSync.Application`, `RotaSync.Domain`
  - NuGet: `Microsoft.EntityFrameworkCore` (`10.*`), `Npgsql.EntityFrameworkCore.PostgreSQL` (`10.*`), `Microsoft.EntityFrameworkCore.Relational` (`10.*`)
- `RotaSync.Api` → `RotaSync.Application`, `RotaSync.Infrastructure`
  - NuGet: `Microsoft.AspNetCore.OpenApi` (`10.*`), `Scalar.AspNetCore` (`2.*`), `Serilog.AspNetCore` (`9.*` ou `10.*`), `Serilog.Sinks.Console`, `AspNetCore.HealthChecks.NpgSql` (`9.*`), `Microsoft.EntityFrameworkCore.Design` (`10.*`, com `PrivateAssets="all"`)
- `RotaSync.Tests` → `RotaSync.Api`, `RotaSync.Application`, `RotaSync.Domain`, `RotaSync.Infrastructure`
  - NuGet: `Microsoft.NET.Test.Sdk`, `xunit`, `xunit.runner.visualstudio`, `FluentAssertions`, `Moq`, `Microsoft.AspNetCore.Mvc.Testing` (`10.*`), `Testcontainers.PostgreSql` (`4.*`)

### 3.2 Ordem de inicialização (PostgreSQL → API → Migrations)

1. `docker compose up -d --build` inicia `db` (`postgres:17-alpine`) com volume nomeado `rotasync_pgdata` e healthcheck `pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB` (intervalo 5s, timeout 5s, 10 retries).
2. O serviço `api` declara `depends_on: db: condition: service_healthy`.
3. Ao subir, `Program.cs` verifica `Database:AutoMigrate` (padrão `true`) e executa `await dbContext.Database.MigrateAsync()` dentro de um escopo de DI antes de aceitar tráfego, registrando início e conclusão via Serilog.
4. A primeira migration (`InitialCreate`) é gerada vazia (`Up` e `Down` vazios) apenas para criar a tabela `__EFMigrationsHistory` e comprovar o pipeline de migrations automático sem antecipar tabelas de negócio.

### 3.3 Filtro global de soft delete e estratégia de teste sem tabelas de negócio

- **`BaseEntity`** define `Guid Id`, `DateTime CreatedAt`, `DateTime UpdatedAt` e `bool IsDeleted`, além de um método `MarkAsDeleted(DateTime utcNow)` para manter encapsulamento.
- **`AppDbContext.OnModelCreating`** itera sobre `modelBuilder.Model.GetEntityTypes()` e aplica `HasQueryFilter(e => !e.IsDeleted)` dinamicamente via expressão tipada **apenas** para entidades cuja classe herda de `BaseEntity` (`typeof(BaseEntity).IsAssignableFrom(entityType.ClrType)`). Assim, entidades futuras imutáveis/dependentes (`RefreshToken`, `OrderItem`, `AuditLog`) que não herdarem de `BaseEntity` nunca receberão o filtro.
- **`AppDbContext.SaveChangesAsync`** preenche automaticamente `CreatedAt` e `UpdatedAt` (UTC) em `EntityState.Added` e atualiza `UpdatedAt` em `EntityState.Modified` para todas as entradas de `BaseEntity`.
- **Como testar o filtro sem antecipar tabelas de negócio (CA03):**
  - Em `RotaSync.Tests/Integration/Infrastructure/TestSoftDeleteDbContext.cs`, criamos uma subclasse `TestSoftDeleteDbContext : AppDbContext` contendo uma única entidade exclusiva de teste `SoftDeletableTestEntity : BaseEntity` (`public string Name { get; set; } = string.Empty;`).
  - O teste sobe um container PostgreSQL real via `Testcontainers.PostgreSql`, cria a tabela temporária com `EnsureCreatedAsync()` no banco efêmero, persiste 2 registros (1 ativo e 1 marcado como `IsDeleted = true`), verifica que `db.TestEntities.ToListAsync()` retorna apenas 1 registro e que `db.TestEntities.IgnoreQueryFilters().ToListAsync()` retorna os 2 registros persistidos no PostgreSQL.
  - Benefício: `AppDbContext` e `InitialCreate` permanecem 100% limpos de tabelas artificiais ou de etapas futuras.

### 3.4 Tratamento global de erros, logs, `/health` e `/scalar`

- **Mapeamento de exceções em `GlobalExceptionHandler` (`IExceptionHandler`) → ProblemDetails (RFC 7807):**

| Exceção | HTTP Status | `Title` | `Type` |
| --- | --- | --- | --- |
| `DomainException` | `400 Bad Request` | `Domain rule violation` | `https://httpstatuses.com/400` |
| `ForbiddenException` | `403 Forbidden` | `Forbidden` | `https://httpstatuses.com/403` |
| `NotFoundException` | `404 Not Found` | `Resource not found` | `https://httpstatuses.com/404` |
| `ConflictException` | `409 Conflict` | `Conflict` | `https://httpstatuses.com/409` |
| Qualquer outra exceção | `500 Internal Server Error` | `Internal server error` | `https://httpstatuses.com/500` |

  - Para exceções 4xx de negócio, `Detail` exibe `exception.Message` e o log registra `Warning`. Para `500`, `Detail` retorna mensagem genérica sem vazar stack trace em produção e o log registra `Error` com a exceção completa.
  - Todos os ProblemDetails incluem `instance` (`httpContext.Request.Path`) e `extensions["traceId"]` (`httpContext.TraceIdentifier`).
- **Logs estruturados:** Serilog configurado via `UseSerilog` lendo de `IConfiguration`, enriquecido com `FromLogContext`, `MachineName` e `RequestLogging` (`UseSerilogRequestLogging()`), escrevendo JSON/estruturado no console.
- **Health check (`/health`):** registrado com `AddHealthChecks().AddNpgSql(connectionString, name: "postgresql")` e exposto em `app.MapHealthChecks("/health")` (fora de `/api`). Retorna `200 OK` (`Healthy`) com o PostgreSQL acessível e `503 Service Unavailable` (`Unhealthy`) quando o banco perde conexão.
- **OpenAPI + Scalar (`/scalar`):** `builder.Services.AddOpenApi()` + `app.MapOpenApi()` + `app.MapScalarApiReference("/scalar")` habilitados fora de `/api` (em todos os ambientes nesta etapa de portfólio, para funcionar também dentro do container Docker em `Production`).
- **Validação HTTP de `ConflictException` → `409` sem poluir rotas de produção (CA04):** na `RotaSyncWebApplicationFactory` (somente em `RotaSync.Tests`), injetar um `IStartupFilter` de teste que mapeia um endpoint `/_test/throw-conflict` lançando `new ConflictException("Duplicate test resource.")`. Assim o teste HTTP valida o pipeline completo (`UseExceptionHandler` → `GlobalExceptionHandler` → `application/problem+json` com status `409`) sem adicionar nenhum endpoint de teste na API real.

### 3.5 Alvos do `Makefile` nesta etapa

| Alvo | Comportamento nesta etapa | Destrutivo? |
| --- | --- | --- |
| `make help` | Lista todos os alvos com descrição curta (incluindo `test-all`) | Não |
| `make setup` | Se `.env` não existir, copia `.env.example` para `.env` (sem sobrescrever `.env` existente); executa `docker compose up -d --build` e aguarda `/health` responder `200` | Não |
| `make up` | Executa `docker compose up -d --build` | Não |
| `make down` | Executa `docker compose down` (preserva o volume do banco) | Não |
| `make logs` | Executa `docker compose logs -f --tail=100` | Não |
| `make migrate` | Aplica migrations EF Core (`dotnet ef database update` ou reinicia a API com auto-migrate) contra o banco configurado | Não |
| `make seed` | Imprime aviso informativo de que o seed inicial de usuários será adicionado na Etapa 02 (exit code `0`) | Não |
| `make test` | Executa `dotnet test api/RotaSync.sln` (unidade + integração HTTP/PostgreSQL isolados via Testcontainers) | Não |
| `make test-all` | Agrega todas as suítes disponíveis — nesta etapa delega para `make test` (nas próximas etapas incorporará web, mobile e Playwright) | Não |
| `make reset` | **Destrutivo:** executa `docker compose down -v --remove-orphans` e depois `docker compose up -d --build` para recriar volume e aplicar migrations do zero | **Sim** |

> **Separação explícita:** `make test` e `make test-all` jamais tocam no volume `rotasync_pgdata` do `docker compose`. O teste de perda de conexão (`503`) roda automaticamente via Testcontainers na suíte de integração e também pode ser verificado manualmente parando apenas o container `db` (`docker compose stop db` → testar `/health` → `docker compose start db`).

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Estrutura base do monorepo

#### [ ] T01: Criar arquivos de configuração da raiz e pastas do monorepo
- **Dependências:** nenhuma
- **Arquivos a criar:**
  - `.gitignore`
  - `.editorconfig`
  - `LICENSE`
  - `.env.example`
  - `web/.gitkeep`
  - `mobile/.gitkeep`
- **Interfaces:**
  - Produz: variáveis padrão em `.env.example` (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `JWT_SECRET`, `API_PORT`, `WEB_PORT`) consumidas por `docker-compose.yml` (`T06`) e `Makefile` (`T07`).

- [ ] **Passo 1: Criar `.gitignore`**

```gitignore
# .NET
bin/
obj/
*.user
*.suo
*.cache
TestResults/
coverage/

# Node / Web / Mobile
node_modules/
dist/
build/
.expo/
.vite/
*.tsbuildinfo

# Environment & Secrets
.env
.env.local
.env.*.local

# OS & IDEs
.DS_Store
Thumbs.db
.vs/
.vscode/*
!.vscode/extensions.json
.idea/

# Logs
*.log
logs/
```

- [ ] **Passo 2: Criar `.editorconfig`**

```ini
root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
trim_trailing_whitespace = true
indent_style = space
indent_size = 2

[*.{cs,csproj,sln,props,targets}]
indent_size = 4

[Makefile]
indent_style = tab
```

- [ ] **Passo 3: Criar `LICENSE` (MIT)**

```text
MIT License

Copyright (c) 2026 RotaSync Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- [ ] **Passo 4: Criar `.env.example` e marcadores `web/.gitkeep` e `mobile/.gitkeep`**

```env
POSTGRES_USER=rotasync
POSTGRES_PASSWORD=rotasync_dev_password
POSTGRES_DB=rotasync
JWT_SECRET=change-this-development-secret-key-with-at-least-32-chars
API_PORT=5000
WEB_PORT=3000
```

Criar `web/.gitkeep` e `mobile/.gitkeep` vazios.

- [ ] **Passo 5: Verificar**
  - Rodar: `ls -la .gitignore .editorconfig LICENSE .env.example web/.gitkeep mobile/.gitkeep docs/README.md`
  - Resultado esperado: todos os arquivos existem e `docs/` permanece intacta.
- [ ] **Passo 6: Commit sugerido**
  - `chore: scaffold monorepo config files and environment template`

---

### Entrega 2 — Solution .NET 10 em camadas

#### [ ] T02: Criar `api/RotaSync.sln` e os 5 projetos com referências e pacotes
- **Dependências:** `T01`
- **Arquivos a criar:**
  - `api/RotaSync.sln`
  - `api/src/RotaSync.Domain/RotaSync.Domain.csproj`
  - `api/src/RotaSync.Application/RotaSync.Application.csproj`
  - `api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj`
  - `api/src/RotaSync.Api/RotaSync.Api.csproj`
  - `api/tests/RotaSync.Tests/RotaSync.Tests.csproj`
- **Interfaces:**
  - Produz: solution compilável `api/RotaSync.sln` com referências de projeto em Clean Architecture.

- [ ] **Passo 1: Criar solution e projetos via `dotnet new` em `api/`**

```bash
mkdir -p api/src api/tests
dotnet new sln -n RotaSync -o api
dotnet new classlib -n RotaSync.Domain -f net10.0 -o api/src/RotaSync.Domain
dotnet new classlib -n RotaSync.Application -f net10.0 -o api/src/RotaSync.Application
dotnet new classlib -n RotaSync.Infrastructure -f net10.0 -o api/src/RotaSync.Infrastructure
dotnet new webapi -n RotaSync.Api -f net10.0 -o api/src/RotaSync.Api --no-https
dotnet new xunit -n RotaSync.Tests -f net10.0 -o api/tests/RotaSync.Tests
```

Remover arquivos template `Class1.cs`, `UnitTest1.cs` e o endpoint de exemplo `WeatherForecast` em `Program.cs`.

- [ ] **Passo 2: Registrar projetos na solution e adicionar referências entre camadas**

```bash
dotnet sln api/RotaSync.sln add \
  api/src/RotaSync.Domain/RotaSync.Domain.csproj \
  api/src/RotaSync.Application/RotaSync.Application.csproj \
  api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj \
  api/src/RotaSync.Api/RotaSync.Api.csproj \
  api/tests/RotaSync.Tests/RotaSync.Tests.csproj

dotnet add api/src/RotaSync.Application/RotaSync.Application.csproj reference api/src/RotaSync.Domain/RotaSync.Domain.csproj
dotnet add api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj reference api/src/RotaSync.Application/RotaSync.Application.csproj api/src/RotaSync.Domain/RotaSync.Domain.csproj
dotnet add api/src/RotaSync.Api/RotaSync.Api.csproj reference api/src/RotaSync.Application/RotaSync.Application.csproj api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj
dotnet add api/tests/RotaSync.Tests/RotaSync.Tests.csproj reference \
  api/src/RotaSync.Api/RotaSync.Api.csproj \
  api/src/RotaSync.Application/RotaSync.Application.csproj \
  api/src/RotaSync.Domain/RotaSync.Domain.csproj \
  api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj
```

- [ ] **Passo 3: Instalar pacotes NuGet por camada**

```bash
# Infrastructure
dotnet add api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj package Npgsql.EntityFrameworkCore.PostgreSQL --version 10.0.0
dotnet add api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj package Microsoft.EntityFrameworkCore.Design --version 10.0.0

# Api
dotnet add api/src/RotaSync.Api/RotaSync.Api.csproj package Microsoft.AspNetCore.OpenApi --version 10.0.0
dotnet add api/src/RotaSync.Api/RotaSync.Api.csproj package Scalar.AspNetCore
dotnet add api/src/RotaSync.Api/RotaSync.Api.csproj package Serilog.AspNetCore
dotnet add api/src/RotaSync.Api/RotaSync.Api.csproj package AspNetCore.HealthChecks.NpgSql
dotnet add api/src/RotaSync.Api/RotaSync.Api.csproj package Microsoft.EntityFrameworkCore.Design --version 10.0.0

# Tests
dotnet add api/tests/RotaSync.Tests/RotaSync.Tests.csproj package FluentAssertions
dotnet add api/tests/RotaSync.Tests/RotaSync.Tests.csproj package Moq
dotnet add api/tests/RotaSync.Tests/RotaSync.Tests.csproj package Microsoft.AspNetCore.Mvc.Testing --version 10.0.0
dotnet add api/tests/RotaSync.Tests/RotaSync.Tests.csproj package Testcontainers.PostgreSql
```

*(Nota: se a versão patch `10.0.x` mais recente estiver publicada no NuGet, usar a versão estável `10.0.*` compatível com `net10.0`.)*

- [ ] **Passo 4: Criar `api/src/RotaSync.Application/DependencyInjection.cs` mínimo**

```csharp
using Microsoft.Extensions.DependencyInjection;

namespace RotaSync.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        return services;
    }
}
```

*(Adicionar `Microsoft.Extensions.DependencyInjection.Abstractions` em `RotaSync.Application` se necessário.)*

- [ ] **Passo 5: Verificar build da solution**
  - Rodar: `dotnet build api/RotaSync.sln`
  - Resultado esperado: build concluído com `0 Error(s)`.
- [ ] **Passo 6: Commit sugerido**
  - `chore(api): create .NET 10 solution and layered projects`

---

### Entrega 3 — Domínio (`BaseEntity` e Exceções)

#### [ ] T03: Implementar `BaseEntity` e hierarquia de exceções de domínio com testes unitários
- **Dependências:** `T02`
- **Arquivos a criar:**
  - `api/src/RotaSync.Domain/Common/BaseEntity.cs`
  - `api/src/RotaSync.Domain/Exceptions/DomainException.cs`
  - `api/src/RotaSync.Domain/Exceptions/NotFoundException.cs`
  - `api/src/RotaSync.Domain/Exceptions/ConflictException.cs`
  - `api/src/RotaSync.Domain/Exceptions/ForbiddenException.cs`
  - `api/tests/RotaSync.Tests/Unit/Domain/BaseEntityAndExceptionsTests.cs`
- **Interfaces:**
  - Produz:
    - `public abstract class BaseEntity` (`Guid Id`, `DateTime CreatedAt`, `DateTime UpdatedAt`, `bool IsDeleted`, `void MarkAsDeleted(DateTime utcNow)`, `void SetAuditTimestamps(DateTime utcNow, bool isNew)`)
    - `DomainException`, `NotFoundException`, `ConflictException`, `ForbiddenException` (todas com construtor `(string message)`).

- [ ] **Passo 1: Escrever o teste unitário falhando em `api/tests/RotaSync.Tests/Unit/Domain/BaseEntityAndExceptionsTests.cs`**

```csharp
using FluentAssertions;
using RotaSync.Domain.Common;
using RotaSync.Domain.Exceptions;

namespace RotaSync.Tests.Unit.Domain;

public class BaseEntityAndExceptionsTests
{
    private sealed class SampleEntity : BaseEntity;

    [Fact]
    public void BaseEntity_ShouldInitializeWithNonEmptyIdAndNotDeleted()
    {
        var entity = new SampleEntity();

        entity.Id.Should().NotBe(Guid.Empty);
        entity.IsDeleted.Should().BeFalse();
    }

    [Fact]
    public void MarkAsDeleted_ShouldSetIsDeletedAndUpdatedAt()
    {
        var entity = new SampleEntity();
        var deletedAt = new DateTime(2026, 12, 21, 18, 0, 0, DateTimeKind.Utc);

        entity.MarkAsDeleted(deletedAt);

        entity.IsDeleted.Should().BeTrue();
        entity.UpdatedAt.Should().Be(deletedAt);
    }

    [Fact]
    public void DomainExceptions_ShouldPreserveMessageAndHierarchy()
    {
        var domain = new DomainException("Invalid rule");
        var notFound = new NotFoundException("Item not found");
        var conflict = new ConflictException("Duplicate key");
        var forbidden = new ForbiddenException("Access denied");

        domain.Message.Should().Be("Invalid rule");
        notFound.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Item not found");
        conflict.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Duplicate key");
        forbidden.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Access denied");
    }
}
```

- [ ] **Passo 2: Rodar teste para confirmar falha**
  - Rodar: `dotnet test api/tests/RotaSync.Tests/RotaSync.Tests.csproj --filter BaseEntityAndExceptionsTests`
  - Resultado esperado: FAIL (tipos `BaseEntity` e exceções ainda não existem).

- [ ] **Passo 3: Implementar `BaseEntity` e as 4 exceções em `RotaSync.Domain`**

`api/src/RotaSync.Domain/Common/BaseEntity.cs`:
```csharp
namespace RotaSync.Domain.Common;

public abstract class BaseEntity
{
    public Guid Id { get; protected set; } = Guid.NewGuid();
    public DateTime CreatedAt { get; protected set; }
    public DateTime UpdatedAt { get; protected set; }
    public bool IsDeleted { get; protected set; }

    public void SetAuditTimestamps(DateTime utcNow, bool isNew)
    {
        if (isNew)
        {
            CreatedAt = utcNow;
        }

        UpdatedAt = utcNow;
    }

    public void MarkAsDeleted(DateTime utcNow)
    {
        IsDeleted = true;
        UpdatedAt = utcNow;
    }
}
```

`api/src/RotaSync.Domain/Exceptions/DomainException.cs`:
```csharp
namespace RotaSync.Domain.Exceptions;

public class DomainException : Exception
{
    public DomainException(string message) : base(message) { }
    public DomainException(string message, Exception innerException) : base(message, innerException) { }
}
```

`api/src/RotaSync.Domain/Exceptions/NotFoundException.cs`:
```csharp
namespace RotaSync.Domain.Exceptions;

public class NotFoundException : DomainException
{
    public NotFoundException(string message) : base(message) { }
}
```

`api/src/RotaSync.Domain/Exceptions/ConflictException.cs`:
```csharp
namespace RotaSync.Domain.Exceptions;

public class ConflictException : DomainException
{
    public ConflictException(string message) : base(message) { }
}
```

`api/src/RotaSync.Domain/Exceptions/ForbiddenException.cs`:
```csharp
namespace RotaSync.Domain.Exceptions;

public class ForbiddenException : DomainException
{
    public ForbiddenException(string message) : base(message) { }
}
```

- [ ] **Passo 4: Rodar teste para confirmar sucesso**
  - Rodar: `dotnet test api/tests/RotaSync.Tests/RotaSync.Tests.csproj --filter BaseEntityAndExceptionsTests`
  - Resultado esperado: PASS (3/3).
- [ ] **Passo 5: Commit sugerido**
  - `feat(domain): add BaseEntity and domain exception hierarchy`

---

### Entrega 4 — Infraestrutura (`AppDbContext`, Filtro de Soft Delete e Migration Inicial)

#### [ ] T04: Implementar `AppDbContext`, migration vazia e teste de integração de soft delete no PostgreSQL
- **Dependências:** `T03`
- **Arquivos a criar:**
  - `api/src/RotaSync.Infrastructure/Persistence/AppDbContext.cs`
  - `api/src/RotaSync.Infrastructure/Persistence/AppDbContextFactory.cs`
  - `api/src/RotaSync.Infrastructure/DependencyInjection.cs`
  - `api/src/RotaSync.Infrastructure/Persistence/Migrations/<timestamp>_InitialCreate.cs` (e Designer + `AppDbContextModelSnapshot.cs`)
  - `api/tests/RotaSync.Tests/Integration/Infrastructure/PostgresContainerFixture.cs`
  - `api/tests/RotaSync.Tests/Integration/Infrastructure/TestSoftDeleteDbContext.cs`
  - `api/tests/RotaSync.Tests/Integration/Infrastructure/SoftDeleteQueryFilterTests.cs`
- **Interfaces:**
  - Consome: `BaseEntity` (`T03`).
  - Produz: `AppDbContext`, `services.AddInfrastructure(IConfiguration)` (consumidos por `Program.cs` em `T05`), `PostgresContainerFixture` (reutilizado em `T05`).

- [ ] **Passo 1: Criar `AppDbContext.cs`, `AppDbContextFactory.cs` e `DependencyInjection.cs`**

`api/src/RotaSync.Infrastructure/Persistence/AppDbContext.cs`:
```csharp
using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Common;

namespace RotaSync.Infrastructure.Persistence;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
    {
    }

    protected AppDbContext(DbContextOptions options) : base(options)
    {
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);
        ApplySoftDeleteQueryFilters(modelBuilder);
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        var utcNow = DateTime.UtcNow;

        foreach (var entry in ChangeTracker.Entries<BaseEntity>())
        {
            if (entry.State == EntityState.Added)
            {
                entry.Entity.SetAuditTimestamps(utcNow, isNew: true);
            }
            else if (entry.State == EntityState.Modified)
            {
                entry.Entity.SetAuditTimestamps(utcNow, isNew: false);
            }
        }

        return base.SaveChangesAsync(cancellationToken);
    }

    private static void ApplySoftDeleteQueryFilters(ModelBuilder modelBuilder)
    {
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            if (!typeof(BaseEntity).IsAssignableFrom(entityType.ClrType))
            {
                continue;
            }

            var parameter = Expression.Parameter(entityType.ClrType, "entity");
            var isDeletedProperty = Expression.Property(parameter, nameof(BaseEntity.IsDeleted));
            var filter = Expression.Lambda(Expression.Not(isDeletedProperty), parameter);

            modelBuilder.Entity(entityType.ClrType).HasQueryFilter(filter);
        }
    }
}
```

`api/src/RotaSync.Infrastructure/Persistence/AppDbContextFactory.cs`:
```csharp
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace RotaSync.Infrastructure.Persistence;

public class AppDbContextFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var connectionString =
            Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection")
            ?? "Host=localhost;Port=5432;Database=rotasync;Username=rotasync;Password=rotasync_dev_password";

        var optionsBuilder = new DbContextOptionsBuilder<AppDbContext>();
        optionsBuilder.UseNpgsql(connectionString);

        return new AppDbContext(optionsBuilder.Options);
    }
}
```

`api/src/RotaSync.Infrastructure/DependencyInjection.cs`:
```csharp
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Infrastructure.Persistence;

namespace RotaSync.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("Connection string 'DefaultConnection' was not configured.");

        services.AddDbContext<AppDbContext>(options =>
            options.UseNpgsql(connectionString, npgsql =>
                npgsql.MigrationsAssembly(typeof(AppDbContext).Assembly.FullName)));

        return services;
    }
}
```

- [ ] **Passo 2: Gerar a primeira migration vazia (`InitialCreate`)**

```bash
dotnet ef migrations add InitialCreate \
  --project api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj \
  --startup-project api/src/RotaSync.Api/RotaSync.Api.csproj \
  --output-dir Persistence/Migrations
```

Confirmar que os métodos `Up` e `Down` da migration gerada estão vazios (sem tabelas de negócio).

- [ ] **Passo 3: Criar `PostgresContainerFixture.cs`, `TestSoftDeleteDbContext.cs` e `SoftDeleteQueryFilterTests.cs`**

`api/tests/RotaSync.Tests/Integration/Infrastructure/PostgresContainerFixture.cs`:
```csharp
using Testcontainers.PostgreSql;

namespace RotaSync.Tests.Integration.Infrastructure;

public sealed class PostgresContainerFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder()
        .WithImage("postgres:17-alpine")
        .WithDatabase("rotasync_test")
        .WithUsername("rotasync_test")
        .WithPassword("rotasync_test_pwd")
        .Build();

    public string ConnectionString => _container.GetConnectionString();

    public Task InitializeAsync() => _container.StartAsync();

    public Task DisposeAsync() => _container.DisposeAsync().AsTask();
}
```

`api/tests/RotaSync.Tests/Integration/Infrastructure/TestSoftDeleteDbContext.cs`:
```csharp
using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Common;
using RotaSync.Infrastructure.Persistence;

namespace RotaSync.Tests.Integration.Infrastructure;

public sealed class SoftDeletableTestEntity : BaseEntity
{
    public string Name { get; set; } = string.Empty;
}

public sealed class NonSoftDeletableTestEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Description { get; set; } = string.Empty;
}

public sealed class TestSoftDeleteDbContext : AppDbContext
{
    public TestSoftDeleteDbContext(DbContextOptions<TestSoftDeleteDbContext> options) : base(options)
    {
    }

    public DbSet<SoftDeletableTestEntity> SoftDeletableItems => Set<SoftDeletableTestEntity>();
    public DbSet<NonSoftDeletableTestEntity> PlainItems => Set<NonSoftDeletableTestEntity>();
}
```

`api/tests/RotaSync.Tests/Integration/Infrastructure/SoftDeleteQueryFilterTests.cs`:
```csharp
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace RotaSync.Tests.Integration.Infrastructure;

public class SoftDeleteQueryFilterTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public SoftDeleteQueryFilterTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    [Fact]
    public async Task SoftDeleteFilter_ShouldOmitDeletedEntitiesByDefault_AndReturnAllWhenIgnored()
    {
        var options = new DbContextOptionsBuilder<TestSoftDeleteDbContext>()
            .UseNpgsql(_fixture.ConnectionString)
            .Options;

        await using var setupDb = new TestSoftDeleteDbContext(options);
        await setupDb.Database.EnsureCreatedAsync();

        var active = new SoftDeletableTestEntity { Name = "Active item" };
        var deleted = new SoftDeletableTestEntity { Name = "Deleted item" };
        deleted.MarkAsDeleted(DateTime.UtcNow);
        var plain = new NonSoftDeletableTestEntity { Description = "Immutable record" };

        setupDb.SoftDeletableItems.AddRange(active, deleted);
        setupDb.PlainItems.Add(plain);
        await setupDb.SaveChangesAsync();

        await using var queryDb = new TestSoftDeleteDbContext(options);
        var visible = await queryDb.SoftDeletableItems.ToListAsync();
        var all = await queryDb.SoftDeletableItems.IgnoreQueryFilters().ToListAsync();
        var plainList = await queryDb.PlainItems.ToListAsync();

        visible.Should().ContainSingle(x => x.Id == active.Id);
        all.Should().HaveCount(2);
        all.Should().Contain(x => x.Id == deleted.Id && x.IsDeleted);
        plainList.Should().ContainSingle(x => x.Id == plain.Id);
    }
}
```

- [ ] **Passo 4: Rodar o teste de integração de soft delete**
  - Rodar: `dotnet test api/tests/RotaSync.Tests/RotaSync.Tests.csproj --filter SoftDeleteQueryFilterTests`
  - Resultado esperado: PASS (container `postgres:17-alpine` sobe, cria tabelas efêmeras, valida filtro e `IgnoreQueryFilters()`, e é destruído ao final).
- [ ] **Passo 5: Commit sugerido**
  - `feat(infra): add AppDbContext with soft-delete filter and initial migration`

---

### Entrega 5 — API (ProblemDetails, Serilog, `/health`, `/scalar`, Auto-Migrate)

#### [ ] T05: Implementar `GlobalExceptionHandler`, configurar `Program.cs` e validar via testes unitários e HTTP
- **Dependências:** `T04`
- **Arquivos a criar/alterar:**
  - `api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs`
  - `api/src/RotaSync.Api/Program.cs`
  - `api/src/RotaSync.Api/appsettings.json`
  - `api/src/RotaSync.Api/appsettings.Development.json`
  - `api/tests/RotaSync.Tests/Unit/Api/GlobalExceptionHandlerTests.cs`
  - `api/tests/RotaSync.Tests/Integration/Api/RotaSyncWebApplicationFactory.cs`
  - `api/tests/RotaSync.Tests/Integration/Api/FoundationEndpointsTests.cs`
- **Interfaces:**
  - Consome: `AddApplication()`, `AddInfrastructure()`, `AppDbContext`, exceções de `RotaSync.Domain.Exceptions`.
  - Produz: `public partial class Program;` (para `WebApplicationFactory<Program>`), `/health`, `/scalar`, `/openapi/v1.json`, `GlobalExceptionHandler`.

- [ ] **Passo 1: Escrever teste unitário do `GlobalExceptionHandler` em `api/tests/RotaSync.Tests/Unit/Api/GlobalExceptionHandlerTests.cs`**

```csharp
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using RotaSync.Api.Middleware;
using RotaSync.Domain.Exceptions;

namespace RotaSync.Tests.Unit.Api;

public class GlobalExceptionHandlerTests
{
    public static TheoryData<Exception, int, string> ExceptionCases => new()
    {
        { new DomainException("Invalid rule"), StatusCodes.Status400BadRequest, "Domain rule violation" },
        { new ForbiddenException("Forbidden action"), StatusCodes.Status403Forbidden, "Forbidden" },
        { new NotFoundException("Entity missing"), StatusCodes.Status404NotFound, "Resource not found" },
        { new ConflictException("Version mismatch"), StatusCodes.Status409Conflict, "Conflict" },
        { new InvalidOperationException("Unexpected crash"), StatusCodes.Status500InternalServerError, "Internal server error" }
    };

    [Theory]
    [MemberData(nameof(ExceptionCases))]
    public async Task TryHandleAsync_ShouldMapExceptionToProblemDetails(
        Exception exception,
        int expectedStatus,
        string expectedTitle)
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = "/api/test";
        context.Response.Body = new MemoryStream();

        var handled = await handler.TryHandleAsync(context, exception, CancellationToken.None);

        handled.Should().BeTrue();
        context.Response.StatusCode.Should().Be(expectedStatus);
        context.Response.ContentType.Should().StartWith("application/problem+json");

        context.Response.Body.Seek(0, SeekOrigin.Begin);
        var problem = await JsonSerializer.DeserializeAsync<ProblemDetails>(
            context.Response.Body,
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true });

        problem.Should().NotBeNull();
        problem!.Status.Should().Be(expectedStatus);
        problem.Title.Should().Be(expectedTitle);
        problem.Instance.Should().Be("/api/test");
    }
}
```

- [ ] **Passo 2: Rodar teste unitário para confirmar falha**
  - Rodar: `dotnet test api/tests/RotaSync.Tests/RotaSync.Tests.csproj --filter GlobalExceptionHandlerTests`
  - Resultado esperado: FAIL (`GlobalExceptionHandler` não existe).

- [ ] **Passo 3: Implementar `GlobalExceptionHandler.cs`, `Program.cs` e `appsettings*.json`**

`api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs`:
```csharp
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using RotaSync.Domain.Exceptions;

namespace RotaSync.Api.Middleware;

public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private readonly ILogger<GlobalExceptionHandler> _logger;

    public GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger)
    {
        _logger = logger;
    }

    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        var (statusCode, title, detail) = exception switch
        {
            NotFoundException => (StatusCodes.Status404NotFound, "Resource not found", exception.Message),
            ConflictException => (StatusCodes.Status409Conflict, "Conflict", exception.Message),
            ForbiddenException => (StatusCodes.Status403Forbidden, "Forbidden", exception.Message),
            DomainException => (StatusCodes.Status400BadRequest, "Domain rule violation", exception.Message),
            _ => (StatusCodes.Status500InternalServerError, "Internal server error", "An unexpected error occurred.")
        };

        if (statusCode >= StatusCodes.Status500InternalServerError)
        {
            _logger.LogError(exception, "Unhandled exception on {Path}", httpContext.Request.Path);
        }
        else
        {
            _logger.LogWarning(exception, "Business exception ({StatusCode}) on {Path}: {Message}",
                statusCode, httpContext.Request.Path, exception.Message);
        }

        var problemDetails = new ProblemDetails
        {
            Status = statusCode,
            Title = title,
            Detail = detail,
            Type = $"https://httpstatuses.com/{statusCode}",
            Instance = httpContext.Request.Path
        };
        problemDetails.Extensions["traceId"] = httpContext.TraceIdentifier;

        httpContext.Response.StatusCode = statusCode;
        httpContext.Response.ContentType = "application/problem+json";

        await httpContext.Response.WriteAsJsonAsync(
            problemDetails,
            options: null,
            contentType: "application/problem+json",
            cancellationToken: cancellationToken);

        return true;
    }
}
```

`api/src/RotaSync.Api/Program.cs`:
```csharp
using Microsoft.EntityFrameworkCore;
using RotaSync.Api.Middleware;
using RotaSync.Application;
using RotaSync.Infrastructure;
using RotaSync.Infrastructure.Persistence;
using Scalar.AspNetCore;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((context, services, loggerConfig) =>
    loggerConfig
        .ReadFrom.Configuration(context.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext());

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddControllers();
builder.Services.AddOpenApi();

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Connection string 'DefaultConnection' was not configured.");

builder.Services.AddHealthChecks()
    .AddNpgSql(connectionString, name: "postgresql");

var app = builder.Build();

app.UseSerilogRequestLogging();
app.UseExceptionHandler();

app.MapOpenApi();
app.MapScalarApiReference("/scalar", options =>
{
    options.Title = "RotaSync API";
});

app.MapHealthChecks("/health");
app.MapControllers();

if (app.Configuration.GetValue("Database:AutoMigrate", true))
{
    using var scope = app.Services.CreateScope();
    var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    app.Logger.LogInformation("Applying database migrations...");
    await dbContext.Database.MigrateAsync();
    app.Logger.LogInformation("Database migrations applied successfully.");
}

app.Run();

public partial class Program;
```

`api/src/RotaSync.Api/appsettings.json`:
```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Host=localhost;Port=5432;Database=rotasync;Username=rotasync;Password=rotasync_dev_password"
  },
  "Database": {
    "AutoMigrate": true
  },
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": {
        "Microsoft.AspNetCore": "Warning",
        "Microsoft.EntityFrameworkCore.Database.Command": "Warning"
      }
    },
    "WriteTo": [
      {
        "Name": "Console"
      }
    ]
  },
  "AllowedHosts": "*"
}
```

- [ ] **Passo 4: Criar `RotaSyncWebApplicationFactory.cs` e `FoundationEndpointsTests.cs`**

`api/tests/RotaSync.Tests/Integration/Api/RotaSyncWebApplicationFactory.cs`:
```csharp
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Domain.Exceptions;

namespace RotaSync.Tests.Integration.Api;

public sealed class RotaSyncWebApplicationFactory : WebApplicationFactory<Program>
{
    private readonly string _connectionString;
    private readonly bool _autoMigrate;

    public RotaSyncWebApplicationFactory(string connectionString, bool autoMigrate = true)
    {
        _connectionString = connectionString;
        _autoMigrate = autoMigrate;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = _connectionString,
                ["Database:AutoMigrate"] = _autoMigrate.ToString()
            });
        });

        builder.ConfigureServices(services =>
        {
            services.AddTransient<IStartupFilter, TestConflictEndpointStartupFilter>();
        });
    }

    private sealed class TestConflictEndpointStartupFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
        {
            return app =>
            {
                next(app);
                app.UseEndpoints(endpoints =>
                {
                    endpoints.MapGet("/_test/throw-conflict", () =>
                    {
                        throw new ConflictException("Simulated conflict for integration test.");
                    });
                });
            };
        }
    }
}
```

`api/tests/RotaSync.Tests/Integration/Api/FoundationEndpointsTests.cs`:
```csharp
using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using RotaSync.Tests.Integration.Infrastructure;
using Testcontainers.PostgreSql;

namespace RotaSync.Tests.Integration.Api;

public class FoundationEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public FoundationEndpointsTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    [Fact]
    public async Task HealthEndpoint_ShouldReturn200_WhenDatabaseIsAvailable()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task HealthEndpoint_ShouldReturn503_AfterDatabaseConnectionIsLost()
    {
        await using var disposableDb = new PostgreSqlBuilder()
            .WithImage("postgres:17-alpine")
            .WithDatabase("rotasync_health_test")
            .WithUsername("rotasync_test")
            .WithPassword("rotasync_test_pwd")
            .Build();

        await disposableDb.StartAsync();

        await using var factory = new RotaSyncWebApplicationFactory(disposableDb.GetConnectionString());
        using var client = factory.CreateClient();

        var healthyResponse = await client.GetAsync("/health");
        healthyResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        await disposableDb.StopAsync();

        var unhealthyResponse = await client.GetAsync("/health");
        unhealthyResponse.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task ConflictException_ShouldReturnProblemDetailsWithStatus409()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/_test/throw-conflict");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        response.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>();
        problem.Should().NotBeNull();
        problem!.Status.Should().Be(409);
        problem.Detail.Should().Be("Simulated conflict for integration test.");
    }

    [Fact]
    public async Task ScalarEndpoint_ShouldReturn200()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/scalar/v1");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }
}
```

- [ ] **Passo 5: Rodar toda a suíte de testes**
  - Rodar: `dotnet test api/RotaSync.sln`
  - Resultado esperado: PASS em todos os testes unitários e de integração (`BaseEntityAndExceptionsTests`, `GlobalExceptionHandlerTests`, `SoftDeleteQueryFilterTests`, `FoundationEndpointsTests`).
- [ ] **Passo 6: Commit sugerido**
  - `feat(api): configure Serilog, ProblemDetails handler, health checks, and Scalar`

---

### Entrega 6 — Docker Compose e Dockerfile Multi-stage

#### [ ] T06: Criar `api/Dockerfile` multi-stage e `docker-compose.yml`
- **Dependências:** `T05`
- **Arquivos a criar:**
  - `api/Dockerfile`
  - `docker-compose.yml`
- **Interfaces:**
  - Consome: `.env` (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `API_PORT`), `api/RotaSync.sln`.
  - Produz: serviços Docker `db` e `api` prontos para `make setup`, `make up`, `make down`, `make logs` e `make reset`.

- [ ] **Passo 1: Criar `api/Dockerfile`**

```dockerfile
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY RotaSync.sln ./
COPY src/RotaSync.Domain/RotaSync.Domain.csproj src/RotaSync.Domain/
COPY src/RotaSync.Application/RotaSync.Application.csproj src/RotaSync.Application/
COPY src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj src/RotaSync.Infrastructure/
COPY src/RotaSync.Api/RotaSync.Api.csproj src/RotaSync.Api/

RUN dotnet restore src/RotaSync.Api/RotaSync.Api.csproj

COPY src/ src/
RUN dotnet publish src/RotaSync.Api/RotaSync.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

COPY --from=build /app/publish ./
ENTRYPOINT ["dotnet", "RotaSync.Api.dll"]
```

- [ ] **Passo 2: Criar `docker-compose.yml` na raiz**

```yaml
services:
  db:
    image: postgres:17-alpine
    container_name: rotasync-db
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-rotasync}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-rotasync_dev_password}
      POSTGRES_DB: ${POSTGRES_DB:-rotasync}
    ports:
      - "5432:5432"
    volumes:
      - rotasync_pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 5s
      retries: 10

  api:
    build:
      context: ./api
      dockerfile: Dockerfile
    container_name: rotasync-api
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      ASPNETCORE_ENVIRONMENT: Development
      ConnectionStrings__DefaultConnection: Host=db;Port=5432;Database=${POSTGRES_DB:-rotasync};Username=${POSTGRES_USER:-rotasync};Password=${POSTGRES_PASSWORD:-rotasync_dev_password}
      Database__AutoMigrate: "true"
    ports:
      - "${API_PORT:-5000}:8080"

volumes:
  rotasync_pgdata:
```

*(O serviço `web` será adicionado na Etapa 05 conforme `docs/specs/01-fundacao.md`.)*

- [ ] **Passo 3: Verificar build e subida do Compose**
  - Rodar: `cp -n .env.example .env; docker compose up -d --build`
  - Verificar: `curl -i http://localhost:5000/health` (esperado `200 OK`) e `curl -i http://localhost:5000/scalar/v1` (esperado `200 OK`).
  - Conferir logs da API (`docker compose logs api`): deve exibir `"Applying database migrations..."` e `"Database migrations applied successfully."`.
- [ ] **Passo 4: Commit sugerido**
  - `chore(docker): add multi-stage API Dockerfile and docker-compose setup`

---

### Entrega 7 — `Makefile` e Automação de Ambiente/Testes

#### [ ] T07: Criar `Makefile` na raiz com todos os alvos da Etapa 01
- **Dependências:** `T06`
- **Arquivos a criar:**
  - `Makefile`
- **Interfaces:**
  - Produz: alvos `help`, `setup`, `up`, `down`, `logs`, `migrate`, `seed`, `test`, `test-all`, `reset`.

- [ ] **Passo 1: Criar `Makefile` (usando TABs reais nas receitas)**

```makefile
.PHONY: help setup up down logs migrate seed test test-all reset

.DEFAULT_GOAL := help

API_PORT ?= 5000

help: ## Lista todos os alvos disponíveis
	@echo "RotaSync — alvos disponíveis:"
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*##/ {printf "  %-12s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

setup: ## Cria .env (se ausente), sobe db + api e aplica migrations
	@if [ ! -f .env ]; then cp .env.example .env && echo ".env criado a partir de .env.example"; else echo ".env ja existe (mantido)"; fi
	docker compose up -d --build
	@echo "API disponivel em http://localhost:$(API_PORT) (Scalar em /scalar, Health em /health)"

up: ## Sobe os containers em segundo plano
	docker compose up -d --build

down: ## Para e remove containers preservando volumes
	docker compose down

logs: ## Acompanha logs dos containers
	docker compose logs -f --tail=100

migrate: ## Aplica migrations do EF Core contra o PostgreSQL
	dotnet ef database update \
		--project api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj \
		--startup-project api/src/RotaSync.Api/RotaSync.Api.csproj

seed: ## Executa o seed inicial (implementado a partir da etapa 02)
	@echo "Seed de dados sera implementado a partir da etapa 02 (autenticacao)."

test: ## Executa testes unitarios e de integracao da API (PostgreSQL isolado via Testcontainers)
	dotnet test api/RotaSync.sln

test-all: test ## Executa todas as suites de testes disponiveis no monorepo

reset: ## DESTRUTIVO: apaga volumes do banco e recria o ambiente do zero
	docker compose down -v --remove-orphans
	docker compose up -d --build
```

- [ ] **Passo 2: Verificar `make help`, `make setup` (sem sobrescrever `.env`) e `make test-all`**
  - Rodar: `make help` → deve listar todos os 10 alvos incluindo `test-all`.
  - Rodar: `make setup` → não deve sobrescrever `.env` existente e deve subir os containers saudáveis.
  - Rodar: `make test-all` → deve executar e passar toda a suíte `RotaSync.Tests`.
- [ ] **Passo 3: Commit sugerido**
  - `chore: add Makefile automation targets including setup and test-all`

---

### Entrega 8 — `README.md` Inicial

#### [ ] T08: Criar `README.md` na raiz do repositório
- **Dependências:** `T07`
- **Arquivos a criar:**
  - `README.md`

- [ ] **Passo 1: Criar `README.md` na raiz com pré-requisitos (incluindo Windows), `make setup`, URLs e `make test-all`**

```markdown
# RotaSync

Plataforma de força de vendas com API (.NET 10 + PostgreSQL 17), painel administrativo web (React + Vite) e aplicativo móvel offline-first (Expo).

## Pré-requisitos

- Docker e Docker Compose
- GNU Make (no Windows, usar **Git Bash** ou **WSL2** com `make`)
- .NET 10 SDK/Runtime (opcional para rodar `dotnet test` localmente)

## Como subir o ambiente

```bash
make setup
```

O comando cria `.env` a partir de `.env.example` (caso ainda não exista), inicia o PostgreSQL e a API e aplica as migrations automaticamente.

- Health check: `http://localhost:5000/health`
- Documentação OpenAPI (Scalar): `http://localhost:5000/scalar`

## Comandos úteis

```bash
make help      # Lista todos os alvos disponíveis
make test-all  # Executa todas as suítes de testes (com banco isolado via Testcontainers)
make logs      # Acompanha os logs dos containers
make down      # Para os containers preservando os dados
make reset     # Apaga o volume do banco e recria o ambiente do zero
```

## Documentação e roteiro

Consulte o roteiro de implementação em [docs/README.md](docs/README.md).
```

- [ ] **Passo 2: Verificar**
  - Conferir links relativos e que `docs/README.md` não foi alterado.
- [ ] **Passo 3: Commit sugerido**
  - `docs: add initial root README with setup instructions`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`01-fundacao.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| E01 | Monorepo, `.gitignore`, `.editorconfig`, licença MIT e `.env.example` (6 variáveis) | T01 | Inspeção de arquivos na raiz | Arquivos presentes; `docs/` preservada |
| E02 | Solution da API com 5 projetos (`Api`, `Application`, `Domain`, `Infrastructure`, `Tests`) | T02 | `dotnet build api/RotaSync.sln` | Build com 0 erros e grafo de referências correto |
| E03 | `BaseEntity`, `AppDbContext` com filtro global de soft delete, migration vazia, Serilog, ProblemDetails, `/health` verificando DB, Scalar em `/scalar` | T03, T04, T05 | `dotnet test api/RotaSync.sln` + `curl` | Filtro validado no PostgreSQL; `InitialCreate` vazia; `/health` e `/scalar` respondem `200` |
| E04 | `docker-compose.yml` com `db` (volume persistente + healthcheck) e `api` (Dockerfile multi-stage, auto-migrate); `web` reservado para dia 5 | T06 | `docker compose up -d --build` + `docker compose logs api` | `db` healthy; `api` aplica migration automaticamente ao subir |
| E05 | `make test-all` com banco isolado + mapeamento das 4 exceções de domínio para ProblemDetails | T03, T05, T07 | `GlobalExceptionHandlerTests`, `FoundationEndpointsTests`, `make test-all` | 400/403/404/409/500 em `application/problem+json`; volume dev intacto |
| E06 | `Makefile` com `setup`, `up`, `down`, `logs`, `migrate`, `seed`, `test`, `test-all`, `reset`, `help` | T07 | `make help`, `make setup`, `make reset` | Todos os alvos listados e operacionais |
| E07 | `README.md` inicial com pré-requisitos e `make setup` | T08 | Leitura e validação dos comandos no `README.md` | Passos reproduzíveis em máquina limpa |
| CA01 | `make setup` cria `.env` ausente, inicia DB e API e aplica migration sem intervenção manual | T01, T06, T07 | Remover `.env` (em cópia limpa) e executar `make setup` | `.env` criado; `db` e `api` up; migration aplicada no log |
| CA02 | `GET /health` responde `200` com DB disponível e `503` após perder conexão | T05, T06 | `FoundationEndpointsTests` + `docker compose stop db` / `curl /health` | `200 OK` saudável; `503 Service Unavailable` após queda do DB |
| CA03 | Consulta comum omite excluídos; `IgnoreQueryFilters()` confirma persistência | T03, T04 | `SoftDeleteQueryFilterTests` (PostgreSQL real) | Consulta padrão retorna 1 ativo; sem filtro retorna 2 (ativo + excluído) |
| CA04 | Exceção de conflito retorna ProblemDetails `409`; documentação abre em `/scalar` | T05 | `FoundationEndpointsTests` + abrir `http://localhost:5000/scalar` | HTTP `409` com `application/problem+json`; UI Scalar carregada |
| CA05 | `make help` lista os alvos incluindo `test-all` e `make test-all` executa os testes | T07 | `make help` e `make test-all` | Lista exibe `test-all`; todos os testes passam |
| R-Extra 1 | Preservar `docs/` e não sobrescrever `.env` existente | T01, T07 | Rodar `make setup` com `.env` customizado | `.env` mantido; `git diff docs/` vazio |
| R-Extra 2 | Compatibilidade Windows (WSL2 / Git Bash + GNU Make) | T07, T08 | Documentado no `README.md` e testado em Git Bash | Comandos do `Makefile` executam sem erro no Windows |

---

## 6. Validação Final

Executar a partir da raiz do repositório (`c:\Workspaces\RotaSync`) em **Git Bash** ou **WSL2**, com o **Docker Desktop em execução**:

| Ordem | Comando | Disponível após | Pré-condição | Sinal de sucesso |
| --- | --- | --- | --- | --- |
| 1 | `make help` | T07 | Nenhuma | Lista `help`, `setup`, `up`, `down`, `logs`, `migrate`, `seed`, `test`, `test-all`, `reset` |
| 2 | `make reset` *(ou `rm -f .env && make setup` em cópia limpa)* | T07 | Docker ativo | `.env` criado se ausente, `rotasync-db` `healthy`, `rotasync-api` aplica `InitialCreate` nos logs |
| 3 | `curl -i http://localhost:5000/health` | T06 | Passo 2 | `HTTP/1.1 200 OK` com corpo `Healthy` |
| 4 | `curl -i http://localhost:5000/scalar/v1` | T06 | Passo 2 | `HTTP/1.1 200 OK` (HTML do Scalar) |
| 5 | `docker compose stop db && curl -i http://localhost:5000/health && docker compose start db` | T06 | Passo 2 | `HTTP/1.1 503 Service Unavailable` com `db` parado; volta a `200 OK` após `start db` |
| 6 | `make test-all` | T07 | Docker ativo (Testcontainers) | Todos os testes unitários e de integração passam (`Passed`, `0 Failed`) sem alterar `rotasync_pgdata` |
| 7 | `git status && git log --oneline -n 10` | T08 | Todos os commits feitos | Working tree limpa; histórico com commits pequenos no padrão Conventional Commits |

### Checklist de conclusão da Etapa 01

- [ ] `CA01` validado em ambiente limpo (`make setup` sem intervenção manual).
- [ ] `CA02` validado (`200` e `503` em `GET /health`, automatizado e manual).
- [ ] `CA03` validado (`SoftDeleteQueryFilterTests` passando sobre PostgreSQL real).
- [ ] `CA04` validado (ProblemDetails `409` e Scalar acessível em `/scalar`).
- [ ] `CA05` validado (`make help` e `make test-all` verdes).
- [ ] `docs/` preservada sem alterações indevidas e nenhum segredo commitado (`.env` ignorado).

### Bloqueios conhecidos / Atenções do ambiente

- **Docker Desktop / Sandbox:** A execução de `docker compose` e `Testcontainers.PostgreSql` exige o daemon do Docker acessível (no Windows, Docker Desktop em execução e fora de sandbox restrito que bloqueie `C:\Users\<user>\.docker\config.json`).
- **Tool `dotnet-ef`:** Caso `dotnet ef` não esteja instalado globalmente na máquina executora, instalar antes da `T04` com `dotnet tool install --global dotnet-ef --version 10.*`.
- **Fim de linha no `Makefile`:** Garantir `LF` e indentação com **TAB** nas receitas do `Makefile` (já protegido pelo `.editorconfig` da `T01`).
