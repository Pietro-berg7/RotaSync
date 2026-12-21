# 01 — Fundação do monorepo

[Roteiro](../README.md) · [Referência comum](referencia.md)

Subir a API e o PostgreSQL em uma máquina limpa com um único comando.

## Pré-requisitos

Docker com Compose e Make disponíveis (no Windows, usar WSL2 ou Git Bash com GNU Make). Inicializar o repositório Git se necessário e preservar a pasta `docs/`.

## Entregas

1. Criar o monorepo, .gitignore, .editorconfig, licença MIT e .env.example (POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, JWT_SECRET, API_PORT, WEB_PORT).
2. Solution da API com camadas RotaSync.Api, RotaSync.Application, RotaSync.Domain, RotaSync.Infrastructure e RotaSync.Tests.
3. BaseEntity (para entidades com soft delete), AppDbContext com filtro global de soft delete, primeira migration vazia, Serilog, ProblemDetails com handler global, /health verificando o banco, Scalar em /scalar.
4. docker-compose.yml com db (volume persistente e healthcheck), api (Dockerfile multi-stage, aplica migrations ao subir) e web (adicionar no dia 5).
5. Criar `make test-all` para agregar as suítes disponíveis (usando banco de teste isolado ou Testcontainers para não apagar dados de desenvolvimento) e ampliá-lo a cada etapa. Mapear DomainException, NotFoundException, ConflictException e ForbiddenException para ProblemDetails no handler global.
6. Makefile com setup (copia .env, sobe tudo), up, down, logs, migrate, seed, test, reset (apaga volume e recria) e help listando os alvos.
7. README inicial com pré-requisitos e make setup.

## Critérios de aceite

Unidade com xUnit e integração HTTP com PostgreSQL. Validar o ambiente a partir de uma cópia limpa.

- [ ] make setup cria o .env ausente, inicia banco e API e aplica a migration sem intervenção manual.
- [ ] GET /health responde 200 com banco disponível e 503 após perder a conexão.
- [ ] Uma consulta comum do EF Core omite registros excluídos e a consulta sem filtro confirma que continuam persistidos.
- [ ] Uma exceção de conflito resulta em ProblemDetails com status 409. A documentação abre em /scalar.
- [ ] make help lista os alvos, incluindo test-all, e make test-all executa os testes existentes.

Próxima etapa · [02 · Autenticação e autorização](02-autenticacao.md)
