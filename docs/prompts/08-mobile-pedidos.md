# 08 — Pedidos offline e sincronização

Atue como responsável pelo planejamento técnico do RotaSync. Produza um plano em português para que outro agente implemente esta etapa em uma nova sessão, sem depender do histórico da conversa.

## Entrada e saída

- Leia integralmente a spec `docs/specs/08-mobile-pedidos.md`, a referência `docs/specs/referencia.md` e as decisões de `docs/README.md`.
- Inspecione o repositório a partir da raiz. Diferencie o que existe, o que precisa ser criado e o que depende de etapas anteriores. Se houver um plano desta etapa, confira-o contra a spec atual e preserve decisões ainda válidas.
- Crie ou atualize somente `docs/plans/08-mobile-pedidos/plan.md`, criando a pasta se necessário. Se o modo de planejamento impedir escrita, devolva o Markdown completo com o caminho de destino para salvar depois.
- Limite-se ao planejamento. Não implemente, instale dependências, execute builds, testes ou migrations, altere specs ou faça commits.

## Questões que o plano deve resolver

1. Confira o esquema SQLite e a sessão da etapa 07 e os contratos de pedidos da 04. Planeje a evolução do banco, inclusive preservação dos dados existentes. Detalhe gravação atômica de itens, UUID persistente, data do aparelho, nomes e preços locais e total de exibição.
2. Modele a fila em tabela com gatilho, trava, ordem, resposta, estado persistido, continuidade e recuperação. Diferencie 200/201, perda de resposta, rede, 5xx, 401 após refresh e 4xx de validação. Inclua liberação da trava e reenvio após edição. Valide idempotência contra a API real.
3. Separe syncStatus de serverStatus. Descreva a atualização pós-lote pelo snapshot e pela listagem paginada do vendedor. Cubra sincronização antes de sair, falha nessa tentativa, descarte explícito e preservação das pendências na reautenticação sem enviá-las por outra conta.

4. Leia `docs/specs/07b-permissoes-vendedor.md`. Planeje a reação a permissões revogadas, 403 durante envio, retomada da fila e 409 de chave excluída.

## Estrutura obrigatória do plan.md

1. **Objetivo e escopo** — identifique a etapa, os documentos de origem, o resultado observável e o que fica de fora.
2. **Estado atual e pré-requisitos** — cite caminhos verificados, dependências e lacunas. Registre como verificar se a implementação pode começar.
3. **Desenho técnico** — detalhe as decisões acima, os contratos relevantes, o fluxo de dados e o tratamento de falhas. Escolha uma abordagem compatível com o projeto e justifique escolhas que a spec deixou livres.
4. **Tarefas em ordem de execução** — use checkboxes desmarcados e IDs T01, T02 etc. Para cada tarefa, informe dependências, arquivos a criar ou alterar, mudanças concretas, teste ou verificação e resultado esperado. Agrupe por entregas pequenas com sugestão de Conventional Commit.
5. **Cobertura da spec** — numere as entregas e critérios na ordem original como E01, E02… e CA01, CA02… Use uma tabela com ID, requisito resumido, tarefas, teste ou procedimento manual e evidência esperada. Cubra também os requisitos sem checkbox próprio.
6. **Validação final** — liste comandos na ordem de execução, diretório, pré-condições e sinais de sucesso, incluindo regressões e `make test-all`. Identifique comandos que só existirão após uma tarefa. Termine com um checklist de conclusão e eventuais bloqueios.

Antes de entregar, confira a cobertura integral da spec e as dependências entre tarefas. Se houver conflito material entre documentos ou com o código, indique as fontes e a decisão necessária, sem inventar requisitos. Não marque trabalho futuro como executado. Se o plano foi salvo, responda com o caminho, um resumo da sequência e os bloqueios reais.
