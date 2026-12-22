# Prompts de planejamento do RotaSync

[Voltar ao roteiro](../README.md)

1. Abra o prompt da etapa e copie o conteúdo inteiro para a IA com acesso à raiz do repositório.
2. Revise o `plan.md` gerado. Se a IA só puder ler arquivos, salve o Markdown devolvido no destino indicado pelo prompt.
3. Na sessão de implementação, indique o caminho do plano revisado como roteiro de execução e mantenha a spec como referência de aceite. Valide a etapa antes de planejar a próxima.

| Prompt para copiar | Spec revisada | Destino do plano a partir da raiz |
| --- | --- | --- |
| [01 — Fundação do monorepo](01-fundacao.md) | [Spec 01](../specs/01-fundacao.md) | `docs/plans/01-fundacao/plan.md` |
| [02 — Autenticação e autorização](02-autenticacao.md) | [Spec 02](../specs/02-autenticacao.md) | `docs/plans/02-autenticacao/plan.md` |
| [03 — Clientes, produtos e estoque](03-catalogo.md) | [Spec 03](../specs/03-catalogo.md) | `docs/plans/03-catalogo/plan.md` |
| [04 — Pedidos, estoque e dashboard na API](04-pedidos-api.md) | [Spec 04](../specs/04-pedidos-api.md) | `docs/plans/04-pedidos-api/plan.md` |
| [05 — Base web, login e cadastros](05-web-catalogo.md) | [Spec 05](../specs/05-web-catalogo.md) | `docs/plans/05-web-catalogo/plan.md` |
| [06 — Pedidos e dashboard na web](06-web-pedidos.md) | [Spec 06](../specs/06-web-pedidos.md) | `docs/plans/06-web-pedidos/plan.md` |
| [07 — Login e catálogo offline no app](07-mobile-catalogo.md) | [Spec 07](../specs/07-mobile-catalogo.md) | `docs/plans/07-mobile-catalogo/plan.md` |
| [07b — Permissões por vendedor](07b-permissoes-vendedor.md) | [Spec 07b](../specs/07b-permissoes-vendedor.md) | `docs/plans/07b-permissoes-vendedor/plan.md` |
| [08 — Pedidos offline e sincronização](08-mobile-pedidos.md) | [Spec 08](../specs/08-mobile-pedidos.md) | `docs/plans/08-mobile-pedidos/plan.md` |
| [09 — CI, validação e apresentação](09-finalizacao.md) | [Spec 09](../specs/09-finalizacao.md) | `docs/plans/09-finalizacao/plan.md` |
| [10 — Hardening e publicação](10-hardening-publicacao.md) | [Spec 10](../specs/10-hardening-publicacao.md) | `docs/plans/10-hardening-publicacao/plan.md` |

A [referência comum](../specs/referencia.md) é usada por todos os prompts. Cada plano tem seu próprio diretório para preservar o histórico das etapas.
