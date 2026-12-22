# 10 — Hardening e publicação

Atue como responsável pelo planejamento técnico do RotaSync. Produza um plano em português para que outro agente implemente as correções finais e prepare a versão 1.0.0 em uma nova sessão.

## Entrada e saída

- Leia integralmente `docs/specs/10-hardening-publicacao.md`, `docs/specs/referencia.md`, `docs/README.md`, as specs 02, 07, 07b, 08 e 09 e os registros de validação correspondentes em `docs/plans/`.
- Inspecione o repositório, os commits, os arquivos de autenticação, os testes, as configurações de CI e a documentação de apresentação. Confirme quais problemas permanecem e identifique os caminhos reais e as dependências de cada correção.
- Crie ou atualize somente `docs/plans/10-hardening-publicacao/plan.md`. Em modo somente leitura, forneça o Markdown completo com o destino.
- Limite a sessão ao planejamento. A execução do código, dos testes, dos commits e das publicações ocorre na sessão de implementação.

## Questões que o plano deve resolver

1. Desenhe a rotação concorrente e a detecção de reuso dos refresh tokens, incluindo o limite da transação, a estratégia PostgreSQL, a revogação da família, rollback, possíveis conflitos e testes HTTP concorrentes. Identifique se uma migration é necessária.
2. Rastreie a atualização das permissões no mobile até o SecureStore. Mostre como proteger tokens recém-renovados e como evitar que respostas de sessões antigas alterem a sessão corrente.
3. Descreva o modelo de propriedade dos dados SQLite, inclusive migração de instalação existente, sessão expirada, reautenticação, troca de conta, pendências, descarte explícito, sincronização em andamento e permissões revogadas.
4. Separe Vitest e Playwright. Identifique os testes instáveis e como reproduzir as falhas. Planeje um ambiente E2E descartável, dados previsíveis, encerramento após falhas e repetição sem modificar o banco de desenvolvimento.
5. Alinhe `make test-all` e GitHub Actions, incluindo o E2E, com os scripts reais do monorepo. Defina verificações dos builds, exportação Android, integração PostgreSQL e validação manual.
6. Planeje os commits, documentação, release, vídeo e conferência remota em ordem, indicando quais ações externas exigem acesso ou autorização na sessão de implementação. O deploy ao vivo é opcional.

## Estrutura obrigatória do plan.md

1. **Objetivo e escopo** — descreva o resultado da etapa e os documentos de origem.
2. **Estado atual e diagnóstico** — cite arquivos e pontos do código verificados, o estado Git e as evidências conhecidas. Diferencie defeitos confirmados, riscos que exigem reprodução e resultados de testes ainda não verificados.
3. **Desenho técnico** — escolha e justifique as abordagens para cada entrega, com atenção à concorrência, ao isolamento de sessão e à preservação de dados anteriores à mudança.
4. **Tarefas em ordem de execução** — use IDs T01, T02 etc. e checkboxes desmarcados. Para cada tarefa, informe dependências, arquivos, alterações concretas, testes, resultados esperados e sugestão de Conventional Commit. Priorize as correções e regressões antes da publicação.
5. **Cobertura da spec** — mapeie as entregas E01… e critérios CA01… para tarefas, testes e evidências em uma tabela. Cubra todos os itens.
6. **Validação final** — liste comandos por diretório, pré-condições, sinais de sucesso e procedimentos manuais. Inclua duas execuções isoladas de `make test-all`, a validação remota e o checklist de publicação.

Revise a cobertura integral e a ordem das tarefas antes de entregar. Registre os bloqueios concretos e deixe os critérios futuros desmarcados. Ao salvar o plano, informe o caminho e a sequência proposta.
