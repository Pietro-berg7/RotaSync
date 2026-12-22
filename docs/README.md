# RotaSync — roteiro de implementação

Projeto de portfólio de força de vendas com API, painel administrativo web e aplicativo móvel offline. Cada etapa corresponde a um dia do roteiro original.

## Como usar as specs

Para planejar cada etapa antes da implementação, use o [índice dos prompts](prompts/README.md). Cada prompt gera um `plan.md` próprio em `docs/plans/<etapa>/`.

Leia a [referência comum](specs/referencia.md) e a spec da etapa. Execute as entregas na ordem indicada e marque os critérios de aceite após os testes. Se algum teste falhar, corrija antes de avançar. Registre cada entrega em um commit pequeno no padrão Conventional Commits.

| Etapa | Resultado esperado |
| --- | --- |
| [01 · Fundação do monorepo](specs/01-fundacao.md) | Subir a API e o PostgreSQL em uma máquina limpa com um único comando. |
| [02 · Autenticação e autorização](specs/02-autenticacao.md) | Permitir login, renovação e encerramento de sessões com controle por papel. |
| [03 · Clientes, produtos e estoque](specs/03-catalogo.md) | Disponibilizar o catálogo para a web e o app, com escrita restrita ao administrador. |
| [04 · Pedidos, estoque e dashboard na API](specs/04-pedidos-api.md) | Registrar cada pedido uma única vez e manter estoque, auditoria e indicadores consistentes. |
| [05 · Base web, login e cadastros](specs/05-web-catalogo.md) | Permitir que o administrador mantenha clientes e produtos e que o vendedor consulte o catálogo. |
| [06 · Pedidos e dashboard na web](specs/06-web-pedidos.md) | Permitir acompanhar pedidos, executar transições e conferir o impacto nas vendas. |
| [07 · Login e catálogo offline no app](specs/07-mobile-catalogo.md) | Consultar clientes e produtos sem rede depois da primeira sincronização. |
| [07b · Permissões por vendedor e pedidos na web](specs/07b-permissoes-vendedor.md) | Criar pedidos na web e configurar por vendedor as ações de pedidos, produtos e clientes. |
| [08 · Pedidos offline e sincronização](specs/08-mobile-pedidos.md) | Salvar pedidos sem conexão e enviá-los em ordem, inclusive após uma interrupção. |
| [09 · CI, validação e apresentação](specs/09-finalizacao.md) | Entregar um projeto reproduzível e demonstrável, com testes e documentação de portfólio. |
| [10 · Hardening e publicação](specs/10-hardening-publicacao.md) | Corrigir os achados da revisão, estabilizar os testes e publicar a versão 1.0.0. |

## Decisões de planejamento

- A etapa 3 entrega o snapshot completo junto ao catálogo para que a etapa 7 possa consumi-lo. O contrato original não atribuía essa rota a um dia.
- A etapa 1 cria o alvo `make test-all`. As etapas seguintes incorporam suas suítes e a etapa 9 inclui Playwright.
- O roteiro manual entre app e web complementa os testes automatizados da web.
- **Rotas de escrita do catálogo (Etapa 3)**: `POST` permanece na coleção (`/customers`, `/products`); `PUT` e `DELETE` operam sobre `/customers/{id}` e `/products/{id}`. `PUT /products/{id}` não altera `StockQty` (alterações de saldo ocorrem via `stock-adjustments` ou ciclo do pedido).
- **Disponibilidade de cliente (Etapa 4)**: `Customer` não possui `IsActive`; considera-se disponível todo cliente existente e não excluído (`!IsDeleted`).
- **Criação de pedidos** — A partir da etapa 07b, o vendedor pode criar pedidos na web por padrão. A etapa 08 acrescenta criação offline no app com as mesmas permissões.
- **Logout com pendências no app (Etapas 7 e 8)**: ao sair com pedidos `pending` ou `failed` no SQLite, o app avisa o vendedor e oferece sincronizar antes de sair ou descartar explicitamente antes de limpar o banco local.

Os requisitos de arquitetura, modelo de dados, rotas, paleta e limites de escopo estão na [referência comum](specs/referencia.md).
