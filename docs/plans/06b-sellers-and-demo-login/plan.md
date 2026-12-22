# 06b — Atalhos de Login de Teste e Gestão de Vendedores — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T06`). Cada tarefa contém arquivos exatos, contratos, validações, testes automatizados e sugestão de commit no padrão Conventional Commits.

**Objetivo:** Adicionar dois botões na tela de login para preencher rapidamente as credenciais de teste (`Admin` e `Vendedor`) e implementar o gerenciamento completo de vendedores (`AdminOnly`) na API (`/api/sellers`) e no painel web (`/sellers`), incluindo ativação/desativação, redefinição opcional de senha, revogação de sessões ao desativar/excluir e integração com o filtro de vendedores em Pedidos.

**Arquitetura:** Mantém integralmente o padrão do projeto — Clean Architecture com **Service + Repository** e exceções de domínio mapeadas para ProblemDetails (RFC 7807) na API (`apps/api`), e Feature-Based Architecture com Slate Navy tokens, React Hook Form + Zod e TanStack Query na Web (`apps/web`). Reaproveita a entidade `User` (`SoftDeletableEntity`) existente com `Role = UserRole.Seller`, sem exigir nova migration (nenhuma coluna nova no banco!).

**Stack tecnológica:** .NET 10, EF Core 10 + Npgsql, BCrypt, FluentValidation, xUnit + FluentAssertions + Moq + `Testcontainers.PostgreSql`; React 19, TypeScript, Tailwind CSS v4 (Slate Navy), React Router v7, TanStack Query v5, React Hook Form + Zod, Vitest + Testing Library.

## Restrições Globais

- Código, rotas, classes e commits em **inglês**; textos da interface em **português do Brasil**.
- **Sem nova migration necessária:** `users` já possui `Name` (120), `Email` (160, índice único parcial `WHERE "IsDeleted" = false`), `PasswordHash` (100), `Role` (`Admin`/`Seller`), `IsActive` e `IsDeleted`.
- Todos os endpoints `/api/sellers*` são estritamente **`AdminOnly`** e filtram `Role == UserRole.Seller` (impossível editar, desativar ou excluir um `Admin` por essa rota).
- Ao desativar (`isActive = false`) ou excluir (`DELETE`) um vendedor, revogar todos os `RefreshToken` ativos desse usuário na mesma transação (`RevokeAllByUserIdAsync`).
- Na tela de login, os botões de demonstração **apenas preenchem** os campos `E-mail` e `Senha` (sem auto-submit), permitindo ao usuário conferir e clicar em `Entrar`.
- Sem cores literais na Web: apenas tokens Slate Navy (`bg-bg`, `bg-surface`, `border-border`, `text-text`, `text-muted`, `bg-primary`, `text-on-primary`, `text-success`, `text-danger`).

---

## 1. Contratos da API (`/api/sellers`)

| Método e Rota | Política | Request / Query | Sucesso | Erros |
| --- | --- | --- | --- | --- |
| `GET /api/sellers` | `AdminOnly` | Query: `search?`, `onlyActive?`, `page=1`, `pageSize=20` | `200 OK` `PagedResult<SellerDto>` | `400`, `401`, `403` |
| `GET /api/sellers/{id}` | `AdminOnly` | Route: `Guid id` | `200 OK` `SellerDto` | `401`, `403`, `404` |
| `POST /api/sellers` | `AdminOnly` | Body: `{ name, email, password }` | `201 Created` (`Location` + `SellerDto`) | `400`, `401`, `403`, `409` (e-mail duplicado) |
| `PUT /api/sellers/{id}` | `AdminOnly` | Route: `Guid id`, Body: `{ name, email, isActive, password? }` | `200 OK` `SellerDto` | `400`, `401`, `403`, `404`, `409` |
| `DELETE /api/sellers/{id}` | `AdminOnly` | Route: `Guid id` | `204 No Content` | `401`, `403`, `404` |

- **`SellerDto`:** `{ id, name, email, isActive, createdAt, updatedAt }` (nunca expõe `passwordHash`).
- **Validações (FluentValidation + Zod):**
  - `name`: obrigatório, 1..120 caracteres.
  - `email`: obrigatório, formato válido, até 160 caracteres (normalizado para `Trim().ToLowerInvariant()`).
  - `password`: obrigatória na criação (`6..100` caracteres); opcional na edição (quando preenchida, `6..100` caracteres).
  - `page >= 1`, `pageSize` entre `1` e `100`.

---

## 2. Tarefas em Ordem de Execução

### Entrega 1 — Domínio e Aplicação de Vendedores (`apps/api`)

#### [ ] T01: Evoluir `User` (métodos `UpdateProfile`, `UpdatePasswordHash`) e implementar `SellerService` + validadores + testes unitários
- **Dependências:** Etapas 01–06 concluídas
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/src/RotaSync.Domain/Users/Entities/User.cs` (adicionar `UpdateProfile(string name, string email, bool isActive)` e `UpdatePasswordHash(string passwordHash)`)
  - Alterar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IUserRepository.cs` (adicionar `ExistsByEmailAsync(string normalizedEmail, Guid? excludeId = null, CancellationToken ct = default)`, `GetSellerByIdAsync(Guid id, CancellationToken ct = default)`, `GetSellersPagedAsync(string? search, bool? onlyActive, int page, int pageSize, CancellationToken ct = default)`)
  - Alterar: `apps/api/src/RotaSync.Application/Common/Abstractions/Persistence/IRefreshTokenRepository.cs` (adicionar `RevokeAllByUserIdAsync(Guid userId, DateTime revokedAt, CancellationToken ct = default)`)
  - Criar: `apps/api/src/RotaSync.Application/Features/Sellers/DTOs/SellerDtos.cs` (`SellerDto`, `CreateSellerRequest`, `UpdateSellerRequest`)
  - Criar: `apps/api/src/RotaSync.Application/Features/Sellers/Validators/SellerValidators.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Sellers/ISellerService.cs`
  - Criar: `apps/api/src/RotaSync.Application/Features/Sellers/SellerService.cs`
  - Alterar: `apps/api/src/RotaSync.Application/DependencyInjection.cs` (registrar `ISellerService`)
  - Criar: `apps/api/tests/RotaSync.Application.UnitTests/Sellers/SellerValidatorAndServiceTests.cs`
- **Interfaces:**
  - Produz: `ISellerService` (`GetPagedAsync`, `GetByIdAsync`, `CreateAsync`, `UpdateAsync`, `DeleteAsync`).
- **Verificação:** `dotnet test apps/api/tests/RotaSync.Domain.UnitTests` e `RotaSync.Application.UnitTests`.
- **Commit sugerido:** `feat(application): add SellerService, validators, and User update methods`

---

### Entrega 2 — Infraestrutura e Controller de Vendedores (`apps/api`)

#### [ ] T02: Implementar métodos de repositório (`UserRepository`, `RefreshTokenRepository`), criar `SellersController` e testes de integração HTTP
- **Dependências:** `T01`
- **Arquivos a alterar/criar:**
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/UserRepository.cs` (`ExistsByEmailAsync`, `GetSellerByIdAsync` filtrando `Role == UserRole.Seller`, `GetSellersPagedAsync` com `EF.Functions.ILike` em `Name`/`Email` e filtro `onlyActive`)
  - Alterar: `apps/api/src/RotaSync.Infrastructure/Persistence/Repositories/RefreshTokenRepository.cs` (`RevokeAllByUserIdAsync`)
  - Criar: `apps/api/src/RotaSync.Api/Controllers/SellersController.cs` (`[Route("api/sellers")]`, `[Authorize(Policy = AuthorizationPolicies.AdminOnly)]`)
  - Criar: `apps/api/tests/RotaSync.Api.IntegrationTests/Sellers/SellersEndpointsTests.cs`
- **Cenários obrigatórios em `SellersEndpointsTests.cs`:**
  - `Seller` recebe `403 Forbidden` em todas as rotas de `/api/sellers`.
  - `Admin` cria (`201`), lista com `search`/`onlyActive`/`pageSize` (`200`), consulta detalhe (`200`), edita nome/e-mail/senha/`isActive` (`200`) e exclui com soft delete (`204`).
  - Vendedor recém-criado consegue logar em `POST /api/auth/login` com papel `Seller`.
  - E-mail duplicado retorna `409 Conflict`; após soft delete, o mesmo e-mail pode ser recadastrado (`201`).
  - Desativar (`isActive: false`) ou excluir um vendedor revoga seus refresh tokens e impede login/refresh (`401`).
  - Tentar consultar/editar/excluir o ID do `Admin` via `/api/sellers/{adminId}` retorna `404 Not Found`.
- **Verificação:** `dotnet test apps/api/RotaSync.sln`.
- **Commit sugerido:** `feat(api): add AdminOnly /api/sellers endpoints and integration tests`

---

### Entrega 3 — Botões de Preenchimento de Teste no Login (`apps/web`)

#### [ ] T03: Adicionar botões de preenchimento rápido (`Admin de teste` e `Vendedor de teste`) em `LoginPage` + teste Vitest
- **Dependências:** Etapa 06 concluída (independente de `T01`/`T02`!)
- **Arquivos a alterar/criar:**
  - Alterar: `apps/web/src/features/auth/login-page.tsx`:
    - Abaixo do botão `Entrar`, adicionar divisor sutil (`Acesso rápido de teste`) com dois botões `variant="secondary"`:
      - **`Preencher Admin de teste`** → chama `setValue('email', 'admin@rotasync.dev', { shouldValidate: true })` e `setValue('password', 'Admin@123', { shouldValidate: true })`, limpando `submitError`.
      - **`Preencher Vendedor de teste`** → chama `setValue('email', 'seller@rotasync.dev', { shouldValidate: true })` e `setValue('password', 'Seller@123', { shouldValidate: true })`, limpando `submitError`.
  - Criar: `apps/web/src/testing/login-page.test.tsx` (testa que clicar em cada botão preenche exatamente os inputs `E-mail` e `Senha` correspondentes sem submeter automaticamente, e que clicar em `Entrar` em seguida chama `login` com as credenciais preenchidas).
- **Verificação:** `npm --prefix apps/web test -- login-page`.
- **Commit sugerido:** `feat(web): add quick-fill demo credential buttons to login page`

---

### Entrega 4 — Tela de Gestão de Vendedores e Integração no Painel (`apps/web`)

#### [ ] T04: Implementar módulo `features/sellers` (`SellersPage`, `SellerModal`), adicionar rota `/sellers` (`AdminGuard`) e atualizar filtro de vendedores em `OrdersPage`
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/web/src/features/sellers/types.ts`
  - Criar: `apps/web/src/features/sellers/sellers-api.ts` (`listSellers`, `createSeller`, `updateSeller`, `deleteSeller`)
  - Criar: `apps/web/src/features/sellers/seller-schema.ts` (Zod: `createSellerSchema` exigindo senha `>= 6`, `editSellerSchema` com senha opcional `""` ou `>= 6`)
  - Criar: `apps/web/src/features/sellers/seller-modal.tsx` (criar/editar vendedor com campo de senha opcional na edição, checkbox `Ativo` e exibição clara de erro `409` de e-mail duplicado)
  - Criar: `apps/web/src/features/sellers/sellers-page.tsx` (busca com debounce 300 ms, filtro `Apenas ativos`, paginação `pageSize = 10`, badge `Ativo`/`Inativo`, botões `Novo vendedor`, `Editar` e `Excluir` com modal de confirmação)
  - Alterar: `apps/web/src/app/layout.tsx` (adicionar link `Vendedores` → `/sellers` na sidebar **apenas para `Admin`**)
  - Alterar: `apps/web/src/app/router.tsx` (adicionar rota `/sellers` protegida por `AdminGuard`)
  - Alterar: `apps/web/src/features/orders/orders-page.tsx` (popular `<select>` de vendedor via `listSellers({ page: 1, pageSize: 100 })` para listar todos os vendedores cadastrados, inclusive novos sem pedidos ainda)
  - Criar: `apps/web/src/testing/sellers-page.test.tsx` (criação, edição, erro `409`, confirmação de exclusão, empty state e `AdminGuard` bloqueando `Seller` em `/sellers`)
  - Atualizar: `apps/web/src/testing/orders-page.test.tsx` (mockar `listSellers` em vez da chamada extra de `listOrders`)
- **Verificação:** `npm --prefix apps/web run build` e `npm --prefix apps/web test`.
- **Commit sugerido:** `feat(web): add admin sellers management page and wire orders seller filter`

---

### Entrega 5 — Atualização de Docs, Build Docker e Validação E2E

#### [ ] T05: Atualizar `docs/specs/referencia.md` (contrato `/api/sellers`), reconstruir Compose e validar tudo com `make test-all` + `agent-browser`
- **Dependências:** `T03`, `T04`
- **Arquivos a alterar:**
  - Alterar: `docs/specs/referencia.md` (documentar `GET/POST/PUT/DELETE /api/sellers` na tabela de contrato da API)
- **Validação final:**
  1. `make test-all` (API + Web 100% verdes).
  2. `docker compose up -d --build api web`.
  3. Com `agent-browser` em `http://localhost:3000/login`:
     - Clicar em **`Preencher Admin de teste`** → confirmar preenchimento → clicar em `Entrar`.
     - Navegar para **`Vendedores`** (`/sellers`) → confirmar `Vendedor RotaSync` listado, criar um vendedor de teste, validar edição/desativação e excluir ao final.
     - Testar **`Preencher Vendedor de teste`** → logar como Seller → confirmar que `Vendedores` não aparece no menu e `/sellers` redireciona para `/orders`.
     - Confirmar zero erros no console.
- **Commit sugerido:** `docs: document /api/sellers endpoints in common reference`

---

## 3. Resumo de Validação

- [ ] API: todos os testes das Etapas 01–04 + novos testes unitários e HTTP de `/api/sellers` verdes.
- [ ] Web: `tsc -b && vite build` limpo + Vitest (incluindo `login-page.test.tsx` e `sellers-page.test.tsx`) 100% verde.
- [ ] Docker Compose (`api` + `web`) reconstruído e validado ao vivo em `http://localhost:3000` com `agent-browser`.
