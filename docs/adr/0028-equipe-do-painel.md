# ADR 0028 — Equipe do painel por convite

## Status

Aceita para F2 (STAFF-001 e a parte proprietário/gerente/supervisor do STAFF-004). Sujeita ao aceite comercial.

## Contexto

Só o proprietário, criado no servidor pelo `provision.sh`, entrava no One Manager. Para dividir o trabalho, a empresa teria de
compartilhar a conta dele, o que anula o MFA e a auditoria.

## Decisão

1. **Convite por link**, válido por 48 horas e para um único uso. Só o hash do código fica no banco. O código vai depois do `#`, por
   isso não aparece em logs do painel nem do Nginx. O proprietário entrega o link; o sistema não envia e-mail.
2. **A própria pessoa define a senha e cadastra o autenticador** antes de a conta existir. Ninguém mais vê essas credenciais.
3. **Só o proprietário** convida, muda perfil e bloqueia. Perfis possíveis: gerente e supervisor. Proprietário continua sendo criado
   e recuperado só no servidor.
4. **O banco impõe a regra:** o papel da API não insere em `users` nem em `memberships`; a conta nasce só pela função
   `accept_member_invite`, a partir de um convite aberto. Uma política restritiva impede a API de alterar ou criar proprietários.
5. **Bloquear** encerra as sessões da pessoa naquela empresa na hora. Mudança de perfil vale na requisição seguinte.
6. **Um e-mail, uma conta.** Convidar um e-mail que já tem conta é recusado. Vincular uma conta existente a outra empresa exige o
   consentimento da pessoa e fica para depois.

## Consequências

- Quem receber o link antes da pessoa pode usá-lo. Por isso ele vence, vale uma vez, pode ser cancelado, e a entrada aparece na lista
  e na auditoria.
- A recusa do item 6 revela ao proprietário que o e-mail tem conta na plataforma. Risco aceito: exige sessão de proprietário com MFA
  e há limite de 30 convites por hora.
- Gerente ou supervisor que perder a senha ou o celular ainda depende do `account.sh` no servidor.
- Os demais perfis do STAFF-004 (cozinha, estoquista, financeiro, contador, auditor), o vínculo por loja (STAFF-002) e perfis
  personalizados (STAFF-005) não fazem parte desta entrega: hoje gerente e supervisor alcançam todas as lojas da empresa.
