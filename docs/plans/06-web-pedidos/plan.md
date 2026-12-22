# 06 — Pedidos e dashboard na web — Plano de Implementação

> **Para agentes executores:** Siga as tarefas na ordem (`T01` a `T06`). Cada tarefa lista dependências, arquivos exatos, contratos, mudanças concretas, testes e sugestão de commit no padrão Conventional Commits. A criação de pedidos permanece exclusiva do app móvel; não adicione tela de criação de pedido na web nem rotas novas na API.

**Objetivo:** Implementar no painel web (`apps/web`) a lista paginada de pedidos com filtros (status, período e vendedor), a tela de detalhe do pedido com transições transacionais (`Aprovar`, `Faturar`, `Cancelar`) com confirmação, envio de `version` e tratamento de erros `409`, o dashboard administrativo com Recharts (cartões, série diária e top 5 produtos com seletor de 7 dias, 30 dias e personalizado) e acessibilidade básica (teclado, foco visível, rótulos e contraste AA).

**Arquitetura:** Feature-Based Architecture em `apps/web/src/features/{orders,dashboard}` consumindo os endpoints já entregues na Etapa 04 (`GET/POST /api/orders*` e `GET /api/dashboard/summary`), usando React Router, TanStack Query (com invalidação coordenada de `orders`, `products` e `dashboard`), UI Kit Slate Navy em `src/components/ui` e **Recharts** estilizado exclusivamente via CSS custom properties (`var(--color-*)`).

**Stack tecnológica:** React 19, TypeScript, Vite, Tailwind CSS v4 (Slate Navy), React Router v7, TanStack Query v5, Axios (`httpClient` com single-flight refresh), **Recharts**, Vitest + Testing Library + jsdom.

## Restrições Globais

- Código, identificadores e commits em **inglês**; textos da interface em **português do Brasil**.
- **Sem cores literais** nos componentes ou gráficos Recharts: usar apenas tokens Slate Navy (`bg-bg`, `bg-surface`, `border-border`, `text-text`, `text-muted`, `bg-primary`, `text-success`, `text-warning`, `text-info`, `text-danger`, `var(--color-primary)`, etc.).
- **A web não cria pedidos** (decisão fechada em `docs/README.md` e `docs/specs/06-web-pedidos.md`): apenas consulta e executa transições administrativas.
- **Nenhuma rota nova na API:** o filtro de vendedor do Admin deriva as opções de vendedores a partir dos pedidos existentes (`GET /api/orders?page=1&pageSize=100`), sem presumir `GET /api/users`.
- **Acessibilidade AA:** navegação por teclado, `focus-visible:ring-2 focus-visible:ring-primary`, `<label htmlFor>` em todos os controles e `role="dialog"`/`aria-modal` nos modais de confirmação.

---

## 1. Objetivo e Escopo

- **Etapa:** `06 — Pedidos e dashboard na web`
- **Documentos de origem:**
  - `docs/specs/06-web-pedidos.md`
  - `docs/specs/referencia.md`
  - `docs/README.md`
- **Resultado observável:**
  - `Admin` acessa `/dashboard` (3 cartões: total vendido, pedidos, ticket médio; gráfico de vendas por dia com Recharts; ranking dos 5 produtos mais vendidos; seletor de 7 dias, 30 dias e período personalizado com datas inclusivas em UTC e estado vazio).
  - `Admin` e `Seller` acessam `/orders` (filtros de status, período e vendedor apenas para Admin; badge de status colorido por token; paginação) e `/orders/:id` (itens, totais, observação e histórico básico).
  - `Admin` executa `Aprovar`, `Faturar` e `Cancelar` conforme a matriz de status, com modal de confirmação (desistir não envia requisição), enviando `{ version }`, exibindo erro `409` claro para saldo insuficiente (`INSUFFICIENT_STOCK`) ou conflito de versão (`VERSION_CONFLICT`) e invalidando `orders`, `products` e `dashboard`.
  - `Seller` vê apenas os próprios pedidos, não vê botões administrativos nem o item `Dashboard` no menu, e ao digitar `/dashboard` diretamente na URL é redirecionado sem disparar a consulta do dashboard.
- **Fora do escopo desta etapa:**
  - Criação de pedidos na web (exclusiva do app mobile na Etapa 08).
  - Aplicativo móvel Expo/SQLite (Etapas 07 e 08).
  - Playwright E2E e GitHub Actions (Etapa 09).

---

## 2. Estado Atual e Pré-requisitos

### Estado verificado no repositório (`c:\Workspaces\RotaSync`)

| Caminho | Estado atual | Ação nesta etapa |
| --- | --- | --- |
| `apps/api/` (Etapas 01–04) | `GET /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/{approve,invoice,cancel}`, `GET /api/dashboard/summary` prontos (`176/176` testes) | Consumir sem alterar |
| `apps/web/package.json` | React 19, Vite, Tailwind v4, React Router, TanStack Query, Axios, Zod, Vitest (sem `recharts`) | Instalar `recharts` |
| `apps/web/src/components/ui/` | `Button`, `Input`, `Badge`, `Card`, `Modal`, `Table` | Reutilizar integralmente |
| `apps/web/src/app/guards.tsx` | `AuthGuard` e `GuestGuard` | Adicionar `AdminGuard` para `/dashboard` |
| `apps/web/src/app/layout.tsx` | Menu lateral com `Clientes` e `Produtos` | Adicionar `Dashboard` (somente `Admin`) e `Pedidos` (ambos os papéis) |
| `apps/web/src/app/router.tsx` | Rotas `/login`, `/customers`, `/products` | Adicionar `/dashboard` (`AdminGuard`), `/orders` e `/orders/:id` |
| `apps/web/src/features/products/products-page.tsx` | Query key `['products', ...]` | Invalidada automaticamente após transições de pedido |
| `apps/web/src/testing/` | `9/9` testes Vitest passando | Adicionar testes de `OrdersPage`, `OrderDetailsPage`, `DashboardPage` e `AdminGuard` |

### Verificação antes de iniciar a implementação

```bash
git status
npm --prefix apps/web test
```

**Critério de prontidão:** working tree limpa e `9/9` testes Vitest passando.

---

## 3. Desenho Técnico

### 3.1 Matriz Papel × Status × Ações

| Status do pedido | Badge (Token Slate Navy) | Ações visíveis para `Admin` | Ações visíveis para `Seller` |
| --- | --- | --- | --- |
| `Pending` | `Pendente` (`warning`) | **Aprovar** (`approve`), **Cancelar** (`cancel`) | Nenhuma |
| `Approved` | `Aprovado` (`info`) | **Faturar** (`invoice`), **Cancelar** (`cancel`) | Nenhuma |
| `Invoiced` | `Faturado` (`success`) | **Cancelar** (`cancel`) | Nenhuma |
| `Canceled` | `Cancelado` (`danger`) | Nenhuma | Nenhuma |

- **Fluxo de cada mutação (`approve`, `invoice`, `cancel`):**
  1. Clicar no botão abre `Modal` de confirmação descrevendo o impacto no estoque (ex.: *"Aprovar este pedido irá baixar o estoque dos itens listados."* / *"Cancelar este pedido aprovado/faturado irá devolver os itens ao estoque."*).
  2. Clicar em **Voltar/Cancelar** fecha o modal **sem disparar nenhuma requisição HTTP**.
  3. Confirmar envia `POST /api/orders/{id}/{action}` com `{ version: order.version }`.
  4. **Em sucesso (`200 OK`):** fecha modal, exibe feedback de sucesso e executa invalidação coordenada no TanStack Query:
     - `queryClient.invalidateQueries({ queryKey: ['orders'] })` (atualiza lista e detalhe `['orders', id]`)
     - `queryClient.invalidateQueries({ queryKey: ['products'] })` (reflete baixa/devolução no catálogo)
     - `queryClient.invalidateQueries({ queryKey: ['dashboard'] })` (reflete impacto nas vendas)
  5. **Em erro `409 Conflict`:** preserva o status atual na tela, mantém mensagem clara em `role="alert"`:
     - `code === 'INSUFFICIENT_STOCK'`: `"Estoque insuficiente para aprovar este pedido. Verifique o saldo dos produtos."` (+ detalhe da API).
     - `code === 'VERSION_CONFLICT'`: `"Este pedido foi alterado por outro usuário. Recarregue os dados e tente novamente."` (+ botão `"Recarregar pedido"`).
     - `code === 'INVALID_ORDER_TRANSITION'` ou genérico: mensagem retornada em `detail`.

### 3.2 Filtro de vendedor sem rota nova na API

- A API não expõe `GET /api/users`. Em `OrdersPage`, quando `isAdmin === true`:
  - Uma consulta leve `useQuery({ queryKey: ['orders', 'seller-options'], queryFn: () => listOrders({ page: 1, pageSize: 100 }), enabled: isAdmin })` extrai dinamicamente os pares únicos `(sellerId, sellerName)` ordenados alfabeticamente para popular o `<select id="filter-seller">`.
  - Opção padrão: `Todos os vendedores` (`""`).
- Quando `isAdmin === false` (`Seller`), o `<select>` de vendedor **não é renderizado** e `sellerId` não é enviado na query.

### 3.3 Proteção de acesso direto por URL

- `AdminGuard`: se `!isAdmin`, redireciona imediatamente via `<Navigate to="/orders" replace />` — garantindo que `Seller` acessando `/dashboard` diretamente nunca monte `DashboardPage` nem dispare `GET /api/dashboard/summary`.
- Rota raiz `/`: redireciona `Admin` para `/dashboard` e `Seller` para `/orders` (ou via componente `<HomeRedirect />`).
- `OrderDetailsPage` (`/orders/:id`): se a API retornar `403` (Seller tentando acessar URL de pedido alheio) ou `404`, renderiza estado amigável em português com botão `"Voltar para pedidos"`.

### 3.4 Dashboard (`GET /api/dashboard/summary`) e Datas Inclusivas UTC

- **Cálculo de intervalo em UTC (`YYYY-MM-DD`):**
  - `toUtcDateInput(date: Date)`: `date.toISOString().slice(0, 10)`.
  - **Últimos 7 dias (`7d`):** `from = hojeUTC - 6 dias`, `to = hojeUTC`.
  - **Últimos 30 dias (`30d`, padrão):** `from = hojeUTC - 29 dias`, `to = hojeUTC`.
  - **Personalizado (`custom`):** dois `<input type="date">` rotulados (`Data inicial` / `Data final`); bloqueia consulta e exibe aviso se `from > to`.
- **Mapeamento de campos (`DashboardSummaryDto`):**
  - Cartão 1 (`Total vendido`): `formatCurrencyBRL(data.totalSales)`.
  - Cartão 2 (`Pedidos`): `data.orderCount` (subtítulo: *"Aprovados e faturados"*).
  - Cartão 3 (`Ticket médio`): `formatCurrencyBRL(data.averageTicket)` (`R$ 0,00` quando `orderCount === 0`).
  - Gráfico (`Vendas por dia`): Recharts `ResponsiveContainer` + `BarChart` com `fill="var(--color-primary)"`, grid `stroke="var(--color-border)"`, eixos `stroke="var(--color-muted)"` e `Tooltip` formatado em BRL. Quando `salesByDay.length === 0`, exibe estado vazio legível (*"Nenhuma venda registrada neste período."*).
  - Ranking (`Produtos mais vendidos`): lista/tabela ordenada dos até 5 itens de `data.topProducts` exibindo posição (`#1`..`#5`), `name`, `sku`, `quantitySold` e `formatCurrencyBRL(totalAmount)`. Estado vazio quando `topProducts.length === 0`.

### 3.5 Acessibilidade básica

- Todos os inputs/selects (`Status`, `Data inicial`, `Data final`, `Vendedor`) possuem `<label htmlFor="...">` associado.
- Botões de intervalo (`7 dias`, `30 dias`, `Personalizado`) usam `aria-pressed={preset === ...}`.
- Todos os elementos interativos (links da sidebar, botões, linhas/links de pedido, fechar modal) são alcançáveis via `Tab` com anel `focus-visible:ring-2 focus-visible:ring-primary`.
- Contraste AA garantido pelos tokens Slate Navy (`#0F172A` / `#475569` sobre `#FFFFFF` / `#F8FAFC` no claro; `#F1F5F9` / `#94A3B8` sobre `#1E293B` / `#0F172A` no escuro).

---

## 4. Tarefas em Ordem de Execução

### Entrega 1 — Dependência `recharts`, tipos e APIs de Pedidos e Dashboard

#### [ ] T01: Instalar `recharts` e criar módulos de API/tipos de `orders` e `dashboard`
- **Dependências:** Etapa 05 concluída
- **Arquivos a alterar/criar:**
  - Alterar: `apps/web/package.json` (adicionar `recharts`)
  - Criar: `apps/web/src/features/orders/types.ts` (`OrderStatus`, `OrderItemDto`, `OrderDto`, `ListOrdersParams`)
  - Criar: `apps/web/src/features/orders/orders-api.ts` (`listOrders`, `getOrderById`, `approveOrder`, `invoiceOrder`, `cancelOrder`)
  - Criar: `apps/web/src/features/orders/order-status.ts` (labels pt-BR, variante de `Badge` e ações permitidas por status)
  - Criar: `apps/web/src/features/dashboard/types.ts` (`DashboardSummaryDto`, `TopProductDto`, `SalesByDayDto`, `DashboardPeriodPreset`)
  - Criar: `apps/web/src/features/dashboard/dashboard-api.ts` (`getDashboardSummary`)
  - Criar: `apps/web/src/features/dashboard/date-range.ts` (`getPresetDateRange('7d' | '30d', nowUtc?)`, `formatShortDateBR`)
- **Verificação:** `npm --prefix apps/web run build`.
- **Commit sugerido:** `feat(web): add orders and dashboard API clients, types, and date helpers`

---

### Entrega 2 — Telas de Pedidos (`OrdersPage` e `OrderDetailsPage`)

#### [ ] T02: Implementar `OrdersPage` (filtros, paginação, badge de status) e `OrderDetailsPage` (itens, transições com confirmação, `version` e erro `409`)
- **Dependências:** `T01`
- **Arquivos a criar:**
  - `apps/web/src/features/orders/orders-page.tsx`
  - `apps/web/src/features/orders/order-details-page.tsx`
- **Mudanças concretas:**
  1. `OrdersPage`: filtros `status` (Todos/Pendente/Aprovado/Faturado/Cancelado), `from`/`to` (`input type="date"`), `sellerId` (somente `Admin`, populado via `['orders', 'seller-options']`), reset de `page = 1` ao alterar filtros, paginação (`pageSize = 10`), estados loading/empty/error e link/botão `"Ver detalhes"` navegando para `/orders/${order.id}`.
  2. `OrderDetailsPage`: cabeçalho com `#Number`, badge de status, cliente, vendedor, datas (`createdAtDevice`, `syncedAt`, `createdAt`), observação; tabela de itens (`SKU`, `Produto`, `Qtd`, `Preço unit.`, `Subtotal`) e total; botões condicionais para `Admin` segundo a matriz papel × status; modal de confirmação enviando `{ version }`; tratamento de `409` (`INSUFFICIENT_STOCK`, `VERSION_CONFLICT`, `INVALID_ORDER_TRANSITION`) sem alterar status; invalidação de `['orders']`, `['products']` e `['dashboard']` no sucesso.
- **Verificação:** `npm --prefix apps/web run build`.
- **Commit sugerido:** `feat(web): add orders list, order details, and transactional status actions`

---

### Entrega 3 — Dashboard Administrativo e Integração de Rotas/Menu

#### [ ] T03: Implementar `DashboardPage` (Recharts), `AdminGuard` e atualizar `layout.tsx` e `router.tsx`
- **Dependências:** `T02`
- **Arquivos a criar/alterar:**
  - Criar: `apps/web/src/features/dashboard/dashboard-page.tsx`
  - Alterar: `apps/web/src/app/guards.tsx` (adicionar `AdminGuard` redirecionando `Seller` para `/orders`)
  - Alterar: `apps/web/src/app/layout.tsx` (adicionar links `Dashboard` para `Admin` e `Pedidos` para ambos os papéis)
  - Alterar: `apps/web/src/app/router.tsx` (rotas `/dashboard`, `/orders`, `/orders/:id` e `<HomeRedirect />` na raiz `/`)
- **Verificação:** `npm --prefix apps/web run build`.
- **Commit sugerido:** `feat(web): add admin dashboard with Recharts and protected orders/dashboard routes`

---

### Entrega 4 — Testes Automatizados Vitest + Testing Library

#### [ ] T04: Criar suítes de testes para Pedidos, Transições/409, Dashboard, Guards e Acessibilidade
- **Dependências:** `T03`
- **Arquivos a criar:**
  - `apps/web/src/testing/orders-page.test.tsx` (filtros + paginação alterando parâmetros de `listOrders`; Seller sem filtro de vendedor; Admin vendo filtro)
  - `apps/web/src/testing/order-details-page.test.tsx` (matriz completa de ações do Admin em `Pending`, `Approved`, `Invoiced`, `Canceled`; Seller sem botões; desistir da confirmação não envia requisição; erro `409` de saldo insuficiente e de versão desatualizada exibidos preservando o status; invalidação de queries no sucesso)
  - `apps/web/src/testing/dashboard-page.test.tsx` (3 cartões, série diária e top 5 com dados simulados; período vazio; troca entre `7 dias`, `30 dias` e `Personalizado`; `AdminGuard` redirecionando `Seller`; rótulos acessíveis nos controles)
- **Verificação:** `npm --prefix apps/web test` e `make test-all`.
- **Resultado esperado:** todos os testes da API (176) e da Web passam com `0` falhas.
- **Commit sugerido:** `test(web): add Vitest suites for orders, transitions, dashboard, and accessibility`

---

## 5. Cobertura da Spec

| ID | Requisito resumido (`06-web-pedidos.md`) | Tarefas | Teste / Procedimento | Evidência esperada |
| --- | --- | --- | --- | --- |
| E01 | Lista de pedidos com filtros (status, período, vendedor), badge e paginação; criação exclusiva do mobile | T01, T02 | `orders-page.test.tsx` + navegação | Sem botão de criar pedido; filtros/paginação alteram chamada HTTP |
| E02 | Detalhe com itens, totais e botões conforme status, enviando `version`, confirmação e erro `409` | T01, T02 | `order-details-page.test.tsx` | Modal de confirmação; `409` de saldo/versão visível |
| E03 | Restringir dashboard e ações ao Admin; reconsultar lista, detalhe, estoque e indicadores após transição | T02, T03 | `order-details-page.test.tsx`, `dashboard-page.test.tsx` | `AdminGuard` bloqueia Seller; `invalidateQueries` em `orders`, `products`, `dashboard` |
| E04 | Dashboard com 3 cartões, gráfico vendas/dia e top 5 produtos + seletor 7d, 30d, personalizado | T01, T03 | `dashboard-page.test.tsx` + `agent-browser` | Cartões, gráfico Recharts e ranking atualizam por período |
| E05 | Acessibilidade básica: foco visível, rótulos, contraste AA | T02, T03, T04 | `dashboard-page.test.tsx` + inspeção de teclado | `<label htmlFor>`, `aria-pressed`, `focus-visible:ring-2`, tokens AA |
| CA01 | Filtros e paginação alteram consulta; detalhe corresponde ao pedido selecionado | T02, T04 | `orders-page.test.tsx`, `order-details-page.test.tsx` | Query params e `id` conferidos |
| CA02 | Admin vê Aprovar+Cancelar em Pending, Faturar+Cancelar em Approved, só Cancelar em Invoiced e nada em Canceled | T02, T04 | `order-details-page.test.tsx` | Matriz 100% coberta |
| CA03 | Seller vê apenas seus pedidos, sem botões administrativos nem acesso ao dashboard | T02, T03, T04 | `orders-page.test.tsx`, `order-details-page.test.tsx`, `dashboard-page.test.tsx` | Sem botões/menu; `/dashboard` redireciona para `/orders` |
| CA04 | Desistir da confirmação não envia requisição; `409` de saldo ou versão exibe erro e preserva status | T02, T04 | `order-details-page.test.tsx` | Spy não chamado no cancelamento; status mantido no `409` |
| CA05 | Dashboard mostra 3 cartões, série diária, ranking, período vazio e 3 seletores | T03, T04 | `dashboard-page.test.tsx` | Todos os 3 seletores e estado vazio validados |
| CA06 | Navegação por teclado, foco identificável e rótulos com contraste AA | T02, T03, T04 | Testes de rótulos + conferência no navegador | Controles focáveis e rotulados |

---

## 6. Validação Final

Executar a partir da raiz do repositório (`c:\Workspaces\RotaSync`):

| Ordem | Comando | Pré-condição | Sinal de sucesso |
| --- | --- | --- | --- |
| 1 | `npm --prefix apps/web run build` | `T03` | `tsc -b && vite build` com `0` erros |
| 2 | `npm --prefix apps/web test` | `T04` | Todas as suítes Vitest (Etapas 05 e 06) passando |
| 3 | `docker compose up -d --build web` | Docker ativo | `rotasync-web` reconstruído e servindo em `http://localhost:3000` |
| 4 | Validação com `agent-browser` em `http://localhost:3000` | Passo 3 | Admin vê Dashboard (com dados dos 25 pedidos do seed) e `/orders` + transições; Seller redirecionado de `/dashboard` → `/orders` sem botões administrativos; zero erros de console |
| 5 | `make test-all` | Docker ativo | API (`176` testes) + Web (Vitest) 100% verdes |

### Bloqueios / Atenções
- Instalar `recharts` em `apps/web` com `--legacy-peer-deps` (mesma política usada na Etapa 05).
- Nos testes Vitest com `Recharts` em `jsdom`, mockar `ResizeObserver` em `src/testing/setup.ts` para o `ResponsiveContainer` renderizar sem warning.
