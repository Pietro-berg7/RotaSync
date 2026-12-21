# 09 — CI, validação e apresentação

[Roteiro](../README.md) · [Referência comum](referencia.md)

Entregar um projeto reproduzível e demonstrável, com testes e documentação de portfólio.

## Pré-requisitos

Fluxos das etapas 1 a 8 integrados e ambiente descartável para o teste de reset.

## Entregas

1. GitHub Actions: jobs de api, web e mobile (build e testes) com cache; selo de status no README.
2. Integrar Playwright ao `make test-all` junto às suítes de unidade, web, mobile e integração HTTP, garantindo ambiente/estado isolado ou reproduzível para que `make test-all` passe em execuções repetidas. Automatizar na web o login, a aprovação de um pedido pendente e a conferência do dashboard. Preparar checklist do histórico de commits, vídeo de demonstração e link do deploy quando disponível.
3. README em português e inglês com: o que é o projeto, capturas de tela da web e do app, diagrama simples da arquitetura e da sincronização, passo a passo make setup, usuários de teste, como abrir o app no Expo Go, decisões técnicas (por que EF mais Dapper, rotação de refresh, idempotência, offline) e limitações conhecidas.
4. docs/ com ADRs curtos das três decisões principais e coleção de requisições da API.
5. Conferência de segurança: nenhum segredo no repositório, .env.example completo, CORS restrito, headers de segurança básicos, dependências sem alertas críticos.
6. Teste ponta a ponta manual documentado: criar pedido no app em modo avião, sincronizar, aprovar na web, conferir estoque e dashboard.

## Critérios de aceite

Rodar a suíte completa e registrar no roteiro manual os saldos e indicadores antes e depois do fluxo entre app e web.

- [ ] Em ambiente descartável já inicializado, executar make reset e depois make setup. Confirmar também make setup em máquina limpa. O reset apaga o volume.
- [ ] make test-all passa, incluindo Playwright. Os três jobs da CI estão verdes e o selo aponta para o workflow correto.
- [ ] Login com as contas de demonstração funciona na web e no app.
- [ ] Sincronizar o catálogo, ativar modo avião, criar um pedido e reconectar. Confirmar na web um único pedido Pending, ainda sem baixa.
- [ ] Aprovar na web, conferir a baixa exata e o aumento das vendas no período. Atualizar o catálogo do app e comparar o saldo.
- [ ] Revisar segredos, variáveis de ambiente, CORS, headers e alertas críticos de dependências.
- [ ] Verificar os dois idiomas do README, capturas, diagramas, instruções do Expo Go, limitações, três ADRs, coleção da API, vídeo e checklist de commits.

Anterior · [08 · Pedidos offline e sincronização](08-mobile-pedidos.md)

Com todos os critérios atendidos, concluir o roteiro e registrar as limitações conhecidas.
