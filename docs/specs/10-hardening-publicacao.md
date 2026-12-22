# 10 — Hardening e publicação

[Roteiro](../README.md) · [Referência comum](referencia.md) · [Etapa 09](09-finalizacao.md)

Concluir a revisão técnica do RotaSync, consolidar a confiabilidade dos fluxos já implementados e preparar a versão 1.0.0 para apresentação no portfólio.

## Pré-requisitos

- Implementações das etapas 01 a 09, incluindo o cadastro e as permissões de vendedores.
- SDK .NET 10, Node.js, dependências do monorepo e Docker disponíveis para os testes reais com PostgreSQL.
- Acesso ao GitHub para conferir o workflow após a publicação dos commits.
- Emulador Android ou dispositivo físico para validar o fluxo offline de demonstração.

## Diagnóstico de origem

Na revisão após a etapa 09, o repositório tinha 76 commits seguindo Conventional Commits, com 43 commits à frente da referência local de `origin/main`. Os 176 testes de domínio, aplicação e arquitetura da API passaram. A validação das integrações ficou inconclusiva. Na web, 53 de 55 testes passaram, com dois timeouts e uma falha adicional de coleta do Playwright pelo Vitest. No aplicativo, 52 de 53 passaram na repetição em série, com uma falha de espera pelo carregamento de pedidos. Revalidar esses resultados no estado atual do código antes de executar as correções.

## Entregas

### 1. Concorrência na rotação de refresh tokens

- Revisar `AuthService.RefreshAsync`, `RefreshTokenRepository` e o mapeamento EF Core. A consulta do token ocorre antes da abertura da transação e a entidade de refresh carece de um mecanismo que impeça duas rotações concorrentes do mesmo token.
- Garantir no PostgreSQL que somente uma tentativa de rotação do mesmo token possa emitir um sucessor. Serializar a operação ou usar controle de concorrência equivalente, incluindo a releitura do estado quando necessário.
- Preservar a política de detecção de reuso da etapa 02. O reuso de refresh revogado retorna 401 e revoga os tokens ativos da mesma `FamilyId`. A revogação deve sobreviver à resposta de erro e impedir que uma rotação concorrente deixe um sucessor ativo após a revogação da família.
- Preservar sessões independentes do mesmo usuário e os contratos existentes. Manter refresh tokens armazenados exclusivamente como hash e evitar vazar credenciais em logs.
- Testar a concorrência com requisições HTTP independentes e PostgreSQL real, incluindo rotação simultânea, reuso sequencial e preservação de outra sessão.

### 2. Renovação de sessão e permissões no mobile

- Revisar `apps/mobile/src/features/auth/session-service.ts`, `apps/mobile/src/core/api/http-client.ts`, `apps/mobile/src/core/storage/secure-storage.ts` e o contexto de autenticação.
- Corrigir o fluxo em que `syncPermissionsFromServer` lê os tokens, chama `GET /auth/me` e, após uma renovação automática, salva os tokens antigos com a identidade atualizada.
- Atualizar a identidade e as permissões sem sobrescrever credenciais já renovadas. Garantir que respostas atrasadas de sincronização ou refresh não restaurem uma sessão encerrada nem escrevam dados sobre a sessão de outra conta.
- Preservar renovação compartilhada, operação sem rede, tratamento de 401/403 e atualização das permissões após login, reabertura e retomada do aplicativo.
- Testar `/auth/me` com access token expirado, refresh bem-sucedido, atualização de permissões e uma renovação posterior usando o token correto.

### 3. Isolamento dos dados locais entre contas

- Preservar uma identificação persistida do proprietário dos dados locais independentemente dos tokens do SecureStore. A expiração definitiva da sessão limpa as credenciais, mas deve permitir reconhecer a conta que possui o catálogo e as pendências.
- Garantir que a reautenticação da mesma conta mantenha os pedidos `pending` e `failed` e respeite as permissões atuais.
- Na entrada de outra conta, impedir a leitura e o envio de dados da conta anterior. Antes de apagar pendências, oferecer retorno à conta anterior para sincronizá-las ou descarte explícito. Uma solução de armazenamento separado por conta também pode satisfazer o isolamento se preservar os fluxos de logout existentes.
- Tratar bases locais anteriores à mudança, inclusive quando o SecureStore já estiver vazio. Dados de propriedade desconhecida devem permanecer inacessíveis até identificação segura ou descarte explícito.
- Avaliar operações de sincronização em andamento ao trocar de conta ou sair. Uma resposta da sessão anterior não pode alterar o catálogo, os pedidos ou as credenciais da conta atual.
- Cobrir por testes a reautenticação, mudança de vendedor, revogação de consulta e conservação das pendências. Validar também a operação em modo avião.

### 4. Suítes estáveis e isolamento E2E

- Restringir o escopo do Vitest em `apps/web/vite.config.ts` aos testes unitários e de componentes, separando `apps/web/tests/e2e/` para execução exclusiva do Playwright. Garantir que `npm test` e `npm run test:e2e` tenham funções independentes.
- Investigar os timeouts observados nos testes web do formulário de pedido e da matriz de permissões. Investigar também a espera pelo carregamento da lista de pedidos no Jest do mobile. Usar interação e espera determinísticas, configurar recursos dos runners quando necessário e resolver falhas reais de comportamento. Aumentar timeout pode ser apropriado para uma operação genuinamente lenta, com justificativa.
- Executar Playwright sobre banco ou stack descartável dedicada a testes. Preparar dados conhecidos e restaurar ou remover o ambiente de teste ao concluir, inclusive após falhas. As execuções devem se repetir sem consumir estoque nem acrescentar pedidos ao banco de desenvolvimento.
- Preservar a cobertura do login, criação de pedido, aprovação, baixa exata no estoque e atualização do dashboard. Incluir regressões das entregas 1 a 3 nas suítes apropriadas.
- Integrar o E2E isolado a `make test-all` e ao GitHub Actions. Verificar builds, typecheck, testes de unidade, arquitetura, integração HTTP, integração de persistência, Vitest, Jest, Playwright e exportação Android.

### 5. Preparação da versão pública

- Conferir o estado do Git e o histórico de commits. Classificar arquivos não rastreados, preservar materiais úteis e ignorar artefatos locais e segredos. Manter Conventional Commits.
- Revisar README PT-BR e EN, exemplos de ambiente, links, badge, screenshots, diagramas e ADRs. Atualizar a documentação de autenticação, isolamento de dados e execução de testes quando as correções alterarem os detalhes descritos.
- Publicar a versão testada no GitHub e verificar os jobs reais do workflow, incluindo E2E. Registrar os links ou identificadores das execuções e os resultados.
- Preparar a release `v1.0.0` com notas curtas sobre o escopo entregue, como executar e limitações conhecidas. Associá-la ao commit validado.
- Gravar ou atualizar um vídeo de demonstração de 2 a 3 minutos com o fluxo vendedor offline → sincronização → aprovação web → estoque e dashboard. Usar o roteiro da [etapa 09](../plans/09-finalizacao/demo-checklist.md) e acrescentar o link real aos dois READMEs.
- Como entrega opcional, disponibilizar um ambiente de demonstração isolado com HTTPS, credenciais apropriadas ao sandbox, configuração de CORS e dados fictícios. Informar no README as instruções de execução local se o deploy não estiver disponível.

## Critérios de aceite

- [ ] Duas renovações concorrentes do mesmo refresh produzem no máximo um novo par. O reuso retorna 401, invalida os sucessores da família e mantém válida uma sessão independente.
- [ ] O mobile mantém o refresh recém-rotacionado ao atualizar permissões. Uma nova renovação funciona e nenhuma resposta atrasada restaura sessão encerrada.
- [ ] Após expiração, a mesma conta recupera as pendências. Outra conta não visualiza nem envia dados da anterior, inclusive quando as credenciais anteriores já foram removidas.
- [ ] A revogação de consulta remove ou bloqueia o catálogo protegido quando conhecida. O modo avião continua respeitando as permissões conhecidas e as pendências existentes.
- [ ] `npm test` da web executa apenas Vitest e passa. O comando Playwright executa os E2E de maneira independente.
- [ ] As suítes web e mobile passam com as regressões de criação, edição, permissões, autenticação e sincronização. Repetir os testes originalmente instáveis e registrar os resultados.
- [ ] Duas execuções consecutivas de `make test-all` passam sobre ambientes de teste isolados. O banco de desenvolvimento conserva as contagens de pedidos e saldos anteriores.
- [ ] Build da API e web, typecheck e exportação Android passam. Repetir o fluxo manual offline → aprovação e registrar o pedido, saldo e indicadores.
- [ ] O commit da versão está no remoto e todos os jobs do GitHub Actions, incluindo E2E, passam nele. Nenhum segredo real ou artefato local foi incluído.
- [ ] Release `v1.0.0` publicada para o commit validado. README nos dois idiomas, vídeo e links conferidos. Registrar o deploy como concluído ou opcional pendente, conforme a situação real.

## Evidências e conclusão

Registrar comandos executados, resultados, limitações e evidências de CI, vídeo e release no resumo de implementação da etapa 10. Caso uma publicação, gravação ou acesso externo dependa de ação manual, deixar somente esse item pendente e registrar a condição concreta. O código pode ser considerado tecnicamente validado após cumprir os critérios técnicos. A publicação é concluída após a verificação dos artefatos externos.

Anterior · [09 — CI, validação e apresentação](09-finalizacao.md)
