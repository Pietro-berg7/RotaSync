# 09 — CI, validação e apresentação

Atue como responsável pelo planejamento técnico do RotaSync. Produza um plano em português para que outro agente implemente esta etapa em uma nova sessão, sem depender do histórico da conversa.

## Entrada e saída

- Leia integralmente a spec `docs/specs/09-finalizacao.md`, a referência `docs/specs/referencia.md` e as decisões de `docs/README.md`.
- Inspecione o repositório a partir da raiz. Diferencie o que existe, o que precisa ser criado e o que depende de etapas anteriores. Se houver um plano desta etapa, confira-o contra a spec atual e preserve decisões ainda válidas.
- Crie ou atualize somente `docs/plans/09-finalizacao/plan.md`, criando a pasta se necessário. Se o modo de planejamento impedir escrita, devolva o Markdown completo com o caminho de destino para salvar depois.
- Limite-se ao planejamento. Não implemente, instale dependências, execute builds, testes ou migrations, altere specs ou faça commits.

## Questões que o plano deve resolver

1. Faça um inventário dos alvos Make, suítes, builds, documentação e recursos de demonstração existentes. Planeje os três jobs com caches, dependências, serviços e evidências de sucesso. Diferencie testes locais, validação remota e passos manuais.
2. Detalhe o isolamento do Playwright e os dados necessários para aprovar um pedido e comparar indicadores em duas execuções consecutivas de make test-all. Restrinja reset a um ambiente descartável. Descreva o ensaio em máquina limpa e o roteiro manual app offline → sincronização → aprovação web → estoque e dashboard.
3. Liste os arquivos e evidências da revisão de segurança, README bilíngue, selo, capturas, diagramas, três ADRs, coleção da API, histórico e vídeo. Trate o deploy como condicional. Não considere CI ou demonstração concluídas sem evidência.

## Estrutura obrigatória do plan.md

1. **Objetivo e escopo** — identifique a etapa, os documentos de origem, o resultado observável e o que fica de fora.
2. **Estado atual e pré-requisitos** — cite caminhos verificados, dependências e lacunas. Registre como verificar se a implementação pode começar.
3. **Desenho técnico** — detalhe as decisões acima, os contratos relevantes, o fluxo de dados e o tratamento de falhas. Escolha uma abordagem compatível com o projeto e justifique escolhas que a spec deixou livres.
4. **Tarefas em ordem de execução** — use checkboxes desmarcados e IDs T01, T02 etc. Para cada tarefa, informe dependências, arquivos a criar ou alterar, mudanças concretas, teste ou verificação e resultado esperado. Agrupe por entregas pequenas com sugestão de Conventional Commit.
5. **Cobertura da spec** — numere as entregas e critérios na ordem original como E01, E02… e CA01, CA02… Use uma tabela com ID, requisito resumido, tarefas, teste ou procedimento manual e evidência esperada. Cubra também os requisitos sem checkbox próprio.
6. **Validação final** — liste comandos na ordem de execução, diretório, pré-condições e sinais de sucesso, incluindo regressões e `make test-all`. Identifique comandos que só existirão após uma tarefa. Termine com um checklist de conclusão e eventuais bloqueios.

Antes de entregar, confira a cobertura integral da spec e as dependências entre tarefas. Se houver conflito material entre documentos ou com o código, indique as fontes e a decisão necessária, sem inventar requisitos. Não marque trabalho futuro como executado. Se o plano foi salvo, responda com o caminho, um resumo da sequência e os bloqueios reais.
