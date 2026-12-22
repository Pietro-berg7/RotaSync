# 07b — Permissões por vendedor e pedidos na web

Planeje a implementação de `docs/specs/07b-permissoes-vendedor.md` em português. Leia a spec integral, `docs/README.md`, `docs/specs/referencia.md` e a integração prevista em `docs/specs/08-mobile-pedidos.md`. A 07b substitui a exclusividade de criação no app e as restrições fixas de CRUD das etapas anteriores.

Inspecione o código atual em apps/api, apps/web, apps/mobile e os contratos compartilhados em packages. Confira o plano 06b de vendedores, as migrations e os testes. Crie ou atualize somente `docs/plans/07b-permissoes-vendedor/plan.md`. Em modo somente leitura, devolva o Markdown completo com o destino. Não implemente nem rode builds, migrations, testes ou commits.

## Decisões a detalhar

1. Compare as políticas atuais com a matriz desejada por ação, recurso, proprietário e estado do pedido. Localize verificações AdminOnly e isAdmin e determine quais devem permanecer. Cubra snapshot, rotas diretas e sessões com JWT antigo.
2. Defina persistência, migração, seed, DTOs e validação da matriz. Mostre o fluxo entre o modal de vendedor, API, login, me e cache dos clientes. Descreva revogação, restauração e isolamento de contas.
3. Rastreie a criação web até o POST existente. Planeje edição transacional e exclusão lógica de Pending, inclusive concorrência com aprovação, atualização de xmin ao mudar itens e consulta da chave excluída sem expor pedidos de outro vendedor.
4. Desenhe os estados do formulário de pedido, a matriz acessível e os controles de catálogo. Preserve o acesso às ações administrativas exclusivo do Admin. Delimite o trabalho móvel desta etapa e a integração futura com a fila da 08.

## Saída

Inclua objetivo, escopo, caminhos verificados, pré-requisitos, decisões e riscos. Organize tarefas T01… em ordem de dependência com checkboxes desmarcados, arquivos, mudanças, testes, resultados esperados e sugestões de commits. Mapeie cada entrega E01… e critério CA01… da spec a tarefas e evidências em uma tabela. Finalize com comandos por diretório, testes de regressão, make test-all e um roteiro manual com Admin e dois vendedores. Identifique bloqueios reais e não marque verificações futuras como realizadas.
