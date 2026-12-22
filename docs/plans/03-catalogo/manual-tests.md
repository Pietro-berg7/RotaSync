# 03 — Clientes, produtos e estoque — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 03](../../specs/03-catalogo.md) · [Resumo da implementação](summary.md)

Use esta checklist para validar manualmente a **Etapa 03** antes de avançar para a **Etapa 04 (Pedidos, estoque e dashboard na API)**.

## Pré-requisitos

- [x] Docker Desktop ativo e ambiente da Etapa 03 no ar (`make reset` ou `make up`).
- [x] Tokens obtidos via `POST /api/auth/login` para `admin@rotasync.dev` (`Admin@123`) e `seller@rotasync.dev` (`Seller@123`).

---

## 1. Seed idempotente do catálogo (`CA07`)

- [x] **1.1 Executar `make seed` duas vezes seguidas**
  - **Esperado:** ambos encerram com sucesso sem duplicar registros.
- [x] **1.2 Conferir contagens no PostgreSQL**
  - **Esperado:** `users = 2`, `customers = 30`, `products = 40`, `products_active = 38`.

---

## 2. Permissões (`CA01`)

- [x] **2.1 Seller lê catálogo e snapshot**
  - `GET /api/customers`, `GET /api/products`, `GET /api/sync/snapshot` com token de Seller → **`200 OK`**.
- [x] **2.2 Seller recebe `403` em escritas e ajuste de estoque**
  - `POST /api/customers`, `POST /api/products`, `PUT /api/products/{id}`, `DELETE /api/products/{id}`, `POST /api/products/{id}/stock-adjustments` → **`403 Forbidden`**.
- [x] **2.3 Admin cria, consulta, atualiza e exclui cliente e produto**
  - `POST` → `201`, `GET` → `200`, `PUT` → `200`, `DELETE` → `204`.

---

## 3. Validações e unicidade (`CA02`, `CA03`)

- [x] **3.1 CPF/CNPJ válidos com máscara são aceitos e retornados só com dígitos**
- [x] **3.2 DV incorreto, UF inválida (`XX`), preço `<= 0` e campos acima do limite retornam `400`**
- [x] **3.3 Documento ou SKU duplicado retorna `409 Conflict`**
- [x] **3.4 Após soft delete (`DELETE`), recadastrar o mesmo documento ou SKU retorna `201 Created`**

---

## 4. Busca, paginação e proteção de `StockQty` (`CA04`, `CA05`)

- [x] **4.1 Busca case-insensitive (`search`) encontra nome/documento/SKU**
- [x] **4.2 `onlyActive=true` filtra apenas produtos ativos (`totalCount = 38`)**
- [x] **4.3 `page=0` ou `pageSize=101` retorna `400`**
- [x] **4.4 `PUT /api/products/{id}` com `stockQty` extra no JSON mantém o estoque inalterado**
- [x] **4.5 Exclusão remove da listagem e do snapshot, mas mantém a linha com `IsDeleted = true` no banco**

---

## 5. Ajuste de estoque (`CA06`)

- [x] **5.1 Ajuste válido positivo e negativo altera o saldo**
- [x] **5.2 `delta = 0` ou `reason` vazio retorna `400`**
- [x] **5.3 Saldo resultante negativo retorna `422 Unprocessable Entity` sem alterar o estoque**

---

## 6. Snapshot e documentação (`CA07`)

- [x] **6.1 `GET /api/sync/snapshot` retorna `30` clientes, `38` produtos ativos e `serverTime` UTC**
- [x] **6.2 Verificar endpoints `/api/customers`, `/api/products`, `/api/products/{id}/stock-adjustments` e `/api/sync/snapshot` no Scalar (`http://localhost:5000/scalar`)**
- [x] **6.3 Rodar `make test-all`** — **Esperado:** `135/135` testes passando.
