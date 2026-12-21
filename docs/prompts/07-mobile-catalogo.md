# 07 — Login e catálogo offline no app

Atue como responsável pelo planejamento técnico do RotaSync. Produza um plano em português para que outro agente implemente esta etapa em uma nova sessão, sem depender do histórico da conversa.

## Entrada e saída

- Leia integralmente a spec `docs/specs/07-mobile-catalogo.md`, a referência `docs/specs/referencia.md` e as decisões de `docs/README.md`.
- Inspecione o repositório a partir da raiz. Diferencie o que existe, o que precisa ser criado e o que depende de etapas anteriores. Se houver um plano desta etapa, confira-o contra a spec atual e preserve decisões ainda válidas.
- Crie ou atualize somente `docs/plans/07-mobile-catalogo/plan.md`, criando a pasta se necessário. Se o modo de planejamento impedir escrita, devolva o Markdown completo com o caminho de destino para salvar depois.
- Limite-se ao planejamento. Não implemente, instale dependências, execute builds, testes ou migrations, altere specs ou faça commits.

## Questões que o plano deve resolver

1. Confira a API de sessão, o snapshot e os tokens da web. Planeje Expo Router, NativeWind, configuração de rede no emulador e no aparelho, SecureStore e renovação compartilhada. Diferencie indisponibilidade de rede, expiração da sessão e logout voluntário.
2. Desenhe as cinco tabelas SQLite e suas relações. Detalhe uma troca transacional do catálogo com serverTime, sem FK rígida dos pedidos para o catálogo. Teste rollback e desaparecimento de produtos ou clientes referenciados.
3. Descreva busca exclusivamente local, modo avião, NetInfo e última sincronização. Prepare a proteção de pendências no logout para a etapa 08, sem antecipar a fila de envio.

## Estrutura obrigatória do plan.md

1. **Objetivo e escopo** — identifique a etapa, os documentos de origem, o resultado observável e o que fica de fora.
2. **Estado atual e pré-requisitos** — cite caminhos verificados, dependências e lacunas. Registre como verificar se a implementação pode começar.
3. **Desenho técnico** — detalhe as decisões acima, os contratos relevantes, o fluxo de dados e o tratamento de falhas. Escolha uma abordagem compatível com o projeto e justifique escolhas que a spec deixou livres.
4. **Tarefas em ordem de execução** — use checkboxes desmarcados e IDs T01, T02 etc. Para cada tarefa, informe dependências, arquivos a criar ou alterar, mudanças concretas, teste ou verificação e resultado esperado. Agrupe por entregas pequenas com sugestão de Conventional Commit.
5. **Cobertura da spec** — numere as entregas e critérios na ordem original como E01, E02… e CA01, CA02… Use uma tabela com ID, requisito resumido, tarefas, teste ou procedimento manual e evidência esperada. Cubra também os requisitos sem checkbox próprio.
6. **Validação final** — liste comandos na ordem de execução, diretório, pré-condições e sinais de sucesso, incluindo regressões e `make test-all`. Identifique comandos que só existirão após uma tarefa. Termine com um checklist de conclusão e eventuais bloqueios.

Antes de entregar, confira a cobertura integral da spec e as dependências entre tarefas. Se houver conflito material entre documentos ou com o código, indique as fontes e a decisão necessária, sem inventar requisitos. Não marque trabalho futuro como executado. Se o plano foi salvo, responda com o caminho, um resumo da sequência e os bloqueios reais.
