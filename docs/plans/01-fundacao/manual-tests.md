# 01 — Fundação do monorepo — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 01](../../specs/01-fundacao.md) · [Resumo da implementação](summary.md)

Use esta checklist para validar manualmente toda a **Etapa 01** antes de avançar para a **Etapa 02 (Autenticação e autorização)**.

## Pré-requisitos

- [x] **Docker Desktop** aberto e com o daemon ativo (`docker info` responde sem erro).
- [x] Terminal posicionado na raiz do repositório (`c:\Workspaces\RotaSync`).
- [x] Para alvos `make` que usam shell POSIX (como `make setup`), usar **Git Bash** ou **WSL2**; os demais comandos funcionam tanto em **PowerShell** quanto em **Git Bash**.

---

## 1. Alvos do Makefile (`CA05`)

- [x] **1.1 Listar todos os alvos**
  - Comando:
    ```bash
    make help
    ```
  - **Esperado:** exibe os 10 alvos (`help`, `setup`, `up`, `down`, `logs`, `migrate`, `seed`, `test`, `test-all`, `reset`), incluindo `test-all`.

- [x] **1.2 Validar aviso de `make seed` nesta etapa**
  - Comando:
    ```bash
    make seed
    ```
  - **Esperado:** imprime mensagem informando que o seed será implementado a partir da Etapa 02 e encerra com código `0`.

---

## 2. Subida em ambiente limpo e preservação do `.env` (`CA01`)

- [x] **2.1 Testar criação automática do `.env` (em ambiente limpo)**
  - Remover `.env` (se existir) e rodar em **Git Bash**:
    ```bash
    rm -f .env
    make setup
    ```
  - **Esperado:**
    - `.env` é criado automaticamente a partir de `.env.example`.
    - `rotasync-db` sobe e fica com status `healthy`.
    - `rotasync-api` sobe somente após `rotasync-db` estar saudável.

- [x] **2.2 Testar preservação de `.env` existente**
  - Adicionar um comentário temporário no final do `.env` (ex.: `# teste-preservacao`) e rodar novamente em **Git Bash**:
    ```bash
    make setup
    ```
  - **Esperado:** exibe `.env ja existe (mantido)` e o comentário temporário continua intacto (remover o comentário depois).

- [x] **2.3 Conferir aplicação automática da migration nos logs**
  - Comando:
    ```bash
    docker compose logs api
    ```
  - **Esperado:** os logs do Serilog mostram:
    - `Applying database migrations...`
    - `Applying migration '20261221234808_InitialCreate'.`
    - `Database migrations applied successfully.`
    - `Now listening on: http://[::]:8080`

- [x] **2.4 Conferir tabela `__EFMigrationsHistory` diretamente no PostgreSQL**
  - Comando:
    ```bash
    docker exec -it rotasync-db psql -U rotasync -d rotasync -c 'SELECT * FROM "__EFMigrationsHistory";'
    ```
  - **Esperado:** 1 linha listando `20261221234808_InitialCreate` (e nenhuma tabela de negócio criada antecipadamente).

---

## 3. Health Check — `200 OK`, queda `503` e recuperação (`CA02`)

- [x] **3.1 Saúde com PostgreSQL ativo**
  - Comando:
    ```bash
    curl -i http://localhost:5000/health
    ```
    *(No PowerShell, usar `curl.exe -i http://localhost:5000/health`.)*
  - **Esperado:** `HTTP/1.1 200 OK` com corpo `Healthy`.

- [x] **3.2 Saúde após perda de conexão com o banco**
  - Comandos:
    ```bash
    docker compose stop db
    curl -i http://localhost:5000/health
    ```
  - **Esperado:** `HTTP/1.1 503 Service Unavailable` com corpo `Unhealthy`.

- [x] **3.3 Recuperação após religar o banco**
  - Comandos:
    ```bash
    docker compose start db
    ```
    Aguardar ~3 segundos e rodar:
    ```bash
    curl -i http://localhost:5000/health
    ```
  - **Esperado:** volta a responder `HTTP/1.1 200 OK` com corpo `Healthy`.

---

## 4. Documentação OpenAPI e Scalar (`CA04`)

- [x] **4.1 Abrir interface Scalar no navegador**
  - Acessar: `http://localhost:5000/scalar` (redireciona para `/scalar/v1`).
  - **Esperado:** página do **Scalar** carrega normalmente com título **RotaSync API**, sem erros no console do navegador.

- [x] **4.2 Conferir documento OpenAPI JSON**
  - Acessar ou testar via terminal:
    ```bash
    curl -i http://localhost:5000/openapi/v1.json
    ```
  - **Esperado:** `HTTP/1.1 200 OK` com `Content-Type: application/json` e especificação OpenAPI válida.

---

## 5. Suíte automatizada isolada (`CA03`, `CA04`, `CA05`)

- [x] **5.1 Executar `make test-all`**
  - Comando:
    ```bash
    make test-all
    ```
  - **Esperado:** todos os 5 projetos passam sem falhas (`18/18`):
    - `RotaSync.Domain.UnitTests` (4/4): `Entity`, `AuditableEntity`, `SoftDeletableEntity` e hierarquia de exceções.
    - `RotaSync.Application.UnitTests` (1/1): `AddApplication()`.
    - `RotaSync.ArchitectureTests` (3/3): regras de dependência entre camadas.
    - `RotaSync.Infrastructure.IntegrationTests` (1/1): filtro global de soft delete omitindo excluídos e `IgnoreQueryFilters()` retornando todos no PostgreSQL real (`CA03`).
    - `RotaSync.Api.IntegrationTests` (9/9): ProblemDetails `400`/`403`/`404`/`409`/`500`, `/health` `200`/`503` e `/scalar/v1` `200` (`CA02`, `CA04`).

- [x] **5.2 Confirmar que `make test-all` não interferiu no ambiente Compose**
  - Comando:
    ```bash
    docker compose ps
    ```
  - **Esperado:** `rotasync-db` e `rotasync-api` continuam `Up` / `healthy` sem terem sido reiniciados ou apagados.

---

## 6. Ciclo de vida dos containers (`down`, `up`, `logs`, `reset`)

- [x] **6.1 Parar preservando volumes (`make down` → `make up`)**
  - Comandos:
    ```bash
    make down
    make up
    ```
  - **Esperado:** containers são recriados preservando o volume `rotasync_rotasync_pgdata`; nos logs da API a migration `InitialCreate` **não** é reaplicada (já consta em `__EFMigrationsHistory`).

- [x] **6.2 Acompanhar logs (`make logs`)**
  - Comando:
    ```bash
    make logs
    ```
  - **Esperado:** exibe logs estruturados de `rotasync-db` e `rotasync-api` em tempo real (`Ctrl+C` para sair).

- [x] **6.3 Reset destrutivo (`make reset`)**
  - Comando:
    ```bash
    make reset
    ```
  - **Esperado:**
    - Remove containers e apaga o volume `rotasync_rotasync_pgdata`.
    - Recria o banco do zero, sobe a API e reaplica `20261221234808_InitialCreate` nos logs.
    - `curl -i http://localhost:5000/health` volta a responder `200 OK`.

---

## 7. Conferência de Git, segurança e documentação

- [x] **7.1 Verificar que `.env` não é rastreado pelo Git**
  - Comando:
    ```bash
    git status
    ```
  - **Esperado:** `.env` **não** aparece em arquivos rastreados ou untracked.

- [x] **7.2 Verificar preservação de `docs/` e histórico de commits**
  - Comando:
    ```bash
    git log --oneline -n 10
    ```
  - **Esperado:** histórico limpo com commits pequenos no padrão Conventional Commits e pasta `docs/` preservada.

- [x] **7.3 Conferir `README.md` na raiz**
  - Abrir `README.md` e validar que pré-requisitos, `make setup`, URLs (`/health`, `/scalar`) e `make test-all` estão corretos.

---

## Resultado final da validação manual

- [x] Todos os itens das seções 1 a 7 validados com sucesso — **Etapa 01 aprovada para avançar à Etapa 02**.
