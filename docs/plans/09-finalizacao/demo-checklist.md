# Checklist de Demonstração — Etapa 09 (RotaSync)

> Use este checklist para revisar o portfólio e o roteiro de demonstração. A gravação do vídeo foi dispensada na publicação da `v1.0.0`. Itens que dependem de ação manual ou decisão externa do usuário estão explicitamente marcados.

---

## 1. Revisão de histórico Git (Conventional Commits)

- [x] Commits recentes seguem o padrão Conventional Commits (`feat`, `fix`, `test`, `ci`, `docs`, com escopo quando aplicável).
  - Amostra verificada em `git log --oneline -n 20`:
    - `docs(mobile): mark Stage 08 manual emulator tests verified`
    - `feat(mobile): add offline order form, My Orders screen, and sync-before-logout modal`
    - `feat(mobile): add OrderSyncService, OrderStatusSyncService, and locked SyncEngine`
    - `feat(orders): add transactional PUT and soft DELETE for Pending orders with xmin concurrency`
    - `feat(api): add dynamic per-seller permission authorization and snapshot filtering`
    - `feat(domain): add UserPermissions value object, Order.UpdatePending, and EF migration`
- [ ] Conferir se os commits da Etapa 09 foram revisados e enviados ao remoto (`git push origin main`).
- [ ] Confirmar ausência de `.env`, tokens reais ou artefatos temporários (`playwright-report/`, `test-results/`) no `git status` / `git ls-files`.

---

## 2. Roteiro de demonstração (2–3 minutos)

**Pré-requisitos antes de gravar:**
- Stack local rodando (`docker compose up -d` com `/health` em `200 Healthy` e Web em `http://localhost:3000`).
- Emulador Android ou dispositivo físico com Expo Go apontando para a API.
- Anotar previamente o saldo de estoque (`stock_qty`) do produto escolhido e o `Total vendido` no `/dashboard`.

| Tempo | Tela | Ação | Destaque narrativo |
| --- | --- | --- | --- |
| **0:00 – 0:25** | Web (`/login` → `/dashboard`) | Login como **Admin** (`admin@rotasync.dev` / `Admin@123`). Mostrar KPIs atuais e catálogo/produtos com estoque inicial. | Explicar o objetivo do RotaSync: operação de vendas em campo offline-first integrada ao painel administrativo. |
| **0:25 – 0:45** | Mobile (login → catálogo) | Login como **Seller** (`seller@rotasync.dev` / `Seller@123`), abrir aba **Sync** e sincronizar o catálogo. | Mostrar que clientes e produtos ficam salvos localmente no Expo SQLite (`sync_meta.serverTime`). |
| **0:45 – 1:20** | Mobile (**Modo Avião**) | Ativar modo avião (exibir `OfflineBanner`), criar um novo pedido com quantidade `2` e salvar. Abrir **Meus Pedidos**. | Destacar que o pedido é salvo offline com status local pendente e `client_request_id` único (idempotência). |
| **1:20 – 1:45** | Mobile (reconexão) | Desativar modo avião e aguardar o sync automático (ou acionar na aba **Sync**). | Mostrar o envio FIFO com trava *single-flight* e atualização do status para sincronizado/`Pending` sem duplicatas. |
| **1:45 – 2:25** | Web (`/orders` → `/dashboard`) | Abrir o pedido recém-sincronizado na Web (`Pendente`, sem baixa de estoque), clicar em **Aprovar** e confirmar. Voltar ao `/dashboard`. | Evidenciar que a aprovação é transacional (`xmin`), dá baixa exata no estoque (`-2`) e incrementa `Total vendido` / `Pedidos`. |
| **2:25 – 2:50** | Mobile (ressync) | Puxar atualização/sincronizar no app e abrir **Produtos** e **Meus Pedidos**. | Confirmar saldo reduzido no catálogo local e badge do pedido atualizado para `Aprovado`. |

- [x] Vídeo de demonstração: **não será gravado** (decisão do usuário na publicação da `v1.0.0`).
- [x] Link do vídeo nos READMEs: **não se aplica**. `README.md` e `README.en.md` permanecem sem URL de vídeo.

---

## 3. Deploy (condicional — pendente decisão do usuário)

> **Status:** Pendente de decisão do usuário. Nunca publicar URLs fictícias ou selos quebrados.

- [ ] Decidir se o projeto será publicado em ambiente cloud ou mantido apenas reproduzível via Docker Compose local.
- Caso opte por publicar:
  - [ ] API publicada (URL: _pendente_) com `CORS_ALLOWED_ORIGINS` apontando para o domínio real do frontend e `JWT_SECRET` seguro via *secret manager*.
  - [ ] Web publicada (URL: _pendente_) com headers de segurança ativos.
  - [ ] Banco PostgreSQL gerenciado com migrations aplicadas e credenciais demo documentadas apenas se o ambiente for público/sandbox.
  - [ ] Link de deploy adicionado ao `README.md` e `README.en.md`.
