.PHONY: help setup up down logs migrate seed test test-all e2e reset web mobile mobile-android

.DEFAULT_GOAL := help

API_PORT ?= 5000

help: ## Lista todos os alvos disponíveis
	@echo RotaSync - alvos disponiveis:
	@echo   help         Lista todos os alvos disponiveis
	@echo   setup        Cria .env se ausente, sobe db + api e aplica migrations
	@echo   up           Sobe os containers em segundo plano
	@echo   down         Para e remove containers preservando volumes
	@echo   logs         Acompanha logs dos containers
	@echo   migrate      Aplica migrations do EF Core contra o PostgreSQL
	@echo   seed         Executa o seed idempotente de usuarios no container da API
	@echo   test         Executa testes unitarios e de integracao da API
	@echo   test-all     Executa todas as suites de testes disponiveis no monorepo
	@echo   e2e          Executa testes E2E com Playwright contra a stack Docker em execucao
	@echo   web            Inicia o painel web em modo desenvolvimento (Vite)
	@echo   mobile         Inicia o app mobile em modo desenvolvimento (Expo)
	@echo   mobile-android Inicia o app mobile no emulador Android (Expo)
	@echo   reset          DESTRUTIVO: apaga volumes do banco e recria o ambiente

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
		--project apps/api/src/RotaSync.Infrastructure/RotaSync.Infrastructure.csproj \
		--startup-project apps/api/src/RotaSync.Api/RotaSync.Api.csproj

seed: ## Executa o seed idempotente no container da API
	docker compose exec api dotnet RotaSync.Api.dll --seed

test: ## Executa testes unitarios, arquitetura e integracao da API (PostgreSQL isolado via Testcontainers)
	dotnet test apps/api/RotaSync.sln

test-all: test ## Executa todas as suites de testes disponiveis no monorepo
	npm --prefix apps/web test
	npm --prefix apps/mobile test
	npm --prefix apps/web run test:e2e

e2e: ## Executa testes E2E com Playwright contra stack Docker isolada e efemera
	bash scripts/testing/run-e2e.sh

web: ## Inicia o painel web em modo desenvolvimento (Vite)
	npm --prefix apps/web run dev

mobile: ## Inicia o app mobile em modo desenvolvimento (Expo)
	npm --prefix apps/mobile run start

mobile-android: ## Inicia o app mobile no emulador Android (Expo)
	npm --prefix apps/mobile run android

reset: ## DESTRUTIVO: apaga volumes do banco e recria o ambiente do zero
	docker compose down -v --remove-orphans
	docker compose up -d --build
