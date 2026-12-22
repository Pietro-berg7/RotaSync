# 07 — Login e catálogo offline no app — Checklist de Testes Manuais

[Roteiro](../../README.md) · [Spec 07](../../specs/07-mobile-catalogo.md) · [Resumo](summary.md)

## Automatizados (concluídos)

- [x] `make test-all` passou **264/264** (API `203`, Web `37`, Mobile `24`).
- [x] `npm --prefix apps/mobile run typecheck` passou com **0 erros**.
- [x] `database-migrations.test.ts`: criação idempotente das 5 tabelas, exclusão do catálogo com `PRAGMA foreign_keys = ON` preservando `orders`/`order_items`, contagem de pendências, limpeza e rollback.
- [x] `session-service.test.ts`: SecureStore, refresh single-flight (2× `401` paralelos → 1 refresh), expiração definitiva sem apagar SQLite, erro de rede preservando sessão, logout com guarda de pendências e descarte explícito.
- [x] `catalog-sync-service.test.ts` + `catalog-repositories.test.ts`: troca transacional, rollback com injeção de falha mantendo dados e `serverTime` anteriores, preservação de pedidos com itens removidos do snapshot e busca 100% SQLite (0 HTTP).
- [x] `screens.test.tsx`: `LoginScreen` (preenchimento rápido sem auto-submit), `CustomersScreen` e `ProductsScreen` offline sem chamadas HTTP, `SyncScreen` (`NetInfo` offline desabilitando botão e modal de logout com pendências).

## Manuais no emulador Android ou aparelho físico (pendente de dispositivo)

Pré-condições: `docker compose up -d` ativo (`http://localhost:5000/health` saudável).

1. **Subir o app:**
   - [ ] Configurar `apps/mobile/.env` a partir de `.env.example` (`http://10.0.2.2:5000` no emulador Android ou `http://<IP-LOCAL>:5000` no aparelho físico).
   - [ ] Executar `make mobile` (ou `make mobile-android`).
2. **Login e sessão:**
   - [ ] Tocar em **Preencher Vendedor de teste** → confirmar preenchimento de `seller@rotasync.dev` sem auto-submit → tocar em **Entrar**.
   - [ ] Confirmar redirecionamento para a aba **Clientes** e indicador **Online**.
3. **Sincronização inicial:**
   - [ ] Abrir aba **Sincronização** → tocar em **Sincronizar catálogo**.
   - [ ] Confirmar contadores (`30` clientes, `38` produtos) e data da última sincronização atualizada.
4. **Modo avião (offline-first):**
   - [ ] Ativar **Modo Avião** no emulador/aparelho.
   - [ ] Confirmar banner `"Sem conexão — exibindo catálogo salvo no aparelho"` e badge **Offline**.
   - [ ] Confirmar botão **Sincronizar catálogo** desabilitado na aba **Sincronização**.
   - [ ] Fechar completamente e reabrir o app em modo avião → confirmar que continua autenticado e lista **Clientes** e **Produtos** normalmente.
   - [ ] Pesquisar clientes (nome, CPF/CNPJ, cidade) e produtos (nome, SKU) → confirmar resposta instantânea sem rede.
5. **Logout:**
   - [ ] Desativar modo avião → aba **Sincronização** → tocar em **Sair**.
   - [ ] Confirmar retorno à tela de **Login** e, ao reentrar antes de sincronizar novamente, confirmar listas vazias orientando sincronizar.
