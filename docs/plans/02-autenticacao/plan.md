# 02 — Autenticação e autorização — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T09`). Cada tarefa lista dependências, arquivos exatos, interfaces consumidas/produzidas, mudanças concretas, testes e sugestão de commit no padrão Conventional Commits. Não antecipe entidades de catálogo (`Customer`, `Product`), pedidos (`Order`) nem telas web/mobile.

**Objetivo:** Implementar autenticação completa com JWT (15 min) + Refresh Token com rotação atômica e revogação por família (`FamilyId`), logout público tolerante a access token expirado, rate limiting por IP no login (`429`), políticas de autorização (`AdminOnly`, `SellerOrAdmin`) e seed idempotente dos usuários de demonstração (`Admin` e `Seller`).

**Arquitetura:** Clean Architecture com DDD leve e **Service + Repository** (sem CQRS, sem MediatR e sem `Result<T>`, conforme `docs/specs/referencia.md`), utilizando a estrutura de pastas estabelecida na Etapa 01 (`apps/api/src/*` e `apps/api/tests/*` com `Directory.Packages.props`). Erros de negócio continuam usando exceções de domínio mapeadas para ProblemDetails (RFC 7807), adicionando `UnauthorizedException` (`401`) ao `GlobalExceptionHandler`.

**Stack tecnológica:** .NET 10, EF Core 10 + Npgsql, `BCrypt.Net-Next`, `Microsoft.AspNetCore.Authentication.JwtBearer`, `FluentValidation` + `FluentValidation.DependencyInjectionExtensions`, ASP.NET Core Rate Limiting + `ForwardedHeaders`, `System.Security.Cryptography` (SHA-256 + `RandomNumberGenerator`), xUnit + FluentAssertions + Moq + `Testcontainers.PostgreSql` + `NetArchTest.Rules`.

## Restrições Globais

- Código, identificadores, rotas e commits em **inglês**; textos de documentação/interface em **português do Brasil**.
- Seguir `Service + Repository` (sem CQRS/MediatR) e exceções de domínio para erros HTTP (sem `Result<T>` nem tuplas).
- `User` herda de `SoftDeletableEntity` (com filtro global de soft delete e índice único parcial em `Email` para `IsDeleted = false`); `RefreshToken` herda de `Entity` (sem soft delete, conforme `docs/specs/referencia.md`).
- Nunca persistir senha em texto puro (usar BCrypt) nem refresh token em texto puro (persistir apenas hash SHA-256 hexadecimal).
- Mensagem de falha no login deve ser **sempre genérica** (`401`, sem indicar se o e-mail existe, se a senha falhou ou se a conta está inativa).
- Todas as rotas de negócio ficam sob `/api` (`/api/auth/*`); `/health` e `/scalar` permanecem fora de `/api`.
- Não alterar specs nem sobrescrever `.env` existente.

---

## 1. Objetivo e Escopo

- **Etapa:** `02 — Autenticação e autorização`
- **Documentos de origem:**
  - `docs/specs/02-autenticacao.md`
  - `docs/specs/referencia.md`
  - `docs/README.md`
- **Resultado observável:**
  - Seed idempotente cria `admin@rotasync.dev` (`Admin@123`, papel `Admin`) e `seller@rotasync.dev` (`Seller@123`, papel `Seller`); executar duas vezes não duplica registros.
  - `POST /api/auth/login` valida formato de e-mail e obrigatoriedade de senha, autentica via BCrypt, aplica rate limit de 5 tentativas/min por IP (`429`) e retorna `{ accessToken, refreshToken, expiresIn, user }`.
  - `POST /api/auth/refresh` valida `IsActive`, rotaciona o refresh token atomicamente gravando `ReplacedByTokenHash` na mesma `FamilyId`; reutilizar token já revogado revoga toda a `FamilyId` e retorna `401`, preservando sessões independentes do mesmo usuário em outros dispositivos.
  - `POST /api/auth/logout` é público, aceita `{ refreshToken }` mesmo com access token expirado e revoga o token.
  - `GET /api/auth/me` exige JWT válido e retorna a identidade do usuário autenticado.
  - Políticas `AdminOnly` e `SellerOrAdmin` operacionais (`Seller` recebe `403` em `AdminOnly`; `Admin` recebe `200`).
- **Fora do escopo desta etapa:**
  - `Customer`, `Product`, `StockAdjustments`, `GET /api/sync/snapshot` (Etapa 03).
  - `Order`, `OrderItem`, `AuditLog`, Dapper e Dashboard (Etapa 04).
  - Recuperação de senha / envio de e-mail (explicitamente fora do escopo do projeto).
  - Frontend web ou mobile (Etapas 05–08).

---

## 2. Estado Atual e Pré-requisitos

### Estado verificado no repositório (`c:\Workspaces\RotaSync`)

| Caminho | Estado atual | Ação nesta etapa |
| --- | --- | --- |
| `apps/api/Directory.Packages.props` | Gerencia pacotes da Etapa 01 (`EF Core 10.0.4`, `Npgsql 10.0.3`, `Scalar`, `Serilog`, `Testcontainers`) | Adicionar `BCrypt.Net-Next`, `Microsoft.AspNetCore.Authentication.JwtBearer`, `FluentValidation`, `FluentValidation.DependencyInjectionExtensions` |
| `apps/api/src/RotaSync.Domain/Common/Entities/` | `Entity.cs`, `AuditableEntity.cs`, `SoftDeletableEntity.cs` prontos | Reutilizar (`User : SoftDeletableEntity`, `RefreshToken : Entity`) |
| `apps/api/src/RotaSync.Domain/Common/Exceptions/` | `DomainException`, `NotFoundException`, `ConflictException`, `ForbiddenException` | Adicionar `UnauthorizedException` (`401`) |
| `apps/api/src/RotaSync.Infrastructure/Persistence/Context/ApplicationDbContext.cs` | Sem `DbSet` ainda; aplica `ApplyConfigurationsFromAssembly` e filtro de soft delete apenas em `SoftDeletableEntity` | Adicionar `DbSet<User>`, `DbSet<RefreshToken>`, configurations e nova migration `AddUsersAndRefreshTokens` |
| `apps/api/src/RotaSync.Infrastructure/Persistence/Migrations/` | Contém `20261221234808_InitialCreate` (vazia) | Gerar segunda migration com tabelas `users` e `refresh_tokens` |
| `apps/api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs` | Mapeia 400/403/404/409/500 para ProblemDetails | Adicionar mapeamento de `UnauthorizedException` → `401` e `ValidationException` (FluentValidation) → `400` com `errors` |
| `apps/api/src/RotaSync.Api/Program.cs` | Serilog, ProblemDetails, Scalar, HealthCheck, `AutoMigrate` | Adicionar `ForwardedHeaders`, `Authentication`, `Authorization`, `RateLimiting`, execução de seed (`--seed` e `AutoSeed`) |
| `docker-compose.yml` e `.env.example` | `.env.example` já possui `JWT_SECRET`; `docker-compose.yml` ainda não repassa `Jwt__Secret` para o container `api` | Repassar `Jwt__Secret: ${JWT_SECRET}` no `docker-compose.yml` |
| `Makefile` | `make seed` imprime aviso da Etapa 02 | Atualizar `make seed` para executar o seeder idempotente |
| 5 projetos de teste (`apps/api/tests/*`) | `18/18` testes passando via `make test-all` | Expandir com testes unitários, arquitetura, repositório/seed e integração HTTP |

### Verificação antes de iniciar a implementação

Executar na raiz do repositório (`c:\Workspaces\RotaSync`):

```bash
git status
docker info --format '{{.ServerVersion}}'
make test-all
```

**Critério de prontidão:** working tree limpa, Docker Desktop ativo e `make test-all` com `18/18` testes passando.

---

## 3. Desenho Técnico

### 3.1 Modelo de dados (`User` e `RefreshToken`)

#### `User` (`apps/api/src/RotaSync.Domain/Users/Entities/User.cs`)
Herda de `SoftDeletableEntity` (`Id`, `CreatedAt`, `UpdatedAt`, `IsDeleted` com filtro global automático).
- `Name`: `string`, obrigatório, `MaxLength(120)`.
- `Email`: `string`, obrigatório, `MaxLength(160)`, sempre normalizado (`Trim().ToLowerInvariant()`).
  - **Índice único parcial no PostgreSQL:** `HasIndex(u => u.Email).IsUnique().HasFilter("\"IsDeleted\" = false")`.
- `PasswordHash`: `string`, obrigatório, `MaxLength(100)` (hash BCrypt com work factor padrão 11/12).
- `Role`: `UserRole` (`Admin`, `Seller`), persistido como `varchar(20)` (`HasConversion<string>()`).
- `IsActive`: `bool`, default `true`.
- Métodos de domínio: `User.Create(string name, string email, string passwordHash, UserRole role)`, `Deactivate()`, `Activate()`.

#### `RefreshToken` (`apps/api/src/RotaSync.Domain/Users/Entities/RefreshToken.cs`)
Herda de `Entity` (sem soft delete, pois tokens revogados permanecem imutáveis para detecção de reuso).
- `UserId`: `Guid`, obrigatório, FK para `users(id)` com `DeleteBehavior.Cascade`.
- `FamilyId`: `Guid`, obrigatório, indexado (`ix_refresh_tokens_family_id`) para revogação atômica da cadeia.
- `TokenHash`: `string`, obrigatório, `MaxLength(64)`, **índice único** (`ux_refresh_tokens_token_hash`), contendo SHA-256 hex lowercase do token bruto.
- `CreatedAt`: `DateTime` (UTC).
- `ExpiresAt`: `DateTime` (UTC — `CreatedAt + 7 dias`).
- `RevokedAt`: `DateTime?` (UTC).
- `ReplacedByTokenHash`: `string?`, `MaxLength(64)`.
- `DeviceName`: `string?`, `MaxLength(120)`.
- Propriedades/métodos de domínio: `IsRevoked => RevokedAt.HasValue`, `IsExpired(DateTime utcNow) => ExpiresAt <= utcNow`, `Revoke(DateTime utcNow, string? replacedByTokenHash = null)`.
- **Nota EF Core:** Não declarar propriedade de navegação `public User User` obrigatória sob filtro global ou carregar `User` via `IUserRepository.GetByIdAsync(token.UserId)` para evitar avisos de *Required navigation with global query filter* no EF Core.

### 3.2 Contratos HTTP (`/api/auth`)

| Método e rota | Acesso | Request | Resposta de sucesso | Erros principais |
| --- | --- | --- | --- | --- |
| `POST /api/auth/login` | Público + Rate Limit (`auth-login`) | `{ "email": "...", "password": "...", "deviceName": "..." }` | `200 OK`: `{ accessToken, refreshToken, expiresIn, user: { id, name, email, role } }` | `400` validação, `401` genérico (`Invalid email or password.`), `429` rate limit |
| `POST /api/auth/refresh` | Público | `{ "refreshToken": "...", "deviceName": "..." }` | `200 OK`: `{ accessToken, refreshToken, expiresIn, user: { id, name, email, role } }` | `400` validação, `401` genérico (`Invalid or expired refresh token.`) |
| `POST /api/auth/logout` | Público (token no corpo) | `{ "refreshToken": "..." }` | `204 No Content` | `400` se `refreshToken` vazio |
| `GET /api/auth/me` | `[Authorize]` | — | `200 OK`: `{ id, name, email, role }` | `401` se JWT ausente, inválido, expirado ou usuário inativo |

- `expiresIn` = `900` (15 minutos em segundos, derivado de `JwtOptions.AccessTokenMinutes * 60`).
- **Formato do Refresh Token:** `64` bytes gerados com `RandomNumberGenerator.GetBytes(64)`, codificados em **Base64Url** (`WebEncoders.Base64UrlEncode` ou `Convert.ToBase64String` convertendo `+→-`, `/→_`, sem `=`). Armazenado exclusivamente como hash **SHA-256** (`Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken)))`).

### 3.3 Emissão, Rotação Atômica, Reuso por `FamilyId`, Conta Inativa e Logout

1. **Login (`AuthService.LoginAsync`):**
   - Normaliza `email` (`Trim().ToLowerInvariant()`).
   - Busca `User` por e-mail. Se não encontrado, executa verificação dummy/retorna `UnauthorizedException("Invalid email or password.")` (evita enumeração por mensagem).
   - Valida `user.IsActive` e `IPasswordHasher.Verify(password, user.PasswordHash)`. Se qualquer um falhar → `UnauthorizedException("Invalid email or password.")`.
   - Gera `familyId = Guid.NewGuid()`, emite `accessToken` (15 min com claims `sub`, `email`, `role`, `jti`), gera `refreshToken` bruto (64 bytes base64url) e persiste `RefreshToken` (hash SHA-256, `ExpiresAt = now + 7 dias`, `FamilyId = familyId`).
2. **Refresh (`AuthService.RefreshAsync`):**
   - Calcula `tokenHash = SHA-256(refreshToken)` e busca `RefreshToken` por hash.
   - Se não existir → `UnauthorizedException("Invalid or expired refresh token.")`.
   - **Detecção de reuso:** se `existingToken.IsRevoked` → executa `RevokeFamilyAsync(existingToken.FamilyId, now)` + `SaveChangesAsync()` (revogando o sucessor e todos os tokens ativos **apenas dessa `FamilyId`**), e lança `UnauthorizedException("Invalid or expired refresh token.")`. Sessões do mesmo usuário abertas em outro login possuem outro `FamilyId` e **permanecem ativas**.
   - Se `existingToken.IsExpired(now)` → lança `UnauthorizedException("Invalid or expired refresh token.")`.
   - Busca `User` por `existingToken.UserId`. Se não existir ou `!user.IsActive` → revoga a família (`RevokeFamilyAsync`) + salva e lança `UnauthorizedException("Invalid or expired refresh token.")`.
   - **Rotação atômica (via `IUnitOfWork.ExecuteInTransactionAsync`):**
     - Gera novo `rawRefreshToken` (64 bytes base64url) e `newHash`.
     - Marca `existingToken.Revoke(now, replacedByTokenHash: newHash)`.
     - Insere novo `RefreshToken` com o **mesmo `existingToken.FamilyId`** e `ExpiresAt = now.AddDays(7)`.
     - Faz commit da transação e retorna novo par `{ accessToken, refreshToken, expiresIn, user }`.
3. **Logout (`AuthService.LogoutAsync`):**
   - Endpoint **público** (`[AllowAnonymous]`) — funciona mesmo quando o `accessToken` já expirou ou nem foi enviado no header `Authorization`.
   - Calcula `tokenHash = SHA-256(refreshToken)`. Se encontrado e ainda não revogado, chama `token.Revoke(now)` e salva.
   - Sempre retorna `204 No Content` (idempotente).
4. **Me (`AuthService.GetCurrentUserAsync`):**
   - Lê `UserId` da claim `sub` via `ICurrentUser`.
   - Consulta `User` no banco; se não existir ou `!user.IsActive`, lança `UnauthorizedException("Session is no longer valid.")`.
   - Retorna `{ id, name, email, role }`.

### 3.4 JWT, Políticas de Autorização e Teste de Tempo

- **JWT (`JwtOptions` + `JwtBearer`):**
  - Chave simétrica HS256 (`Jwt:Secret`, mínimo 32 caracteres). No `docker-compose.yml`, repassar `Jwt__Secret: ${JWT_SECRET}`.
  - `MapInboundClaims = false` para manter exatamente os nomes `sub`, `email`, `role` sem remapeamento para URIs XML do WIF.
  - `TokenValidationParameters`: `ValidateIssuer = true`, `ValidateAudience = true`, `ValidateLifetime = true`, `ValidateIssuerSigningKey = true`, `ClockSkew = TimeSpan.Zero`, `NameClaimType = "sub"`, `RoleClaimType = "role"`.
- **Políticas (`AuthorizationPolicies.cs`):**
  - `AdminOnly` → `RequireRole("Admin")`.
  - `SellerOrAdmin` → `RequireRole("Admin", "Seller")`.
  - **Teste de `AdminOnly` sem antecipar Etapa 03:** na `RotaSyncWebApplicationFactory` (somente em `RotaSync.Api.IntegrationTests`), registrar `/_test/admin-only` com `.RequireAuthorization(AuthorizationPolicies.AdminOnly)` retornando `200 OK`. Assim testamos `Seller` → `403` e `Admin` → `200` no pipeline real sem poluir produção.
- **Estratégia de teste de tempo (`TimeProvider`):**
  - Usar o `TimeProvider` nativo do .NET 10 (`builder.Services.AddSingleton(TimeProvider.System)`).
  - `AuthService`, `JwtTokenService` e `JwtBearerOptions` (`options.TimeProvider = sp.GetRequiredService<TimeProvider>()`) consomem o mesmo `TimeProvider`!
  - Nos testes unitários e de integração HTTP, injetar um `MutableTimeProvider : TimeProvider` (classe simples de 15 linhas em testes) permitindo `clock.Advance(TimeSpan.FromMinutes(16))` para testar expiração de access token (`401`) e `clock.Advance(TimeSpan.FromDays(8))` para expiração de refresh token (`401`) instantaneamente, sem `Task.Delay`.

### 3.5 Rate Limiting por IP, `ForwardedHeaders` e Isolamento nos Testes

- **Rate Limiting (`RateLimitingExtensions.cs`):**
  - Política `"auth-login"` usando `RateLimitPartition.GetFixedWindowLimiter(partitionKey: ip, ...)`:
    - `PermitLimit = configuration.GetValue("RateLimiting:LoginPermitLimit", 5)`
    - `Window = TimeSpan.FromSeconds(configuration.GetValue("RateLimiting:LoginWindowSeconds", 60))`
    - `QueueLimit = 0`
  - `RejectionStatusCode = StatusCodes.Status429TooManyRequests`, escrevendo `ProblemDetails` (`application/problem+json`) com `status: 429`, `title: "Too many requests"`.
  - `partitionKey`: `httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"`.
- **`ForwardedHeaders` e Proxies Confiáveis:**
  - Registrar `app.UseForwardedHeaders()` **antes** de `UseRateLimiter()` e `UseAuthentication()`.
  - Configurar `ForwardedHeadersOptions` com `ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto`, `ForwardLimit = 1`.
  - **Segurança de proxies confiáveis:** por padrão, o ASP.NET Core só confia em loopback (`127.0.0.1` / `::1`). Adicionar configuração `ForwardedHeaders:KnownProxies` (lista de IPs) e `ForwardedHeaders:TrustPrivateNetworks` (bool, padrão `false`; habilitado no `docker-compose.yml` para confiar na rede bridge interna do Nginx na Etapa 05, adicionando `10.0.0.0/8`, `172.16.0.0/12` e `192.168.0.0/16` a `KnownIPNetworks` — evitando `Clear()` irrestrito que permitiria spoofing de `X-Forwarded-For` se exposto diretamente).
- **Isolamento do contador nos testes HTTP:**
  - Como cada `RotaSyncWebApplicationFactory` possui seu próprio `ServiceProvider` e rate limiter em memória, testes com factories distintas não se contaminam.
  - Para testes que compartilham a mesma factory (ex.: `IClassFixture`), configurar `RateLimiting:LoginPermitLimit` alto (ex.: `1000`) na factory padrão de testes funcionais **e** manter o padrão real `5` em um teste dedicado `LoginRateLimitTests` com factory própria, enviando `X-Forwarded-For` distinto por cenário (com `TrustPrivateNetworks = true` na factory de teste) para comprovar que o IP `A` recebe `429` na 6ª tentativa enquanto o IP `B` continua recebendo resposta normal!

### 3.6 Seed Idempotente (`UserSeeder` + `make seed`)

- `UserSeeder` (`apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/UserSeeder.cs`):
  - Verifica por e-mail normalizado (`admin@rotasync.dev` e `seller@rotasync.dev`) usando `IgnoreQueryFilters()` (ou query normal — preferir `IgnoreQueryFilters()` para não colidir se já existir) e insere apenas se ausente:
    - `Admin`: `Name = "Administrador RotaSync"`, `Email = "admin@rotasync.dev"`, senha `Admin@123` (BCrypt), `Role = UserRole.Admin`, `IsActive = true`.
    - `Seller`: `Name = "Vendedor RotaSync"`, `Email = "seller@rotasync.dev"`, senha `Seller@123` (BCrypt), `Role = UserRole.Seller`, `IsActive = true`.
- `DatabaseSeeder` orquestra `UserSeeder` (e receberá os seeders de catálogo/pedidos nas Etapas 03 e 04).
- **Execução:**
  - Em `Program.cs`: após `MigrateAsync()`, se `Database:AutoSeed` for `true` (padrão `true` em `Development` e Compose; `false` em testes que queiram banco vazio), executa `DatabaseSeeder.SeedAsync()`.
  - Suporte ao argumento `--seed` em `Program.cs`: executa `MigrateAsync()` + `DatabaseSeeder.SeedAsync()` e encerra o processo com código `0` (sem subir Kestrel).
  - `Makefile`: `make seed` executa `docker compose exec api dotnet RotaSync.Api.dll --seed` (ou `dotnet run --project apps/api/src/RotaSync.Api -- --seed` quando rodando fora do container), permitindo rodar o seed repetidas vezes sob demanda.

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Pacotes e Domínio de Usuários (`User`, `RefreshToken`, `UserRole`, `UnauthorizedException`)

#### [ ] T01: Adicionar pacotes NuGet em `Directory.Packages.props` e implementar entidades/exceção no Domínio
- **Dependências:** Etapa 01 concluída
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/Directory.Packages.props`
  - Alterar: `apps/api/src/RotaSync.Application/RotaSync.Application.csproj`
  - Alterar: `apps/api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj`
  - Alterar: `apps/api/src/RotaSync.Api/RotaSync.Api.csproj`
  - Criar: `apps/api/src/RotaSync.Domain/Common/Exceptions/UnauthorizedException.cs`
  - Criar: `apps/api/src/RotaSync.Domain/Users/Enums/UserRole.cs`
  - Criar: `apps/api/src/RotaSync.Domain/Users/Entities/User.cs`
  - Criar: `apps/api/src/RotaSync.Domain/Users/Entities/RefreshToken.cs`
  - Criar: `apps/api/tests/RotaSync.Domain.UnitTests/Users/UserAndRefreshTokenTests.cs`
- **Interfaces:**
  - Produz: `UnauthorizedException`, `UserRole`, `User` (`Create`, `Deactivate`, `Activate`), `RefreshToken` (`Create`, `Revoke`, `IsRevoked`, `IsExpired`).
- **Mudanças concretas:**
  1. Em `Directory.Packages.props`, adicionar `BCrypt.Net-Next` (`4.0.3`), `Microsoft.AspNetCore.Authentication.JwtBearer` (`10.0.4`), `FluentValidation` (`11.11.0`) e `FluentValidation.DependencyInjectionExtensions` (`11.11.0`).
  2. Referenciar `FluentValidation` + `FluentValidation.DependencyInjectionExtensions` em `Application`, `BCrypt.Net-Next` + `System.IdentityModel.Tokens.Jwt` (via `JwtBearer` ou pacote direto em `Infrastructure`) em `Infrastructure`, e `Microsoft.AspNetCore.Authentication.JwtBearer` em `Api`.
  3. Criar `UnauthorizedException : DomainException`.
  4. Criar `UserRole { Admin, Seller }`, `User : SoftDeletableEntity` (normalizando `Email` para lowercase e validando invariantes básicos) e `RefreshToken : Entity` (com `UserId`, `FamilyId`, `TokenHash`, `CreatedAt`, `ExpiresAt`, `RevokedAt`, `ReplacedByTokenHash`, `DeviceName`).
  5. Escrever testes unitários em `UserAndRefreshTokenTests.cs` cobrindo criação, normalização de e-mail, ativação/desativação, `IsExpired` e `Revoke` com `ReplacedByTokenHash`.
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Domain.UnitTests/RotaSync.Domain.UnitTests.csproj` e `RotaSync.ArchitectureTests`.
- **Resultado esperado:** todos os testes de domínio e arquitetura passam (`0` falhas; `Domain` continua sem dependências externas).
- **Commit sugerido:** `feat(domain): add User, RefreshToken entities and UnauthorizedException`

---

### Entrega 2 — Camada de Aplicação (Abstrações, Validadores e `AuthService`)

#### [ ] T02: Criar abstrações, DTOs, validadores FluentValidation e `AuthService` com testes unitários
- **Dependências:** `T01`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Authentication/IPasswordHasher.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Authentication/IJwtTokenService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Authentication/ICurrentUser.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IUserRepository.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IRefreshTokenRepository.cs`
  - Criar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IUnitOfWork.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Auth/DTOs/AuthDtos.cs` (`LoginRequest`, `RefreshTokenRequest`, `LogoutRequest`, `AuthResponse`, `UserIdentityDto`)
  - Criar: `apps/api/src/RotaSync.Application/Features/Auth/Validators/LoginRequestValidator.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Auth/Validators/RefreshTokenRequestValidator.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Auth/Validators/LogoutRequestValidator.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Auth/IAuthService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Auth/AuthService.cs`
  - Alterar: `apps/api/src/RotaSync.Application/DependencyInjection.cs` (registrar `IAuthService` e `AddValidatorsFromAssembly`)
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Common/MutableTimeProvider.cs`
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Auth/AuthServiceTests.cs`
- **Interfaces:**
  - Consome: `User`, `RefreshToken`, `UserRole`, `UnauthorizedException` (`T01`), `TimeProvider`.
  - Produz: `IAuthService` (`LoginAsync`, `RefreshAsync`, `LogoutAsync`, `GetCurrentUserAsync`), `IUserRepository`, `IRefreshTokenRepository`, `IUnitOfWork`, `IJwtTokenService`, `IPasswordHasher`, `ICurrentUser`.
- **Mudanças concretas:**
  1. Implementar `AuthService` com:
     - `LoginAsync`: valida via `IValidator<LoginRequest>`, busca usuário por e-mail normalizado, verifica `IsActive` e senha (lançando sempre `UnauthorizedException("Invalid email or password.")`), cria `FamilyId`, emite access + refresh token (64 bytes base64url) e persiste hash SHA-256.
     - `RefreshAsync`: calcula SHA-256, detecta reuso (`IsRevoked` → `RevokeFamilyAsync` + `SaveChangesAsync` + `UnauthorizedException`), valida expiração via `TimeProvider`, valida usuário ativo, rotaciona atomicamente dentro de `IUnitOfWork.ExecuteInTransactionAsync` gravando `ReplacedByTokenHash` e preservando `FamilyId`.
     - `LogoutAsync`: calcula SHA-256 e revoga o token se existente/ativo (idempotente).
     - `GetCurrentUserAsync`: busca usuário do `ICurrentUser.UserId`, valida `IsActive` e retorna `UserIdentityDto`.
  2. Escrever `AuthServiceTests.cs` (xUnit + Moq + FluentAssertions + `MutableTimeProvider`) cobrindo:
     - Login válido; senha incorreta, e-mail inexistente e usuário inativo retornando a **mesma mensagem genérica** em `UnauthorizedException`.
     - Refresh válido rotacionando token, gravando `ReplacedByTokenHash` e mantendo `FamilyId`.
     - Reuso de token revogado chamando `RevokeFamilyAsync` apenas para o `FamilyId` comprometido e lançando `UnauthorizedException`.
     - Refresh expirado (avançando `MutableTimeProvider` em +8 dias) e refresh de usuário desativado lançando `UnauthorizedException`.
     - Logout revogando token ativo e sendo idempotente para token inexistente.
     - Validadores rejeitando e-mail inválido e senha vazia.
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Application.UnitTests/RotaSync.Application.UnitTests.csproj`.
- **Resultado esperado:** todos os testes unitários do `AuthService` e validadores passam.
- **Commit sugerido:** `feat(application): implement AuthService, auth validators, and abstractions`

---

### Entrega 3 — Infraestrutura (EF Configurations, Migration, Repositórios, JWT, BCrypt e Seed)

#### [ ] T03: Configurar mapeamento EF Core (`User`, `RefreshToken`), gerar migration e implementar repositórios/UnitOfWork
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Users/UserConfiguration.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Configurations/Users/RefreshTokenConfiguration.cs`
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Context/ApplicationDbContext.cs` (adicionar `DbSet<User>` e `DbSet<RefreshToken>`)
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/UserRepository.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/RefreshTokenRepository.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Transactions/UnitOfWork.cs`
  - Criar (gerado via `dotnet ef`): `apps/api/src/RotaSync.Infrastructure/Persistence/Migrations/<timestamp>_AddUsersAndRefreshTokens.cs`
- **Interfaces:**
  - Consome: `IUserRepository`, `IRefreshTokenRepository`, `IUnitOfWork` (`T02`).
  - Produz: tabelas `users` (com índice único parcial `ux_users_email_active` em `Email` `WHERE "IsDeleted" = false`) e `refresh_tokens` (com índice único em `TokenHash` e índice em `FamilyId`).
- **Mudanças concretas:**
  1. Configurar `UserConfiguration` e `RefreshTokenConfiguration` com tamanhos exatos da `referencia.md` (`Name` 120, `Email` 160, `TokenHash` 64, `ReplacedByTokenHash` 64, `DeviceName` 120).
  2. Implementar `RefreshTokenRepository.RevokeFamilyAsync(Guid familyId, DateTime revokedAt, CancellationToken ct)` atualizando todos os tokens ativos daquela `FamilyId`.
  3. Implementar `UnitOfWork` (`SaveChangesAsync` + `ExecuteInTransactionAsync` usando `Database.BeginTransactionAsync`).
  4. Gerar migration:
     ```bash
     dotnet ef migrations add AddUsersAndRefreshTokens \
       --project apps/api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj \
       --startup-project apps/api/src/RotaSync.Api/RotaSync.Api.csproj \
       --output-dir Persistence/Migrations
     ```
- **Verificação:** inspecionar a migration gerada (confirmar índice parcial `filter: "\"IsDeleted\" = false"` em `users.Email`, índice único em `refresh_tokens.TokenHash` e ausência de `IsDeleted` em `refresh_tokens`).
- **Resultado esperado:** migration gerada limpa e build sem erros.
- **Commit sugerido:** `feat(infra): add User and RefreshToken EF configurations, repositories, and migration`

#### [ ] T04: Implementar `JwtTokenService`, `PasswordHasher` (BCrypt), `UserSeeder` e testes de integração de infraestrutura
- **Dependências:** `T03`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Infrastructure/Authentication/Jwt/JwtOptions.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Authentication/Jwt/JwtTokenService.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Authentication/Passwords/PasswordHasher.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/UserSeeder.cs`
  - Criar: `apps/api/src/RotaSync.Infrastructure/Persistence/Seeders/DatabaseSeeder.cs`
  - Alterar: `apps/api/src/RotaSync.Infrastructure/DependencyInjection.cs` (registrar repositórios, `UnitOfWork`, `JwtOptions`, `JwtTokenService`, `PasswordHasher`, `UserSeeder`, `DatabaseSeeder`)
  - Criar: `apps/api/tests/RotaSync.Infrastructure.IntegrationTests/Persistence/UserAndSeedIntegrationTests.cs`
- **Interfaces:**
  - Consome: `IJwtTokenService`, `IPasswordHasher`, `IUserRepository`, `IRefreshTokenRepository`, `TimeProvider`.
  - Produz: `DatabaseSeeder.SeedAsync(CancellationToken)` e implementação real de JWT + BCrypt.
- **Mudanças concretas:**
  1. `JwtTokenService`: gera token HS256 com claims `sub`, `email`, `role`, `jti`, `iat`/`exp` baseados em `TimeProvider.GetUtcNow()` (`AccessTokenMinutes = 15`), e `GenerateRefreshToken()` usando `RandomNumberGenerator.GetBytes(64)` em Base64Url + `HashToken(rawToken)` em SHA-256 hex lowercase.
  2. `PasswordHasher`: `BCrypt.Net.BCrypt.HashPassword` e `BCrypt.Net.BCrypt.Verify`.
  3. `UserSeeder`: cria `admin@rotasync.dev` (`Admin@123`, `Admin`) e `seller@rotasync.dev` (`Seller@123`, `Seller`) apenas se não existirem.
  4. Em `UserAndSeedIntegrationTests.cs` (PostgreSQL 17 via Testcontainers):
     - Executar `DatabaseSeeder.SeedAsync()` duas vezes → confirmar exatamente 2 usuários (1 `Admin`, 1 `Seller`).
     - Testar índice único parcial em `Email`: impedir duplicata ativa (`DbUpdateException`), mas permitir recadastro após soft delete (`IsDeleted = true`).
     - Testar `RevokeFamilyAsync`: revogar `FamilyId` A sem afetar tokens da `FamilyId` B do mesmo usuário.
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Infrastructure.IntegrationTests/RotaSync.Infrastructure.IntegrationTests.csproj`.
- **Resultado esperado:** todos os testes de infraestrutura (incluindo regressão de `SoftDeleteQueryFilterTests`) passam.
- **Commit sugerido:** `feat(infra): add JWT service, BCrypt hasher, and idempotent user seeder`

---

### Entrega 4 — API (Middleware, Extensões de Auth/RateLimit/ForwardedHeaders, `AuthController` e Seed CLI)

#### [ ] T05: Configurar `Authentication`, `Authorization`, `RateLimiting`, `ForwardedHeaders`, `CurrentUser` e `GlobalExceptionHandler`
- **Dependências:** `T04`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Api/Authentication/CurrentUser.cs`
  - Criar: `apps/api/src/RotaSync.Api/Authorization/AuthorizationPolicies.cs`
  - Criar: `apps/api/src/RotaSync.Api/Extensions/AuthenticationExtensions.cs`
  - Criar: `apps/api/src/RotaSync.Api/Extensions/AuthorizationExtensions.cs`
  - Criar: `apps/api/src/RotaSync.Api/Extensions/RateLimitingExtensions.cs`
  - Criar: `apps/api/src/RotaSync.Api/Extensions/ForwardedHeadersExtensions.cs`
  - Alterar: `apps/api/src/RotaSync.Api/Middleware/GlobalExceptionHandler.cs` (mapear `UnauthorizedException` → `401` e `FluentValidation.ValidationException` → `400` com `errors` em `ProblemDetails`)
  - Alterar: `apps/api/src/RotaSync.Api/Program.cs` (ordem do pipeline: `UseForwardedHeaders` → `UseSerilogRequestLogging` → `UseExceptionHandler` → `UseRateLimiter` → `UseAuthentication` → `UseAuthorization`; suporte a `--seed` e `Database:AutoSeed`)
  - Alterar: `apps/api/src/RotaSync.Api/appsettings.json` e `appsettings.Development.json` (seções `Jwt`, `RateLimiting`, `ForwardedHeaders`, `Database:AutoSeed`)
- **Interfaces:**
  - Produz: políticas `AdminOnly` e `SellerOrAdmin`, política de rate limit `"auth-login"`, `ICurrentUser`, suporte CLI `--seed`.
- **Mudanças concretas:**
  1. Em `AuthenticationExtensions`: registrar `AddJwtBearer` com `ClockSkew = TimeSpan.Zero`, `MapInboundClaims = false`, `NameClaimType = "sub"`, `RoleClaimType = "role"`, injetando `TimeProvider` via `IConfigureNamedOptions<JwtBearerOptions>` para que a validação de expiração respeite `MutableTimeProvider` nos testes.
  2. Em `RateLimitingExtensions`: política `"auth-login"` com 5 tentativas / 60s por `RemoteIpAddress`, retornando `429` em `application/problem+json`.
  3. Em `ForwardedHeadersExtensions`: configurar `XForwardedFor | XForwardedProto`, `ForwardLimit = 1`, e suporte a redes privadas quando `ForwardedHeaders:TrustPrivateNetworks = true`.
  4. Em `GlobalExceptionHandler`: atualizar `GlobalExceptionHandlerTests.cs` incluindo `UnauthorizedException` (`401`) e `ValidationException` (`400`).
- **Verificação:** `dotnet test apps/api/tests/RotaSync.ArchitectureTests/RotaSync.ArchitectureTests.csproj` e `dotnet test apps/api/tests/RotaSync.Api.IntegrationTests/RotaSync.Api.IntegrationTests.csproj --filter GlobalExceptionHandlerTests`.
- **Resultado esperado:** compilação limpa e todos os testes de arquitetura e handler passam.
- **Commit sugerido:** `feat(api): configure JWT auth, authorization policies, rate limiting, and forwarded headers`

#### [ ] T06: Implementar `AuthController` (`/api/auth`) e atualizar `docker-compose.yml` e `Makefile`
- **Dependências:** `T05`
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Api/Controllers/AuthController.cs`
  - Alterar: `docker-compose.yml` (repassar `Jwt__Secret`, `Database__AutoSeed: "true"`, `ForwardedHeaders__TrustPrivateNetworks: "true"`)
  - Alterar: `Makefile` (atualizar alvo `seed` para rodar `docker compose exec api dotnet RotaSync.Api.dll --seed`)
- **Interfaces:**
  - Consome: `IAuthService` (`T02`), `RateLimitingExtensions.AuthLoginPolicy` (`T05`).
  - Produz: `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`.
- **Mudanças concretas:**
  1. `AuthController` com `[Route("api/auth")]`:
     - `[HttpPost("login")]`, `[AllowAnonymous]`, `[EnableRateLimiting("auth-login")]` → `Ok(response)`.
     - `[HttpPost("refresh")]`, `[AllowAnonymous]` → `Ok(response)`.
     - `[HttpPost("logout")]`, `[AllowAnonymous]` → `NoContent()`.
     - `[HttpGet("me")]`, `[Authorize]` → `Ok(identity)`.
  2. Atualizar `docker-compose.yml` e `Makefile` (garantindo TAB real na receita de `seed`).
- **Verificação:** `dotnet build apps/api/RotaSync.sln` e `make help`.
- **Resultado esperado:** build sem erros e rotas expostas em `/openapi/v1.json`.
- **Commit sugerido:** `feat(api): add AuthController endpoints and wire seed target`

---

### Entrega 5 — Testes de Integração HTTP Completos (Auth, Políticas, Tempo, Isolamento de Sessão e Rate Limit)

#### [ ] T07: Expandir `RotaSyncWebApplicationFactory` e implementar `AuthEndpointsTests` e `LoginRateLimitTests`
- **Dependências:** `T06`
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/tests/RotaSync.Api.IntegrationTests/Fixtures/RotaSyncWebApplicationFactory.cs` (suporte opcional a `MutableTimeProvider`, `autoSeed`, `loginPermitLimit`, `trustPrivateNetworks`, e endpoint de teste `/_test/admin-only` protegido por `AdminOnly`)
  - Criar: `apps/api/tests/RotaSync.Api.IntegrationTests/Auth/AuthEndpointsTests.cs`
  - Criar: `apps/api/tests/RotaSync.Api.IntegrationTests/Auth/LoginRateLimitTests.cs`
- **Mudanças concretas:**
  1. Em `AuthEndpointsTests.cs` (com `PostgreSQL 17` real via Testcontainers + `MutableTimeProvider`):
     - **Seed idempotente + `/me` (`CA01`):** executar `DatabaseSeeder.SeedAsync()` duas vezes, confirmar 1 `Admin` e 1 `Seller`, logar com ambos e validar `GET /api/auth/me` retornando `id`, `name`, `email` e `role` corretos.
     - **Credenciais inválidas genéricas (`CA02`):** testar senha incorreta, e-mail inexistente e usuário com `IsActive = false` → todos retornam `401` com exatamente o mesmo `ProblemDetails.Detail`.
     - **Validação de entrada:** e-mail malformado e senha vazia → `400 Bad Request` ProblemDetails.
     - **Rotação + detecção de reuso + isolamento entre sessões (`CA03`):**
       - Abrir **Sessão A** (login 1 → `FamilyId` A) e **Sessão B** (login 2 → `FamilyId` B) para o **mesmo usuário**.
       - Rotacionar `refreshA1` → recebe `refreshA2`.
       - Reutilizar `refreshA1` → retorna `401`.
       - Tentar usar `refreshA2` (sucessor na `FamilyId` A) → retorna `401` (toda a cadeia A foi revogada).
       - Usar `refreshB1` (Sessão B, `FamilyId` B) → retorna **`200 OK`** (comprovando isolamento entre dispositivos!).
     - **Expiração de tokens e conta desativada (`CA04`):**
       - Avançar `MutableTimeProvider` em `+16 min` → `GET /api/auth/me` com access token expirado retorna `401`.
       - Avançar `MutableTimeProvider` em `+8 dias` → `POST /api/auth/refresh` com refresh expirado retorna `401`.
       - Desativar usuário (`IsActive = false`) e tentar `POST /api/auth/refresh` com token válido → retorna `401`.
     - **Logout com access token expirado (`CA05`):**
       - Fazer login, avançar `MutableTimeProvider` em `+16 min` (access expirado), chamar `POST /api/auth/logout` com `{ refreshToken }` → retorna `204 No Content`; tentar `POST /api/auth/refresh` com esse token → retorna `401`.
     - **Política `AdminOnly` (`CA06`):**
       - `GET /_test/admin-only` com token de `Seller` → `403 Forbidden`.
       - `GET /_test/admin-only` com token de `Admin` → `200 OK`.
  2. Em `LoginRateLimitTests.cs` (factory dedicada com `LoginPermitLimit = 5` e `TrustPrivateNetworks = true`):
     - Enviar 5 tentativas de login com `X-Forwarded-For: 203.0.113.10` → nenhuma retorna `429`.
     - Enviar a **6ª tentativa** com `X-Forwarded-For: 203.0.113.10` → retorna **`429 Too Many Requests`** (`application/problem+json`) (`CA07`).
     - Enviar 1 tentativa com `X-Forwarded-For: 203.0.113.20` → **não** retorna `429` (comprovando particionamento por IP sem contaminar outros IPs/testes).
- **Verificação:** `make test-all`.
- **Resultado esperado:** todos os testes unitários, de arquitetura, de infraestrutura e de integração HTTP (Etapas 01 e 02) passam com `0` falhas.
- **Commit sugerido:** `test(api): add auth integration tests for rotation, family isolation, expiry, policies, and rate limit`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`02-autenticacao.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| E01 | Entidades `User` e `RefreshToken`, migration e `AuthService` | T01, T02, T03 | `UserAndRefreshTokenTests`, `AuthServiceTests`, migration `AddUsersAndRefreshTokens` | Tabelas `users` e `refresh_tokens` criadas; regras de serviço cobertas |
| E02 | Login, refresh, logout e me em `/api/auth`; BCrypt e SHA-256; logout com access expirado | T02, T04, T06 | `AuthEndpointsTests` + conferência no PostgreSQL | Apenas hash BCrypt em `users.PasswordHash` e hash SHA-256 em `refresh_tokens.TokenHash`; logout retorna `204` com access expirado |
| E03 | Access 15 min (`sub`, `email`, `role`); refresh 64 bytes base64url, 7 dias, hash + `FamilyId` | T02, T04, T07 | `AuthServiceTests`, `AuthEndpointsTests` | Claims e `exp` exatos (`+15 min`); refresh 86 chars base64url, validade `+7 dias` |
| E04 | Rotação valida `IsActive`, grava `ReplacedByTokenHash`; reuso revoga `FamilyId` (401) preservando outras sessões | T02, T03, T07 | `AuthServiceTests`, `UserAndSeedIntegrationTests`, `AuthEndpointsTests` | Reuso invalida sucessor da mesma `FamilyId`, mas Sessão B do mesmo usuário continua retornando `200` |
| E05 | Rate limiting no login (5/min por IP → `429`), `ForwardedHeaders` e isolamento nos testes | T05, T06, T07 | `LoginRateLimitTests` | 6ª tentativa do mesmo IP retorna `429`; IP diferente continua liberado |
| E06 | Validações (e-mail válido, senha obrigatória) e erro genérico `401` sem enumeração | T02, T05, T07 | `AuthServiceTests`, `AuthEndpointsTests` | E-mail inválido/senha vazia → `400`; erro de credencial/inativo → mesmo `401` |
| E07 | Autorização por política (`AdminOnly`, `SellerOrAdmin`) | T05, T07 | `AuthEndpointsTests` (`/_test/admin-only`) | `Seller` → `403`, `Admin` → `200` |
| E08 | Seed inicial idempotente dos 2 usuários | T04, T06, T07 | `UserAndSeedIntegrationTests`, `AuthEndpointsTests`, `make seed` 2x | Exatamente 1 `Admin` e 1 `Seller` após rodar 2 vezes |
| CA01 | Seed 2x mantém 1 conta por papel; ambas entram e `/me` retorna identidade correta | T04, T06, T07 | `AuthEndpointsTests` + teste manual `make seed` 2x | `200 OK` no login e `/me` com `email` e `role` esperados |
| CA02 | Senha incorreta, e-mail inexistente e conta inativa retornam `401` genérico | T02, T07 | `AuthServiceTests`, `AuthEndpointsTests` | Status `401` e mesma mensagem nos 3 cenários |
| CA03 | Refresh válido gera novo par; reutilizar anterior retorna `401` e invalida sucessor | T02, T07 | `AuthServiceTests`, `AuthEndpointsTests` | `200` na rotação; `401` no reuso e no sucessor; outra sessão do usuário preservada |
| CA04 | Access expirado e refresh expirado ou de usuário inativo retornam `401` | T02, T05, T07 | `AuthEndpointsTests` (`MutableTimeProvider`) | `401` em `/me` (+16 min) e em `/refresh` (+8 dias ou `IsActive=false`) |
| CA05 | Após logout (inclusive com access expirado), refresh revogado falha | T02, T06, T07 | `AuthEndpointsTests` | Logout `204` com access expirado; refresh subsequente `401` |
| CA06 | Rota `AdminOnly` recusa `Seller` (`403`) e aceita `Admin` (`200`) | T05, T07 | `AuthEndpointsTests` | `403` para `Seller`, `200` para `Admin` |
| CA07 | 6ª tentativa de login do mesmo IP em 1 min retorna `429` | T05, T07 | `LoginRateLimitTests` | 1ª–5ª não retornam `429`; 6ª retorna `429` ProblemDetails |
| R-Extra 1 | Regressão da Etapa 01 (soft delete, `/health`, `/scalar`, ProblemDetails `409`, arquitetura) | T01–T07 | `make test-all` | Todos os 18 testes da Etapa 01 continuam verdes |
| R-Extra 2 | Segurança de `ForwardedHeaders` (não confiar cegamente em headers fora de proxy confiável) | T05 | Revisão de `ForwardedHeadersExtensions` + `docker-compose.yml` | `TrustPrivateNetworks=false` por padrão; `true` apenas no Compose/testes |

---

## 6. Validação Final

Executar a partir da raiz do repositório (`c:\Workspaces\RotaSync`) com o **Docker Desktop ativo**:

| Ordem | Comando | Disponível após | Pré-condição | Sinal de sucesso |
| --- | --- | --- | --- | --- |
| 1 | `make test-all` | T07 | Docker ativo | Todas as 5 suítes (Etapa 01 + Etapa 02) passam com `0` falhas |
| 2 | `make reset` | T06 | Docker ativo | Recria volume, aplica `InitialCreate` + `AddUsersAndRefreshTokens` e executa seed automático |
| 3 | `make seed && make seed` | T06 | Passo 2 | Executa duas vezes sem erro e mantém exatamente 2 registros na tabela `users` |
| 4 | `curl -i -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" -d '{"email":"admin@rotasync.dev","password":"Admin@123"}'` | T06 | Passo 2 | `200 OK` com `accessToken`, `refreshToken`, `expiresIn: 900` e `user.role: "Admin"` |
| 5 | `curl -i http://localhost:5000/api/auth/me -H "Authorization: Bearer <ACCESS_TOKEN>"` | T06 | Passo 4 | `200 OK` com dados do `admin@rotasync.dev` |
| 6 | `curl -i http://localhost:5000/health` e `http://localhost:5000/scalar/v1` | Etapa 01 | Passo 2 | Regressão: ambos retornam `200 OK` e os 4 endpoints `/api/auth/*` aparecem no Scalar |
| 7 | `git status && git log --oneline -n 10` | T07 | Todos os commits feitos | Working tree limpa, `.env` fora do Git, commits no padrão Conventional Commits |

### Checklist de conclusão da Etapa 02

- [ ] `CA01` a `CA07` validados por testes automatizados (`make test-all`) e fumaça manual no Compose.
- [ ] Isolamento de duas sessões do mesmo usuário (`FamilyId`) comprovado em teste automatizado.
- [ ] Índice único parcial em `users.Email` (`WHERE "IsDeleted" = false`) validado sobre PostgreSQL real.
- [ ] Regressões da Etapa 01 (`/health`, `/scalar`, soft delete, `ArchitectureTests`) 100% verdes.
- [ ] Nenhum segredo hardcoded no código ou commitado no Git.

### Bloqueios / Decisões pendentes

- **Decisão arquitetural (informativa):** este plano segue integralmente `docs/specs/referencia.md` (**Service + Repository**, sem CQRS/MediatR e sem `Result<T>`). Caso decida adotar CQRS/Vertical Slices + `Result<T>` antes de iniciar a execução da `T02`, atualizar `docs/specs/referencia.md` e ajustar `T02` antes de implementar.
- **Docker Desktop:** necessário em execução para `make test-all` (Testcontainers), `make reset` e `make seed`.
