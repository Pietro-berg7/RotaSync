# 02 — Autenticação e autorização

[Roteiro](../README.md) · [Referência comum](referencia.md)

Permitir login, renovação e encerramento de sessões com controle por papel.

## Pré-requisitos

API, migrations e tratamento de erros da etapa 1 funcionando.

## Entregas

1. Entidades User e RefreshToken, migration e AuthService.
2. Implementar login, refresh, logout e me em `/api/auth`. Usar BCrypt para senhas e SHA-256 para armazenar somente o hash do refresh token. `/auth/logout` aceita `{ refreshToken }` mesmo que o access token já tenha expirado.
3. Access token de 15 minutos com claims sub, email, role. Refresh token aleatório de 64 bytes em base64url, validade de 7 dias, guardado só como hash com `FamilyId` para identificar a cadeia da sessão.
4. Rotação: cada /auth/refresh valida se o usuário continua ativo (`IsActive`), revoga o token usado, grava ReplacedByTokenHash e emite um novo par na mesma `FamilyId`. Reuso de token já revogado revoga toda a cadeia (`FamilyId`) e retorna 401, preservando sessões independentes em outros dispositivos.
5. Rate limiting no login: 5 tentativas por minuto por IP (com suporte a `ForwardedHeaders` para operar atrás do Nginx), retornando 429. Garantir isolamento do contador nos testes HTTP.
6. Validações: e-mail em formato válido, senha obrigatória. Resposta de credencial inválida sempre genérica (401), sem dizer se o e-mail existe.
7. Autorização por política (AdminOnly, SellerOrAdmin).
8. Seed inicial dos dois usuários, idempotente (rodar duas vezes não duplica).

## Critérios de aceite

Usar xUnit para as regras do serviço e testes HTTP para autenticação, políticas e limite de tentativas.

- [ ] Executar o seed duas vezes mantém uma conta de cada papel. Ambas conseguem entrar e /me retorna a identidade correta.
- [ ] Senha incorreta, e-mail inexistente e conta inativa impedem login com resposta genérica 401 para evitar enumeração.
- [ ] Refresh válido gera um novo par. Reutilizar o anterior retorna 401 e invalida também o sucessor.
- [ ] Access token expirado não autoriza acesso; refresh token expirado ou de usuário inativo não renova a sessão. Ambos retornam 401.
- [ ] Após logout (inclusive com access token expirado), o refresh token revogado não pode ser usado.
- [ ] Uma rota AdminOnly recusa Seller com 403 e aceita Admin.
- [ ] A sexta tentativa de login do mesmo IP em um minuto retorna 429.

Anterior · [01 · Fundação do monorepo](01-fundacao.md)

Próxima etapa · [03 · Clientes, produtos e estoque](03-catalogo.md)
