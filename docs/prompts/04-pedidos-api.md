# 04 — Pedidos, estoque e dashboard na API

Atue como responsável pelo planejamento técnico do RotaSync. Produza um plano em português para que outro agente implemente esta etapa em uma nova sessão, sem depender do histórico da conversa.

## Entrada e saída

- Leia integralmente a spec `docs/specs/04-pedidos-api.md`, a referência `docs/specs/referencia.md` e as decisões de `docs/README.md`.
- Inspecione o repositório a partir da raiz. Diferencie o que existe, o que precisa ser criado e o que depende de etapas anteriores. Se houver um plano desta etapa, confira-o contra a spec atual e preserve decisões ainda válidas.
- Crie ou atualize somente `docs/plans/04-pedidos-api/plan.md`, criando a pasta se necessário. Se o modo de planejamento impedir escrita, devolva o Markdown completo com o caminho de destino para salvar depois.
- Limite-se ao planejamento. Não implemente, instale dependências, execute builds, testes ou migrations, altere specs ou faça commits.

## Questões que o plano deve resolver

1. Inspecione os ajustes de estoque e os contratos existentes da etapa 03. Descreva as migrations e o fluxo de criação, com SellerId da identidade autenticada, preços do servidor, sequência, cliente não excluído e produtos ativos. Planeje testes em PostgreSQL real para repetição serial, corrida e mesma chave entre vendedores distintos.
2. Monte a tabela de transições com papel, estoque, auditoria, transação e rollback. Rastreie xmin até version nos DTOs e nas escritas de Product e Order. Diferencie conflitos de versão e de estoque para a web. Cubra listagem restrita e detalhe alheio com 403.
3. Defina as consultas Dapper e as expectativas calculadas de forma independente para o seed, limites inclusivos em UTC sobre CreatedAt, ranking e período sem vendas.

## Estrutura obrigatória do plan.md

1. **Objetivo e escopo** — identifique a etapa, os documentos de origem, o resultado observável e o que fica de fora.
2. **Estado atual e pré-requisitos** — cite caminhos verificados, dependências e lacunas. Registre como verificar se a implementação pode começar.
3. **Desenho técnico** — detalhe as decisões acima, os contratos relevantes, o fluxo de dados e o tratamento de falhas. Escolha uma abordagem compatível com o projeto e justifique escolhas que a spec deixou livres.
4. **Tarefas em ordem de execução** — use checkboxes desmarcados e IDs T01, T02 etc. Para cada tarefa, informe dependências, arquivos a criar ou alterar, mudanças concretas, teste ou verificação e resultado esperado. Agrupe por entregas pequenas com sugestão de Conventional Commit.
5. **Cobertura da spec** — numere as entregas e critérios na ordem original como E01, E02… e CA01, CA02… Use uma tabela com ID, requisito resumido, tarefas, teste ou procedimento manual e evidência esperada. Cubra também os requisitos sem checkbox próprio.
6. **Validação final** — liste comandos na ordem de execução, diretório, pré-condições e sinais de sucesso, incluindo regressões e `make test-all`. Identifique comandos que só existirão após uma tarefa. Termine com um checklist de conclusão e eventuais bloqueios.

Antes de entregar, confira a cobertura integral da spec e as dependências entre tarefas. Se houver conflito material entre documentos ou com o código, indique as fontes e a decisão necessária, sem inventar requisitos. Não marque trabalho futuro como executado. Se o plano foi salvo, responda com o caminho, um resumo da sequência e os bloqueios reais.
