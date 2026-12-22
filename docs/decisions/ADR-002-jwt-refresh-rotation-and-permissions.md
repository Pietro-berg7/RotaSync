# ADR-002: JWT de curta duração, rotação de refresh token e permissões dinâmicas

- **Status:** Aceito
- **Data:** 2026-12-22
- **Escopo:** `apps/api` (`RotaSync.Api`, `RotaSync.Infrastructure`, `RotaSync.Domain`)

## Contexto

O RotaSync atende tanto o painel Web (Admin e Seller) quanto o app Mobile (Seller operando offline por períodos prolongados). Isso impõe três requisitos de segurança conflitantes:

1. **Baixa janela de exposição** se um *access token* vazar.
2. **Sessão contínua sem logins frequentes** no campo, com proteção contra reutilização de tokens roubados.
3. **Revogação imediata de permissões granulares** (`orders`, `products`, `customers` × `read`/`create`/`update`/`delete`) quando o Admin altera a matriz de um vendedor — sem esperar o JWT antigo expirar.

## Decisão

1. **Access Token JWT (HS256) de curta duração:** gerado por `JwtTokenService` com claims mínimas (`sub`, `email`, `role`, `jti`), sem embutir a matriz de permissões no token.
2. **Refresh Token opaco com rotação e detecção de reuso:**
   - Valor bruto: 64 bytes criptograficamente aleatórios (`RandomNumberGenerator.GetBytes(64)`) codificados em *base64url*.
   - Persistência: apenas o hash **SHA-256** (`TokenHash`, índice único `ux_refresh_tokens_token_hash`) na tabela `refresh_tokens`, nunca o token em texto puro.
   - Rastreamento por família (`FamilyId`, índice `ix_refresh_tokens_family_id`) e encadeamento (`ReplacedByTokenHash`). Ao rotacionar, o token anterior é revogado (`RevokedAt`); se um token já revogado for reutilizado, toda a família pode ser revogada para mitigar sequestro de sessão.
3. **Autorização dinâmica no banco (`PermissionAuthorizationHandler`):**
   - A matriz `UserPermissions` é armazenada como `jsonb` na tabela `users` (validada no domínio via `ValidateDependencies()`).
   - Em toda requisição protegida por `PermissionPolicies`, o `PermissionAuthorizationHandler` consulta `userRepository.GetByIdAsync(userId, ct)`, verifica se o usuário existe e está ativo (`user.IsActive`) e avalia `user.Permissions.Allows(resource, action)` (com *bypass* para `UserRole.Admin`).

## Alternativas consideradas

1. **Embutir permissões como claims no JWT:** evitaria uma leitura ao banco por requisição, mas permitiria que um vendedor continuasse acessando recursos revogados até a expiração do token.
2. **Sessão puramente *stateful* (cookies/Redis):** simplificaria revogação imediata, mas adicionaria infraestrutura extra (Redis) e dificultaria autenticação padronizada entre Web e Mobile (Expo `SecureStore`).
3. **Refresh token em JWT (stateless):** impediria rotação real e detecção de reuso por família sem manter uma *denylist* no banco.

## Consequências

- **Positivas:**
  - Vazamento de banco não expõe refresh tokens utilizáveis (apenas SHA-256).
  - Reuso de refresh token antigo é detectável via `FamilyId` e `ReplacedByTokenHash`.
  - Desativação de vendedor ou revogação de permissão tem efeito imediato, mesmo com JWT ainda válido.
  - Clientes mobile e web mantêm a mesma lógica de *single-flight refresh*.
- **Negativas / Trade-offs:**
  - Uma leitura leve por PK (`users.Id`) em cada requisição autorizada por política granular (aceitável para o volume alvo; passível de cache de curta duração se o tráfego crescer).
  - Necessidade de manter `JWT_SECRET` com entropia adequada fora do controle de versão (`.env`).

## Atualização (Etapa 10 — Hardening)

`AuthService.RefreshAsync` passou a executar integralmente dentro de `ExecuteInTransactionAsync` usando `SELECT ... FOR UPDATE` (`GetByTokenHashForUpdateAsync` e `RevokeFamilyAsync` ordenado por `Id`). Na detecção de reuso ou usuário inativo, a transação retorna resultado discriminado (`Unauthorized`) para commitar a revogação da família **antes** de lançar `UnauthorizedException` (`401`). Sessões independentes (`FamilyId` distintas) permanecem válidas.
