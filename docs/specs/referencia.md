# Referência comum do RotaSync

[Voltar ao roteiro](../README.md)

## Arquitetura e ferramentas

Usar nomes, campos e dados fictícios originais. Não reutilizar código, telas, regras ou dados de sistemas da empresa.

- Repositório único (monorepo): `/apps/api`, `/apps/web`, `/apps/mobile`, `/packages/api-contracts`, `/docs`, `docker-compose.yml`, `Makefile`, `README.md`, `.env.example`.
- API: .NET 10, ASP.NET Core Web API, EF Core 10 com Npgsql (escrita e migrations), Dapper (somente leituras do dashboard). Clean Architecture + DDD leve (organização por domínio em `Domain`, `Infrastructure` e `Api`). Service + Repository, sem CQRS e sem MediatR (ver seção de conflitos/decisões se desejar alterar).
- Testes da API: projetos separados (`RotaSync.Domain.UnitTests`, `RotaSync.Application.UnitTests`, `RotaSync.Infrastructure.IntegrationTests`, `RotaSync.Api.IntegrationTests`, `RotaSync.ArchitectureTests`), com `Directory.Build.props` e `Directory.Packages.props`.
- Banco: PostgreSQL 17 (postgres:17-alpine).
- Convenções da API: hierarquia `Entity` → `AuditableEntity` → `SoftDeletableEntity` (com filtro global apenas em `SoftDeletableEntity` e interceptor de auditoria), erros em ProblemDetails (RFC 7807), health checks em /health, rate limiting, logs estruturados com Serilog, documentação OpenAPI com Scalar em /scalar.
- Web: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, react-hook-form com zod, Recharts.
- Mobile: Expo (Expo Router), TypeScript, NativeWind, expo-sqlite, expo-secure-store, @react-native-community/netinfo.
- Testes: xUnit, Moq e FluentAssertions na API; Vitest e Testing Library na web; Jest no mobile.
- CI: GitHub Actions rodando build e testes de api, web e mobile.
- Idioma: código em inglês; textos da interface em português do Brasil.
- Commits pequenos, no padrão Conventional Commits, um por entrega do dia.

### Padrões compartilhados com Vantage e Tempora

| Padrão | Como fica no RotaSync |
| --- | --- |
| Arquitetura | Clean Architecture com DDD leve: entidades ricas, regras de transição de pedido e estoque dentro do domínio (Order e um StockDomainService), Service + Repository, sem CQRS e sem MediatR |
| Erros de negócio | Exceções de domínio (DomainException, NotFoundException, ConflictException, ForbiddenException) mapeadas para ProblemDetails por um handler global; sem tupla e sem Result |
| Paginação | `PagedResult<T>` com items, page, pageSize e totalCount |
| Concorrência | Controle otimista em Order e Product: no PostgreSQL, a coluna de sistema xmin como token de concorrência (equivalente ao RowVersion do Vantage), exposta como `version` (uint) nas respostas e enviada nas alterações/transições; conflito retorna 409 |
| Auditoria | Tabela AuditLog (UserId, Entity, EntityId, Action, Before e After em JSON, CreatedAt) para aprovar, faturar e cancelar pedido e para ajuste de estoque |
| Testes | Alvo make test-all que roda unidade, front, integração HTTP e e2e com Playwright juntos |
| Material para recrutador | ADRs, checklist de histórico de commits, selos de CI, vídeo de demonstração e deploy ao vivo quando houver |
| Idioma | Interface em português do Brasil; código em inglês |
| Estilização | Cada projeto usa uma técnica diferente (CSS Modules no Vantage, styled-components no Tempora); o RotaSync usa Tailwind CSS v4 na web e NativeWind no app, ambos com os mesmos tokens de cor |

## Modelo de dados

As entidades com exclusão lógica (`User`, `Customer`, `Product`, `Order`) herdam de `BaseEntity` (`Id`, `CreatedAt`, `UpdatedAt`, `IsDeleted` com filtro global). Entidades imutáveis ou dependentes (`RefreshToken`, `OrderItem`, `AuditLog`) possuem apenas `Id` e `CreatedAt`, sem soft delete. Índices únicos em entidades com soft delete (`User.Email`, `Customer.Document`, `Product.Sku`) são parciais (`WHERE "IsDeleted" = false`) para permitir recadastro após exclusão lógica. O esquema local do SQLite é definido nas etapas 7 e 8.

| Entidade | Campos e regras |
| --- | --- |
| User | Name (obrigatório, até 120), Email (único entre não excluídos, até 160), PasswordHash (BCrypt), Role (Admin ou Seller), IsActive |
| RefreshToken | UserId, FamilyId (Guid da cadeia), TokenHash (SHA-256, nunca o token puro), ExpiresAt, RevokedAt?, ReplacedByTokenHash?, DeviceName? |
| Customer | Name (até 150), Document (CPF ou CNPJ só com dígitos, 11 ou 14, único entre não excluídos), Email?, Phone?, City?, State? (UF brasileira, 2 letras maiúsculas) |
| Product | Sku (único entre não excluídos, até 40), Name (até 150), Price (decimal 12,2, maior que 0), StockQty (int, 0 ou mais; não editável via PUT), IsActive, Version (`xmin`) |
| Order | Number (sequencial legível), ClientRequestId (Guid, índice único composto `(SellerId, ClientRequestId)`), CustomerId, SellerId, Status (Pending, Approved, Invoiced, Canceled), Notes? (até 500), Total, CreatedAtDevice, SyncedAt, Version (`xmin`) |
| OrderItem | OrderId, ProductId, Quantity (maior que 0), UnitPrice, Total |
| AuditLog | UserId, Entity, EntityId, Action, Before e After em JSON, CreatedAt |

### Ciclo do pedido

| Origem | Ação do Admin | Destino | Efeito no estoque |
| --- | --- | --- | --- |
| Pending | approve | Approved | Baixar as quantidades de todos os itens |
| Pending | cancel | Canceled | Nenhum |
| Approved | invoice | Invoiced | Nenhum |
| Approved | cancel | Canceled | Devolver os itens |
| Invoiced | cancel | Canceled | Devolver os itens |

Estoque insuficiente ou qualquer outra transição retorna 409. Uma falha deve preservar o estado anterior do pedido e de todos os produtos.

## Contrato da API

A partir da [etapa 07b](07b-permissoes-vendedor.md), as permissões individuais substituem as regras por papel abaixo para os três CRUDs. A etapa também define PUT e DELETE de pedidos, a matriz no cadastro de vendedores e a filtragem do snapshot. As ações administrativas permanecem restritas.

Prefixo /api. Listas paginadas usam page (começa em 1) e pageSize (máximo 100) e retornam { items, page, pageSize, totalCount }.

| Método e rota | Papel | Descrição |
| --- | --- | --- |
| POST /auth/login | público | { email, password } retorna { accessToken, refreshToken, expiresIn, user } (com `permissions`) |
| POST /auth/refresh | público | { refreshToken } retorna novo par de tokens (rotação) |
| POST /auth/logout | público (token no corpo) | { refreshToken } revoga o token, mesmo se o access token já tiver expirado |
| GET /auth/me | autenticado | dados do usuário (com `permissions` atuais persistidas) |
| GET /sellers, /sellers/{id} | Admin | lista vendedores com search e onlyActive; detalhe (inclui `permissions`) |
| POST /sellers | Admin | criar vendedor (`name`, `email`, `password`; inicia com permissões padrão) |
| PUT, DELETE /sellers/{id} | Admin | editar vendedor (senha e `permissions` opcionais; omissão preserva matriz; chaves desconhecidas retornam 400) e excluir (soft) |
| GET /customers, /customers/{id} | Perm `customers.read` | lista com search e detalhe |
| POST /customers | Perm `customers.create` | criar cliente |
| PUT, DELETE /customers/{id} | Perm `customers.update`/`delete` | editar e excluir (soft) cliente |
| GET /products, /products/{id} | Perm `products.read` | lista com search e onlyActive |
| POST /products | Perm `products.create` | criar produto (se `Seller`, saldo inicial sempre `0`) |
| PUT, DELETE /products/{id} | Perm `products.update`/`delete` | editar (sem alterar StockQty; exige `version`) e excluir (soft) produto |
| POST /products/{id}/stock-adjustments | Admin | { delta, reason, version }; resultado não pode ficar negativo |
| GET /sync/snapshot | autenticado | { customers, products, serverTime } filtrado pelas permissões de `read` (listas vazias se revogadas) |
| POST /orders | Perm `orders.create` | cria pedido; idempotente por `(SellerId, ClientRequestId)`; `409 ORDER_DELETED` se chave excluída pelo mesmo vendedor |
| PUT /orders/{id} | Perm `orders.update` | edita pedido próprio `Pending` com `{ customerId, items, notes?, version }`; recalcula totais e incrementa `xmin` |
| DELETE /orders/{id}?version={uint} | Perm `orders.delete` | exclui logicamente pedido próprio `Pending` (sem cancelar nem alterar estoque); preserva chave de idempotência |
| GET /orders, /orders/{id} | Perm `orders.read` | Seller vê só os próprios (403 em pedido alheio); filtros status, from, to, sellerId |
| POST /orders/{id}/approve, /invoice, /cancel | Admin | transições de status (aceitam `{ version }` para concorrência otimista) |
| GET /dashboard/summary | Admin | from, to (YYYY-MM-DD inclusivos sobre `Order.CreatedAt` em UTC); retorna `{ totalSales, orderCount, averageTicket, topProducts, salesByDay }` |

As rotas de infraestrutura `/health` e `/scalar` ficam fora do prefixo. As ações de pedido usam sempre `/orders/{id}/` antes do nome da ação.

### Criação de pedido

Corpo de exemplo para `POST /api/orders` com IDs ilustrativos. O campo `notes` é opcional.

```json
{
  "clientRequestId": "d4ad3c5c-7301-4d4c-8a0c-df39833db306",
  "customerId": "48eb6f46-05e7-439a-9e78-86094a535361",
  "createdAtDevice": "2026-12-21T12:00:00Z",
  "notes": "Entregar pela manhã",
  "items": [
    { "productId": "03856225-a541-442d-9eb9-91db34c9be01", "quantity": 2 }
  ]
}
```

O servidor define o preço unitário e os totais. A primeira criação retorna 201. Repetir o mesmo `clientRequestId` pelo mesmo vendedor retorna 200 com o pedido original, inclusive seu número. O índice único composto `(SellerId, ClientRequestId)` garante o isolamento entre vendedores.

### Dados de demonstração

Usuários do seed: admin@rotasync.dev com Admin@123 (Admin) e seller@rotasync.dev com Seller@123 (Seller). Mais 30 clientes, 40 produtos e 25 pedidos em vários status e datas dos últimos 30 dias.

## Identidade visual

O tema claro Slate Navy é o padrão. O escuro é opcional. Se os tokens do Tempora estiverem disponíveis e divergirem, adotar seus valores mantendo estes nomes.

| Token | Claro | Escuro | Uso |
| --- | --- | --- | --- |
| bg | #F8FAFC | #0F172A | fundo da página |
| surface | #FFFFFF | #1E293B | cards, tabelas e modais |
| border | #E2E8F0 | #334155 | bordas e divisórias |
| text | #0F172A | #F1F5F9 | texto principal |
| muted | #475569 | #94A3B8 | texto secundário |
| primary | #1E3A5F | #93B4E0 | botão principal e links |
| primary-hover | #16304F | #B4CBEB | hover do principal |
| on-primary | #FFFFFF | #0F172A | texto sobre o principal |
| success | #15803D | #4ADE80 | pedido faturado |
| warning | #B45309 | #FBBF24 | pedido pendente |
| info | #1D4ED8 | #60A5FA | pedido aprovado |
| danger | #B91C1C | #F87171 | pedido cancelado e erros |

Os tokens ficam em /web/src/index.css, dentro de @theme, e se repetem em /mobile/tailwind.config.js. O modo escuro vale com prefers-color-scheme e pode ser forçado por data-theme.

```css
@theme {
  --color-bg: #F8FAFC;
  --color-surface: #FFFFFF;
  --color-border: #E2E8F0;
  --color-text: #0F172A;
  --color-muted: #475569;
  --color-primary: #1E3A5F;
  --color-primary-hover: #16304F;
  --color-on-primary: #FFFFFF;
  --color-success: #15803D;
  --color-warning: #B45309;
  --color-info: #1D4ED8;
  --color-danger: #B91C1C;
}
```

Regras de estilo: sem cores literais nos componentes, só tokens; componentes base (Button, Input, Badge, Card, Modal, Table) em /web/src/components/ui com variantes; raio de 8px nos campos e botões e 12px nos cards; fonte do sistema com fallback sans-serif; contraste AA nos dois temas.

## Fora do escopo

Sync incremental, resolução de conflitos de edição, push notifications, múltiplos depósitos, emissão fiscal, pagamento, upload de imagens e recuperação de senha.

Como melhoria futura, considerar um modo de demonstração com reset automático do banco. Ele não faz parte do aceite das nove etapas.
