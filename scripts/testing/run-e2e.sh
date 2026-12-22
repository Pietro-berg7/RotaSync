#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="docker-compose.e2e.yml"
PROJECT_NAME="rotasync-e2e"

cleanup() {
  docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "[e2e] Starting isolated E2E stack..."
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" up -d --build

echo "[e2e] Waiting for API health at http://localhost:5001/health..."
for i in $(seq 1 60); do
  if curl -fsS http://localhost:5001/health >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
curl -fsS http://localhost:5001/health >/dev/null

echo "[e2e] Waiting for Web at http://localhost:3001..."
for i in $(seq 1 30); do
  if curl -fsS http://localhost:3001 >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
curl -fsS http://localhost:3001 >/dev/null

echo "[e2e] Running Playwright E2E tests against isolated stack..."
E2E_BASE_URL="http://localhost:3001" E2E_API_URL="http://localhost:5001" npm --prefix apps/web run test:e2e
