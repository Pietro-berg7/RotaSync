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
