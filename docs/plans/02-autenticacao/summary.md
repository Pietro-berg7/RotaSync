# 02 — Autenticação e autorização — Resumo da Implementação

[Roteiro](../../README.md) · [Spec 02](../../specs/02-autenticacao.md) · [Plano](plan.md) · [Checklist de testes manuais](manual-tests.md)

## Visão geral

A **Etapa 02** implementou o fluxo completo de autenticação e autorização da API do **RotaSync** seguindo `Service + Repository` e exceções de domínio mapeadas para **ProblemDetails (RFC 7807)**: login com **BCrypt**, **JWT HS256 (15 min)** com claims `sub`/`email`/`role`/`jti`, **refresh token** aleatório de 64 bytes em base64url (7 dias, armazenado apenas como hash **SHA-256**), rotação atômica com detecção de reuso e revogação por **`FamilyId`**, logout público tolerante a access token expirado, **rate limiting** por IP (`5/min → 429`) com `ForwardedHeaders` seguro, políticas `AdminOnly`/`SellerOrAdmin` e seed idempotente dos usuários de demonstração.

---

## Principais entregas

- **Domínio (`RotaSync.Domain`):**
  - `UnauthorizedException` (`401`).
  - `UserRole` (`Admin`, `Seller`).
  - `User : SoftDeletableEntity` com normalização automática de e-mail (`Trim().ToLowerInvariant()`) e métodos `Activate()`/`Deactivate()`.
  - `RefreshToken : Entity` (sem soft delete, imutável para detecção de reuso) com `FamilyId`, `TokenHash`, `ExpiresAt`, `RevokedAt`, `ReplacedByTokenHash` e `DeviceName`.
- **Aplicação (`RotaSync.Application`):**
  - Abstrações: `IPasswordHasher`, `IJwtTokenService`, `ICurrentUser`, `IUserRepository`, `IRefreshTokenRepository`, `IUnitOfWork`.
  - DTOs (`LoginRequest`, `RefreshTokenRequest`, `LogoutRequest`, `AuthResponse`, `UserIdentityDto`) e validadores FluentValidation (`LoginRequestValidator`, `RefreshTokenRequestValidator`, `LogoutRequestValidator`).
  - `AuthService` usando `TimeProvider`, erro genérico em login (`Invalid email or password.`) e refresh (`Invalid or expired refresh token.`), rotação atômica via `IUnitOfWork.ExecuteInTransactionAsync`, revogação de cadeia por `FamilyId` em caso de reuso, validação de `IsActive` e logout idempotente.
- **Infraestrutura (`RotaSync.Infrastructure`):**
  - `UserConfiguration` (tabela `users` com índice único parcial `ux_users_email_active` em `Email` `WHERE "IsDeleted" = false`) e `RefreshTokenConfiguration` (tabela `refresh_tokens` com `ux_refresh_tokens_token_hash`, `ix_refresh_tokens_family_id` e FK cascade sem navegação obrigatória).
  - Migration `20261222003246_AddUsersAndRefreshTokens.cs`.
  - `UserRepository`, `RefreshTokenRepository` (`RevokeFamilyAsync`), `UnitOfWork`, `JwtOptions`, `JwtTokenService` (HS256 + `RandomNumberGenerator.GetBytes(64)` + SHA-256 hex lowercase), `PasswordHasher` (BCrypt), `UserSeeder` e `DatabaseSeeder` idempotentes.
- **API, Compose e Makefile (`RotaSync.Api`):**
  - `CurrentUser`, `AuthorizationPolicies` (`AdminOnly`, `SellerOrAdmin`), `AuthenticationExtensions` (`MapInboundClaims = false`, `ClockSkew = TimeSpan.Zero`, `TimeProvider` injetado via `IConfigureNamedOptions<JwtBearerOptions>`), `AuthorizationExtensions`, `RateLimitingExtensions` (`auth-login`: 5/min por IP → `429` ProblemDetails), `ForwardedHeadersExtensions` (RFC 1918 apenas quando `TrustPrivateNetworks = true`).
  - `GlobalExceptionHandler` atualizado para mapear `UnauthorizedException` (`401`) e `ValidationException` (`400` com `errors`).
  - `AuthController` (`POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`).
  - `Program.cs` com suporte a `--seed` e `Database:AutoSeed`, `docker-compose.yml` repassando `Jwt__Secret`, e `make seed` executando `docker compose exec api dotnet RotaSync.Api.dll --seed`.

---

## Resultados dos testes automatizados (`make test-all`)

| Projeto | Tipo | Resultado |
| --- | --- | --- |
| `RotaSync.Domain.UnitTests` | Unidade | **15/15 passaram** |
| `RotaSync.Application.UnitTests` | Unidade (`AuthService` + validadores + `MutableTimeProvider`) | **14/14 passaram** |
| `RotaSync.ArchitectureTests` | Arquitetura (`NetArchTest`) | **3/3 passaram** |
| `RotaSync.Infrastructure.IntegrationTests` | Integração (PostgreSQL 17 Testcontainers) | **4/4 passaram** |
| `RotaSync.Api.IntegrationTests` | Unidade + Integração HTTP (PostgreSQL 17 Testcontainers) | **20/20 passaram** |
| **Total** | | **56/56 passaram (0 falhas)** |

---

## Validação ao vivo no Docker Compose

- `make reset` reconstruiu a imagem da API, aplicou `InitialCreate` + `AddUsersAndRefreshTokens` e executou o seed automático.
- `make seed` executado duas vezes consecutivas manteve exatamente 2 usuários em `users` (`admin@rotasync.dev` `Admin` e `seller@rotasync.dev` `Seller`).
- `POST /api/auth/login` retornou `200 OK` com `accessToken` (15 min), `refreshToken` (86 chars base64url) e `expiresIn: 900`.
- `GET /api/auth/me` com `Authorization: Bearer <token>` retornou `200 OK` com a identidade do admin.
- Regressões: `GET /health` → `200 OK`, `GET /scalar/v1` → `200 OK`.
