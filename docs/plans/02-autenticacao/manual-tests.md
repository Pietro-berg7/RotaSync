# 02 — Autenticação e autorização — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 02](../../specs/02-autenticacao.md) · [Resumo da implementação](summary.md)

Use esta checklist para validar manualmente a **Etapa 02** antes de avançar para a **Etapa 03 (Clientes, produtos e estoque)**.

## Pré-requisitos

- [ ] Docker Desktop ativo e ambiente da Etapa 02 no ar (`make reset` ou `make up`).
- [ ] `GET http://localhost:5000/health` respondendo `200 OK`.

---

## 1. Seed idempotente e banco de dados (`CA01`)

- [ ] **1.1 Executar `make seed` duas vezes seguidas**
  ```bash
  make seed
  make seed
  ```
  - **Esperado:** ambos os comandos encerram com sucesso sem duplicar usuários.

- [ ] **1.2 Conferir registros em `users` no PostgreSQL**
  ```bash
  echo 'SELECT "Email", "Role", "IsActive" FROM users ORDER BY "Email";' | docker exec -i rotasync-db psql -U rotasync -d rotasync
  ```
  - **Esperado:** exatamente 2 linhas (`admin@rotasync.dev` / `Admin` e `seller@rotasync.dev` / `Seller`), ambas com `IsActive = t`.

- [ ] **1.3 Confirmar que senhas não estão em texto puro**
  ```bash
  echo 'SELECT "Email", left("PasswordHash", 7) AS prefix FROM users;' | docker exec -i rotasync-db psql -U rotasync -d rotasync
  ```
  - **Esperado:** prefixo BCrypt (`$2a$11$` ou similar), nunca a senha em texto puro.

---

## 2. Login e `/api/auth/me` (`CA01`, `CA02`)

- [ ] **2.1 Login válido como Admin**
  ```bash
  curl -i -X POST http://localhost:5000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"admin@rotasync.dev","password":"Admin@123"}'
  ```
  - **Esperado:** `200 OK` com `accessToken`, `refreshToken`, `expiresIn: 900` e `user.role: "Admin"`.

- [ ] **2.2 Login válido como Seller**
  ```bash
  curl -i -X POST http://localhost:5000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"seller@rotasync.dev","password":"Seller@123"}'
  ```
  - **Esperado:** `200 OK` com `user.role: "Seller"`.

- [ ] **2.3 Consultar `GET /api/auth/me` com token válido**
  ```bash
  curl -i http://localhost:5000/api/auth/me -H "Authorization: Bearer <ACCESS_TOKEN>"
  ```
  - **Esperado:** `200 OK` com `id`, `name`, `email` e `role` correspondentes ao token.

- [ ] **2.4 Consultar `GET /api/auth/me` sem token**
  ```bash
  curl -i http://localhost:5000/api/auth/me
  ```
  - **Esperado:** `401 Unauthorized`.

- [ ] **2.5 Login com senha incorreta e e-mail inexistente**
  - Testar ambos com `curl -i -X POST http://localhost:5000/api/auth/login ...`.
  - **Esperado:** ambos retornam **`401 Unauthorized`** com a mesma mensagem genérica (`Invalid email or password.`).

- [ ] **2.6 Validação de entrada**
  - Enviar e-mail inválido (ex.: `"nao-e-email"`) ou senha vazia.
  - **Esperado:** `400 Bad Request` em `application/problem+json` com campo `errors`.

---

## 3. Refresh token, rotação e revogação por família (`CA03`, `CA04`)

- [ ] **3.1 Confirmar que apenas o hash SHA-256 é salvo em `refresh_tokens`**
  ```bash
  echo 'SELECT length("TokenHash"), "FamilyId", "RevokedAt" FROM refresh_tokens LIMIT 5;' | docker exec -i rotasync-db psql -U rotasync -d rotasync
  ```
  - **Esperado:** `length = 64` (SHA-256 hex), nunca o token base64url puro.

- [ ] **3.2 Rotação válida (`refresh1` → `refresh2`)**
  ```bash
  curl -i -X POST http://localhost:5000/api/auth/refresh \
    -H "Content-Type: application/json" \
    -d '{"refreshToken":"<REFRESH_1>"}'
  ```
  - **Esperado:** `200 OK` com novo par (`refresh2`).

- [ ] **3.3 Detecção de reuso (`refresh1` já revogado)**
  - Reenviar `<REFRESH_1>` e depois tentar `<REFRESH_2>`.
  - **Esperado:** **ambos retornam `401 Unauthorized`** (a família inteira foi revogada).

---

## 4. Logout (`CA05`)

- [ ] **4.1 Logout público com `{ refreshToken }` (sem header `Authorization`)**
  ```bash
  curl -i -X POST http://localhost:5000/api/auth/logout \
    -H "Content-Type: application/json" \
    -d '{"refreshToken":"<REFRESH_TOKEN>"}'
  ```
  - **Esperado:** `204 No Content`.

- [ ] **4.2 Tentar usar o refresh token após logout**
  - **Esperado:** `401 Unauthorized`.

---

## 5. Rate limiting no login (`CA07`)

- [ ] **5.1 Disparar 6 tentativas rápidas no mesmo IP**
  - Enviar 6 `POST /api/auth/login` seguidos em menos de 1 minuto (com credencial inválida).
  - **Esperado:** tentativas 1 a 5 retornam `401`; a **6ª tentativa retorna `429 Too Many Requests`** (`application/problem+json`).

---

## 6. Scalar e regressão da Etapa 01

- [ ] **6.1 Verificar endpoints `/api/auth/*` no Scalar (`http://localhost:5000/scalar`)**
  - **Esperado:** `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout` e `GET /api/auth/me` listados na documentação OpenAPI.

- [ ] **6.2 Rodar `make test-all`**
  - **Esperado:** `56/56` testes passando (cobrindo também isolamento de duas sessões por `FamilyId`, expiração via `TestTimeProvider` e política `AdminOnly` `403`/`200`).
