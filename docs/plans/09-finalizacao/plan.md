# 09 — CI, validação e apresentação — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T07`). Cada tarefa possui escopo fechado, arquivos exatos, verificações e sugestão de commit no padrão Conventional Commits. Não marque passos manuais ou remotos (como CI rodando no GitHub, vídeo gravado ou deploy) como concluídos sem evidência real.

**Objetivo:** Fechar o RotaSync como um projeto reproduzível e pronto para portfólio: hardening básico de segurança (CORS restrito, headers de segurança, auditoria de segredos e dependências), GitHub Actions com 3 jobs (`api`, `web`, `mobile`) e cache, suíte Playwright E2E reproduzível integrada ao `make test-all`, 2 pequenos polimentos visuais do mobile anotados na Etapa 08, README bilíngue (PT-BR e EN) com capturas reais e diagramas, 3 ADRs curtos, coleção de requisições da API e roteiro ponta a ponta completo (incluindo `make reset` → `make setup` em ambiente descartável).

**Arquitetura:** Mantém integralmente a estrutura do monorepo (`apps/api`, `apps/web`, `apps/mobile`, `docs/`, `.github/workflows/`). O Playwright E2E cria seu próprio pedido `Pending` via API com `clientRequestId` único em cada execução para garantir que `make test-all` passe repetidamente sem depender de `make reset`.

**Stack tecnológica:** GitHub Actions, Playwright (`@playwright/test`), .NET 10 + Testcontainers, React 19 + Vite + Nginx, Expo SDK 52, Mermaid, REST Client (`.http`) + Postman Collection v2.1.

## Restrições Globais

- Código, workflows, testes e commits em **inglês**; documentação do projeto em **português** com versão completa em **inglês** (`README.md` + `README.en.md`).
- **CORS restrito:** nunca usar `AllowAnyOrigin()`; origens permitidas configuráveis por `CORS_ALLOWED_ORIGINS` (padrão `http://localhost:3000,http://localhost:5173`).
- **Nenhum segredo real no repositório:** `.env` permanece no `.gitignore`; `.env.example` documenta todas as variáveis necessárias.
- **`make reset` é destrutivo:** executar apenas em ambiente descartável para o ensaio de reset/setup.
- **Playwright idempotente:** `make test-all` deve passar em **duas execuções consecutivas** sem precisar de `make reset` entre elas.
- **Deploy é condicional:** documentar seção/link de deploy apenas se houver ambiente publicado; nunca inventar URL ou selo quebrado.

---

## 1. Objetivo e Escopo

- **Etapa:** `09 — CI, validação e apresentação`
- **Documentos de origem:** `docs/specs/09-finalizacao.md`, `docs/prompts/09-finalizacao.md`, `docs/specs/referencia.md`, `docs/README.md`.
- **Resultado observável:**
  1. Workflow `.github/workflows/ci.yml` com 3 jobs independentes (`api`, `web`, `mobile`) usando cache de NuGet e npm.
  2. Playwright E2E automatizando login Admin na Web, aprovação de um pedido `Pending`, conferência da baixa de estoque e aumento exato nas vendas do `/dashboard`, integrado ao `make test-all` e passando em execuções repetidas.
  3. Segurança revisada: CORS restrito + headers de segurança na API e no Nginx, `.env.example` completo, sem segredos commitados e `NU1903` (`SSH.NET`) resolvido.
  4. `README.md` (PT-BR) e `README.en.md` (EN) com selo de CI, capturas reais da Web e do App em `docs/screenshots/`, diagramas Mermaid de arquitetura e sincronização, `make setup`, usuários de teste, instruções Expo Go, decisões técnicas e limitações conhecidas.
  5. `docs/decisions/` com 3 ADRs curtos + `docs/api/rotasync.http` (e Postman collection) + checklist de commits/vídeo/deploy + roteiro manual ponta a ponta app↔web registrado com saldos antes e depois.
- **Fora do escopo desta etapa:**
  - Novas funcionalidades de negócio fora das etapas 01–08.
  - Deploy obrigatório em nuvem (condicional à disponibilidade do usuário).

---

## 2. Estado Atual e Pré-requisitos

### Inventário verificado no repositório
- **Alvos atuais no `Makefile`:** `help`, `setup`, `up`, `down`, `logs`, `migrate`, `seed`, `test`, `test-all` (API + Web + Mobile), `web`, `mobile`, `mobile-android`, `reset`.
  - **Lacuna:** `make test-all` ainda não inclui Playwright E2E; `make e2e` dedicado ainda não existe.
- **Suítes atuais (`379/379` verdes):**
  - API (`apps/api/RotaSync.sln`): `271/271` (`Domain` 97, `Application` 76, `Architecture` 3, `Infrastructure` 14, `Api` 81).
    - **Alerta conhecido:** `NU1903` transitivo em `SSH.NET 2025.1.0` puxado por `Testcontainers.PostgreSql 4.11.0` nos projetos de integração.
  - Web (`apps/web`): `55/55` (11 arquivos Vitest) + `tsc -b && vite build` limpo.
    - **Lacuna:** `@playwright/test` ainda não instalado; `apps/web/tests/e2e/` ainda não existe.
  - Mobile (`apps/mobile`): `53/53` (9 suítes Jest com `sql.js`) + `tsc --noEmit` + `expo export --platform android` limpo.
    - **Polimentos anotados na Etapa 08:** `OfflineBanner` próximo à status bar no Android e `create-order.tsx` voltando para `/(private)/(tabs)/orders`.
- **Segurança verificada:**
  - `apps/api/src/RotaSync.Api/Program.cs`: **sem** `CorsExtensions.cs` e **sem** `SecurityHeadersMiddleware.cs`.
  - `apps/web/nginx.conf`: **sem** headers de segurança (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
  - `.env.example`: possui `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `JWT_SECRET`, `API_PORT`, `WEB_PORT` — adicionar `CORS_ALLOWED_ORIGINS`.
- **CI e Documentação verificados:**
  - `.github/workflows/` não existe.
  - `README.md` na raiz tem apenas 34 linhas básicas (sem inglês, sem capturas, sem diagramas, sem decisões técnicas, sem selo).
  - `docs/decisions/`, `docs/screenshots/` e `docs/api/` ainda não existem.

### Pré-requisitos para começar
1. Docker Compose ativo (`rotasync-db`, `rotasync-api`, `rotasync-web` saudáveis).
2. `make test-all` verde (`379/379`).
3. Emulador Android (`Medium Phone API 36.0`) disponível para o roteiro manual ponta a ponta (opcional para os testes automatizados).

---

## 3. Desenho Técnico

### 3.1. Segurança (CORS, Headers, Segredos e Dependências)

- **CORS restrito na API (`apps/api/src/RotaSync.Api/Extensions/CorsExtensions.cs`):**
  - Lê `Cors:AllowedOrigins` (array em `appsettings.json` ou CSV em `CORS_ALLOWED_ORIGINS`), default `["http://localhost:3000", "http://localhost:5173"]`.
  - `WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod()` (nunca `AllowAnyOrigin()`).
  - Registrado em `Program.cs` antes de `UseRateLimiter()` / `UseAuthentication()`.
- **Headers de segurança básicos:**
  - **API (`SecurityHeadersMiddleware.cs`):** adiciona `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), microphone=(), camera=()`.
  - **Web (`apps/web/nginx.conf`):** adiciona os mesmos 4 headers com `always;` + `server_tokens off;`.
- **Dependências e alertas críticos:**
  - Em `apps/api/Directory.Packages.props` e nos `.csproj` de integração, fixar versão segura de `SSH.NET` (ex.: `>= 2025.1.1` / versão que resolve `GHSA-mggc-4xg6-vcxf` e `GHSA-q939-rpr3-3284`) ou atualizar `Testcontainers.PostgreSql` se já trouxer a versão corrigida, zerando `NU1903` no `dotnet build` / `dotnet list package --vulnerable`.
  - Executar `npm audit --omit=dev` em `apps/web` e `apps/mobile` e registrar resultado na auditoria (alertas em produção = 0; alertas apenas em toolchain/dev documentados se inescapáveis).
- **Segredos e `.env.example`:**
  - Adicionar `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173` em `.env.example` e repassar no `docker-compose.yml`.
  - Verificar `git ls-files` confirmando ausência de `.env`, chaves privadas ou credenciais reais.

### 3.2. Playwright E2E Reproduzível + `make test-all`

- **Configuração (`apps/web/playwright.config.ts`):**
  - `baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000'`
  - `apiURL: process.env.E2E_API_URL ?? 'http://localhost:5000'`
  - `retries: process.env.CI ? 1 : 0`, `workers: 1` (evita corrida entre testes no mesmo ambiente), `reporter: [['list'], ['html', { open: 'never' }]]`.
- **Isolamento de dados para execuções consecutivas (`apps/web/tests/e2e/order-approval-dashboard.spec.ts`):**
  1. Via `request` (API):
     - Loga como `Seller` (`seller@rotasync.dev` / `Seller@123`), consulta `GET /api/sync/snapshot` e escolhe um produto ativo com `stockQty >= 5`.
     - Cria um pedido `Pending` exclusivo desta execução via `POST /api/orders` com `clientRequestId: crypto.randomUUID()` e `quantity: 2` (armazena `orderId`, `orderNumber`, `orderTotal`, `initialStockQty`).
     - Loga como `Admin` (`admin@rotasync.dev` / `Admin@123`) e lê `GET /api/dashboard/summary` (últimos 30 dias) registrando `beforeSales` e `beforeOrderCount`.
  2. No navegador (UI real):
     - Abre `/login`, clica em **`Preencher Admin de teste`** → **`Entrar`**, aguarda `/dashboard`.
     - Navega para `/orders/${orderId}`, confirma status **`Pendente`** e total `orderTotal`.
     - Clica em **`Aprovar`** → confirma no modal → aguarda badge **`Aprovado`**.
     - Navega para `/dashboard` e confirma que o KPI **`Total vendido`** reflete `beforeSales + orderTotal` e **`Pedidos`** reflete `beforeOrderCount + 1`.
  3. Via `request` (API):
     - Consulta `GET /api/products/{productId}` e confirma `stockQty === initialStockQty - 2`.
  - **Por que passa em 2+ execuções consecutivas:** cada rodada gera seu próprio pedido `Pending` com `UUID` novo e compara o delta exato (`+orderTotal`, `+1 pedido`, `-2 estoque`) em relação ao snapshot imediatamente anterior!
- **Integração no `Makefile`:**
  - Novo alvo `e2e`: `npm --prefix apps/web run test:e2e`.
  - `test-all: test` executa: API (`dotnet test`) → Web unit (`npm --prefix apps/web test`) → Mobile unit (`npm --prefix apps/mobile test`) → Web E2E (`npm --prefix apps/web run test:e2e`).
  - Pré-condição clara: para `test-all` completo (com Playwright), `docker compose up -d` deve estar ativo em `http://localhost:3000` e `http://localhost:5000`.

### 3.3. GitHub Actions (`.github/workflows/ci.yml`)

Três jobs independentes disparados em `push` (`main`) e `pull_request`:

| Job | Runner | Cache | Passos | Evidência de sucesso |
| --- | --- | --- | --- | --- |
| **`api`** | `ubuntu-latest` | NuGet (`actions/setup-dotnet@v4`, `cache: true`, `Directory.Packages.props`) | `dotnet restore`, `dotnet build --no-restore`, `dotnet test apps/api/RotaSync.sln --no-build` (Testcontainers usa Docker do runner) | 0 erros e `271+` testes verdes |
| **`web`** | `ubuntu-latest` | npm (`apps/web/package-lock.json`) | `npm ci --legacy-peer-deps`, `npm run build`, `npm test` (Vitest) | Build Vite limpo + `55+` testes verdes |
| **`mobile`** | `ubuntu-latest` | npm (`apps/mobile/package-lock.json`) | `npm ci --legacy-peer-deps`, `npm run typecheck`, `npm test` (Jest + `sql.js`), `npx expo export --platform android --output-dir .expo-check` | Typecheck 0, `53+` testes verdes e bundle Android gerado |

- **Diferenciação explícita:**
  - **Local:** `make test-all` roda `api` + `web` (Vitest) + `mobile` (Jest) + `web` (Playwright contra Docker Compose local).
  - **Remoto (CI):** os 3 jobs validam build, unitários, arquitetura, integração PostgreSQL e bundle Android a cada push/PR (e opcionalmente um 4º job `e2e` ou passo documentado com `docker compose up -d` + Playwright).
  - **Manual:** ensaio `make reset` + `make setup`, fluxo completo app offline → sync → web aprovação → estoque/dashboard, gravação de vídeo e publicação de deploy (se aplicável).

### 3.4. Documentação de Portfólio (README Bilíngue, Capturas, Diagramas, 3 ADRs e Coleção API)

- **Capturas reais em `docs/screenshots/`:**
  - Web (via `agent-browser` em `http://localhost:3000`): `web-login.png`, `web-dashboard.png`, `web-orders.png`, `web-sellers-permissions.png`.
  - Mobile (do emulador Android `Medium Phone API 36.0`): `mobile-login.png`, `mobile-customers.png`, `mobile-orders-offline.png`, `mobile-sync.png`.
- **README bilíngue (`README.md` em PT-BR e `README.en.md` em EN):**
  - Selo de status do workflow `.github/workflows/ci.yml` + switch de idioma no topo.
  - Descrição do projeto, galeria de capturas (Web + Mobile), 2 diagramas Mermaid (arquitetura do monorepo + fluxo de sincronização offline com idempotência), passo a passo `make setup`, credenciais demo (`Admin` e `Seller`), como abrir no Expo Go (`EXPO_PUBLIC_API_URL` com `10.0.2.2`, `localhost` e IP físico), decisões técnicas (`EF Core + Dapper`, rotação de refresh token com `FamilyId`, idempotência por `(SellerId, ClientRequestId)` + `xmin`, arquitetura offline-first) e limitações conhecidas.
- **3 ADRs curtos em `docs/decisions/`:**
  - `ADR-001-ef-core-and-dapper.md`
  - `ADR-002-jwt-refresh-rotation-and-permissions.md`
  - `ADR-003-offline-first-sqlite-and-idempotency.md`
- **Coleção de requisições da API em `docs/api/`:**
  - `docs/api/rotasync.http` (REST Client com variáveis `@baseUrl`, login, refresh, logout, me, sellers + permissions, customers, products, stock-adjustments, sync/snapshot, orders CRUD + approve/invoice/cancel, dashboard/summary).
  - `docs/api/rotasync.postman_collection.json` (coleção Postman v2.1 importável).
- **Checklist de apresentação (`docs/plans/09-finalizacao/demo-checklist.md`):**
  - Conferência do histórico de commits (Conventional Commits), roteiro de gravação de vídeo de demonstração (2–3 min) e campo condicional para link de deploy.

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Hardening de Segurança e Polimentos Mobile (`apps/api`, `apps/web`, `apps/mobile`)

#### [ ] T01: Adicionar CORS restrito, headers de segurança (API + Nginx), resolver `NU1903` (`SSH.NET`), atualizar `.env.example`/`docker-compose.yml` e aplicar os 2 polimentos mobile
- **Dependências:** Etapas 01–08 concluídas.
- **Arquivos a criar/alterar:**
  - Criar: `apps/api/src/RotaSync.Api/Extensions/CorsExtensions.cs` e `apps/api/src/RotaSync.Api/Middleware/SecurityHeadersMiddleware.cs`
  - Alterar: `apps/api/src/RotaSync.Api/Program.cs` (registrar e ativar CORS + `SecurityHeadersMiddleware`), `apps/api/src/RotaSync.Api/appsettings.json` (seção `Cors:AllowedOrigins`)
  - Alterar: `apps/api/Directory.Packages.props` e `.csproj` de integração (pinar versão segura de `SSH.NET` ou atualizar `Testcontainers.PostgreSql` eliminando `NU1903`)
  - Alterar: `apps/web/nginx.conf` (`server_tokens off;` + `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`)
  - Alterar: `.env.example` e `docker-compose.yml` (adicionar `CORS_ALLOWED_ORIGINS`)
  - Criar: `apps/api/tests/RotaSync.Api.IntegrationTests/Security/SecurityHeadersAndCorsTests.cs` (valida presença dos 4 headers, origem permitida recebe `Access-Control-Allow-Origin` e origem não permitida é bloqueada)
  - Alterar (polimentos mobile da Etapa 08):
    - `apps/mobile/src/features/sync/components/offline-banner.tsx` (adicionar safe-area top via `useSafeAreaInsets()`)
    - `apps/mobile/src/app/(private)/create-order.tsx` (navegar para `/(private)/(tabs)/orders` no `onSaved`)
- **Verificação:** `dotnet test apps/api/RotaSync.sln` (0 warnings `NU1903` + novos testes verdes) e `npm.cmd --prefix apps/mobile test`.
- **Commit sugerido:** `feat(security): add restricted CORS, security headers, and fix transitive SSH.NET warning`

---

### Entrega 2 — Playwright E2E Integrado ao `make test-all` (`apps/web`, `Makefile`)

#### [ ] T02: Instalar `@playwright/test`, configurar `playwright.config.ts`, criar teste E2E reproduzível (login → aprovação → estoque → dashboard) e integrar ao `Makefile`
- **Dependências:** `T01`
- **Arquivos a criar/alterar:**
  - Alterar: `apps/web/package.json` (adicionar `@playwright/test` em `devDependencies` e script `"test:e2e": "playwright test"`)
  - Criar: `apps/web/playwright.config.ts`
  - Criar: `apps/web/tests/e2e/order-approval-dashboard.spec.ts` (cria pedido `Pending` próprio via API com UUID único, registra dashboard/estoque antes, aprova via UI como Admin, valida aumento exato no dashboard e baixa exata no estoque)
  - Alterar: `Makefile` (adicionar alvo `e2e`, atualizar `help` e incluir `npm --prefix apps/web run test:e2e` em `test-all`)
  - Verificar `.gitignore` (garantir `playwright-report/` e `test-results/` ignorados)
- **Verificação:** reconstruir `docker compose up -d --build api web`, instalar Chromium do Playwright (`npx.cmd playwright install chromium`) e rodar `npm.cmd --prefix apps/web run test:e2e` **duas vezes consecutivas** confirmando sucesso nas duas.
- **Commit sugerido:** `test(e2e): add reproducible Playwright order-approval and dashboard test to make test-all`

---

### Entrega 3 — GitHub Actions CI (`.github/workflows/ci.yml`)

#### [ ] T03: Criar workflow `.github/workflows/ci.yml` com 3 jobs (`api`, `web`, `mobile`) e caches de NuGet e npm
- **Dependências:** `T01`, `T02`
- **Arquivos a criar:**
  - `.github/workflows/ci.yml` (jobs `api`, `web`, `mobile` em `ubuntu-latest`, cache de NuGet e npm, `--legacy-peer-deps` no npm, `expo export --platform android` no job `mobile`)
- **Verificação:** validar sintaxe YAML e alinhamento de todos os comandos com os scripts reais do repositório.
- **Commit sugerido:** `ci: add GitHub Actions workflow for api, web, and mobile jobs`

---

### Entrega 4 — Capturas Reais, 3 ADRs, Coleção da API e README Bilíngue (`docs/`, `README.md`, `README.en.md`)

#### [ ] T04: Capturar screenshots reais (Web + Mobile), criar 3 ADRs em `docs/decisions/`, coleção da API em `docs/api/` e escrever `README.md` (PT-BR) + `README.en.md` (EN)
- **Dependências:** `T01`, `T03`
- **Arquivos a criar/alterar:**
  - Criar capturas em `docs/screenshots/`: `web-login.png`, `web-dashboard.png`, `web-orders.png`, `web-sellers-permissions.png`, `mobile-login.png`, `mobile-customers.png`, `mobile-orders-offline.png`, `mobile-sync.png`
  - Criar ADRs em `docs/decisions/`:
    - `ADR-001-ef-core-and-dapper.md`
    - `ADR-002-jwt-refresh-rotation-and-permissions.md`
    - `ADR-003-offline-first-sqlite-and-idempotency.md`
  - Criar coleção da API em `docs/api/`:
    - `rotasync.http`
    - `rotasync.postman_collection.json`
  - Atualizar `README.md` (PT-BR completo com selo CI, capturas, diagramas Mermaid, `make setup`, usuários demo, Expo Go, decisões técnicas, limitações conhecidas)
  - Criar `README.en.md` (versão integral em inglês espelhando `README.md`)
- **Verificação:** conferir todos os links relativos, caminhos de imagens em `docs/screenshots/` e sintaxe dos diagramas Mermaid.
- **Commit sugerido:** `docs: add bilingual README, screenshots, ADRs, and API request collection`

---

### Entrega 5 — Auditoria Final, `make test-all` (×2), Ensaio `make reset` → `make setup` e Roteiro Ponta a Ponta

#### [ ] T05: Executar auditoria de segurança (`npm audit`, `dotnet list package --vulnerable`, segredos), rodar `make test-all` duas vezes consecutivas, validar `make reset` → `make setup` e registrar roteiro ponta a ponta + checklist de demonstração
- **Dependências:** `T01`–`T04`
- **Arquivos a criar:**
  - `docs/plans/09-finalizacao/summary.md`
  - `docs/plans/09-finalizacao/manual-tests.md` (incluindo tabela **Antes × Depois** de estoque e dashboard no fluxo ponta a ponta app offline → sincronização → aprovação web → atualização do catálogo no app)
  - `docs/plans/09-finalizacao/demo-checklist.md` (checklist do histórico de commits, roteiro de vídeo 2–3 min e campo condicional de deploy)
- **Verificação:**
  1. `make test-all` (1ª execução) → 100% verde.
  2. `make test-all` (2ª execução consecutiva) → 100% verde.
  3. Auditoria de segurança sem alertas críticos em produção e zero segredos no git.
  4. Ensaio de `make reset` + `make setup` + `make seed` em ambiente descartável (confirmando volume recriado e saúde `/health` + `/scalar` + web `:3000`).
- **Commit sugerido:** `docs: add Stage 09 summary, E2E manual test report, and demo checklist`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`09-finalizacao.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| **E01** | GitHub Actions com jobs `api`, `web` e `mobile` com cache + selo no README | `T03`, `T04` | Inspeção de `.github/workflows/ci.yml` + execução remota após push | 3 jobs com cache; selo apontando para `ci.yml` |
| **E02** | Playwright integrado ao `make test-all` (reproduzível) testando login, aprovação de `Pending` e dashboard + checklist commits/vídeo/deploy | `T02`, `T05` | 2× `make test-all` consecutivos + `demo-checklist.md` | 0 falhas nas 2 execuções consecutivas |
| **E03** | README PT-BR e EN com capturas web/app, diagramas arquitetura/sync, `make setup`, usuários demo, Expo Go, decisões técnicas e limitações | `T04` | Revisão de `README.md`, `README.en.md` e `docs/screenshots/` | Links válidos, capturas reais, diagramas Mermaid |
| **E04** | `docs/` com 3 ADRs curtos + coleção de requisições da API | `T04` | Revisão de `docs/decisions/ADR-001..003` e `docs/api/rotasync.http` | 3 ADRs completos + coleção importável |
| **E05** | Segurança: sem segredos, `.env.example` completo, CORS restrito, headers básicos, dependências sem alertas críticos | `T01`, `T05` | `SecurityHeadersAndCorsTests`, `dotnet list package --vulnerable`, `npm audit`, `git ls-files` | 0 segredos, 0 `NU1903`, headers e CORS validados |
| **E06** | Teste ponta a ponta manual documentado (app modo avião → sync → aprovar web → estoque e dashboard) | `T05` | Execução no emulador + Web com registro Antes × Depois em `manual-tests.md` | Tabela de saldos e vendas documentada |
| **CA01** | `make reset` + `make setup` em ambiente descartável; confirmação em máquina limpa | `T05` | `make reset` → `make setup` → `/health` + web `:3000` | Volume recriado do zero e stack saudável |
| **CA02** | `make test-all` passa (com Playwright); 3 jobs da CI verdes e selo correto | `T02`, `T03`, `T05` | `make test-all` local + push para GitHub Actions (remoto) | Local 100% verde; CI remota marcada apenas após evidência no GitHub |
| **CA03** | Login com contas demo funciona na Web e no App | `T02`, `T05` | Playwright + emulador Android | Admin e Seller logam em ambas as plataformas |
| **CA04** | Sync catálogo → modo avião → criar pedido → reconectar → confirmar 1 pedido `Pending` na Web sem baixa | `T05` | Roteiro manual app↔web | 1 pedido `Pending` visível na web, estoque inalterado |
| **CA05** | Aprovar na web → conferir baixa exata e aumento nas vendas → atualizar catálogo no app e comparar saldo | `T02`, `T05` | Playwright + roteiro manual app↔web | Saldo reduzido na web e no app; dashboard incrementado |
| **CA06** | Revisar segredos, env vars, CORS, headers e alertas críticos | `T01`, `T05` | Comandos de auditoria + testes HTTP | Nenhum alerta crítico pendente |
| **CA07** | Verificar 2 idiomas do README, capturas, diagramas, Expo Go, limitações, 3 ADRs, coleção API, vídeo e checklist commits | `T04`, `T05` | Revisão final dos arquivos e `demo-checklist.md` | Todos os artefatos presentes (vídeo/deploy marcados como pendentes até o usuário publicar) |

---

## 6. Validação Final

Execute na ordem a partir da raiz `c:\Workspaces\RotaSync`:

1. **Auditoria de dependências e segredos (após `T01`):**
   - `dotnet list apps/api/RotaSync.sln package --vulnerable --include-transitive` → sem alertas críticos/altos (`NU1903` zerado).
   - `npm.cmd --prefix apps/web audit --omit=dev` e `npm.cmd --prefix apps/mobile audit --omit=dev`.
   - `git ls-files | Select-String "\.env$"` → saída vazia.
2. **Rebuild Docker Compose (após `T01`):**
   - `docker compose up -d --build api web` → `http://localhost:5000/health` (`200 Healthy`) e `http://localhost:3000` (`200 OK`).
3. **Execuções consecutivas de `make test-all` (disponível completo após `T02`):**
   - `make test-all` (1ª execução) → API + Web Vitest + Mobile Jest + Web Playwright 100% verdes.
   - `make test-all` (2ª execução imediata) → 100% verde sem reset intermediário.
4. **Ensaio destrutivo em ambiente descartável (após `T04`):**
   - `make reset` → `make setup` → `make seed` → confirmar volume recriado, migrations aplicadas, seed idempotente e serviços saudáveis.
5. **Roteiro manual ponta a ponta app↔web:**
   - Registrar em `docs/plans/09-finalizacao/manual-tests.md` os valores exatos de estoque e `Total vendido` **antes** e **depois** da criação offline no app + aprovação na web + ressync no app.

### Checklist de conclusão
- [ ] `T01`–`T05` implementadas e commitadas em Conventional Commits.
- [ ] `make test-all` verde em 2 execuções consecutivas (incluindo Playwright).
- [ ] Segurança auditada (CORS restrito, headers, `.env.example`, sem segredos, sem alertas críticos).
- [ ] `README.md`, `README.en.md`, `docs/screenshots/`, 3 ADRs e coleção da API prontos.
- [ ] Ensaio `make reset` → `make setup` validado.

### Bloqueios / passos que dependem do usuário
- **CI remota no GitHub (`CA02`):** os 3 jobs em `.github/workflows/ci.yml` só podem ser marcados como verdes remotamente após o usuário fazer `git push` para o repositório no GitHub (o agente não executa `git push`).
- **Vídeo de demonstração e link de deploy (`CA07`):** o roteiro e o checklist ficarão prontos em `docs/plans/09-finalizacao/demo-checklist.md`, mas a gravação do vídeo e um eventual deploy em nuvem ficam sob decisão do usuário.
