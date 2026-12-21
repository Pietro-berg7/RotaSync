# 07 — Login e catálogo offline no app

[Roteiro](../README.md) · [Referência comum](referencia.md)

Consultar clientes e produtos sem rede depois da primeira sincronização.

## Pré-requisitos

Autenticação da etapa 2, snapshot da etapa 3 e tokens visuais da etapa 5 disponíveis.

## Entregas

1. Projeto Expo com Expo Router, NativeWind, mesmo tema claro Slate Navy e mesmos tokens da web. Variável EXPO_PUBLIC_API_URL (documentar 10.0.2.2 no emulador Android e o IP da máquina em aparelho físico).
2. Repetir os tokens em `mobile/tailwind.config.js`. Atualizar sync_meta com serverTime apenas ao concluir a transação, preservando pedidos e itens locais durante a troca do catálogo.
3. Login com tokens no expo-secure-store; refresh automático igual ao da web; logout limpa tokens e banco local (quando houver pedidos `pending` ou `failed` na etapa 8, avisar o vendedor e oferecer sincronizar antes de sair ou descartar explicitamente).
4. SQLite local com tabelas `customers`, `products`, `orders`, `order_items` e `sync_meta` — sem `FOREIGN KEY` rígida entre `orders`/`order_items` e o catálogo para que a substituição transacional do snapshot nunca falhe nem apague pedidos locais. Tela de sincronização que chama `GET /sync/snapshot` e substitui o catálogo local dentro de uma transação.
5. Telas: lista de clientes com busca, lista de produtos com busca, ambas lendo só do SQLite (funcionam em modo avião). Indicador de rede com NetInfo e data da última sincronização.

## Critérios de aceite

Usar Jest para banco, serviço de sessão e telas. Conferir o modo avião em emulador ou aparelho.

- [ ] Login armazena tokens no SecureStore. Chamadas simultâneas compartilham a renovação e uma falha definitiva encerra a sessão.
- [ ] Um snapshot válido substitui o catálogo e atualiza a data exibida. Uma falha no meio da gravação mantém os dados e a data anteriores.
- [ ] A sincronização do catálogo não apaga pedidos ou itens locais, mesmo quando um cliente ou produto referenciado deixa de existir no snapshot.
- [ ] Em modo avião, reabrir as listas e buscar clientes e produtos funciona sem chamadas HTTP. O indicador reflete a ausência de rede.
- [ ] Logout remove os tokens e limpa o banco local após confirmação caso existam pendências locais.

Anterior · [06 · Pedidos e dashboard na web](06-web-pedidos.md)

Próxima etapa · [08 · Pedidos offline e sincronização](08-mobile-pedidos.md)
